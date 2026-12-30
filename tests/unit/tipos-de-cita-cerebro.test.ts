import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServicioDto } from "@/lib/agenda-profesionales";

/**
 * 079 — Lo que el cerebro sabe de los tipos de cita (contrato § 4): los que el
 * negocio le ocultó no existen para él, y precio, sesiones y consultorios no
 * viajan nunca. El catálogo, el motor y las banderas se simulan.
 */
const h = vi.hoisted(() => ({
  servicios: [] as unknown[],
  consultas: [] as unknown[],
  ofertas: [] as unknown[],
  reemplazos: 0,
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => true }));
vi.mock("@/server/bot/auth", () => ({ requireBotKey: () => null, resolveInstanceOrg: async () => "org_1" }));
vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return {
    ...original,
    getSettings: async () => ({ ...original.DEFAULT_CALENDAR_SETTINGS, timezone: "America/Bogota", agendarPorProfesional: true }),
  };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/recordatorios/estado", () => ({ recordatoriosEnviadosParaBot: async () => [] }));
vi.mock("@/server/agenda/profesionales/servicios", () => ({ listarServicios: async () => h.servicios }));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({ listarProfesionales: async () => [] }));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  huecosProfesional: async (_org: string, consulta: unknown) => {
    h.consultas.push(consulta);
    return { huecos: [], preferido: null, motivoVacio: null };
  },
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => h.ofertas,
  replaceOffers: async () => {
    h.reemplazos++;
  },
}));

import { schema } from "@/lib/db";
import { GET } from "@/app/api/bot/availability/route";
import { catalogoParaCerebro, ofertaVigenteDe } from "@/server/agenda/profesionales/contexto";
import { falsa } from "./helpers/db-falsa-075";

const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 60, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});
const detalles = { precioCentavos: 180_000_000, sesiones: 7, salaIds: ["sala_2"] };
const catalogo = async () => (await catalogoParaCerebro("org_1", "ct_1"))!;
const pedirHoras = async (servicioId: string) =>
  (await GET(new Request(`http://crm.test/api/bot/availability?conversationId=cv_1&servicioId=${servicioId}`))).json();

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.conversation, [{ id: "cv_1", contactId: "ct_1" }]);
  h.consultas = [];
  h.ofertas = [];
  h.reemplazos = 0;
  h.servicios = [
    servicio("srv_resina", { ...detalles, especialidad: { id: "esp_sonrisa", nombre: "Diseño de sonrisa" } }),
    servicio("srv_oculto", { ...detalles, agendablePorAgente: false, ocultoAlAgente: true }),
  ];
});

describe("GET /api/bot/context → booking.servicios", () => {
  it("079 AN2 un tipo oculto no sale en el contexto", async () => {
    const { servicios } = await catalogo();
    expect(servicios.map((s) => s.id)).toEqual(["srv_resina"]);
    // La especialidad de la 077 se sigue escribiendo en los que quedan.
    expect(servicios[0]?.especialidad).toEqual({ id: "esp_sonrisa", name: "Diseño de sonrisa" });
  });

  it("079 AN1 ni precio ni sesiones ni salas viajan al cerebro", async () => {
    expect(JSON.stringify(await catalogo())).not.toMatch(/precio|sesiones|sala|180000000|oculto/i);
    expect(JSON.stringify(await pedirHoras("srv_resina"))).not.toMatch(/precio|sesiones|sala|180000000|oculto|moneda/i);
  });

  it("079 RG6 las llaves de un servicio en el contexto no cambian", async () => {
    const { components } = JSON.parse(readFileSync("docs/openapi.json", "utf8")) as {
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
    };
    const { servicios } = await catalogo();
    expect(Object.keys(servicios[0]!).sort()).toEqual(Object.keys(components.schemas.ServicioEnContexto!.properties).sort());
  });

  it("079 AN2 ofertaVigente es null si el tipo está oculto", async () => {
    const { servicios } = await catalogo();
    const ahora = new Date("2026-12-20T12:00:00Z");
    const oferta = (servicioId: string) => [{ startUtc: "2026-12-21T15:00:00.000Z", servicioId }];
    expect(ofertaVigenteDe(oferta("srv_oculto"), servicios, ahora)).toBeNull();
    expect(ofertaVigenteDe(oferta("srv_resina"), servicios, ahora)).toMatchObject({ servicio: { id: "srv_resina" } });
  });
});

describe("GET /api/bot/availability", () => {
  it("079 AN2 pedir horas de un tipo oculto responde servicio_invalido", async () => {
    const r = await pedirHoras("srv_oculto");
    expect(r.slots).toEqual([]);
    expect(r.query).toMatchObject({ motivoVacio: "servicio_invalido", servicio: null });
    // Ni se calcula nada ni se toca lo que ya se le había ofrecido.
    expect(h.consultas).toEqual([]);
    expect(h.reemplazos).toBe(0);
  });

  it("uno visible se calcula como siempre", async () => {
    expect((await pedirHoras("srv_resina")).query).toMatchObject({ motivoVacio: null, servicio: { id: "srv_resina" } });
    expect(h.consultas).toHaveLength(1);
  });
});
