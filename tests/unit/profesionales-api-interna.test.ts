import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 075 T33 — La API interna del operador. T33a: `GET /api/calendar/availability`
 * (las horas, ahora por profesional); T33b añade abajo `POST /api/bookings`.
 * La base, el motor, el catálogo y las dos banderas se simulan (reglas 4 y 5):
 * lo que se prueba es lo que la ruta decide y responde.
 */

const state = vi.hoisted(() => ({
  actor: {
    userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner",
    politica: { "tramo.leer": "organizacion" } as Record<string, string>,
  },
  /** La bandera de despliegue `PROFESIONALES` y los ajustes de la organización. */
  bandera: true,
  modo: true,
  /** El motor de hoy. */
  hoy: [] as unknown[],
  llamadasHoy: [] as Record<string, unknown>[],
  /** El motor nuevo. */
  huecos: [] as unknown[],
  preferido: null as unknown,
  motivoVacio: null as string | null,
  llamadasMotor: [] as Record<string, unknown>[],
  errorMotor: null as unknown,
  /** El catálogo. */
  servicios: [] as unknown[],
  profesionales: [] as unknown[],
  predeterminado: null as unknown,
  /** La cita que se mueve (lo que devuelve `getBookingById`). */
  cita: null as unknown,
  llamadasCita: [] as unknown[][],
  /** T33b: lo que recibe `createSessionBooking`. */
  creaciones: [] as Record<string, unknown>[],
  resultadoCreacion: null as unknown,
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => {
    if (!state.actor) throw new (await import("@/lib/auth/session")).UnauthorizedError();
    return state.actor;
  },
  getSessionOrNull: async () => state.actor,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => state.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/acceso", () => ({
  filtroLecturaCitas: () => undefined,
  puedeOperarContactoCita: async () => true,
  puedeOperarConversacionCita: async () => true,
  puedeOperarCita: async () => true,
}));
// Sin `importOriginal`: `settings.ts` y `modo.ts` se importan entre sí.
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({
    timezone: "America/Bogota", connector: "enlace-fijo", googleMeetPorDefecto: false,
    slotMinutes: 30, agendarPorProfesional: state.modo,
  }),
}));
vi.mock("@/server/agenda/availability", () => ({
  computeAvailability: async (_org: string, opts: Record<string, unknown>) => {
    state.llamadasHoy.push(opts);
    return state.hoy;
  },
}));
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => null,
  sedesActivas: async () => [{ id: "sd_poblado", nombre: "Poblado", predeterminada: true }],
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async (_org: string, consulta: Record<string, unknown>) => {
    state.llamadasMotor.push(consulta);
    if (state.errorMotor) throw state.errorMotor;
    return { huecos: state.huecos, preferido: state.preferido, motivoVacio: state.motivoVacio };
  },
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async () => state.servicios,
  servicioPredeterminado: async () => state.predeterminado,
}));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({
  listarProfesionales: async () => state.profesionales,
}));
vi.mock("@/server/agenda/queries", () => ({
  getBookingById: async (...args: unknown[]) => {
    state.llamadasCita.push(args);
    return state.cita;
  },
  listBookings: async () => [],
  listBookingsInRange: async () => ({ bookings: [], truncated: false }),
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createSessionBooking: async (input: Record<string, unknown>) => {
    state.creaciones.push(input);
    return state.resultadoCreacion;
  },
}));

const disponibilidad = await import("@/app/api/calendar/availability/route");
const { BookingError } = await import("@/server/agenda/service");

const SLOT = "2026-12-21T15:00:00.000Z";

const hueco = (extra: Record<string, unknown> = {}) => ({
  startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" },
  sede: { id: "sd_poblado", nombre: "Poblado" },
  salaId: "sl_c1", motivo: "orden",
  ...extra,
});

const horas = (consulta = "") =>
  disponibilidad.GET(new Request(`http://localhost/api/calendar/availability${consulta}`));

