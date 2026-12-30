import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServicioDto } from "@/lib/agenda-profesionales";
import type { CalendarSettings } from "@/server/agenda/settings";

/**
 * 075 T37 — `GET /api/bot/availability` con el modo por profesional: el
 * servicio y el profesional que pide el cerebro, `motivoVacio` y lo que se
 * guarda como oferta (contrato § 1.2). Banderas y modo, simulados (regla 5).
 * El motor de huecos de hoy es el de verdad; los de por profesional, simulados:
 * tienen sus propias pruebas.
 */

const h = vi.hoisted(() => ({
  modo: true,
  replaceOffers: vi.fn(async (..._args: unknown[]) => {}),
  convRows: [{ id: "cv_1", contactId: "ct_1" }] as unknown[],
  servicios: [] as unknown[],
  /** Lo que devuelve `huecosProfesional`. */
  respuesta: { huecos: [] as unknown[], preferido: null as unknown, motivoVacio: null as string | null },
  consultas: [] as Record<string, unknown>[],
  /** Las sedes que lee la ruta para dar dirección y Maps. */
  sedes: [] as unknown[],
  falloSedes: false,
}));

const SETTINGS: CalendarSettings = {
  weeklyHours: {
    mon: [{ start: "10:00", end: "19:00" }],
    tue: [{ start: "10:00", end: "19:00" }],
    wed: [{ start: "10:00", end: "19:00" }],
    thu: [{ start: "10:00", end: "19:00" }],
    fri: [{ start: "10:00", end: "19:00" }],
  },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "enlace-fijo",
  meetingLink: null,
  googleMeetPorDefecto: true,
  agendarPorProfesional: true,
  reglaProfesional: "orden",
  avisosAutomaticos: false,
};

// Lunes 21 sep 2026, 09:00 CDMX.
const NOW = new Date("2026-09-21T15:00:00.000Z");

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  // `limit` cierra la consulta de la conversación; sin `limit`, la de las sedes.
  const chain: Record<string, unknown> = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    limit: async () => h.convRows,
    then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      (h.falloSedes ? Promise.reject(new Error("conexión perdida")) : Promise.resolve(h.sedes)).then(resolve, reject),
  };
  return { schema, getDb: () => chain };
});
vi.mock("@/server/agenda/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => SETTINGS,
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({
  modoProfesional: async () => h.modo,
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async () => h.servicios,
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async (_org: string, consulta: Record<string, unknown>) => {
    h.consultas.push(consulta);
    return h.respuesta;
  },
}));
vi.mock("@/server/agenda/availability", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/availability")>();
  const { addDaysISO, todayInTz } = await import("@/lib/time/slots");
  return {
    ...real,
    // El motor de hoy sin nada ocupado: horario semanal − aviso mínimo.
    computeAvailability: async (
      _org: string,
      opts: { fromISO?: string; toISO?: string; now: Date; settings: CalendarSettings }
    ) => {
      const from = opts.fromISO ?? todayInTz(opts.now, SETTINGS.timezone);
      const to = opts.toISO ?? addDaysISO(from, SETTINGS.maxDaysAhead);
      return real.filterFreeSlots(real.buildCandidateSlots(SETTINGS, from, to), [], {
        now: opts.now,
        minNoticeHours: SETTINGS.minNoticeHours,
        timezone: SETTINGS.timezone,
      });
    },
  };
});
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  replaceOffers: h.replaceOffers,
}));

let GET: typeof import("@/app/api/bot/availability/route").GET;

beforeAll(async () => {
  ({ GET } = await import("@/app/api/bot/availability/route"));
}, 60_000);

async function pedir(qs: string) {
  const res = await GET(new Request(`http://crm.test/api/bot/availability?${qs}`));
  let json: Record<string, unknown> | null = null;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {}
  return { status: res.status, json };
}

const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  h.modo = true;
  h.replaceOffers.mockClear();
  h.convRows = [{ id: "cv_1", contactId: "ct_1" }];
  h.servicios = [
    servicio("sv_val", { nombre: "Valoración", predeterminado: true }),
    servicio("sv_endo", { nombre: "Endodoncia", duracionMinutos: 90, agendablePorAgente: false }),
  ];
  h.respuesta = { huecos: [], preferido: null, motivoVacio: null };
  h.consultas = [];
  h.sedes = [];
  h.falloSedes = false;
});

