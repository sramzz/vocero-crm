import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import type { HuecoProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T30 — Reservar con recursos. T30a: `resolverRecursos` (la base, la
 * fachada del motor y las banderas se simulan: reglas 4 y 5). T30b añade abajo
 * lo que `createSessionBooking` hace con ese resultado.
 */

const h = vi.hoisted(() => ({
  /** Lo que devolverá `buscarHueco`; `null` ⇒ ya no hay hora. */
  hueco: null as unknown,
  /** Si hay algo aquí, cada llamada a `buscarHueco` consume uno antes de caer en `hueco`. */
  secuenciaHuecos: [] as unknown[],
  llamadasHueco: [] as { whenISO: string; consulta: Record<string, unknown> }[],
  /** Lo que devolverá `huecosProfesional` (las alternativas tras un `slot_taken`). */
  alternativas: [] as unknown[],
  llamadasAlternativas: [] as Record<string, unknown>[],
  /** La bandera de despliegue `PROFESIONALES` y los ajustes de la organización. */
  bandera: true,
  ajustes: null as unknown,
  /** El hueco del motor de hoy (`findSlot`); `null` ⇒ ya no está libre. */
  huecoDeHoy: null as unknown,
  llamadasHoy: { findSlot: 0, computeAvailability: 0 },
  creaciones: 0,
  /** El título (`topic`) con que se creó cada evento en el conector. */
  temas: [] as string[],
  /** Los valores que cada `where` de la base simulada comparó (para saber QUÉ id se consultó). */
  consultados: [] as unknown[],
  /** Cuántas veces se tomó el turno de la agenda (M5). */
  turnos: 0,
  /** Cuántas citas había ya escritas cada vez que se resolvió un hueco (M5). */
  citasEscritasAlResolver: [] as number[],
}));

/** Los valores literales de una condición SQL de Drizzle (`eq(col, "x")` → `"x"`). */
function parametros(nodo: unknown): unknown[] {
  if (typeof nodo !== "object" || nodo === null) return [];
  const o = nodo as { queryChunks?: unknown[]; value?: unknown; encoder?: unknown };
  if (Array.isArray(o.queryChunks)) return o.queryChunks.flatMap(parametros);
  if ("encoder" in o && "value" in o) return [o.value];
  return [];
}

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  buscarHueco: async (_org: string, whenISO: string, consulta: Record<string, unknown>) => {
    h.llamadasHueco.push({ whenISO, consulta });
    h.citasEscritasAlResolver.push(falsa.de(schema.booking, "insert").length);
    return h.secuenciaHuecos.length > 0 ? h.secuenciaHuecos.shift() : h.hueco;
  },
  huecosProfesional: async (_org: string, consulta: Record<string, unknown>) => {
    h.llamadasAlternativas.push(consulta);
    return { huecos: h.alternativas, preferido: null, motivoVacio: null };
  },
}));
// Sin `importOriginal`: `settings.ts` importa `modo.ts` y éste a `settings.ts`
// (un ciclo que en producción no estorba). Con el original a medio cargar,
// `modo.ts` se quedaría con el `getSettings` verdadero y no con éste.
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => h.ajustes }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async () => {
    h.llamadasHoy.findSlot++;
    return h.huecoDeHoy;
  },
  computeAvailability: async () => {
    h.llamadasHoy.computeAvailability++;
    return [{ startUtc: "2026-12-22T15:00:00.000Z", endUtc: "2026-12-22T15:30:00.000Z", label: "mar 22 dic, 10:00" }];
  },
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({
    createMeeting: async (datos: { topic: string }) => {
      h.creaciones++;
      h.temas.push(datos.topic);
      return { externalId: null, joinUrl: null };
    },
  }),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/agenda/profesionales/turno", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/profesionales/turno")>();
  return {
    ...original,
    tomarTurnoDeAgenda: async (...a: Parameters<typeof original.tomarTurnoDeAgenda>) => {
      h.turnos++;
      return original.tomarTurnoDeAgenda(...a);
    },
  };
});
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => "sd_poblado",
  sedesActivas: async () => [],
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const base = dbFalsa() as { select: () => Record<string, (...a: unknown[]) => unknown> } & Record<string, unknown>;
      return {
        ...base,
        select: () => {
          const consulta = base.select();
          const donde = consulta.where!;
          consulta.where = (condicion: unknown) => {
            h.consultados.push(...parametros(condicion));
            return donde(condicion);
          };
          return consulta;
        },
      };
    },
  };
});

