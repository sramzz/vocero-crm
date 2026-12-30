import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol, type Politica } from "@/lib/auth/capacidades";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 080 — Las rutas de «Agendar desde la semana» por dentro: qué deciden y qué
 * responden (reglas 4 y 5: sin Postgres, banderas y modo simulados). La política
 * de cada rol es la del catálogo.
 */

const h = vi.hoisted(() => ({
  /** La bandera de despliegue `PROFESIONALES` y el interruptor de la organización. */
  bandera: true,
  modo: true,
  sesion: { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "member", politica: {} as Politica },
  /** Las sedes de la cuenta (`listarSedes`). */
  sedes: ["sede_poblado"],
  /** Lo que el actor puede: ver a la persona y llevar su chat. */
  ve: true,
  lleva: false,
  /** La conversación real de la persona, si tiene. */
  chat: null as string | null,
  /** Las salas de la organización. */
  salas: {} as Record<string, { id: string; nombre: string; sedeId: string; activa: boolean }>,
  llamadas: [] as string[],
  creaciones: [] as Record<string, unknown>[],
  /** Lo que devuelve `cargarEntrada`; `null` ⇒ el tipo no existe o está inactivo. */
  tipoActivo: true,
  servicios: [] as { id: string }[],
  /** Con qué se llamó a `impedimentoDeCita`. */
  impedimentos: [] as unknown[],
  /** Lo que recibe `huecosProfesional`. */
  consultas: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => h.sesion,
  getSessionOrNull: async () => h.sesion,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => h.bandera && h.modo }));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", slotMinutes: 30, maxDaysAhead: 14, connector: "enlace-fijo", googleMeetPorDefecto: false }),
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes.map((id) => ({ id })) }));
vi.mock("@/server/agenda/profesionales/salas", () => ({
  obtenerSala: async (_org: string, id: string) => {
    h.llamadas.push(`sala ${id}`);
    return h.salas[id] ?? null;
  },
}));
vi.mock("@/server/agenda/unir-chat", () => ({
  conversacionRealDe: async (_org: string, contactId: string) => {
    h.llamadas.push(`chat de ${contactId}`);
    return h.chat;
  },
}));
vi.mock("@/server/agenda/acceso", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/acceso")>();
  const { puedeAgendarEnSede } = await import("@/server/agenda/profesionales/acceso");
  return {
    ...real,
    contactoLegible: async () => h.ve,
    puedeOperarContactoCita: async () => h.lleva,
    puedeOperarConversacionCita: async (_actor: unknown, id: string) => {
      h.llamadas.push(`operar chat ${id}`);
      return h.lleva;
    },
    // La de verdad lee el contacto en la base; la sede la decide la de verdad.
    puedeAgendarDesdeCitas: async (actor: Parameters<typeof puedeAgendarEnSede>[0], input: { sedeId: string }) =>
      !h.ve ? "sin_contacto" : (await puedeAgendarEnSede(actor, input.sedeId)) ? "si" : "fuera_de_sede",
  };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...(await importOriginal<typeof import("@/lib/db")>()), getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/profesionales/carga", () => ({
  cargarEntrada: async () => (h.tipoActivo ? CARGADA : null),
  cargarAgenda: async () => ({ agenda: CARGADA.entrada, profesionales: [], nombres: CARGADA.nombres }),
}));
vi.mock("@/server/agenda/profesionales/contexto", () => ({
  recursosParaCalendario: async () => ({ profesionales: [{ id: "pr_ruiz", nombre: "Dra. Ruiz", especialidades: "" }], salas: [] }),
  sedesDelCalendario: async () => h.sedes,
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async () => h.servicios,
  servicioPredeterminado: async () => ({ id: "sv_val" }),
}));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({ listarProfesionales: async () => [] }));
vi.mock("@/server/branding", () => ({ getBranding: async () => ({ currency: "COP" }) }));
vi.mock("@/server/agenda/sede", () => ({ sedesActivas: async () => [], resolverSedeDeCita: async () => null }));
vi.mock("@/server/agenda/availability", () => ({
  computeAvailability: async () => [{ startUtc: "2027-01-04T14:00:00.000Z", endUtc: "2027-01-04T14:30:00.000Z", label: "lun 4 ene, 09:00" }],
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/disponibilidad")>()),
  huecosProfesional: async (_org: string, consulta: Record<string, unknown>) => {
    h.consultas.push(consulta);
    return {
      huecos: [{
        startUtc: "2027-01-04T14:00:00.000Z", endUtc: "2027-01-04T14:30:00.000Z", label: "lun 4 ene, 09:00",
        profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sede_poblado", nombre: "Poblado" },
        salaId: "sa_c1", sala: { id: "sa_c1", nombre: "Consultorio 1" }, motivo: "orden",
      }],
      preferido: null, motivoVacio: null,
    };
  },
}));
vi.mock("@/server/recordatorios/planificar", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/recordatorios/planificar")>();
  return {
    ...real,
    impedimentoDeCita: (cita: Parameters<typeof real.impedimentoDeCita>[0]) => {
      h.impedimentos.push(cita);
      return real.impedimentoDeCita(cita);
    },
  };
});
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createSessionBooking: async (input: Record<string, unknown>) => {
    h.creaciones.push(input);
    return { booking: { id: "bk_1" }, meetingLink: null, linkPending: false, label: "lun 4 ene, 09:00" };
  },
}));

