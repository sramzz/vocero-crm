import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 080 R6 — El cerebro no se entera de los consultorios: aunque el motor ya los
 * nombre, ni `GET /api/bot/availability` ni `POST /api/bot/bookings` ganan una
 * sola llave. Banderas y modo, simulados (regla 5); la base, de mentira (regla 4).
 */

const h = vi.hoisted(() => ({ creaciones: [] as Record<string, unknown>[], ofertas: [] as unknown[] }));

const HORA = "2026-12-22T15:00:00.000Z";
const HUECO = {
  startUtc: HORA, endUtc: "2026-12-22T15:30:00.000Z", label: "mar 22 dic, 10:00",
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sd_poblado", nombre: "Poblado" },
  salaId: "sa_c1", sala: { id: "sa_c1", nombre: "Consultorio 1" }, motivo: "orden",
};

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/bot/auth", () => ({ requireBotKey: () => null, resolveInstanceOrg: async () => "org_1" }));
vi.mock("@/lib/db", async (importOriginal) => {
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...(await importOriginal<typeof import("@/lib/db")>()), getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({
    weeklyHours: { tue: [{ start: "08:00", end: "18:00" }] }, slotMinutes: 30, bufferMinutes: 0, minNoticeHours: 0,
    maxDaysAhead: 7, timezone: "America/Bogota", connector: "enlace-fijo", meetingLink: null, agendarPorProfesional: true,
  }),
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => true }));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async () => [{
    id: "sv_val", nombre: "Valoración", descripcion: null, duracionMinutos: 30, especialidad: null, equipamientoRequerido: null,
    agendablePorAgente: true, predeterminado: true, activo: true, orden: 0, precioCentavos: null, sesiones: null, salaIds: null,
    ocultoAlAgente: false,
  }],
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async () => ({ huecos: [HUECO], preferido: null, motivoVacio: null }),
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  replaceOffers: async (_org: string, _conversacion: string, ofertas: unknown[]) => void h.ofertas.push(...ofertas),
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createSessionBooking: async (input: Record<string, unknown>) => {
    h.creaciones.push(input);
    return {
      // La fila de la cita sí guarda la sala: nada de ella sale por aquí.
      booking: { id: "bk_1", calendarSyncPending: false, incluyeGoogleMeet: null, salaId: "sa_c1" },
      meetingLink: null, linkPending: false, label: "mar 22 dic, 10:00",
      recursos: {
        agenda: { id: "pr_ruiz", name: "Dra. Ruiz" }, servicio: { id: "sv_val", name: "Valoración" },
        lugar: { name: "Poblado", address: null, mapsUrl: null },
      },
    };
  },
}));

const { GET } = await import("@/app/api/bot/availability/route");
const { POST } = await import("@/app/api/bot/bookings/route");

/** Todas las llaves de un JSON, a cualquier profundidad. */
function llaves(valor: unknown): string[] {
  if (typeof valor !== "object" || valor === null) return [];
  return Object.entries(valor).flatMap(([llave, v]) => [...(Array.isArray(valor) ? [] : [llave]), ...llaves(v)]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T15:00:00.000Z"));
  falsa.reset();
  falsa.con(schema.conversation, [{ id: "cv_1", contactId: "ct_1" }]);
  h.creaciones = [];
  h.ofertas = [];
  return () => vi.useRealTimers();
});

describe("080 R6 las respuestas del cerebro no ganan llaves", () => {
  it("080 R6 las respuestas del cerebro no ganan llaves: availability", async () => {
    const res = await GET(new Request("http://crm.test/api/bot/availability?conversationId=cv_1"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { slots: Record<string, unknown>[] };
    expect(json.slots).toHaveLength(1);
    expect(Object.keys(json.slots[0]!).sort()).toEqual(
      ["agenda", "dayIso", "dayLabel", "endUtc", "label", "lugar", "startUtc", "time"]
    );
    expect(llaves(json)).not.toContain("sala");
    expect(llaves(json)).not.toContain("salaId");
    // Ni la oferta que se guarda.
    expect(llaves(h.ofertas)).not.toContain("salaId");
  });

  it("080 R6 las respuestas del cerebro no ganan llaves: bookings", async () => {
    const res = await POST(new Request("http://crm.test/api/bot/bookings", {
      method: "POST", headers: { "content-type": "application/json" },
      // Y una sala en el cuerpo no llega a la reserva: el cerebro no la elige.
      body: JSON.stringify({ conversationId: "cv_1", startUtc: HORA, salaId: "sa_c1" }),
    }));
    expect(res.status).toBe(201);
    const json = (await res.json()) as unknown;
    expect(llaves(json)).not.toContain("sala");
    expect(llaves(json)).not.toContain("salaId");
    expect(h.creaciones).toHaveLength(1);
    expect(h.creaciones[0]).not.toHaveProperty("salaId");
  });
});