import { resolverRecursos } from "@/server/agenda/profesionales/reserva";
import { BookingError, createSessionBooking, MENSAJE_SERVICIO_DISTINTO } from "@/server/agenda/service";
import { turnosEnCola } from "@/server/agenda/profesionales/turno";

const SLOT = "2026-12-21T15:00:00.000Z";
const ajustes = {
  weeklyHours: { mon: [{ start: "08:00", end: "18:00" }], tue: [{ start: "08:00", end: "18:00" }] },
  slotMinutes: 30,
  bufferMinutes: 10,
  minNoticeHours: 0,
  maxDaysAhead: 14,
  timezone: "America/Bogota",
  connector: "enlace-fijo",
  meetingLink: null,
  agendarPorProfesional: true,
  reglaProfesional: "orden",
} as unknown as CalendarSettings;

const servicioValoracion = {
  id: "sv_val", nombre: "Valoración", descripcion: null, duracionMinutos: 30,
  especialidadId: null, especialidadNombre: null, equipamientoRequerido: null,
  agendablePorAgente: true, predeterminado: true, activo: true, orden: 1,
};
const servicioEndo = {
  ...servicioValoracion, id: "sv_endo", nombre: "Endodoncia", duracionMinutos: 90,
  especialidadId: "es_endo", predeterminado: false, agendablePorAgente: false,
};

function huecoDe(extra: Partial<HuecoProfesional> = {}): HuecoProfesional {
  return {
    startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
    profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" },
    sede: { id: "sd_poblado", nombre: "Poblado" },
    salaId: "sl_c1", sala: { id: "sl_c1", nombre: "Consultorio 1" }, motivo: "orden",
    ...extra,
  };
}

function pedir(extra: Partial<Parameters<typeof resolverRecursos>[0]> = {}) {
  return resolverRecursos({
    organizationId: "org_1", startUtc: SLOT,
    servicioId: "sv_val", profesionalId: null, sedeId: "sd_poblado",
    contactId: "ct_1", conversationId: "cv_1", porAgente: false,
    settings: ajustes,
    ...extra,
  });
}

async function falla(promesa: Promise<unknown>) {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(BookingError);
  return error as BookingError;
}

