import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServicioDto } from "@/lib/agenda-profesionales";

/**
 * 079 — Lo que la agenda del personal recibe de cada tipo de cita:
 * `GET /api/calendar/availability` → `opciones` (contrato § 3.1). La base, el
 * motor, el catálogo y las banderas se simulan: se prueba lo que la ruta arma.
 */

const h = vi.hoisted(() => ({
  modo: true,
  servicios: [] as unknown[],
  profesionales: [] as unknown[],
  lecturas: { servicios: 0, profesionales: 0 },
  ajustes: [] as unknown[],
  preferido: null as unknown,
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({
    userId: "u_1", memberId: "mem_1", organizationId: "org_1", role: "owner", politica: { "negocio.configurar": "organizacion" },
  }),
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/acceso", () => ({
  contactoLegible: async () => true,
  conversacionLegible: async () => true,
}));
// Sin `importOriginal`: `settings.ts` y `modo.ts` se importan entre sí.
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({
    timezone: "America/Bogota", connector: "enlace-fijo", googleMeetPorDefecto: false,
    slotMinutes: 30, agendarPorProfesional: h.modo,
  }),
  upsertSettings: async (_org: string, cambios: unknown) => {
    h.ajustes.push(cambios);
    return cambios;
  },
  CalendarSettingsError: class CalendarSettingsError extends Error {},
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/availability", () => ({ computeAvailability: async () => [] }));
vi.mock("@/server/agenda/sede", () => ({ sedesActivas: async () => [] }));
vi.mock("@/server/agenda/queries", () => ({ getBookingById: async () => null }));
vi.mock("@/server/branding", () => ({ getBranding: async () => ({ currency: "COP" }) }));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async () => ({ huecos: [], preferido: h.preferido, motivoVacio: null }),
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async () => {
    h.lecturas.servicios++;
    return h.servicios;
  },
  servicioPredeterminado: async () => h.servicios[0] ?? null,
}));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({
  listarProfesionales: async () => {
    h.lecturas.profesionales++;
    return h.profesionales;
  },
}));

import { schema } from "@/lib/db";
import { GET } from "@/app/api/calendar/availability/route";
import { PUT } from "@/app/api/calendar/settings/route";
import { falsa } from "./helpers/db-falsa-075";

const SONRISA = { id: "esp_sonrisa", nombre: "Diseño de sonrisa" };
const ORTODONCIA = { id: "esp_orto", nombre: "Ortodoncia" };

const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});
const doctor = (id: string, orden: number, especialidades: { id: string; nombre: string; orden: number }[], serviciosExcluidos: string[] = []) => ({
  id, nombre: `Dr. ${id}`, orden, activo: true, sedes: [], cuenta: null, solicitudPendiente: false,
  especialidades: especialidades.map((e) => ({ ...e, peso: 1 })), serviciosExcluidos,
});

const opciones = async () =>
  (await (await GET(new Request("http://localhost/api/calendar/availability"))).json()).opciones;

beforeEach(() => {
  h.modo = true;
  h.lecturas = { servicios: 0, profesionales: 0 };
  h.ajustes = [];
  h.preferido = null;
  h.servicios = [
    servicio("srv_libre", { predeterminado: true }),
    servicio("srv_resina", { especialidad: SONRISA }),
    servicio("srv_orto", { especialidad: ORTODONCIA }),
  ];
  h.profesionales = [
    doctor("prof_ruiz", 1, [{ ...SONRISA, orden: 2 }]),
    doctor("prof_gomez", 2, [{ ...SONRISA, orden: 1 }]),
    doctor("prof_perez", 3, [{ ...ORTODONCIA, orden: 1 }], ["srv_libre"]),
  ];
});

describe("GET /api/calendar/availability → opciones", () => {
  it("079 ES7 cada tipo lista solo a los doctores que lo atienden, en su orden", async () => {
    const { servicios, profesionales } = await opciones();
    const por = Object.fromEntries(servicios.map((s: { id: string }) => [s.id, s]));
    // En su especialidad Gómez va antes; en el tipo sin especialidad vale el orden general.
    expect(por.srv_resina).toMatchObject({ especialidad: SONRISA, profesionalIds: ["prof_gomez", "prof_ruiz"] });
    expect(por.srv_orto).toMatchObject({ especialidad: ORTODONCIA, profesionalIds: ["prof_perez"] });
    expect(por.srv_libre).toMatchObject({ especialidad: null, profesionalIds: ["prof_ruiz", "prof_gomez"] });
    // La lista de doctores sigue siendo la de todos los activos.
    expect(profesionales.map((p: { id: string }) => p.id)).toEqual(["prof_ruiz", "prof_gomez", "prof_perez"]);
    // Cada catálogo se lee una sola vez.
    expect(h.lecturas).toEqual({ servicios: 1, profesionales: 1 });
  });

  it("079 TC1 recepción recibe precio, sesiones y moneda", async () => {
    h.servicios = [
      servicio("srv_resina", { precioCentavos: 180_000_000, sesiones: 2 }),
      // Oculto al agente, no a recepción.
      servicio("srv_oculto", { ocultoAlAgente: true, agendablePorAgente: false }),
    ];
    const r = await opciones();
    expect(r.moneda).toBe("COP");
    expect(r.servicios).toMatchObject([
      { id: "srv_resina", precioCentavos: 180_000_000, sesiones: 2 },
      { id: "srv_oculto", precioCentavos: null, sesiones: null },
    ]);
  });

  it("con el interruptor apagado no se lee el catálogo y las listas van vacías", async () => {
    h.modo = false;
    const apagado = await opciones();
    expect(apagado).toMatchObject({ modoProfesional: false, servicios: [], profesionales: [] });
    expect(apagado).not.toHaveProperty("moneda");
    expect(h.lecturas).toEqual({ servicios: 0, profesionales: 0 });
  });
});

describe("la regla de a quién se ofrece una hora", () => {
  const guardar = (reglaProfesional: string) =>
    PUT(new Request("http://localhost/api/calendar/settings", { method: "PUT", body: JSON.stringify({ reglaProfesional }) }));

  it("079 PF7 la regla acepta azar y reparto y una desconocida se degrada a orden", async () => {
    for (const regla of ["azar", "reparto"]) expect((await guardar(regla)).status).toBe(200);
    expect(h.ajustes).toMatchObject([{ reglaProfesional: "azar" }, { reglaProfesional: "reparto" }]);
    expect((await guardar("loteria")).status).toBe(422);
    expect(h.ajustes).toHaveLength(2);

    // Lo que ya esté guardado en la base, leído de verdad.
    const { getSettings } = await vi.importActual<typeof import("@/server/agenda/settings")>("@/server/agenda/settings");
    const leida = async (reglaProfesional: string) => {
      falsa.con(schema.calendarSettings, [{ weeklyHours: {}, connector: "enlace-fijo", reglaProfesional }]);
      return (await getSettings("org_1")).reglaProfesional;
    };
    expect([await leida("azar"), await leida("reparto"), await leida("loteria")]).toEqual(["azar", "reparto", "orden"]);
  });
});

describe("GET /api/calendar/availability → preferido", () => {
  it("079 PF2 la disponibilidad devuelve el origen del doctor anterior", async () => {
    h.preferido = { id: "prof_gomez", nombre: "Dr. Gómez", motivo: "habitual", origen: "ultima_cita" };
    const res = await GET(new Request("http://localhost/api/calendar/availability?contactId=ct_1"));
    expect((await res.json()).preferido).toEqual(h.preferido);
  });
});
