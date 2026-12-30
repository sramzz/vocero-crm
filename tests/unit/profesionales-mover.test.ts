import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import type { RecursosDeCita } from "@/server/agenda/profesionales/reserva";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T31 — Mover, asistencia y profesional habitual. T31a: `habitual.ts`
 * (`fijarHabitualAlAsistir` y `cambiarHabitual`), con la base simulada
 * (regla 4). T31b añade abajo lo que `service.ts` hace al mover y al marcar.
 */

const h = vi.hoisted(() => ({
  /** Lo que devolverá `resolverRecursos`, o el error que lanzará. */
  recursos: null as unknown,
  errorRecursos: null as unknown,
  /** Si hay algo aquí, cada llamada consume uno (un error se lanza) antes de caer en `recursos`. */
  secuenciaRecursos: [] as unknown[],
  llamadasRecursos: [] as Record<string, unknown>[],
  /** `huecosProfesional`: las alternativas tras un `slot_taken`. */
  alternativas: [] as unknown[],
  llamadasAlternativas: [] as Record<string, unknown>[],
  bandera: true,
  ajustes: null as unknown,
  /** El motor de hoy. */
  huecoDeHoy: null as unknown,
  findSlots: [] as Record<string, unknown>[],
  ofertas: [] as unknown[],
  /** Cuántas veces se tomó el turno de la agenda (M5). */
  turnos: 0,
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/reserva", () => ({
  resolverRecursos: async (entrada: Record<string, unknown>) => {
    h.llamadasRecursos.push(entrada);
    if (h.secuenciaRecursos.length > 0) {
      const siguiente = h.secuenciaRecursos.shift();
      if (siguiente instanceof Error) throw siguiente;
      return siguiente;
    }
    if (h.errorRecursos) throw h.errorRecursos;
    return h.recursos;
  },
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async (_org: string, consulta: Record<string, unknown>) => {
    h.llamadasAlternativas.push(consulta);
    return { huecos: h.alternativas, preferido: null, motivoVacio: null };
  },
}));
vi.mock("@/server/agenda/profesionales/habitual", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/profesionales/habitual")>();
  // Llama a la verdadera por omisión; las pruebas de `markBookingStatus` la espían.
  return { ...original, fijarHabitualAlAsistir: vi.fn(original.fijarHabitualAlAsistir) };
});
// Sin `importOriginal`: `settings.ts` importa `modo.ts` y éste a `settings.ts`
// (un ciclo que en producción no estorba). Con el original a medio cargar,
// `modo.ts` se quedaría con el `getSettings` verdadero y no con éste.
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
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => h.ajustes }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async (_org: string, startUtc: string, opts: Record<string, unknown>) => {
    h.findSlots.push({ startUtc, ...opts });
    return h.huecoDeHoy;
  },
  computeAvailability: async () => [],
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => h.ofertas,
  clearOffers: async () => {},
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({ updateMeeting: async () => {}, createMeeting: async () => ({ externalId: null, joinUrl: null }) }),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/agenda/sede", () => ({ resolverSedeDeCita: async () => null, sedesActivas: async () => [] }));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { cambiarHabitual, fijarHabitualAlAsistir } from "@/server/agenda/profesionales/habitual";
import {
  BookingError,
  markBookingStatus,
  rescheduleBooking,
  rescheduleForConversation,
} from "@/server/agenda/service";
import { turnosEnCola } from "@/server/agenda/profesionales/turno";

const ORG = "org_1";

const cita = (extra: Record<string, unknown> = {}) => ({
  kind: "session", isTest: false, contactId: "ct_1", profesionalId: "pr_ruiz", ...extra,
});

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.booking, [cita()]);
  falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true }]);
});

const habitualEscrito = () => falsa.de(schema.contact, "update");