beforeEach(() => {
  falsa.reset();
  h.hueco = huecoDe();
  h.secuenciaHuecos = [];
  h.llamadasHueco = [];
  h.alternativas = [];
  h.llamadasAlternativas = [];
  h.bandera = true;
  h.ajustes = ajustes;
  h.huecoDeHoy = { startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00" };
  h.llamadasHoy = { findSlot: 0, computeAvailability: 0 };
  h.creaciones = 0;
  h.temas = [];
  h.consultados = [];
  h.turnos = 0;
  h.citasEscritasAlResolver = [];
  falsa.con(schema.servicio, [servicioValoracion]);
  falsa.con(schema.sala, [{ limpiezaMinutos: null }]);
});

describe("resolverRecursos — el profesional pedido", () => {
  it("075 M1 pedir un profesional que no hace el servicio es invalid", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_general" }]);

    const error = await falla(pedir({ servicioId: "sv_endo", profesionalId: "pr_ruiz" }));
    expect(error.code).toBe("invalid");
    expect(error.message).toBe("Ese profesional no hace ese servicio.");
    // Se decide antes de buscar hueco.
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un profesional que no existe es invalid, igual que uno que no hace el servicio", async () => {
    falsa.con(schema.profesional, []);
    const error = await falla(pedir({ profesionalId: "pr_fantasma" }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un profesional inactivo es invalid aunque tenga la especialidad", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: false }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_endo" }]);
    const error = await falla(pedir({ profesionalId: "pr_ruiz" }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("si el profesional sí hace el servicio, el hueco se busca para él", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    const recursos = await pedir({ profesionalId: "pr_ruiz" });
    expect(recursos.profesionalId).toBe("pr_ruiz");
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("un profesional con la especialidad del servicio sí es apto", async () => {
    falsa.con(schema.servicio, [{ ...servicioEndo, agendablePorAgente: true }]);
    falsa.con(schema.profesional, [{ id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_endo" }]);
    h.hueco = huecoDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez" } });
    const recursos = await pedir({ servicioId: "sv_endo", profesionalId: "pr_gomez" });
    expect(recursos.profesionalId).toBe("pr_gomez");
  });
});

describe("resolverRecursos — el servicio", () => {
  it("sin servicioId usa el predeterminado", async () => {
    const recursos = await pedir({ servicioId: undefined });
    expect(recursos.servicioId).toBe("sv_val");
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ servicioId: "sv_val" });
  });

  it("sin servicioId y sin predeterminado es invalid", async () => {
    falsa.con(schema.servicio, []);
    const error = await falla(pedir({ servicioId: null }));
    expect(error).toMatchObject({ code: "invalid", message: "Falta definir el servicio por defecto." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un servicio que no existe es invalid", async () => {
    falsa.con(schema.servicio, []);
    const error = await falla(pedir({ servicioId: "sv_fantasma" }));
    expect(error.code).toBe("invalid");
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un servicio inactivo es invalid", async () => {
    falsa.con(schema.servicio, [{ ...servicioValoracion, activo: false }]);
    const error = await falla(pedir());
    expect(error.code).toBe("invalid");
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("por agente, un servicio que solo agenda el personal es invalid", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    const error = await falla(pedir({ servicioId: "sv_endo", porAgente: true }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese servicio lo agenda el personal." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("el personal sí puede agendar ese mismo servicio", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    const recursos = await pedir({ servicioId: "sv_endo", porAgente: false });
    expect(recursos.servicioId).toBe("sv_endo");
  });
});

describe("resolverRecursos — el hueco", () => {
  it("sin hueco a esa hora es slot_taken", async () => {
    h.hueco = null;
    const error = await falla(pedir());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse." });
  });

  it("le pasa a buscarHueco todo lo que decide la hora", async () => {
    const ahora = new Date("2026-12-20T12:00:00.000Z");
    await pedir({ excludeBookingId: "bk_9", duracionMinutos: 60, now: ahora });
    expect(h.llamadasHueco).toHaveLength(1);
    expect(h.llamadasHueco[0]).toEqual({
      whenISO: SLOT,
      consulta: {
        servicioId: "sv_val", profesionalId: null, contactId: "ct_1", conversationId: "cv_1",
        sedeId: "sd_poblado", cualquierProfesional: true, excludeBookingId: "bk_9",
        duracionMinutos: 60, now: ahora, settings: ajustes,
      },
    });
  });

  it("devuelve profesional, sala y sede del hueco, y su duración", async () => {
    h.hueco = huecoDe({
      endUtc: "2026-12-21T16:00:00.000Z", salaId: "sl_l1",
      profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, sede: { id: "sd_laureles", nombre: "Laureles" },
    });
    const recursos = await pedir();
    expect(recursos).toMatchObject({
      servicioId: "sv_val", profesionalId: "pr_gomez", salaId: "sl_l1", sedeId: "sd_laureles",
      duracionMinutos: 60,
    });
    expect(recursos.hueco).toBe(h.hueco);
  });
});

describe("resolverRecursos — la limpieza", () => {
  it("una sala sin limpieza propia usa la del negocio", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: null }]);
    expect((await pedir()).limpiezaMinutos).toBe(10);
  });

  it("una sala con limpieza propia usa la suya", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: 5 }]);
    expect((await pedir()).limpiezaMinutos).toBe(5);
  });

  it("una limpieza propia de 0 minutos se respeta (no cae a la del negocio)", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: 0 }]);
    expect((await pedir()).limpiezaMinutos).toBe(0);
  });
});

/* ───────────────────────── T30b · createSessionBooking ───────────────────────── */

const AHORA = new Date("2026-12-20T12:00:00.000Z");
const servicioDiseno = { ...servicioValoracion, id: "sv_dis", nombre: "Diseño de sonrisa", duracionMinutos: 60, predeterminado: false };

function ofrecida(extra: Record<string, unknown> = {}) {
  return {
    startUtc: new Date(SLOT), label: "lun 21 dic, 10:00",
    profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado",
    ...extra,
  };
}