afterEach(() => {
  vi.useRealTimers();
});

const COMO_NEA = "conversationId=cv_1&limit=12&perDay=3&days=5";
const VALORACION = { id: "sv_val", name: "Valoración", durationMinutes: 30 };

type Query = Record<string, unknown>;
const queryDe = (json: Record<string, unknown> | null) => json!.query as Query;

describe("modo por profesional: el servicio que se pide", () => {
  it("075 A2 un servicio de recepción responde servicio_solo_personal", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&servicioId=sv_endo`);
    expect(status).toBe(200);
    expect(json!.slots).toEqual([]);
    expect(json!.diasConAgenda).toEqual([]);
    expect(queryDe(json)).toMatchObject({
      motivoVacio: "servicio_solo_personal",
      servicio: { id: "sv_endo", name: "Endodoncia", durationMinutes: 90 },
      agendaPreferida: null,
    });
    // Ni se calcula nada ni se toca la oferta vigente.
    expect(h.consultas).toEqual([]);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it("075 N2 un servicioId desconocido responde servicio_invalido", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&servicioId=srv_no_existe`);
    expect(status).toBe(200);
    expect(json!.slots).toEqual([]);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "servicio_invalido", servicio: null, agendaPreferida: null });
    expect(h.consultas).toEqual([]);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it("la forma del vacío: el query de armarHuecos con todos [] más las tres llaves, y nada más", async () => {
    const { json } = await pedir(`${COMO_NEA}&servicioId=srv_no_existe`);
    expect(Object.keys(json!).sort()).toEqual(["diasConAgenda", "query", "slots"]);
    expect(json!.query).toEqual({
      date: null,
      status: null,
      coveredUntil: "2026-09-25",
      horizonEnd: "2026-09-28",
      perDay: 3,
      windowStart: "2026-09-21",
      emptyUntil: null,
      servicio: null,
      agendaPreferida: null,
      motivoVacio: "servicio_invalido",
    });
  });

  it("sin servicioId se usa el que se agenda por defecto", async () => {
    await pedir(COMO_NEA);
    expect(h.consultas).toHaveLength(1);
    expect(h.consultas[0]).toMatchObject({ servicioId: "sv_val" });
  });

  it("un servicioId vacío cuenta como ausente (el de por defecto)", async () => {
    await pedir(`${COMO_NEA}&servicioId=%20%20`);
    expect(h.consultas[0]).toMatchObject({ servicioId: "sv_val" });
  });

  it("sin servicioId y sin servicio por defecto activo: servicio_invalido, nunca un 500", async () => {
    h.servicios = [servicio("sv_x")];
    const { status, json } = await pedir(COMO_NEA);
    expect(status).toBe(200);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "servicio_invalido", servicio: null });
    expect(h.consultas).toEqual([]);
  });

  it("un servicio inactivo (la lista solo trae activos) responde servicio_invalido", async () => {
    // `listarServicios` sin inactivos no lo trae: es como si no existiera.
    const { json } = await pedir(`${COMO_NEA}&servicioId=sv_inactivo`);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "servicio_invalido" });
  });

  it.each([
    ["larguísimo", "x".repeat(5000)],
    ["con un byte nulo", "sv_val%00"],
    ["con un salto de línea adentro", "sv%0A_val"],
    ["con comillas y SQL", "%27%3B%20drop%20table%20booking%3B--"],
  ])("un servicioId %s responde servicio_invalido: se compara en memoria, nunca va a una consulta", async (_nombre, valor) => {
    const { status, json } = await pedir(`${COMO_NEA}&servicioId=${valor}`);
    expect(status).toBe(200);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "servicio_invalido" });
    expect(h.consultas).toEqual([]);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });
});

