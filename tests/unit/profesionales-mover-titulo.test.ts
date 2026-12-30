import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import type { RecursosDeCita } from "@/server/agenda/profesionales/reserva";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 V3 (cabo suelto de la Fase 7) — mover una cita Y cambiar de doctor (o de
 * consultorio) también pone al día el título del evento del calendario, como
 * ya lo hace reasignar (T61). La base y el conector se simulan (regla 4).
 *
 * `sincronizarTituloDeCita` vive en el mismo módulo que `rescheduleBooking`,
 * así que no se espía: se mira lo que de verdad llega al conector
 * (`updateMeeting`), que es lo que ve el calendario del dueño.
 */

const h = vi.hoisted(() => ({
  recursos: null as unknown,
  ajustes: null as unknown,
  /** Cuántas sedes activas hay (el título solo lleva la sede con más de una). */
  sedesActivas: [] as unknown[],
  /** Lo que hace `updateMeeting` al llamarlo: `null` = nada, un error = lo lanza. */
  falloDelConector: null as unknown,
  bandera: true,
}));

const updateMeeting = vi.fn(async (..._args: unknown[]) => {
  if (h.falloDelConector) throw h.falloDelConector;
});
const bindConnector = vi.fn(async (..._args: unknown[]) => ({
  id: "google",
  createMeeting: async () => ({ externalId: null, joinUrl: null }),
  updateMeeting,
  deleteMeeting: async () => {},
  testConnection: async () => ({ ok: true }),
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/reserva", () => ({ resolverRecursos: async () => h.recursos }));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async () => ({ huecos: [], preferido: null, motivoVacio: null }),
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => h.ajustes }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async (_org: string, startUtc: string) => ({ startUtc, endUtc: "…", label: "mar 22 dic, 10:00" }),
  computeAvailability: async () => [],
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => [],
  clearOffers: async () => {},
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: (...args: unknown[]) => bindConnector(...args),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => null,
  sedesActivas: async () => h.sedesActivas,
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { rescheduleBooking } from "@/server/agenda/service";

const ANTES = "2026-12-21T14:00:00.000Z";
const NUEVA = "2026-12-22T15:00:00.000Z";
const AHORA = new Date("2026-12-20T12:00:00.000Z");
const TITULO_NUEVO = "Valoración — Marta · Dr. Gómez · Consultorio 1";

const ajustes = {
  weeklyHours: { mon: [{ start: "08:00", end: "18:00" }], tue: [{ start: "08:00", end: "18:00" }] },
  slotMinutes: 30,
  bufferMinutes: 10,
  minNoticeHours: 0,
  maxDaysAhead: 14,
  timezone: "America/Bogota",
  connector: "google",
  meetingLink: null,
  agendarPorProfesional: true,
  reglaProfesional: "orden",
} as unknown as CalendarSettings;

/** Una cita real de Valoración con la Dra. Ruiz, en Google, con su evento ya creado. */
const fila = (extra: Record<string, unknown> = {}) => ({
  id: "bk_1", organizationId: "org_1", kind: "session", status: "agendada", isTest: false,
  contactId: "ct_1", conversationId: "cv_1", scheduledAt: new Date(ANTES), durationMinutes: 30,
  titulo: null, connector: "google", externalRef: "evt_1", externalEventId: "evt_1", calendarSyncPending: false,
  meetingLink: null, linkPending: false,
  profesionalId: "pr_ruiz", salaId: "sa_1", servicioId: "sv_val", sedeId: "sd_poblado", limpiezaMinutos: 0,
  ...extra,
});

const recursosDe = (extra: Partial<RecursosDeCita> = {}): RecursosDeCita => ({
  servicioId: "sv_val", profesionalId: "pr_gomez", salaId: "sa_1", sedeId: "sd_poblado",
  duracionMinutos: 30, limpiezaMinutos: 0,
  hueco: {
    startUtc: NUEVA, endUtc: "2026-12-22T15:30:00.000Z", label: "mar 22 dic, 10:00",
    profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, sede: { id: "sd_poblado", nombre: "Poblado" },
    salaId: "sa_1", sala: { id: "sa_1", nombre: "Consultorio 1" }, motivo: "orden",
  },
  ...extra,
});

/** Lo que la base guarda al mover: la fila con la hora nueva y lo que haya cambiado. */
function cargar(antes: Record<string, unknown> = {}, despues: Record<string, unknown> = {}) {
  falsa.con(schema.booking, [fila(antes)]);
  falsa.retornosUpdate.length = 0;
  falsa.retornosUpdate.push([fila({ scheduledAt: new Date(NUEVA), ...antes, ...despues })]);
}

const mover = (extra: Partial<Parameters<typeof rescheduleBooking>[0]> = {}) =>
  rescheduleBooking({ organizationId: "org_1", bookingId: "bk_1", startUtc: NUEVA, now: AHORA, ...extra });

/** Las llamadas a `updateMeeting` que llevan título (las que ponen al día el evento). */
const conTitulo = () => updateMeeting.mock.calls.filter(([, datos]) => (datos as { topic?: string }).topic !== undefined);

beforeEach(() => {
  falsa.reset();
  updateMeeting.mockClear();
  bindConnector.mockClear();
  h.recursos = recursosDe();
  h.ajustes = ajustes;
  h.sedesActivas = [];
  h.falloDelConector = null;
  h.bandera = true;
  falsa.con(schema.profesional, [{ id: "pr_gomez", activo: true, nombre: "Dr. Gómez" }]);
  falsa.con(schema.contact, [{ name: "Marta" }]);
  falsa.con(schema.sala, [{ nombre: "Consultorio 1" }]);
  falsa.con(schema.servicio, [{ nombre: "Valoración" }]);
  falsa.con(schema.sede, [{ nombre: "Poblado" }]);
  cargar({}, { profesionalId: "pr_gomez" });
});

describe("rescheduleBooking — el título del evento", () => {
  it("075 V3 al mover con cambio de profesional el evento cambia de título", async () => {
    const resultado = await mover({ profesionalId: "pr_gomez" });

    expect(resultado.booking.profesionalId).toBe("pr_gomez");
    // La sincronización corre sin que mover la espere: se aguarda a que llegue al conector.
    await vi.waitFor(() => expect(conTitulo()).toHaveLength(1));
    // La hora que lleva es la de la fila guardada (la base simulada devuelve siempre la misma fila:
    // que sea la nueva ya lo prueban los casos de `sincronizarTituloDeCita`); aquí cuenta el título.
    expect(conTitulo()[0]).toEqual([
      "evt_1",
      { topic: TITULO_NUEVO, startUtc: expect.any(String), durationMinutes: 30, timezone: "America/Bogota" },
    ]);
  });

  it("un cambio de consultorio (mismo doctor) también lo pone al día", async () => {
    h.recursos = recursosDe({ profesionalId: "pr_ruiz", salaId: "sa_2" });
    cargar({}, { salaId: "sa_2" });
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true, nombre: "Dr. Gómez" }]);

    await mover();

    await vi.waitFor(() => expect(conTitulo()).toHaveLength(1));
  });

  it("mover sin cambiar de doctor ni de consultorio no toca el título", async () => {
    h.recursos = recursosDe({ profesionalId: "pr_ruiz" });
    cargar({}, {});

    await mover();

    // Solo la hora: la llamada de siempre, sin título.
    await vi.waitFor(() => expect(updateMeeting).toHaveBeenCalledTimes(1));
    expect(updateMeeting.mock.calls[0]?.[1]).toEqual({ startUtc: NUEVA, durationMinutes: 30, timezone: "America/Bogota" });
    expect(conTitulo()).toHaveLength(0);
  });

  it("si el conector falla, mover igual responde y la cita queda movida", async () => {
    h.falloDelConector = new Error("Google no responde");
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});

    const resultado = await mover({ profesionalId: "pr_gomez" });

    expect(resultado.booking.profesionalId).toBe("pr_gomez");
    expect(resultado.anteriorUtc).toBe(ANTES);
    expect(falsa.de(schema.booking, "update")).toHaveLength(1);
    await vi.waitFor(() => expect(updateMeeting).toHaveBeenCalledTimes(2));
    aviso.mockRestore();
  });

  it("una cita sin evento externo no llama al conector", async () => {
    cargar({ externalRef: null, externalEventId: null }, { profesionalId: "pr_gomez", externalRef: null, externalEventId: null });

    await mover({ profesionalId: "pr_gomez" });
    await new Promise((r) => setTimeout(r, 20));

    expect(bindConnector).not.toHaveBeenCalled();
    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("una cita del Laboratorio jamás llega al conector", async () => {
    cargar({ isTest: true }, { profesionalId: "pr_gomez", isTest: true });

    await mover({ profesionalId: "pr_gomez" });
    await new Promise((r) => setTimeout(r, 20));

    expect(bindConnector).not.toHaveBeenCalled();
    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("con el modo apagado se mueve por el camino de hoy y no hay llamadas nuevas", async () => {
    h.ajustes = { ...ajustes, agendarPorProfesional: false } as unknown as CalendarSettings;
    h.bandera = false;
    cargar({}, { profesionalId: "pr_gomez" });

    await mover({ profesionalId: "pr_gomez" });
    await new Promise((r) => setTimeout(r, 20));

    // La única llamada es la de la hora, como antes de esta corrección.
    expect(updateMeeting).toHaveBeenCalledTimes(1);
    expect(conTitulo()).toHaveLength(0);
  });
});