function alternativa(minuto: number, profesionalId = "pr_ruiz") {
  const inicio = Date.parse(SLOT) + minuto * 60_000;
  return {
    startUtc: new Date(inicio).toISOString(),
    endUtc: new Date(inicio + 30 * 60_000).toISOString(),
    label: `lun 21 dic, +${minuto}`,
    profesional: { id: profesionalId, nombre: "Dra. Ruiz" },
    sede: { id: "sd_poblado", nombre: "Poblado" },
    salaId: "sl_c1", sala: { id: "sl_c1", nombre: "Consultorio 1" }, motivo: "orden",
  };
}

function agendar(extra: Partial<Parameters<typeof createSessionBooking>[0]> = {}) {
  return createSessionBooking({
    organizationId: "org_1", conversationId: "cv_1", startUtc: SLOT,
    source: "manual", requireOffer: false, now: AHORA,
    ...extra,
  });
}

const insertada = () => falsa.de(schema.booking, "insert")[0]?.valores as Record<string, unknown> | undefined;

describe("createSessionBooking — el modo por profesional", () => {
  beforeEach(() => {
    falsa.con(schema.conversation, [{ contactId: "ct_1", isTest: false }]);
    falsa.con(schema.contact, [{ name: "Ana" }]);
    // El UPDATE con que se guarda la entrega de la reunión devuelve la cita.
    falsa.retornosUpdate.push([{
      id: "bk_1", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null,
      linkPending: false, isTest: false, durationMinutes: 60,
    }]);
  });

  it("077 A3 un servicio distinto del de la oferta no reserva: servicio_distinto", async () => {
    falsa.con(schema.offeredSlot, [ofrecida()]);
    const error = await falla(agendar({ source: "ai", requireOffer: true, servicioEsperado: "sv_dis" }));
    expect(error.code).toBe("servicio_distinto");
    expect(error.message).toBe(MENSAJE_SERVICIO_DISTINTO);
    // Lo que sí está ofrecido, para volver a ofrecer.
    expect(error.slots).toHaveLength(1);
    expect(falsa.de(schema.booking, "insert")).toHaveLength(0);
    // Ni se buscó el hueco.
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("077 A4 con el mismo servicio, o sin decirlo, reserva como hoy", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.offeredSlot, [ofrecida()]);
    await agendar({ source: "ai", requireOffer: true, servicioEsperado: "sv_val" });
    expect(insertada()).toMatchObject({ servicioId: "sv_val", profesionalId: "pr_ruiz" });
  });

  it("077 A4 con el mismo servicio, o sin decirlo, reserva como hoy (sin decirlo)", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.offeredSlot, [ofrecida()]);
    await agendar({ source: "ai", requireOffer: true });
    expect(insertada()).toMatchObject({ servicioId: "sv_val", profesionalId: "pr_ruiz" });
  });

  it("077 A4 si la oferta no recuerda servicio, no se compara", async () => {
    falsa.con(schema.offeredSlot, [ofrecida({ servicioId: null, profesionalId: null })]);
    await agendar({ source: "ai", requireOffer: true, servicioEsperado: "sv_dis" });
    // Se reserva como hoy: con el predeterminado, no con el que dijo el cerebro.
    expect(insertada()).toMatchObject({ servicioId: "sv_val" });
  });

  it("075 A1 la cita del operador lleva profesional, sala, servicio y duración", async () => {
    falsa.con(schema.servicio, [servicioDiseno]);
    falsa.con(schema.sala, [{ limpiezaMinutos: null }]);
    h.hueco = huecoDe({ endUtc: "2026-12-21T16:00:00.000Z" });

    const resultado = await agendar({ servicioId: "sv_dis" });

    expect(insertada()).toMatchObject({
      kind: "session", profesionalId: "pr_ruiz", salaId: "sl_c1", servicioId: "sv_dis",
      sedeId: "sd_poblado", durationMinutes: 60, limpiezaMinutos: 10,
      scheduledAt: new Date(SLOT),
    });
    expect(resultado.label).toBe("lun 21 dic, 10:00");
    // En el modo nuevo no se pregunta al motor de hoy.
    expect(h.llamadasHoy.findSlot).toBe(0);
  });

  it("el operador sin servicio usa el predeterminado y sin profesional deja decidir a la regla", async () => {
    await agendar();
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({
      servicioId: "sv_val", profesionalId: null, contactId: "ct_1", conversationId: "cv_1", sedeId: "sd_poblado",
    });
    expect(insertada()).toMatchObject({ servicioId: "sv_val", durationMinutes: 30 });
  });

  it("el operador puede pedir a un profesional que sí hace el servicio", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    await agendar({ profesionalId: "pr_ruiz" });
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ profesionalId: "pr_ruiz" });
    expect(insertada()).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("operador con el profesional de alguien que no hace el servicio: invalid y no hay insert", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_general" }]);

    const error = await falla(agendar({ servicioId: "sv_endo", profesionalId: "pr_ruiz" }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    expect(falsa.de(schema.booking, "insert")).toHaveLength(0);
  });

  it("agente con oferta: el servicio y el profesional salen de la oferta, no del cuerpo", async () => {
    falsa.con(schema.offeredSlot, [ofrecida({ profesionalId: "pr_gomez", servicioId: "sv_val" })]);
    falsa.con(schema.profesional, [{ id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, activo: true }]);
    h.hueco = huecoDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez" } });

    await agendar({ source: "ai", requireOffer: true, servicioId: "sv_otro", profesionalId: "pr_otro" });

    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ servicioId: "sv_val", profesionalId: "pr_gomez" });
    expect(insertada()).toMatchObject({ source: "ai", servicioId: "sv_val", profesionalId: "pr_gomez" });
    // Ni siquiera se consultó el servicio ni el profesional que traía el cuerpo.
    expect(h.consultados).toContain("sv_val");
    expect(h.consultados).toContain("pr_gomez");
    expect(h.consultados).not.toContain("sv_otro");
    expect(h.consultados).not.toContain("pr_otro");
  });

  it("075 A2 el agente no agenda un servicio de recepción", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    falsa.con(schema.offeredSlot, [ofrecida({ servicioId: "sv_endo", profesionalId: null })]);

    const error = await falla(agendar({ source: "ai", requireOffer: true }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese servicio lo agenda el personal." });
    expect(falsa.de(schema.booking, "insert")).toHaveLength(0);
  });

  it("agente: una hora que no se ofreció sigue siendo slot_not_offered", async () => {
    falsa.con(schema.offeredSlot, [ofrecida({ startUtc: new Date("2026-12-21T16:00:00.000Z") })]);
    const error = await falla(agendar({ source: "ai", requireOffer: true }));
    expect(error.code).toBe("slot_not_offered");
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("075 M5 una violación 23P01 es slot_taken con alternativas", async () => {
    h.alternativas = [alternativa(30), alternativa(60), alternativa(90), alternativa(120)];
    // Tres veces: el reintento (M5) agota sus dos vueltas y entonces es slot_taken.
    for (let i = 0; i < 3; i++) {
      falsa.fallos.insert.push(Object.assign(new Error("conflicting key value violates exclusion constraint"), { code: "23P01" }));
    }

    const error = await falla(agendar({ profesionalId: undefined }));

    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
    expect(error.slots).toHaveLength(3);
    // Cada alternativa recuerda con quién, qué y dónde: es la nueva oferta.
    expect(error.slots[0]).toMatchObject({ profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" });
    const guardada = falsa.de(schema.offeredSlot, "insert")[0]?.valores as unknown[];
    expect(guardada).toHaveLength(3);
    expect(guardada[0]).toMatchObject({ profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" });
    expect(h.llamadasAlternativas[0]).toMatchObject({ servicioId: "sv_val", contactId: "ct_1" });
  });

  it("la violación 23P01 envuelta por Drizzle (en `cause`) también es slot_taken", async () => {
    h.alternativas = [alternativa(30)];
    // Tres veces: el reintento (M5) agota sus dos vueltas y entonces es slot_taken.
    for (let i = 0; i < 3; i++) falsa.fallos.insert.push(new Error("Failed query", { cause: { code: "23P01" } }));
    const error = await falla(agendar());
    expect(error.code).toBe("slot_taken");
    expect(error.slots).toHaveLength(1);
  });

  const choque = (code: string) => Object.assign(new Error("choque en la base"), { code });
  const insertsDeCita = () => falsa.de(schema.booking, "insert");

  it("075 M5 un deadlock 40P01 no es un 500: reintenta y entra si aún cabe", async () => {
    // La primera escritura pierde el deadlock; al volver a resolver, lo que
    // cabe es otro doctor y otra sala, y ésa entra.
    h.secuenciaHuecos = [
      huecoDe(),
      huecoDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, salaId: "sl_c2" }),
    ];
    falsa.fallos.insert.push(choque("40P01"));

    const resultado = await agendar();

    expect(resultado.booking).toBeDefined();
    // Se resolvió dos veces y se escribió dos veces; solo la segunda quedó.
    expect(h.llamadasHueco).toHaveLength(2);
    expect(insertsDeCita()).toHaveLength(2);
    expect(insertsDeCita()[0]?.valores).toMatchObject({ profesionalId: "pr_ruiz", salaId: "sl_c1" });
    expect(insertsDeCita()[1]?.valores).toMatchObject({ profesionalId: "pr_gomez", salaId: "sl_c2" });
  });

  it("075 M5 dos reservas a la vez no se cruzan: la segunda resuelve cuando la primera ya escribió", async () => {
    // La segunda cita también pasa por la entrega del enlace (un `update` más).
    falsa.retornosUpdate.push([{ id: "bk_2", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null, linkPending: false, isTest: false }]);
    await Promise.all([agendar(), agendar()]);
    // Sin turno las dos resolverían antes de que ninguna escribiera ([0, 0]) y
    // elegirían al mismo doctor y la misma sala: la base tendría que ordenarlas.
    expect(h.citasEscritasAlResolver).toEqual([0, 1]);
    expect(h.turnos).toBe(2);
    expect(turnosEnCola("org_1")).toBe(false);
  });

  it("075 M5 una reserva que no entra suelta el turno", async () => {
    h.hueco = null;
    await falla(agendar());
    expect(h.turnos).toBe(1);
    expect(turnosEnCola("org_1")).toBe(false);
  });

  it("075 M5 los reintentos de un choque van dentro del mismo turno", async () => {
    falsa.fallos.insert.push(choque("23P01"));
    await agendar();
    expect(insertsDeCita()).toHaveLength(2);
    expect(h.turnos).toBe(1);
    expect(turnosEnCola("org_1")).toBe(false);
  });

  it("075 M5 un choque 23P01 también reintenta, y envuelto por Drizzle", async () => {
    falsa.fallos.insert.push(new Error("Failed query", { cause: { code: "23P01" } }));
    await agendar();
    expect(h.llamadasHueco).toHaveLength(2);
    expect(insertsDeCita()).toHaveLength(2);
  });

  it("075 M5 tras dos reintentos fallidos responde slot_taken con alternativas", async () => {
    h.alternativas = [alternativa(30), alternativa(60)];
    for (let i = 0; i < 3; i++) falsa.fallos.insert.push(choque(i % 2 ? "23P01" : "40P01"));

    const error = await falla(agendar());

    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
    expect(error.slots).toHaveLength(2);
    // La escritura original y dos reintentos: nunca un bucle sin tope.
    expect(insertsDeCita()).toHaveLength(3);
    expect(h.llamadasHueco).toHaveLength(3);
  });

  it("075 M5 si al volver a resolver ya no hay hueco, slot_taken con alternativas y sin más escrituras", async () => {
    h.secuenciaHuecos = [huecoDe(), null];
    h.alternativas = [alternativa(30)];
    falsa.fallos.insert.push(choque("23P01"));

    const error = await falla(agendar());

    expect(error.code).toBe("slot_taken");
    expect(error.slots).toHaveLength(1);
    expect(insertsDeCita()).toHaveLength(1);
    expect(h.llamadasHueco).toHaveLength(2);
  });

  it("075 M5 el reintento conserva al profesional pedido", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.fallos.insert.push(choque("40P01"));

    await agendar({ profesionalId: "pr_ruiz" });

    expect(h.llamadasHueco).toHaveLength(2);
    for (const llamada of h.llamadasHueco) expect(llamada.consulta).toMatchObject({ profesionalId: "pr_ruiz" });
    expect(insertsDeCita()[1]?.valores).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("075 M5 el reintento del agente conserva al profesional de la oferta", async () => {
    falsa.con(schema.offeredSlot, [ofrecida({ profesionalId: "pr_gomez" })]);
    falsa.con(schema.profesional, [{ id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, activo: true }]);
    h.hueco = huecoDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez" } });
    falsa.fallos.insert.push(choque("40P01"));

    await agendar({ source: "ai", requireOffer: true });

    expect(h.llamadasHueco).toHaveLength(2);
    for (const llamada of h.llamadasHueco) expect(llamada.consulta).toMatchObject({ profesionalId: "pr_gomez" });
  });

  it("075 M5 un error que no es de choque no se reintenta", async () => {
    falsa.fallos.insert.push(choque("57P01"));
    await expect(agendar()).rejects.toMatchObject({ code: "57P01" });
    expect(insertsDeCita()).toHaveLength(1);
    expect(h.llamadasHueco).toHaveLength(1);
  });

  it("un hueco que ya no está es slot_taken con alternativas del mismo servicio", async () => {
    h.hueco = null;
    h.alternativas = [alternativa(30)];
    falsa.con(schema.servicio, [servicioDiseno]);
    const error = await falla(agendar({ servicioId: "sv_dis" }));
    expect(error).toMatchObject({ code: "slot_taken" });
    expect(error.slots).toHaveLength(1);
    expect(h.llamadasAlternativas[0]).toMatchObject({ servicioId: "sv_dis" });
    expect(falsa.de(schema.booking, "insert")).toHaveLength(0);
  });

  it("si el operador pidió un profesional, las alternativas son de él; el agente no fija ninguno", async () => {
    h.hueco = null;
    h.alternativas = [alternativa(30)];
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    await falla(agendar({ profesionalId: "pr_ruiz" }));
    expect(h.llamadasAlternativas[0]).toMatchObject({ profesionalId: "pr_ruiz" });

    h.llamadasAlternativas = [];
    falsa.con(schema.offeredSlot, [ofrecida()]);
    await falla(agendar({ source: "ai", requireOffer: true }));
    expect(h.llamadasAlternativas[0]).toMatchObject({ profesionalId: null });
  });

  it("sin el servicio por defecto definido, invalid y sin insert", async () => {
    falsa.con(schema.servicio, []);
    const error = await falla(agendar());
    expect(error).toMatchObject({ code: "invalid", message: "Falta definir el servicio por defecto." });
    expect(falsa.de(schema.booking, "insert")).toHaveLength(0);
  });

  it("una cita del Laboratorio también guarda sus recursos, pero nunca llega al conector", async () => {
    falsa.con(schema.conversation, [{ contactId: "ct_1", isTest: true }]);
    await agendar({ source: "ai" });
    expect(insertada()).toMatchObject({ isTest: true, profesionalId: "pr_ruiz", salaId: "sl_c1" });
    expect(h.creaciones).toBe(0);
  });

  it("una cita real sí llega al conector, con la misma fila", async () => {
    await agendar();
    expect(h.creaciones).toBe(1);
  });

  it("el evento del conector se llama como la cita: servicio, profesional y sala", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.sala, [{ nombre: "Consultorio 1", limpiezaMinutos: null }]);
    falsa.con(schema.servicio, [{ ...servicioValoracion }]);
    falsa.con(schema.sede, [{ nombre: "Poblado" }]);
    await agendar();
    expect(h.temas).toEqual(["Valoración — Ana · Dra. Ruiz · Consultorio 1"]);
  });

  it("la respuesta lleva con quién, qué y dónde (la dirección y el enlace de la sede)", async () => {
    falsa.con(schema.sede, [{ nombre: "Poblado", direccion: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" }]);
    h.hueco = huecoDe({ profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" } });
    const resultado = await agendar();
    expect(resultado.recursos).toEqual({
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      servicio: { id: "sv_val", name: "Valoración" },
      lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
    });
  });

  it("una sede sin dirección ni enlace los deja en null; una sede que no se lee cae al nombre del motor", async () => {
    falsa.con(schema.sede, [{ nombre: "Poblado", direccion: null, mapsUrl: null }]);
    expect((await agendar()).recursos?.lugar).toEqual({ name: "Poblado", address: null, mapsUrl: null });

    falsa.retornosUpdate.push([{ id: "bk_1", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null, linkPending: false, isTest: false }]);
    falsa.con(schema.sede, []);
    expect((await agendar()).recursos?.lugar).toEqual({ name: "Poblado", address: null, mapsUrl: null });
  });

  it("con el modo apagado el evento se llama «Cita — nombre», como siempre", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    await agendar();
    expect(h.temas).toEqual(["Cita — Ana"]);
  });
});

describe("createSessionBooking — con el modo apagado es la agenda de hoy", () => {
  beforeEach(() => {
    falsa.con(schema.conversation, [{ contactId: "ct_1", isTest: false }]);
    falsa.con(schema.contact, [{ name: "Ana" }]);
    falsa.retornosUpdate.push([{
      id: "bk_1", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null,
      linkPending: false, isTest: false, durationMinutes: 30,
    }]);
  });

  const sinRecursos = (valores: Record<string, unknown> | undefined) => {
    expect(valores).toBeDefined();
    for (const llave of ["profesionalId", "salaId", "servicioId", "limpiezaMinutos"]) {
      expect(valores).not.toHaveProperty(llave);
    }
  };

  it("con el interruptor apagado no corre el motor nuevo: findSlot, duración del paso, sin recursos", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    const resultado = await agendar({ servicioId: "sv_dis", profesionalId: "pr_ruiz" });

    expect(h.llamadasHoy.findSlot).toBe(1);
    expect(h.llamadasHueco).toHaveLength(0);
    sinRecursos(insertada());
    expect(insertada()).toMatchObject({ durationMinutes: ajustes.slotMinutes, sedeId: "sd_poblado" });
    expect(resultado.label).toBe("lun 21 dic, 10:00");
  });

  it("077 A5 con el modo apagado el servicio esperado se ignora", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    // La oferta recuerda un servicio (se hizo antes de apagar el modo): tampoco se compara.
    falsa.con(schema.offeredSlot, [ofrecida()]);
    await agendar({ source: "ai", requireOffer: true, servicioEsperado: "sv_dis" });
    expect(h.llamadasHoy.findSlot).toBe(1);
    sinRecursos(insertada());
  });

  it("con la bandera apagada, el interruptor encendido se ignora", async () => {
    h.bandera = false;
    h.ajustes = { ...ajustes, agendarPorProfesional: true };
    await agendar();
    expect(h.llamadasHoy.findSlot).toBe(1);
    expect(h.llamadasHueco).toHaveLength(0);
    sinRecursos(insertada());
  });

  it("un hueco que ya no está sigue pidiendo alternativas al motor de hoy", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    h.huecoDeHoy = null;
    const error = await falla(agendar());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario ya no está disponible" });
    expect(h.llamadasHoy.computeAvailability).toBe(1);
    expect(h.llamadasAlternativas).toHaveLength(0);
    // La oferta que se guarda no lleva profesional ni servicio.
    expect(error.slots[0]).not.toHaveProperty("profesionalId");
  });

  it("con el modo apagado la respuesta no trae recursos", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    expect((await agendar()).recursos).toBeUndefined();
  });

  it("075 M5 con el modo apagado no se toma turno: agendar es lo de hoy", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    falsa.retornosUpdate.push([{ id: "bk_2", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null, linkPending: false, isTest: false }], [{ id: "bk_3", organizationId: "org_1", scheduledAt: new Date(SLOT), meetingLink: null, linkPending: false, isTest: false }]);
    await Promise.all([agendar(), agendar()]);
    expect(h.turnos).toBe(0);
    h.bandera = false;
    h.ajustes = ajustes;
    await agendar();
    expect(h.turnos).toBe(0);
  });

  it("075 M5 con el modo apagado un 40P01 es slot_taken", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    falsa.fallos.insert.push(Object.assign(new Error("deadlock detected"), { code: "40P01" }));
    const error = await falla(agendar());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
    // El camino de hoy no reintenta ni busca con el motor nuevo.
    expect(falsa.de(schema.booking, "insert")).toHaveLength(1);
    expect(h.llamadasHoy.findSlot).toBe(1);
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("la violación única de hoy (23505) sigue siendo slot_taken", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    falsa.fallos.insert.push(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const error = await falla(agendar());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
  });
});