/** Ruiz atiende los lunes de 08:00 a 12:00 en el Consultorio 1 de Poblado. */
const CARGADA = {
  entrada: {
    servicio: { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
    profesionales: [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: [] }],
    franjas: [{ profesionalId: "pr_ruiz", sedeId: "sede_poblado", dia: "mon", inicio: "08:00", fin: "12:00", servicioIds: null }],
    salas: [{ id: "sa_c1", sedeId: "sede_poblado", orden: 1, equipamiento: [], limpiezaMinutos: 0 }],
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
    horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }] },
    timezone: "America/Bogota", pasoMinutos: 30, desdeISO: "2027-01-03", hastaISO: "2027-01-05", minInicioMs: 0,
    regla: "orden", citasPorDia: {},
  },
  nombres: { profesional: { pr_ruiz: "Dra. Ruiz" }, sede: { sede_poblado: "Poblado" }, sala: { sa_c1: "Consultorio 1" } },
};

const { POST } = await import("@/app/api/bookings/route");
const { GET: GET_OPCIONES } = await import("@/app/api/agenda/opciones-de-hora/route");
const { GET: GET_DISPONIBILIDAD } = await import("@/app/api/calendar/availability/route");
const { GET: GET_OCUPACION } = await import("@/app/api/agenda/ocupacion/route");

function comoRol(role: string) {
  h.sesion = { ...h.sesion, role, politica: politicaDelRol(role)! };
}
const pedido = (cuerpo?: unknown) =>
  new Request("http://localhost/api/bookings", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
  });
async function respuesta(res: Response) {
  const texto = await res.text();
  return { status: res.status, json: texto ? (JSON.parse(texto) as Record<string, unknown>) : null };
}

