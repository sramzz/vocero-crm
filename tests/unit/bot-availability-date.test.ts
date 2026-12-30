import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarSettings } from "@/server/agenda/settings";

/**
 * `GET /api/bot/availability` con `date` (R10): lo que la ruta REGISTRA como
 * oferta y lo que contesta. El motor de huecos es el de verdad; solo se
 * sustituyen la BD, la llave y el reloj.
 *
 * El cerebro externo (Nea) lee `query.date` para saber si el CRM consultó el
 * día que pidió; si no vuelve, no afirma nada de ese día. Y solo puede
 * reservar lo que quedó registrado aquí (`POST /api/bot/bookings` compara por
 * epoch exacto contra la oferta vigente).
 */

const h = vi.hoisted(() => ({
  replaceOffers: vi.fn(async (..._args: unknown[]) => {}),
  computeCalls: [] as Array<{ fromISO?: string; toISO?: string }>,
  convRows: [{ id: "cv_1" }] as unknown[],
  /** 078: los huecos que da el motor, si la prueba los fija a mano. */
  huecos: null as { startUtc: string; endUtc: string; label: string }[] | null,
  /** 075: lo que `upsertSettings` real intentó guardar. */
  guardado: [] as Record<string, unknown>[],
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
  agendarPorProfesional: false,
  reglaProfesional: "orden",
  avisosAutomaticos: false,
};

// Lunes 21 sep 2026, 09:00 CDMX.
const NOW = new Date("2026-09-21T15:00:00.000Z");

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));

vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const chain = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    limit: async () => h.convRows,
    // 075: el guardado de ajustes (`upsertSettings` real) anota sus valores.
    insert: () => ({
      values: (valores: Record<string, unknown>) => ({
        onConflictDoUpdate: async () => {
          h.guardado.push(valores);
        },
      }),
    }),
  };
  return { schema, getDb: () => chain };
});

vi.mock("@/server/agenda/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => SETTINGS,
}));