describe("modo por profesional: el profesional que se pide", () => {
  it("075 A2 un agendaId que no hace el servicio responde profesional_no_apto y no toca la oferta", async () => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: "profesional_no_apto" };
    const { status, json } = await pedir(`${COMO_NEA}&agendaId=pr_ruiz`);
    expect(status).toBe(200);
    expect(json!.slots).toEqual([]);
    expect(queryDe(json)).toMatchObject({
      motivoVacio: "profesional_no_apto",
      servicio: VALORACION,
      agendaPreferida: null,
    });
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it("el agendaId llega al motor como el profesional pedido", async () => {
    await pedir(`${COMO_NEA}&agendaId=pr_ruiz`);
    expect(h.consultas[0]).toMatchObject({ profesionalId: "pr_ruiz", servicioId: "sv_val" });
  });

  it("sin agendaId no se pide a nadie", async () => {
    await pedir(COMO_NEA);
    expect(h.consultas[0]!.profesionalId ?? null).toBeNull();
  });

  it.each([
    ["vacío", ""],
    ["solo espacios", "%20"],
  ])("un agendaId %s cuenta como ausente", async (_n, valor) => {
    await pedir(`${COMO_NEA}&agendaId=${valor}`);
    expect(h.consultas[0]!.profesionalId ?? null).toBeNull();
  });

  it.each([
    ["larguísimo", "y".repeat(5000)],
    ["con un byte nulo", "pr_ruiz%00"],
  ])("un agendaId %s llega al motor tal cual (que lo compara en memoria) y responde 200", async (_n, valor) => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: "profesional_no_apto" };
    const { status, json } = await pedir(`${COMO_NEA}&agendaId=${valor}`);
    expect(status).toBe(200);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "profesional_no_apto", servicio: VALORACION });
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it.each([["1"], ["true"], ["TRUE"]])("cualquierProfesional=%s llega a huecosProfesional como true", async (valor) => {
    await pedir(`${COMO_NEA}&cualquierProfesional=${valor}`);
    expect(h.consultas[0]).toMatchObject({ cualquierProfesional: true });
  });

  it.each([[""], ["0"], ["false"], ["si"], ["yes"]])("cualquierProfesional=%s es false", async (valor) => {
    await pedir(`${COMO_NEA}&cualquierProfesional=${valor}`);
    expect(h.consultas[0]).toMatchObject({ cualquierProfesional: false });
  });

  it("sin cualquierProfesional es false", async () => {
    await pedir(COMO_NEA);
    expect(h.consultas[0]).toMatchObject({ cualquierProfesional: false });
  });
});