beforeEach(() => {
  h.bandera = true;
  h.modo = true;
  h.sedes = ["sede_poblado"];
  h.ve = true;
  h.lleva = false;
  h.chat = null;
  h.salas = {
    sa_c1: { id: "sa_c1", nombre: "Consultorio 1", sedeId: "sede_poblado", activa: true },
    sa_l1: { id: "sa_l1", nombre: "Consultorio L1", sedeId: "sede_laureles", activa: true },
    sa_vieja: { id: "sa_vieja", nombre: "Consultorio viejo", sedeId: "sede_poblado", activa: false },
  };
  h.llamadas = [];
  h.creaciones = [];
  h.tipoActivo = true;
  h.servicios = [];
  h.impedimentos = [];
  h.consultas = [];
  falsa.reset();
  falsa.con(schema.contact, [{ canal: "whatsapp", sinRecordatorios: false, profesionalHabitualId: null }]);
  comoRol("member");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-30T15:00:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/bookings desde la semana", () => {
  const agendar = async (extra: Record<string, unknown> = {}) =>
    respuesta(await POST(pedido({ kind: "session", contactId: "ct_1", startUtc: "2027-01-04T14:00:00.000Z", ...extra })));
  const NO_EXISTE = { error: { code: "not_found", message: "Contacto no encontrado" } };

  it("080 P1 con salaId agenda quien ve a la persona y tiene la sede", async () => {
    for (const [rol, sala] of [["member", "sa_c1"], ["supervisor", "sa_c1"], ["owner", "sa_l1"]] as const) {
      comoRol(rol);
      h.creaciones = [];
      // La sede del cuerpo no cuenta: manda la de la sala.
      const { status } = await agendar({ salaId: sala, sedeId: "sede_otra", profesionalId: "pr_ruiz", servicioId: "sv_val" });
      expect(status, rol).toBe(201);
      expect(h.creaciones[0]).toMatchObject({
        salaId: sala, sedeId: h.salas[sala]!.sedeId, contactId: "ct_1", profesionalId: "pr_ruiz", servicioId: "sv_val",
        source: "manual", requireOffer: false,
      });
    }
  });

  it("080 P2 sede ajena es 403 y persona invisible es 404", async () => {
    expect(await agendar({ salaId: "sa_l1" })).toEqual({
      status: 403, json: { error: { code: "forbidden", message: "No puedes agendar en esa sede." } },
    });
    h.ve = false;
    expect(await agendar({ salaId: "sa_c1" })).toEqual({ status: 404, json: NO_EXISTE });
    expect(await agendar({ salaId: "sa_l1" })).toEqual({ status: 404, json: NO_EXISTE });
    expect(h.creaciones).toEqual([]);
  });

  it("080 P5 con el modo apagado salaId se ignora", async () => {
    for (const apagar of [() => (h.bandera = false), () => (h.modo = false)]) {
      h.bandera = h.modo = true;
      apagar();
      h.lleva = false;
      expect((await agendar({ salaId: "sa_c1" })).status).toBe(404);
      h.lleva = true;
      h.creaciones = [];
      // Ni siquiera una sala que no existe: no se mira.
      expect((await agendar({ salaId: "sa_fantasma", sedeId: "sede_otra" })).status).toBe(201);
      expect(h.creaciones[0]).toMatchObject({ sedeId: "sede_otra", conversationId: null });
      expect(h.creaciones[0]).not.toHaveProperty("salaId");
    }
    expect(h.llamadas).toEqual([]);
  });

  it("080 P6 sin salaId el permiso es el de hoy", async () => {
    for (const rol of ["owner", "supervisor", "member"]) {
      comoRol(rol);
      h.lleva = false;
      expect(await agendar()).toEqual({ status: 404, json: NO_EXISTE });
      h.lleva = true;
      expect((await agendar()).status).toBe(201);
    }
    expect(h.creaciones[0]).not.toHaveProperty("salaId");
  });

  it("080 M3 sin conversationId la cita se une a la conversación real del contacto", async () => {
    h.chat = "cv_real";
    expect((await agendar({ salaId: "sa_c1" })).status).toBe(201);
    expect(h.creaciones[0]).toMatchObject({ conversationId: "cv_real" });
    // Sin chat, la cita queda sin conversación.
    h.chat = null;
    await agendar({ salaId: "sa_c1" });
    expect(h.creaciones[1]).toMatchObject({ conversationId: null });
  });

  it("con conversationId se comprueba esa conversación, como hoy, y no se busca otra", async () => {
    h.lleva = true;
    expect((await agendar({ conversationId: "cv_1", salaId: "sa_c1" })).status).toBe(201);
    expect(h.llamadas).toContain("operar chat cv_1");
    expect(h.llamadas).not.toContain("chat de ct_1");
    expect(h.creaciones[0]).toMatchObject({ conversationId: "cv_1" });
    h.lleva = false;
    expect((await agendar({ conversationId: "cv_1", salaId: "sa_c1" })).status).toBe(404);
  });

  it.each(["sa_fantasma", "sa_vieja"])("una sala que no existe o está inactiva (%s) es 422", async (salaId) => {
    expect(await agendar({ salaId })).toEqual({
      status: 422, json: { error: { code: "invalid_body", message: "Esa sala no existe." } },
    });
    expect(h.creaciones).toEqual([]);
  });
});

/* ───────────── GET /api/agenda/opciones-de-hora ───────────── */

const consultar = async (ruta: (req: Request, ctx: never) => Promise<Response>, qs: Record<string, string>) =>
  respuesta(await ruta(new Request(`http://localhost/api?${new URLSearchParams(qs)}`), undefined as never));