beforeEach(() => {
  state.bandera = true;
  state.modo = true;
  state.hoy = [{ startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00" }];
  state.llamadasHoy = [];
  state.huecos = [hueco()];
  state.preferido = null;
  state.motivoVacio = null;
  state.llamadasMotor = [];
  state.errorMotor = null;
  state.servicios = [
    { id: "sv_val", nombre: "Valoración", descripcion: "x", duracionMinutos: 30, predeterminado: true, activo: true, orden: 1 },
    { id: "sv_dis", nombre: "Diseño de sonrisa", descripcion: null, duracionMinutos: 60, predeterminado: false, activo: true, orden: 2 },
  ];
  state.profesionales = [
    { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true, especialidades: [], sedes: [], cuenta: null, solicitudPendiente: false },
  ];
  state.predeterminado = state.servicios[0];
  state.cita = null;
  state.llamadasCita = [];
  state.creaciones = [];
  state.resultadoCreacion = null;
});

describe("GET /api/calendar/availability — con el modo apagado es la agenda de hoy", () => {
  const opcionesDeHoy = {
    connector: "enlace-fijo",
    googleMeetPorDefecto: false,
    sedes: [{ id: "sd_poblado", nombre: "Poblado" }],
  };

  it("con el interruptor apagado: lo de hoy, más modoProfesional: false y las listas vacías", async () => {
    state.modo = false;
    const res = await horas("?from=2026-12-21&to=2026-12-22&servicioId=sv_dis");
    expect(res.status).toBe(200);
    const cuerpo = await res.json();
    expect(cuerpo.opciones).toEqual({ ...opcionesDeHoy, modoProfesional: false, servicios: [], profesionales: [] });
    expect(cuerpo.slots).toEqual([
      {
        startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
        dayIso: "2026-12-21", dayLabel: expect.any(String), time: "10:00",
      },
    ]);
    // Ninguna llave de más: ni profesional, ni preferido, ni motivoVacio.
    expect(Object.keys(cuerpo).sort()).toEqual(["opciones", "slots"]);
    expect(state.llamadasHoy[0]).toMatchObject({ fromISO: "2026-12-21", toISO: "2026-12-22" });
    expect(state.llamadasMotor).toHaveLength(0);
  });

  it("con la bandera apagada: exactamente lo de hoy, sin las tres llaves", async () => {
    state.bandera = false;
    state.modo = true;
    const cuerpo = await (await horas()).json();
    expect(cuerpo.opciones).toEqual(opcionesDeHoy);
    expect(Object.keys(cuerpo).sort()).toEqual(["opciones", "slots"]);
    expect(cuerpo.slots[0]).not.toHaveProperty("profesional");
    expect(state.llamadasMotor).toHaveLength(0);
  });

  it("los parámetros nuevos se ignoran con el modo apagado", async () => {
    state.modo = false;
    await horas("?servicioId=sv_dis&profesionalId=pr_ruiz&cualquiera=1&excludeBookingId=bk_1");
    expect(state.llamadasMotor).toHaveLength(0);
    expect(state.llamadasCita).toHaveLength(0);
    expect(state.llamadasHoy).toHaveLength(1);
  });

  it("sin sesión es 401", async () => {
    const actor = state.actor;
    (state as { actor: unknown }).actor = null;
    expect((await horas()).status).toBe(401);
    (state as { actor: unknown }).actor = actor;
  });
});

describe("GET /api/calendar/availability — con el modo por profesional", () => {
  it("cada hora trae profesional, sede y motivo (y no la sala)", async () => {
    state.huecos = [hueco(), hueco({ startUtc: "2026-12-21T15:30:00.000Z", endUtc: "2026-12-21T16:00:00.000Z", profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, motivo: "unico" })];
    const cuerpo = await (await horas("?from=2026-12-21&to=2026-12-21")).json();
    expect(cuerpo.slots).toHaveLength(2);
    expect(cuerpo.slots[0]).toEqual({
      startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
      dayIso: "2026-12-21", dayLabel: expect.any(String), time: "10:00",
      profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" },
      sede: { id: "sd_poblado", nombre: "Poblado" },
      motivo: "orden",
    });
    expect(cuerpo.slots[1]).toMatchObject({ profesional: { id: "pr_gomez" }, motivo: "unico", time: "10:30" });
    expect(JSON.stringify(cuerpo)).not.toContain("sl_c1");
  });

  it("opciones lleva modoProfesional, los servicios y los profesionales activos", async () => {
    const { opciones } = await (await horas()).json();
    expect(opciones).toEqual({
      connector: "enlace-fijo",
      googleMeetPorDefecto: false,
      sedes: [{ id: "sd_poblado", nombre: "Poblado" }],
      modoProfesional: true,
      servicios: [
        { id: "sv_val", nombre: "Valoración", duracionMinutos: 30, predeterminado: true },
        { id: "sv_dis", nombre: "Diseño de sonrisa", duracionMinutos: 60, predeterminado: false },
      ],
      profesionales: [{ id: "pr_ruiz", nombre: "Dra. Ruiz" }],
    });
  });

  it("la respuesta gana preferido y motivoVacio", async () => {
    state.preferido = { id: "pr_ruiz", nombre: "Dra. Ruiz", motivo: "habitual" };
    const cuerpo = await (await horas()).json();
    expect(cuerpo.preferido).toEqual({ id: "pr_ruiz", nombre: "Dra. Ruiz", motivo: "habitual" });
    expect(cuerpo.motivoVacio).toBeNull();
    state.preferido = null;
    state.huecos = [];
    state.motivoVacio = "profesional_no_apto";
    const vacio = await (await horas("?profesionalId=pr_perez")).json();
    expect(vacio).toMatchObject({ slots: [], preferido: null, motivoVacio: "profesional_no_apto" });
  });

  it("sin servicioId usa el servicio por defecto", async () => {
    await horas();
    expect(state.llamadasMotor[0]).toMatchObject({ servicioId: "sv_val" });
  });

  it("con servicioId usa ese, y todos los parámetros llegan al motor", async () => {
    await horas(
      "?from=2026-12-21&to=2026-12-23&servicioId=sv_dis&profesionalId=pr_ruiz&sedeId=sd_poblado&contactId=ct_1&conversationId=cv_1&cualquiera=1"
    );
    expect(state.llamadasMotor[0]).toMatchObject({
      servicioId: "sv_dis", profesionalId: "pr_ruiz", sedeId: "sd_poblado", contactId: "ct_1",
      conversationId: "cv_1", cualquierProfesional: true, fromISO: "2026-12-21", toISO: "2026-12-23",
    });
  });

  it("sin cualquiera=1 no se abre a los demás profesionales", async () => {
    await horas("?profesionalId=pr_ruiz");
    expect(state.llamadasMotor[0]).toMatchObject({ profesionalId: "pr_ruiz", cualquierProfesional: false });
  });

  it("sin servicio por defecto ni servicioId: sin horas y motivoVacio servicio_invalido", async () => {
    state.predeterminado = null;
    const cuerpo = await (await horas()).json();
    expect(cuerpo).toMatchObject({ slots: [], preferido: null, motivoVacio: "servicio_invalido" });
    expect(state.llamadasMotor).toHaveLength(0);
  });

  it("Esta ruta no guarda oferta ni toca el motor de hoy", async () => {
    await horas();
    expect(state.llamadasHoy).toHaveLength(0);
  });

  it("una sede que no sirve es 422 invalid_body (no un 500)", async () => {
    state.errorMotor = new BookingError("invalid", "Sede no válida");
    const res = await horas("?sedeId=sd_ajena&contactId=ct_1");
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatchObject({ code: "invalid_body", message: "Sede no válida" });
  });

  it("excludeBookingId: usa el servicio y la duración de esa cita, leída con el filtro del actor", async () => {
    state.cita = { id: "bk_9", durationMinutes: 90, servicio: { id: "sv_dis", nombre: "Diseño de sonrisa" } };
    await horas("?excludeBookingId=bk_9&profesionalId=pr_ruiz&servicioId=sv_val");
    expect(state.llamadasCita[0]?.slice(0, 3)).toEqual(["org_a", "bk_9", state.actor]);
    expect(state.llamadasMotor[0]).toMatchObject({
      servicioId: "sv_dis", excludeBookingId: "bk_9", duracionMinutos: 90, profesionalId: "pr_ruiz",
    });
  });

  it("excludeBookingId de una cita que el actor no ve se ignora", async () => {
    state.cita = null;
    await horas("?excludeBookingId=bk_ajena");
    expect(state.llamadasMotor[0]).toMatchObject({ servicioId: "sv_val" });
    expect(state.llamadasMotor[0]).not.toHaveProperty("excludeBookingId", "bk_ajena");
    expect(state.llamadasMotor[0]?.duracionMinutos).toBeUndefined();
  });

  it("una cita sin servicio (de antes) deja el servicio de la petición", async () => {
    state.cita = { id: "bk_9", durationMinutes: 45, servicio: null };
    await horas("?excludeBookingId=bk_9&servicioId=sv_dis");
    expect(state.llamadasMotor[0]).toMatchObject({ servicioId: "sv_dis", duracionMinutos: 45 });
  });

  it("los parámetros vacíos o demasiado largos no llegan al motor", async () => {
    await horas(`?profesionalId=&contactId=${"x".repeat(300)}&sedeId=`);
    expect(state.llamadasMotor[0]?.profesionalId).toBeFalsy();
    expect(state.llamadasMotor[0]?.contactId).toBeFalsy();
    expect(state.llamadasMotor[0]?.sedeId).toBeFalsy();
  });
});