describe("modo por profesional: lo que se le pide al motor", () => {
  it("el contacto y la conversación salen de la conversación, y el reloj y los ajustes son los de la ruta", async () => {
    await pedir(COMO_NEA);
    expect(h.consultas[0]).toMatchObject({
      servicioId: "sv_val", contactId: "ct_1", conversationId: "cv_1", now: NOW, settings: SETTINGS,
    });
    expect(h.consultas[0]).not.toHaveProperty("fromISO");
    expect(h.consultas[0]).not.toHaveProperty("toISO");
  });

  it("con date, el motor recibe solo ese día", async () => {
    await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(h.consultas[0]).toMatchObject({ fromISO: "2026-09-22", toISO: "2026-09-22" });
  });

  it.each([
    ["2026-09-20", "past"],
    ["2026-09-29", "beyond_horizon"],
  ])("%s → %s: ni se calcula ni se toca la oferta", async (date, estado) => {
    const { status, json } = await pedir(`${COMO_NEA}&date=${date}`);
    expect(status).toBe(200);
    expect(queryDe(json)).toMatchObject({ date, status: estado });
    expect(h.consultas).toEqual([]);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it("una fecha imposible sigue siendo 422, nunca un 500", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-02-31`);
    expect(status).toBe(422);
    expect((json!.error as { code: string }).code).toBe("invalid_body");
    expect(h.consultas).toEqual([]);
  });

  it("sin conversationId sigue siendo 422 y una conversación ajena, 404", async () => {
    expect((await pedir("servicioId=sv_val")).status).toBe(422);
    h.convRows = [];
    expect((await pedir(COMO_NEA)).status).toBe(404);
    expect(h.consultas).toEqual([]);
  });
});

describe("el modo apagado es la agenda de hoy, llave por llave", () => {
  it("R3 ni mira servicioId, agendaId ni cualquierProfesional, y no llama al motor nuevo", async () => {
    h.modo = false;
    const { status, json } = await pedir(
      `${COMO_NEA}&servicioId=sv_endo&agendaId=pr_ruiz&cualquierProfesional=1`
    );
    expect(status).toBe(200);
    expect(h.consultas).toEqual([]);
    expect(Object.keys(json!).sort()).toEqual(["diasConAgenda", "query", "slots"]);
    expect(json!.query).toEqual({
      date: null,
      status: null,
      coveredUntil: "2026-09-24",
      horizonEnd: "2026-09-28",
      perDay: 3,
      windowStart: "2026-09-21",
      emptyUntil: null,
    });
    const slots = json!.slots as Record<string, unknown>[];
    expect(slots).toHaveLength(12);
    expect(Object.keys(slots[0]!).sort()).toEqual(
      ["dayIso", "dayLabel", "endUtc", "label", "startUtc", "time"]
    );
  });

  it("R3 la oferta que se guarda lleva solo startUtc y label", async () => {
    h.modo = false;
    await pedir(COMO_NEA);
    expect(h.replaceOffers).toHaveBeenCalledOnce();
    const oferta = h.replaceOffers.mock.calls[0]![2] as Record<string, unknown>[];
    expect(oferta).toHaveLength(12);
    for (const o of oferta) expect(Object.keys(o).sort()).toEqual(["label", "startUtc"]);
  });
});

/* -------- T37b: cada hora trae agenda y lugar, y la oferta los recuerda -------- */

const hueco = (startUtc: string, extra: Record<string, unknown> = {}) => ({
  startUtc,
  endUtc: new Date(Date.parse(startUtc) + 30 * 60_000).toISOString(),
  label: `etiqueta ${startUtc.slice(11, 16)}`,
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" },
  sede: { id: "sede_pob", nombre: "Poblado" },
  salaId: "sala_1",
  motivo: "orden",
  ...extra,
});
// 10:00 y 10:30 del martes 22 sep en CDMX; el de las 11:00 es de otro doctor y otra sede.
const DIEZ = "2026-09-22T16:00:00.000Z";
const DIEZ_Y_MEDIA = "2026-09-22T16:30:00.000Z";
const ONCE = "2026-09-22T17:00:00.000Z";

const POBLADO = { id: "sede_pob", nombre: "Poblado", direccion: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" };
const LAURELES = { id: "sede_lau", nombre: "Laureles", direccion: null, mapsUrl: null };

type SlotJson = Record<string, unknown>;

describe("modo por profesional: cada hora trae su agenda y su lugar", () => {
  beforeEach(() => {
    h.respuesta = {
      huecos: [
        hueco(DIEZ),
        hueco(DIEZ_Y_MEDIA, { motivo: "habitual" }),
        hueco(ONCE, { profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, sede: { id: "sede_lau", nombre: "Laureles" } }),
      ],
      preferido: null,
      motivoVacio: null,
    };
    h.sedes = [POBLADO, LAURELES];
  });

  it("075 N1 cada hora trae agenda {id, name} y lugar {name, address, mapsUrl}", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(200);
    const slots = json!.slots as SlotJson[];
    expect(slots).toHaveLength(3);
    expect(slots[0]).toMatchObject({
      startUtc: DIEZ,
      endUtc: "2026-09-22T16:30:00.000Z",
      dayIso: "2026-09-22",
      time: "10:00",
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
    });
    expect(slots[2]).toMatchObject({
      agenda: { id: "pr_gomez", name: "Dr. Gómez" },
      lugar: { name: "Laureles", address: null, mapsUrl: null },
    });
  });

  it("la hora tiene exactamente las llaves del contrato: las seis de siempre más agenda y lugar", async () => {
    const { json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    const slot = (json!.slots as SlotJson[])[0]!;
    expect(Object.keys(slot).sort()).toEqual(
      ["agenda", "dayIso", "dayLabel", "endUtc", "label", "lugar", "startUtc", "time"]
    );
    expect(Object.keys(slot.agenda as object).sort()).toEqual(["id", "name"]);
    expect(Object.keys(slot.lugar as object).sort()).toEqual(["address", "mapsUrl", "name"]);
  });

  it("la oferta guarda por cada hora el profesional, el servicio y la sede", async () => {
    await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(h.replaceOffers).toHaveBeenCalledOnce();
    expect(h.replaceOffers.mock.calls[0]!.slice(0, 2)).toEqual(["org_1", "cv_1"]);
    expect(h.replaceOffers.mock.calls[0]![2]).toEqual([
      { startUtc: DIEZ, label: "etiqueta 16:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sede_pob" },
      { startUtc: DIEZ_Y_MEDIA, label: "etiqueta 16:30", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sede_pob" },
      { startUtc: ONCE, label: "etiqueta 17:00", profesionalId: "pr_gomez", servicioId: "sv_val", sedeId: "sede_lau" },
    ]);
  });

  it("lo registrado es lo devuelto: cada hora de la respuesta está en la oferta con el mismo profesional", async () => {
    const { json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    const devueltas = (json!.slots as { startUtc: string; agenda: { id: string } }[]).map((s) => [s.startUtc, s.agenda.id]);
    const oferta = (h.replaceOffers.mock.calls[0]![2] as { startUtc: string; profesionalId: string }[]).map(
      (o) => [o.startUtc, o.profesionalId]
    );
    expect(oferta).toEqual(devueltas);
  });

  it("el servicio de la oferta es el que se pidió, no el de por defecto", async () => {
    h.servicios = [servicio("sv_val", { predeterminado: true }), servicio("sv_limp", { nombre: "Limpieza" })];
    await pedir(`${COMO_NEA}&servicioId=sv_limp&date=2026-09-22`);
    const oferta = h.replaceOffers.mock.calls[0]![2] as { servicioId: string }[];
    expect(oferta.every((o) => o.servicioId === "sv_limp")).toBe(true);
  });

  it("query gana servicio, agendaPreferida y motivoVacio: null", async () => {
    h.respuesta.preferido = { id: "pr_ruiz", nombre: "Dra. Ruiz", motivo: "habitual" };
    const { json } = await pedir(COMO_NEA);
    expect(queryDe(json)).toMatchObject({
      servicio: VALORACION,
      agendaPreferida: { id: "pr_ruiz", name: "Dra. Ruiz", motivo: "habitual" },
      motivoVacio: null,
    });
    expect(Object.keys(queryDe(json)).sort()).toEqual(
      ["agendaPreferida", "coveredUntil", "date", "emptyUntil", "horizonEnd", "motivoVacio", "perDay", "servicio", "status", "windowStart"]
    );
  });

  it("sin preferido, agendaPreferida es null (la llave está)", async () => {
    const { json } = await pedir(COMO_NEA);
    expect(queryDe(json)).toHaveProperty("agendaPreferida", null);
  });

  it("el reparto sin date: hasta perDay horas por día y diasConAgenda", async () => {
    const { json } = await pedir("conversationId=cv_1&perDay=2&limit=12&days=5");
    expect((json!.slots as SlotJson[]).map((s) => s.startUtc)).toEqual([DIEZ, DIEZ_Y_MEDIA]);
    expect(json!.diasConAgenda).toEqual(["2026-09-22"]);
    expect((h.replaceOffers.mock.calls[0]![2] as unknown[]).length).toBe(2);
  });

  it("las sedes se leen en UNA consulta: sin horas, ninguna", async () => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: null };
    h.falloSedes = true; // si la ruta las pidiera sin horas, reventaría
    const { status, json } = await pedir(COMO_NEA);
    expect(status).toBe(200);
    expect(json!.slots).toEqual([]);
  });

  it("si no se pueden leer las sedes, la hora sigue con el nombre y sin dirección: un hipo no tumba la oferta", async () => {
    h.falloSedes = true;
    const consola = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(200);
    expect((json!.slots as SlotJson[])[0]).toMatchObject({
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      lugar: { name: "Poblado", address: null, mapsUrl: null },
    });
    expect(h.replaceOffers).toHaveBeenCalledOnce();
    consola.mockRestore();
  });

  it("una sede que ya no existe en la base sale con el nombre del motor", async () => {
    h.sedes = [];
    const { json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect((json!.slots as SlotJson[])[0]).toMatchObject({ lugar: { name: "Poblado", address: null, mapsUrl: null } });
  });

  it("con date y sin horas, el día no borra la oferta vigente (como hoy)", async () => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: null };
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(200);
    expect(queryDe(json)).toMatchObject({ date: "2026-09-22", status: "full", motivoVacio: null });
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it("sin date y sin horas, el reparto SÍ reemplaza la oferta por la lista vacía (como hoy)", async () => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: null };
    await pedir(COMO_NEA);
    expect(h.replaceOffers).toHaveBeenCalledOnce();
    expect(h.replaceOffers.mock.calls[0]![2]).toEqual([]);
  });

  it("un servicio o un profesional que no se ofrece no deja nada a medias: vacío, sin oferta", async () => {
    h.respuesta = { huecos: [], preferido: null, motivoVacio: "servicio_invalido" };
    const { json } = await pedir(COMO_NEA);
    expect(queryDe(json)).toMatchObject({ motivoVacio: "servicio_invalido", servicio: VALORACION });
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });
});

describe("el modo apagado no sabe de agendas ni de lugares", () => {
  it("R3 con el modo apagado no hay agenda ni lugar, ni se leen las sedes", async () => {
    h.modo = false;
    h.falloSedes = true;
    h.sedes = [POBLADO];
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(200);
    for (const slot of json!.slots as SlotJson[]) {
      expect(slot).not.toHaveProperty("agenda");
      expect(slot).not.toHaveProperty("lugar");
    }
    expect(queryDe(json)).not.toHaveProperty("servicio");
    expect(queryDe(json)).not.toHaveProperty("agendaPreferida");
    expect(queryDe(json)).not.toHaveProperty("motivoVacio");
    for (const o of h.replaceOffers.mock.calls[0]![2] as Record<string, unknown>[]) {
      expect(Object.keys(o).sort()).toEqual(["label", "startUtc"]);
    }
  });
});

describe("078 · el reparto salta al primer día con agenda", () => {
  const abierta = SETTINGS.maxDaysAhead;
  beforeEach(() => {
    SETTINGS.maxDaysAhead = 120;
  });
  afterEach(() => {
    SETTINGS.maxDaysAhead = abierta;
  });

  it("078 RG8 la ruta devuelve query entero en las dos agendas (por profesional)", async () => {
    h.respuesta = {
      huecos: [hueco("2026-11-30T16:00:00.000Z"), hueco("2026-11-30T17:00:00.000Z")],
      preferido: null,
      motivoVacio: null,
    };
    const { json } = await pedir(COMO_NEA);
    expect(json!.query).toEqual({
      date: null,
      status: null,
      coveredUntil: "2026-12-04",
      horizonEnd: "2027-01-19",
      perDay: 3,
      windowStart: "2026-11-30",
      emptyUntil: "2026-11-29",
      servicio: VALORACION,
      agendaPreferida: null,
      motivoVacio: null,
    });
    expect(json!.diasConAgenda).toEqual(["2026-11-30"]);
    expect(h.replaceOffers.mock.calls[0]![2]).toHaveLength(2);
  });
});

describe("el OpenAPI describe lo que devuelve la ruta", () => {
  type Doc = {
    paths: Record<string, { get: { parameters: { name: string }[] } }>;
    components: { schemas: Record<string, { properties: Record<string, unknown> }> };
  };
  const doc = JSON.parse(readFileSync("docs/openapi.json", "utf8")) as Doc;

  it("la ruta documenta los parámetros nuevos", () => {
    const nombres = doc.paths["/api/bot/availability"]!.get.parameters.map((p) => p.name);
    expect(nombres).toEqual(expect.arrayContaining(["servicioId", "agendaId", "cualquierProfesional", "date"]));
  });

  it("Hueco y ConsultaDeHuecos tienen exactamente las llaves del modo por profesional", async () => {
    h.respuesta = { huecos: [hueco(DIEZ)], preferido: { id: "pr_ruiz", nombre: "Dra. Ruiz", motivo: "pedido" }, motivoVacio: null };
    h.sedes = [POBLADO];
    const { json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(Object.keys((json!.slots as object[])[0]!).sort()).toEqual(Object.keys(doc.components.schemas.Hueco!.properties).sort());
    expect(Object.keys(queryDe(json)).sort()).toEqual(Object.keys(doc.components.schemas.ConsultaDeHuecos!.properties).sort());
  });
});