/** Las rutas nuevas de lectura, con una consulta que vale. */
const RUTAS_NUEVAS = [
  { nombre: "opciones-de-hora", pedir: () => consultar(GET_OPCIONES, { startUtc: "2027-01-04T14:00:00.000Z", servicioId: "sv_val" }) },
  { nombre: "ocupacion", pedir: () => consultar(GET_OCUPACION, { from: "2027-01-04", to: "2027-01-10" }) },
];

describe("las rutas nuevas: quién entra", () => {
  it("080 P3 el rol profesional recibe 403", async () => {
    comoRol("profesional");
    for (const { nombre, pedir } of RUTAS_NUEVAS) {
      expect(await pedir(), nombre).toEqual({
        status: 403, json: { error: { code: "forbidden", message: "No disponible para esta cuenta" } },
      });
    }
  });

  it("080 P5 con la bandera apagada las rutas nuevas son 404", async () => {
    h.bandera = false;
    comoRol("owner");
    for (const { nombre, pedir } of RUTAS_NUEVAS) expect((await pedir()).status, nombre).toBe(404);
  });

  it("con el interruptor apagado también son 404, y sin agenda.agendar (admin) son 403", async () => {
    for (const { nombre, pedir } of RUTAS_NUEVAS) {
      h.modo = false;
      expect(await pedir(), nombre).toEqual({ status: 404, json: { error: { code: "not_found", message: "No disponible" } } });
      h.modo = true;
      comoRol("admin");
      expect(await pedir(), nombre).toEqual({
        status: 403, json: { error: { code: "forbidden", message: "No puedes agendar desde Citas." } },
      });
      comoRol("member");
    }
  });
});

describe("GET /api/agenda/opciones-de-hora", () => {
  const pedir = (extra: Record<string, string> = {}) =>
    consultar(GET_OPCIONES, { startUtc: "2027-01-04T14:00:00.000Z", servicioId: "sv_val", ...extra });

  it("dice quién y dónde puede, y sin persona no habla de mensajes", async () => {
    const { status, json } = await pedir();
    expect(status).toBe(200);
    expect(json).toMatchObject({
      hora: { termina: "09:30", problema: null },
      profesionales: [{ id: "pr_ruiz", puede: true, sugerido: true, motivo: null }],
      sugerencia: { motivo: "unico", origen: null },
      salas: [{ id: "sa_c1", puede: true, sugerida: true, motivo: null }],
      mensajes: null,
    });
  });

  it("080 M2 opciones-de-hora calcula el impedimento con impedimentoDeCita", async () => {
    // Sin chat: la persona no recibiría nada, y el motivo es el de la 070.
    expect((await pedir({ contactId: "ct_1" })).json?.mensajes).toEqual({ impedimento: "sin_conversacion" });
    expect(h.impedimentos).toEqual([
      { sinRecordatorios: false, contactoSinRecordatorios: false, conversationId: null, canal: "whatsapp" },
    ]);
    h.chat = "cv_real";
    expect((await pedir({ contactId: "ct_1" })).json?.mensajes).toEqual({ impedimento: null });
    falsa.con(schema.contact, [{ canal: "instagram", sinRecordatorios: false }]);
    expect((await pedir({ contactId: "ct_1" })).json?.mensajes).toEqual({ impedimento: "sin_whatsapp" });
    falsa.con(schema.contact, [{ canal: "whatsapp", sinRecordatorios: true }]);
    expect((await pedir({ contactId: "ct_1" })).json?.mensajes).toEqual({ impedimento: "contacto_sin_recordatorios" });
  });

  it("una persona que no puede leer se ignora: mensajes null, sin mirar nada de ella", async () => {
    h.ve = false;
    expect((await pedir({ contactId: "ct_ajeno" })).json?.mensajes).toBeNull();
    expect(h.impedimentos).toEqual([]);
    expect(h.llamadas).toEqual([]);
  });

  it.each([
    [{ startUtc: "mañana a las 9" }], [{ startUtc: "2027-01-04T09:00:00-05:00" }], [{ servicioId: "" }],
  ])("una consulta que no vale es 422 (%o)", async (extra) => {
    const { status, json } = await pedir(extra);
    expect(status).toBe(422);
    expect(json).toMatchObject({ error: { code: "invalid_body" } });
  });

  it("un tipo que no existe o está inactivo es 422, cada uno con su mensaje", async () => {
    h.tipoActivo = false;
    expect((await pedir()).json).toEqual({ error: { code: "invalid_body", message: "Ese servicio no existe." } });
    h.servicios = [{ id: "sv_val" }];
    expect(await pedir()).toEqual({
      status: 422, json: { error: { code: "invalid_body", message: "Ese servicio no está disponible." } },
    });
  });
});

