import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T61 — El evento de calendario cambia de título al reasignar.
 *
 * Hoy el título del evento solo se escribe al crear: si la cita pasa de la
 * Dra. Ruiz al Dr. Gómez, el calendario del dueño sigue diciendo «Dra. Ruiz».
 * `sincronizarTituloDeCita` lo corrige y, igual que cualquier efecto sobre un
 * proveedor, es best-effort: nunca lanza, y una cita del Laboratorio jamás
 * llega al conector. La base y el conector se simulan (regla 4).
 */

const h = vi.hoisted(() => ({
  ajustes: null as unknown,
  /** Cuántas sedes activas hay (el título solo lleva la sede con más de una). */
  sedesActivas: [] as unknown[],
  /** `bindConnector` lanza esto si no es null. */
  errorBind: null as unknown,
}));

const updateMeeting = vi.fn(async (..._args: unknown[]) => {});
const bindConnector = vi.fn(async (..._args: unknown[]) => {
  if (h.errorBind) throw h.errorBind;
  return {
    id: "google",
    createMeeting: async () => ({ externalId: null, joinUrl: null }),
    updateMeeting,
    deleteMeeting: async () => {},
    testConnection: async () => ({ ok: true }),
  };
});
const markConnectorAuthError = vi.fn(async () => {});

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => h.ajustes }));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: (...args: unknown[]) => bindConnector(...args),
  markConnectorAuthError: (...args: unknown[]) => markConnectorAuthError(...(args as [])),
}));
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => null,
  sedesActivas: async () => h.sedesActivas,
}));
vi.mock("@/server/agenda/availability", () => ({ findSlot: async () => null, computeAvailability: async () => [] }));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => [],
  clearOffers: async () => {},
  replaceOffers: async () => {},
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { sincronizarTituloDeCita } from "@/server/agenda/service";

const ORG = "org_1";
const INICIO = new Date("2026-12-21T15:00:00.000Z");

const ajustes = {
  timezone: "America/Bogota",
  connector: "google",
  meetingLink: null,
} as unknown as CalendarSettings;

/** Una cita real de Valoración con la Dra. Ruiz, en Google, con su evento ya creado. */
const cita = (extra: Record<string, unknown> = {}) => ({
  id: "bk_1",
  organizationId: ORG,
  kind: "session",
  status: "agendada",
  isTest: false,
  contactId: "ct_1",
  titulo: null,
  scheduledAt: INICIO,
  durationMinutes: 30,
  connector: "google",
  externalRef: "evt_1",
  externalEventId: "evt_1",
  calendarSyncPending: false,
  sedeId: "sd_poblado",
  profesionalId: "pr_gomez",
  salaId: "sa_1",
  servicioId: "sv_val",
  ...extra,
});

beforeEach(() => {
  falsa.reset();
  updateMeeting.mockClear();
  bindConnector.mockClear();
  markConnectorAuthError.mockClear();
  h.ajustes = ajustes;
  h.sedesActivas = [];
  h.errorBind = null;
  falsa.con(schema.booking, [cita()]);
  falsa.con(schema.contact, [{ name: "Marta" }]);
  falsa.con(schema.profesional, [{ nombre: "Dr. Gómez" }]);
  falsa.con(schema.sala, [{ nombre: "Consultorio 1" }]);
  falsa.con(schema.servicio, [{ nombre: "Valoración" }]);
  falsa.con(schema.sede, [{ nombre: "Poblado" }]);
});

describe("sincronizarTituloDeCita", () => {
  it("075 V3 reasignar cambia el título del evento", async () => {
    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(bindConnector).toHaveBeenCalledWith(ORG, "google", ajustes);
    expect(updateMeeting).toHaveBeenCalledTimes(1);
    // El título lleva al doctor nuevo y el consultorio; la hora y la duración son las de la cita.
    expect(updateMeeting).toHaveBeenCalledWith("evt_1", {
      topic: "Valoración — Marta · Dr. Gómez · Consultorio 1",
      startUtc: INICIO.toISOString(),
      durationMinutes: 30,
      timezone: "America/Bogota",
    });
  });

  it("con más de una sede, el título también lleva la sede (como en Citas)", async () => {
    h.sedesActivas = [{ id: "sd_poblado" }, { id: "sd_laureles" }];

    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(updateMeeting).toHaveBeenCalledWith(
      "evt_1",
      expect.objectContaining({ topic: "Valoración — Marta · Dr. Gómez · Consultorio 1 · Poblado" })
    );
  });

  it("un título escrito a mano se respeta: solo cambian los sufijos", async () => {
    falsa.con(schema.booking, [cita({ titulo: "Control de ortodoncia" })]);

    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(updateMeeting).toHaveBeenCalledWith(
      "evt_1",
      expect.objectContaining({ topic: "Control de ortodoncia · Dr. Gómez · Consultorio 1" })
    );
  });

  it("075 M6 una cita de prueba no llama al conector", async () => {
    falsa.con(schema.booking, [cita({ isTest: true })]);

    await sincronizarTituloDeCita(ORG, "bk_1");

    // Ni siquiera se resuelve cuál es el conector.
    expect(bindConnector).not.toHaveBeenCalled();
    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("una cita sin evento externo no llama a nada", async () => {
    falsa.con(schema.booking, [cita({ externalRef: null, externalEventId: null })]);

    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(bindConnector).not.toHaveBeenCalled();
    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("un evento aún por confirmar (Google sin respuesta) no se toca: el reintento lo crea con el título vigente", async () => {
    falsa.con(schema.booking, [cita({ externalRef: null, calendarSyncPending: true })]);

    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("una cita que no existe no llama a nada ni lanza", async () => {
    falsa.con(schema.booking, []);

    await expect(sincronizarTituloDeCita(ORG, "bk_fantasma")).resolves.toBeUndefined();
    expect(bindConnector).not.toHaveBeenCalled();
  });

  it("el enlace fijo (que no tiene evento) no llama a nada", async () => {
    falsa.con(schema.booking, [cita({ connector: "enlace-fijo", externalRef: null, externalEventId: null })]);

    await sincronizarTituloDeCita(ORG, "bk_1");

    expect(updateMeeting).not.toHaveBeenCalled();
  });

  it("si el conector lanza, la función no lanza y lo registra", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    updateMeeting.mockRejectedValueOnce(new Error("Google 500"));

    await expect(sincronizarTituloDeCita(ORG, "bk_1")).resolves.toBeUndefined();

    expect(updateMeeting).toHaveBeenCalledTimes(1);
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("si ni siquiera se puede resolver el conector (sin credenciales), tampoco lanza", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.errorBind = new Error("Google no está conectado");

    await expect(sincronizarTituloDeCita(ORG, "bk_1")).resolves.toBeUndefined();

    expect(updateMeeting).not.toHaveBeenCalled();
    aviso.mockRestore();
  });

  it("si falla la lectura de la cita o de los nombres, no lanza y no llama al conector", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.ajustes = null; // getSettings devolvería algo inutilizable
    falsa.con(schema.booking, [cita({ scheduledAt: "no es una fecha" })]);

    await expect(sincronizarTituloDeCita(ORG, "bk_1")).resolves.toBeUndefined();

    expect(updateMeeting).not.toHaveBeenCalled();
    aviso.mockRestore();
  });
});