vi.mock("@/server/agenda/availability", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/availability")>();
  const { addDaysISO, todayInTz } = await import("@/lib/time/slots");
  return {
    ...real,
    // El motor real sin nada ocupado: horario semanal − aviso mínimo.
    computeAvailability: async (
      _org: string,
      opts: { fromISO?: string; toISO?: string; now: Date; settings: CalendarSettings }
    ) => {
      h.computeCalls.push({ fromISO: opts.fromISO, toISO: opts.toISO });
      if (h.huecos) return h.huecos;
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

// La ruta se importa una vez y fuera de los casos: su primer import carga
// medio servidor y, con la máquina ocupada, se comía los 5 s del primer caso
// (y el segundo caía en cascada con la oferta a medio registrar).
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

type Slot = { startUtc: string; label: string; dayIso: string; time: string };
const ofertaRegistrada = () =>
  (h.replaceOffers.mock.calls[0]?.[2] ?? []) as { startUtc: string; label: string }[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  h.replaceOffers.mockClear();
  h.computeCalls.length = 0;
  h.convRows = [{ id: "cv_1" }];
  h.guardado.length = 0;
  h.huecos = null;
});

afterEach(() => {
  vi.useRealTimers();
});

const COMO_NEA = "conversationId=cv_1&limit=12&perDay=3&days=5";

describe("con date: la tarde de mañana, y reservable", () => {
  it("devuelve el día completo con query.date y lo registra como oferta", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(200);
    const slots = json!.slots as Slot[];
    expect(slots).toHaveLength(18);
    expect(slots.map((s) => s.time)).toEqual(
      expect.arrayContaining(["12:00", "15:00", "18:30"])
    );
    expect(json!.query).toEqual({
      date: "2026-09-22",
      status: "available",
      coveredUntil: "2026-09-22",
      horizonEnd: "2026-09-28",
      perDay: null,
      windowStart: null,
      emptyUntil: null,
    });
    expect(json!.diasConAgenda).toEqual(["2026-09-22"]);
    // Solo se calculó ese día.
    expect(h.computeCalls).toEqual([{ fromISO: "2026-09-22", toISO: "2026-09-22" }]);
    // Lo registrado es EXACTAMENTE lo devuelto: cualquiera de esas horas se
    // puede reservar después.
    expect(h.replaceOffers).toHaveBeenCalledOnce();
    expect(h.replaceOffers.mock.calls[0]!.slice(0, 2)).toEqual(["org_1", "cv_1"]);
    expect(ofertaRegistrada()).toEqual(
      slots.map((s) => ({ startUtc: s.startUtc, label: s.label }))
    );
  });

  it("un día cerrado dice por qué y NO borra la oferta vigente", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&date=2026-09-26`);
    expect(status).toBe(200);
    expect(json!.slots).toEqual([]);
    expect(json!.query).toMatchObject({ date: "2026-09-26", status: "closed" });
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-09-20", "past"],
    ["2026-09-29", "beyond_horizon"],
  ])("%s → %s, sin calcular nada ni tocar la oferta", async (date, estado) => {
    const { status, json } = await pedir(`${COMO_NEA}&date=${date}`);
    expect(status).toBe(200);
    expect(json!.query).toMatchObject({ date, status: estado, horizonEnd: "2026-09-28" });
    expect(h.computeCalls).toEqual([]);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });
});

describe("fecha inválida", () => {
  it.each(["2026-02-31", "2026-13-01", "22-09-2026", "2026-9-22", "mañana", "2026-09-22T10:00"])(
    "%s → 422 invalid_body, nunca un 500 ni el reparto callado",
    async (date) => {
      const { status, json } = await pedir(`${COMO_NEA}&date=${encodeURIComponent(date)}`);
      expect(status).toBe(422);
      expect((json!.error as { code: string }).code).toBe("invalid_body");
      expect(h.computeCalls).toEqual([]);
      expect(h.replaceOffers).not.toHaveBeenCalled();
    }
  );

  it("date vacía cuenta como ausente: el reparto de siempre", async () => {
    const { status, json } = await pedir(`${COMO_NEA}&date=`);
    expect(status).toBe(200);
    expect((json!.query as { date: unknown }).date).toBeNull();
  });

  it("sin conversationId sigue siendo 422 (la sonda de Nea depende de eso)", async () => {
    const { status } = await pedir("date=2026-09-22");
    expect(status).toBe(422);
  });

  it("una conversación que no es de esta instancia → 404, sin oferta", async () => {
    h.convRows = [];
    const { status } = await pedir(`${COMO_NEA}&date=2026-09-22`);
    expect(status).toBe(404);
    expect(h.replaceOffers).not.toHaveBeenCalled();
  });
});

describe("sin date: la misma forma de siempre, más query", () => {
  it("slots + diasConAgenda como antes, y la cobertura en query", async () => {
    const { status, json } = await pedir(COMO_NEA);
    expect(status).toBe(200);
    expect(Object.keys(json!).sort()).toEqual(["diasConAgenda", "query", "slots"]);
    const slots = json!.slots as Slot[];
    expect(slots).toHaveLength(12);
    expect(Object.keys(slots[0]!).sort()).toEqual(
      ["dayIso", "dayLabel", "endUtc", "label", "startUtc", "time"]
    );
    expect(slots.filter((s) => s.dayIso === "2026-09-22").map((s) => s.time)).toEqual([
      "10:00",
      "10:30",
      "11:00",
    ]);
    expect(json!.diasConAgenda).toEqual([
      "2026-09-21",
      "2026-09-22",
      "2026-09-23",
      "2026-09-24",
    ]);
    expect(json!.query).toEqual({
      date: null,
      status: null,
      coveredUntil: "2026-09-24",
      horizonEnd: "2026-09-28",
      perDay: 3,
      windowStart: "2026-09-21",
      emptyUntil: null,
    });
    expect(ofertaRegistrada()).toHaveLength(12);
  });

  it("sin limit/perDay/days aplica los defaults del contrato (12/3/5), no 1", async () => {
    const { json } = await pedir("conversationId=cv_1");
    expect(json!.slots as Slot[]).toHaveLength(12);
    expect(json!.query).toMatchObject({ perDay: 3, coveredUntil: "2026-09-24" });
  });
});

/**
 * 075 (T26a) — los ajustes nuevos de la agenda. Aquí se usa el `getSettings` y
 * el `upsertSettings` REALES (arriba solo se sustituye el de la ruta), con la
 * base simulada: sin fila guardada, `getSettings` responde los valores por
 * defecto; con una, la lee.
 */
describe("075 ajustes de la agenda: los tres campos nuevos y el paso mínimo", () => {
  type Real = typeof import("@/server/agenda/settings");
  let real: Real;
  beforeAll(async () => {
    real = await vi.importActual<Real>("@/server/agenda/settings");
  }, 60_000);

  const fila = (extra: Record<string, unknown> = {}) => ({
    weeklyHours: { mon: [{ start: "08:00", end: "18:00" }] },
    slotMinutes: 30,
    bufferMinutes: 10,
    minNoticeHours: 0,
    maxDaysAhead: 14,
    timezone: "America/Bogota",
    connector: "enlace-fijo",
    meetingLink: null,
    googleMeetPorDefecto: true,
    agendarPorProfesional: false,
    reglaProfesional: "orden",
    avisosAutomaticos: false,
    ...extra,
  });

  it("sin nada guardado, el modo está apagado, la regla es «orden» y los avisos no salen solos", async () => {
    h.convRows = [];
    const ajustes = await real.getSettings("org_1");
    expect(ajustes).toMatchObject({ agendarPorProfesional: false, reglaProfesional: "orden", avisosAutomaticos: false });
    expect(real.DEFAULT_CALENDAR_SETTINGS).toMatchObject({
      agendarPorProfesional: false, reglaProfesional: "orden", avisosAutomaticos: false,
    });
  });

  it("lee de la fila guardada los tres campos", async () => {
    h.convRows = [fila({ agendarPorProfesional: true, reglaProfesional: "menos_citas", avisosAutomaticos: true })];
    const ajustes = await real.getSettings("org_1");
    expect(ajustes).toMatchObject({ agendarPorProfesional: true, reglaProfesional: "menos_citas", avisosAutomaticos: true });
  });

  it("una regla guardada que ya no existe se degrada a «orden»", async () => {
    h.convRows = [fila({ reglaProfesional: "al_azar" })];
    expect((await real.getSettings("org_1")).reglaProfesional).toBe("orden");
  });

  it("guarda la regla y los avisos que le dicen, y conserva los demás ajustes", async () => {
    h.convRows = [fila()];
    const guardados = await real.upsertSettings("org_1", { reglaProfesional: "menos_citas", avisosAutomaticos: true });
    expect(guardados).toMatchObject({ reglaProfesional: "menos_citas", avisosAutomaticos: true, agendarPorProfesional: false });
    expect(h.guardado[0]).toMatchObject({
      reglaProfesional: "menos_citas", avisosAutomaticos: true, agendarPorProfesional: false, slotMinutes: 30, bufferMinutes: 10,
    });
  });

  it("lo que no se menciona no cambia: el modo y la regla vigentes se vuelven a guardar tal cual", async () => {
    h.convRows = [fila({ reglaProfesional: "menos_citas", avisosAutomaticos: true })];
    await real.upsertSettings("org_1", { maxDaysAhead: 20 });
    expect(h.guardado[0]).toMatchObject({ reglaProfesional: "menos_citas", avisosAutomaticos: true, maxDaysAhead: 20 });
  });

  it("una regla desconocida se rechaza y no se guarda nada", async () => {
    h.convRows = [fila()];
    await expect(
      real.upsertSettings("org_1", { reglaProfesional: "al_azar" as unknown as "orden" })
    ).rejects.toBeInstanceOf(real.CalendarSettingsError);
    expect(h.guardado).toEqual([]);
  });

  it("slotMinutes: 5 se guarda como 5 (el mínimo bajó de 10 a 5)", async () => {
    h.convRows = [fila()];
    expect(real.LIMITS.slotMinutes.min).toBe(5);
    const guardados = await real.upsertSettings("org_1", { slotMinutes: 5 });
    expect(guardados.slotMinutes).toBe(5);
    expect(h.guardado[0]).toMatchObject({ slotMinutes: 5 });
  });

  it("slotMinutes: 4 se recorta a 5 (clampInt: no se rechaza)", async () => {
    h.convRows = [fila()];
    const guardados = await real.upsertSettings("org_1", { slotMinutes: 4 });
    expect(guardados.slotMinutes).toBe(5);
    expect(h.guardado[0]).toMatchObject({ slotMinutes: 5 });
  });

  it("075 M4 un paso con decimales se guarda entero", async () => {
    h.convRows = [fila()];
    // Se redondea a entero y después se recorta al rango [5, 240].
    for (const [pedido, esperado] of [[7.5, 8], [7.4, 7], [4.5, 5], [4.4, 5], [240.4, 240], [239.6, 240], [30.0000001, 30]] as const) {
      h.guardado.length = 0;
      const guardados = await real.upsertSettings("org_1", { slotMinutes: pedido });
      expect(guardados.slotMinutes, String(pedido)).toBe(esperado);
      expect(Number.isInteger(guardados.slotMinutes)).toBe(true);
      expect(h.guardado[0]).toMatchObject({ slotMinutes: esperado });
    }
  });

  it("slotMinutes: 240 se guarda y 241 se recorta a 240 (el máximo no cambia)", async () => {
    h.convRows = [fila()];
    expect((await real.upsertSettings("org_1", { slotMinutes: 240 })).slotMinutes).toBe(240);
    expect((await real.upsertSettings("org_1", { slotMinutes: 241 })).slotMinutes).toBe(240);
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

  it("078 RG8 la ruta devuelve query entero en las dos agendas (la clásica)", async () => {
    // Solo hay horas a 70 días: el 30 de noviembre.
    h.huecos = [16, 17].map((hora) => ({
      startUtc: `2026-11-30T${hora}:00:00.000Z`,
      endUtc: `2026-11-30T${hora}:30:00.000Z`,
      label: `lun 30 nov, ${hora - 6}:00`,
    }));
    const { json } = await pedir(COMO_NEA);
    expect(json!.query).toEqual({
      date: null,
      status: null,
      coveredUntil: "2026-12-04",
      horizonEnd: "2027-01-19",
      perDay: 3,
      windowStart: "2026-11-30",
      emptyUntil: "2026-11-29",
    });
    expect((json!.slots as Slot[]).map((s) => s.dayIso)).toEqual(["2026-11-30", "2026-11-30"]);
    // Esas horas quedan registradas: se pueden reservar.
    expect(ofertaRegistrada()).toHaveLength(2);
  });
});