/* ───────────── GET /api/agenda/ocupacion ───────────── */

describe("GET /api/agenda/ocupacion", () => {
  const pedir = (from: string, to: string) => consultar(GET_OCUPACION, { from, to });

  it("080 L2 la ruta de ocupación responde solo con agenda.agendar y el modo encendido", async () => {
    for (const rol of ["owner", "supervisor", "member"]) {
      comoRol(rol);
      const { status, json } = await pedir("2027-01-04", "2027-01-10");
      expect(status, rol).toBe(200);
      expect(json).toMatchObject({
        timezone: "America/Bogota", pasoMinutos: 30, hastaDia: "2027-01-13",
        ventanas: [{ profesionalId: "pr_ruiz", sedeId: "sede_poblado", dia: "2027-01-04", inicio: "08:00", fin: "12:00", salaId: null }],
      });
    }
    for (const rol of ["admin", "profesional"]) {
      comoRol(rol);
      expect((await pedir("2027-01-04", "2027-01-10")).status, rol).toBe(403);
    }
    comoRol("owner");
    h.modo = false;
    expect((await pedir("2027-01-04", "2027-01-10")).status).toBe(404);
  });

  it("no se guarda en ninguna caché", async () => {
    const res = await GET_OCUPACION(new Request("http://localhost/api?from=2027-01-04&to=2027-01-04"));
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["mal formada", "2027-1-4", "2027-01-10"], ["que no existe", "2027-02-30", "2027-03-01"],
    ["al revés", "2027-01-10", "2027-01-04"], ["de 32 días", "2027-01-01", "2027-02-01"],
  ])("una consulta %s es 422", async (_caso, from, to) => {
    expect(await pedir(from, to)).toMatchObject({ status: 422, json: { error: { code: "invalid_body" } } });
  });

  it("31 días justos sí", async () => {
    expect((await pedir("2027-01-01", "2027-01-31")).status).toBe(200);
  });
});

/* ───────────── GET /api/calendar/availability ───────────── */

describe("GET /api/calendar/availability y el consultorio", () => {
  const horas = async (qs: Record<string, string> = {}) => {
    const { status, json } = await consultar(GET_DISPONIBILIDAD, { servicioId: "sv_val", ...qs });
    expect(status).toBe(200);
    return (json as { slots: Record<string, unknown>[] }).slots;
  };

  it("080 H2 cada hora de la disponibilidad trae sala", async () => {
    expect(await horas()).toEqual([expect.objectContaining({
      time: "09:00", sala: { id: "sa_c1", nombre: "Consultorio 1" }, sede: { id: "sede_poblado", nombre: "Poblado" },
    })]);
    expect(h.consultas[0]).not.toHaveProperty("salaId");
  });

  it("080 H6 salaId llega al motor como salaPedidaId", async () => {
    // La ruta lo pasa a la fachada; que la fachada lo dé al motor, en agendar-semana-motor y en el guion.
    await horas({ salaId: "sa_c1" });
    expect(h.consultas[0]).toMatchObject({ salaId: "sa_c1" });
  });

  it.each(["sa_fantasma", "sa_vieja"])("una sala que no existe o está inactiva (%s) se ignora", async (salaId) => {
    expect(await horas({ salaId })).toHaveLength(1);
    expect(h.consultas[0]).not.toHaveProperty("salaId");
  });

  it("con el modo apagado no hay sala ni se mira salaId", async () => {
    h.modo = false;
    const [hora] = await horas({ salaId: "sa_c1" });
    expect(hora).not.toHaveProperty("sala");
    expect(h.llamadas).toEqual([]);
    expect(h.consultas).toEqual([]);
  });
});