describe("fijarHabitualAlAsistir", () => {
  it("075 A5 marcar realizada fija el habitual", async () => {
    await fijarHabitualAlAsistir(ORG, "bk_1");
    const escrituras = habitualEscrito();
    expect(escrituras).toHaveLength(1);
    expect(escrituras[0]?.valores).toMatchObject({ profesionalHabitualId: "pr_ruiz" });
  });

  it("una cita sin profesional (la agenda de hoy) no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ profesionalId: null })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita del Laboratorio no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ isTest: true })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un bloqueo (kind distinto de session) no cambia nada", async () => {
    // Con contacto y profesional, para que solo el `kind` lo detenga.
    falsa.con(schema.booking, [cita({ kind: "block" })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita que no existe no cambia nada ni lanza", async () => {
    falsa.con(schema.booking, []);
    await expect(fijarHabitualAlAsistir(ORG, "bk_fantasma")).resolves.toBeUndefined();
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita sin contacto no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ contactId: null })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un profesional que ya no atiende no se vuelve habitual", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });
});

describe("cambiarHabitual", () => {
  it("un profesional activo se guarda", async () => {
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ruiz")).resolves.toBe("ok");
    expect(habitualEscrito()[0]?.valores).toMatchObject({ profesionalHabitualId: "pr_ruiz" });
  });

  it("null lo quita, sin consultar al profesional", async () => {
    falsa.con(schema.profesional, []);
    await expect(cambiarHabitual(ORG, "ct_1", null)).resolves.toBe("ok");
    expect(habitualEscrito()[0]?.valores).toMatchObject({ profesionalHabitualId: null });
  });

  it("un profesional inactivo es profesional_invalido y no escribe", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ruiz")).resolves.toBe("profesional_invalido");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un profesional que no existe (o de otra organización) es profesional_invalido", async () => {
    falsa.con(schema.profesional, []);
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ajeno")).resolves.toBe("profesional_invalido");
    expect(habitualEscrito()).toHaveLength(0);
  });
});

/* ───────────────────────── T31b · service.ts ───────────────────────── */

const ANTES = "2026-12-21T14:00:00.000Z";
const NUEVA = "2026-12-22T15:00:00.000Z";
const AHORA = new Date("2026-12-20T12:00:00.000Z");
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

/** La fila de una cita con profesional: 60 minutos de Diseño de sonrisa con la Dra. Ruiz. */
function filaDeCita(extra: Record<string, unknown> = {}) {
  return {
    id: "bk_1", organizationId: "org_1", kind: "session", status: "agendada", isTest: false,
    contactId: "ct_1", conversationId: "cv_1", scheduledAt: new Date(ANTES), durationMinutes: 60,
    externalRef: null, meetingLink: null, linkPending: false, connector: "enlace-fijo",
    profesionalId: "pr_ruiz", salaId: "sl_c1", servicioId: "sv_dis", sedeId: "sd_poblado", limpiezaMinutos: 10,
    ...extra,
  };
}

function recursosDe(extra: Partial<RecursosDeCita> = {}): RecursosDeCita {
  return {
    servicioId: "sv_dis", profesionalId: "pr_ruiz", salaId: "sl_c2", sedeId: "sd_poblado",
    duracionMinutos: 60, limpiezaMinutos: 5,
    hueco: {
      startUtc: NUEVA, endUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 10:00",
      profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sd_poblado", nombre: "Poblado" },
      salaId: "sl_c2", sala: { id: "sl_c2", nombre: "Consultorio 2" }, motivo: "orden",
    },
    ...extra,
  };
}

const actualizada = () => falsa.de(schema.booking, "update")[0]?.valores as Record<string, unknown> | undefined;

function mover(extra: Partial<Parameters<typeof rescheduleBooking>[0]> = {}) {
  return rescheduleBooking({ organizationId: "org_1", bookingId: "bk_1", startUtc: NUEVA, now: AHORA, ...extra });
}

async function falla(promesa: Promise<unknown>) {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(BookingError);
  return error as BookingError;
}

describe("rescheduleBooking — la cita con profesional", () => {
  beforeEach(() => {
    h.recursos = recursosDe();
    h.errorRecursos = null;
    h.secuenciaRecursos = [];
    h.llamadasRecursos = [];
    h.alternativas = [];
    h.llamadasAlternativas = [];
    h.bandera = true;
    h.ajustes = ajustes;
    h.huecoDeHoy = { startUtc: NUEVA, endUtc: "…", label: "mar 22 dic, 10:00" };
    h.findSlots = [];
    h.ofertas = [];
    h.turnos = 0;
    falsa.con(schema.booking, [filaDeCita()]);
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true }]);
    falsa.retornosUpdate.push([filaDeCita({ scheduledAt: new Date(NUEVA) })]);
  });

  it("075 A3 mover conserva el profesional", async () => {
    const resultado = await mover();

    // Pide los recursos de ESA cita: su servicio, su profesional, su duración (60) y se excluye a sí misma.
    expect(h.llamadasRecursos).toHaveLength(1);
    expect(h.llamadasRecursos[0]).toMatchObject({
      organizationId: "org_1", startUtc: NUEVA, servicioId: "sv_dis", profesionalId: "pr_ruiz",
      excludeBookingId: "bk_1", duracionMinutos: 60, contactId: "ct_1", conversationId: "cv_1",
      sedeId: "sd_poblado", porAgente: false, now: AHORA,
    });
    // No pasa por el motor de hoy.
    expect(h.findSlots).toHaveLength(0);
    // El UPDATE escribe la hora nueva y los recursos que devolvió el motor.
    expect(actualizada()).toMatchObject({
      scheduledAt: new Date(NUEVA), profesionalId: "pr_ruiz", salaId: "sl_c2", sedeId: "sd_poblado", limpiezaMinutos: 5,
    });
    expect(resultado.label).toBe("mar 22 dic, 10:00");
    expect(resultado.anteriorUtc).toBe(ANTES);
  });

  it("la respuesta de mover lleva con quién, qué y dónde; una cita de antes, nada", async () => {
    falsa.con(schema.servicio, [{ nombre: "Diseño de sonrisa" }]);
    falsa.con(schema.sede, [{ nombre: "Poblado", direccion: "Cra 43A", mapsUrl: null }]);
    const resultado = await mover();
    expect(resultado.recursos).toEqual({
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      servicio: { id: "sv_dis", name: "Diseño de sonrisa" },
      lugar: { name: "Poblado", address: "Cra 43A", mapsUrl: null },
    });

    falsa.con(schema.booking, [filaDeCita({ profesionalId: null, salaId: null, servicioId: null })]);
    falsa.retornosUpdate.push([filaDeCita({ scheduledAt: new Date(NUEVA), profesionalId: null })]);
    expect((await mover()).recursos).toBeUndefined();
  });

  it("un profesionalId nuevo en la petición gana al de la cita (mover y cambiar de profesional)", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true }]);
    h.recursos = recursosDe({ profesionalId: "pr_gomez" });
    await mover({ profesionalId: "pr_gomez" });
    expect(h.llamadasRecursos[0]).toMatchObject({ profesionalId: "pr_gomez" });
    expect(actualizada()).toMatchObject({ profesionalId: "pr_gomez" });
  });

  it("si el profesional de la cita ya no atiende, se pide a cualquiera apto (null), no al suyo", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    h.recursos = recursosDe({ profesionalId: "pr_gomez" });
    await mover();
    expect(h.llamadasRecursos[0]).toMatchObject({ profesionalId: null, servicioId: "sv_dis", duracionMinutos: 60 });
    expect(actualizada()).toMatchObject({ profesionalId: "pr_gomez" });
  });

  it("un profesional inactivo que SÍ se pide a mano no se sustituye en silencio", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    await mover({ profesionalId: "pr_ruiz" });
    expect(h.llamadasRecursos[0]).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("una cita sin profesional (anterior a la 075) va por el camino de hoy", async () => {
    falsa.con(schema.booking, [filaDeCita({ profesionalId: null, salaId: null, servicioId: null, limpiezaMinutos: 0 })]);
    const resultado = await mover();
    expect(h.llamadasRecursos).toHaveLength(0);
    expect(h.findSlots).toHaveLength(1);
    expect(h.findSlots[0]).toMatchObject({ startUtc: NUEVA, excludeBookingId: "bk_1" });
    for (const llave of ["profesionalId", "salaId", "sedeId", "limpiezaMinutos"]) {
      expect(actualizada()).not.toHaveProperty(llave);
    }
    expect(resultado.label).toBe("mar 22 dic, 10:00");
  });

  it("con el interruptor apagado, aunque la cita tenga profesional, es el camino de hoy", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    await mover();
    expect(h.llamadasRecursos).toHaveLength(0);
    expect(h.findSlots).toHaveLength(1);
  });

  it("con la bandera apagada es el camino de hoy", async () => {
    h.bandera = false;
    await mover();
    expect(h.llamadasRecursos).toHaveLength(0);
    expect(h.findSlots).toHaveLength(1);
  });

  it("una ausencia (block con profesional) no se mueve por el motor de citas", async () => {
    falsa.con(schema.booking, [filaDeCita({ kind: "block", contactId: null, servicioId: null })]);
    await mover();
    expect(h.llamadasRecursos).toHaveLength(0);
    expect(h.findSlots).toHaveLength(1);
  });

  it("si ya no hay hora, slot_taken (sin alternativas aquí) y no se escribe nada", async () => {
    h.errorRecursos = new BookingError("slot_taken", "Ese horario acaba de ocuparse.");
    const error = await falla(mover());
    expect(error).toMatchObject({ code: "slot_taken", slots: [] });
    expect(falsa.de(schema.booking, "update")).toHaveLength(0);
  });

  it("una violación 23P01 al escribir es slot_taken", async () => {
    // Tres veces: el reintento (M5) agota sus dos vueltas y entonces es slot_taken.
    for (let i = 0; i < 3; i++) falsa.fallos.update.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    const error = await falla(mover());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
  });

  const choque = (code: string) => Object.assign(new Error("choque en la base"), { code });
  const updatesDeCita = () => falsa.de(schema.booking, "update");

  it("075 M5 mover una cita con profesional toma el turno y lo suelta, entre o no", async () => {
    await mover();
    expect(h.turnos).toBe(1);
    expect(turnosEnCola("org_1")).toBe(false);

    h.errorRecursos = new BookingError("slot_taken", "Ese horario acaba de ocuparse.");
    await falla(mover());
    expect(h.turnos).toBe(2);
    expect(turnosEnCola("org_1")).toBe(false);
  });

  it("075 M5 mover por el camino de hoy no toma turno", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    await mover();
    falsa.retornosUpdate.push([filaDeCita({ scheduledAt: new Date(NUEVA) })]);
    h.ajustes = ajustes;
    h.bandera = false;
    await mover();
    expect(h.turnos).toBe(0);
  });

  it("075 M5 un deadlock 40P01 al mover no es un 500: reintenta y entra si aún cabe", async () => {
    h.secuenciaRecursos = [
      recursosDe(),
      recursosDe({ salaId: "sl_c3", hueco: { ...recursosDe().hueco, salaId: "sl_c3" } }),
    ];
    falsa.fallos.update.push(choque("40P01"));

    const resultado = await mover();

    expect(resultado.anteriorUtc).toBe(ANTES);
    expect(h.llamadasRecursos).toHaveLength(2);
    expect(updatesDeCita()).toHaveLength(2);
    expect(updatesDeCita()[1]?.valores).toMatchObject({ salaId: "sl_c3", scheduledAt: new Date(NUEVA) });
  });

  it("075 M5 al mover, tras dos reintentos fallidos responde slot_taken", async () => {
    for (let i = 0; i < 3; i++) falsa.fallos.update.push(choque(i % 2 ? "23P01" : "40P01"));
    const error = await falla(mover());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
    expect(updatesDeCita()).toHaveLength(3);
    expect(h.llamadasRecursos).toHaveLength(3);
  });

  it("075 M5 al mover, si al volver a resolver ya no hay hueco, slot_taken y no se escribe más", async () => {
    h.secuenciaRecursos = [recursosDe(), new BookingError("slot_taken", "Ese horario acaba de ocuparse.")];
    falsa.fallos.update.push(choque("23P01"));
    const error = await falla(mover());
    expect(error.code).toBe("slot_taken");
    expect(updatesDeCita()).toHaveLength(1);
    expect(h.llamadasRecursos).toHaveLength(2);
  });

  it("075 M5 al mover, el reintento conserva al profesional pedido", async () => {
    h.recursos = recursosDe({ profesionalId: "pr_gomez" });
    falsa.fallos.update.push(choque("40P01"));
    await mover({ profesionalId: "pr_gomez" });
    expect(h.llamadasRecursos).toHaveLength(2);
    for (const llamada of h.llamadasRecursos) expect(llamada).toMatchObject({ profesionalId: "pr_gomez" });
  });

  it("075 M5 con el camino de hoy un 40P01 al mover es slot_taken, sin reintento", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false };
    falsa.fallos.update.push(choque("40P01"));
    const error = await falla(mover());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse" });
    expect(updatesDeCita()).toHaveLength(1);
    expect(h.llamadasRecursos).toHaveLength(0);
  });

  it("en el camino de hoy también se acepta 23P01 (una cita con recursos de antes de apagar el modo)", async () => {
    h.bandera = false;
    falsa.fallos.update.push(new Error("Failed query", { cause: { code: "23P01" } }));
    const error = await falla(mover());
    expect(error.code).toBe("slot_taken");
  });

  it("una cita cancelada no se mueve", async () => {
    falsa.con(schema.booking, [filaDeCita({ status: "cancelada" })]);
    const error = await falla(mover());
    expect(error.code).toBe("invalid");
    expect(h.llamadasRecursos).toHaveLength(0);
  });
});

describe("rescheduleForConversation — mover desde el chat", () => {
  beforeEach(() => {
    h.recursos = recursosDe();
    h.errorRecursos = null;
    h.secuenciaRecursos = [];
    h.llamadasRecursos = [];
    h.alternativas = [];
    h.llamadasAlternativas = [];
    h.bandera = true;
    h.ajustes = ajustes;
    h.huecoDeHoy = { startUtc: NUEVA, endUtc: "…", label: "mar 22 dic, 10:00" };
    h.findSlots = [];
    h.ofertas = [{ startUtc: NUEVA, label: "mar 22 dic, 10:00", profesionalId: "pr_gomez", servicioId: "sv_dis", sedeId: "sd_poblado" }];
    falsa.con(schema.conversation, [{ contactId: "ct_1" }]);
    falsa.con(schema.booking, [filaDeCita()]);
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true }]);
    falsa.retornosUpdate.push([filaDeCita({ scheduledAt: new Date(NUEVA) })]);
  });

  const moverDesdeElChat = () =>
    rescheduleForConversation({ organizationId: "org_1", conversationId: "cv_1", startUtc: NUEVA, now: AHORA });

  it("la cita toma el profesional de la oferta que el cliente aceptó", async () => {
    h.recursos = recursosDe({ profesionalId: "pr_gomez" });
    await moverDesdeElChat();
    expect(h.llamadasRecursos[0]).toMatchObject({ profesionalId: "pr_gomez", excludeBookingId: "bk_1", duracionMinutos: 60 });
    expect(actualizada()).toMatchObject({ profesionalId: "pr_gomez" });
  });

  it("una oferta sin profesional (de antes) conserva el de la cita", async () => {
    h.ofertas = [{ startUtc: NUEVA, label: "mar 22 dic, 10:00" }];
    await moverDesdeElChat();
    expect(h.llamadasRecursos[0]).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("si ya no hay hora, slot_taken CON alternativas del mismo servicio, guardadas como oferta", async () => {
    h.errorRecursos = new BookingError("slot_taken", "Ese horario acaba de ocuparse.");
    h.alternativas = [
      { startUtc: "2026-12-22T16:00:00.000Z", endUtc: "…", label: "mar 22 dic, 11:00", profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sd_poblado", nombre: "Poblado" }, salaId: "sl_c1", motivo: "orden" },
    ];
    const error = await falla(moverDesdeElChat());
    expect(error.code).toBe("slot_taken");
    expect(error.slots).toEqual([
      { startUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 11:00", profesionalId: "pr_ruiz", servicioId: "sv_dis", sedeId: "sd_poblado" },
    ]);
    // Las alternativas excluyen a la propia cita y llevan su duración.
    expect(h.llamadasAlternativas[0]).toMatchObject({
      servicioId: "sv_dis", contactId: "ct_1", conversationId: "cv_1", excludeBookingId: "bk_1", duracionMinutos: 60,
    });
    expect(falsa.de(schema.offeredSlot, "insert")).toHaveLength(1);
  });

  it("con una cita sin profesional el slot_taken sigue sin alternativas, como hoy", async () => {
    falsa.con(schema.booking, [filaDeCita({ profesionalId: null, salaId: null, servicioId: null })]);
    h.huecoDeHoy = null;
    const error = await falla(moverDesdeElChat());
    expect(error).toMatchObject({ code: "slot_taken", slots: [] });
    expect(h.llamadasAlternativas).toHaveLength(0);
  });

  it("un horario que no se ofreció sigue siendo slot_not_offered", async () => {
    h.ofertas = [{ startUtc: "2026-12-23T15:00:00.000Z", label: "mié 23 dic, 10:00" }];
    const error = await falla(moverDesdeElChat());
    expect(error.code).toBe("slot_not_offered");
  });
});

describe("markBookingStatus — el habitual al asistir", () => {
  const fijar = vi.mocked(fijarHabitualAlAsistir);

  beforeEach(() => {
    h.bandera = true;
    h.ajustes = ajustes;
    fijar.mockClear();
    falsa.con(schema.booking, [filaDeCita()]);
  });

  it("marcar realizada llama a fijarHabitualAlAsistir con la cita", async () => {
    await markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "realizada" });
    expect(fijar).toHaveBeenCalledTimes(1);
    expect(fijar).toHaveBeenCalledWith("org_1", "bk_1");
    expect(falsa.de(schema.booking, "update")[0]?.valores).toMatchObject({ status: "realizada" });
    // La verdadera escribió al contacto (la cita es de un profesional activo).
  });

  it("marcar no_show no la llama", async () => {
    await markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "no_show" });
    expect(fijar).not.toHaveBeenCalled();
    expect(falsa.de(schema.contact, "update")).toHaveLength(0);
  });

  it("un fallo de fijarHabitualAlAsistir no cambia la respuesta", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    fijar.mockRejectedValueOnce(new Error("la base se cayó"));
    await expect(
      markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "realizada" })
    ).resolves.toBeUndefined();
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("reactivar a realizada un instante que otra cita ocupa (23P01) es slot_taken", async () => {
    falsa.fallos.update.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    const error = await falla(markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "realizada" }));
    expect(error.code).toBe("slot_taken");
    expect(fijar).not.toHaveBeenCalled();
  });

  it("075 M5 un deadlock 40P01 al marcar la cita es slot_taken, no un 500", async () => {
    falsa.fallos.update.push(Object.assign(new Error("deadlock detected"), { code: "40P01" }));
    const error = await falla(markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "realizada" }));
    expect(error.code).toBe("slot_taken");
    expect(fijar).not.toHaveBeenCalled();
    // Sin reintento: se intentó una sola vez.
    expect(falsa.de(schema.booking, "update")).toHaveLength(1);
  });

  it("la unicidad de hoy (23505) sigue siendo slot_taken", async () => {
    falsa.fallos.update.push(Object.assign(new Error("duplicate"), { code: "23505" }));
    const error = await falla(markBookingStatus({ organizationId: "org_1", bookingId: "bk_1", status: "realizada" }));
    expect(error.code).toBe("slot_taken");
  });
});
