import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfesionalDto, ServicioDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T36 — Lo que el cerebro lee del catálogo: las agendas (profesionales
 * activos), los servicios activos y el habitual del contacto (contrato § 1.1).
 * La base es de mentira (regla 4); banderas y modo, simulados (regla 5).
 */

const h = vi.hoisted(() => ({
  modo: true,
  profesionales: [] as unknown[],
  servicios: [] as unknown[],
  pidioInactivos: [] as boolean[],
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/profesionales/modo", () => ({
  modoProfesional: async () => h.modo,
}));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({
  listarProfesionales: async (_org: string, o: { incluirInactivos: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivos);
    return h.profesionales;
  },
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async (_org: string, o: { incluirInactivos: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivos);
    return h.servicios;
  },
}));

import { catalogoParaCerebro, descripcionDeAgenda } from "@/server/agenda/profesionales/contexto";

const doctor = (id: string, nombre: string, esp: string[], sedes: string[]): ProfesionalDto => ({
  id, nombre, orden: 0, activo: true, solicitudPendiente: false, cuenta: null,
  especialidades: esp.map((n) => ({ id: `esp_${n}`, nombre: n })),
  sedes: sedes.map((n) => ({ id: `sede_${n}`, nombre: n })),
});
const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  ...extra,
});

beforeEach(() => {
  falsa.reset();
  h.modo = true;
  h.profesionales = [];
  h.servicios = [];
  h.pidioInactivos = [];
});

describe("descripcionDeAgenda", () => {
  it("075 N1 la descripción de la agenda lleva especialidades y sedes", () => {
    expect(descripcionDeAgenda(["Endodoncia", "Diseño de sonrisa"], ["Poblado"])).toBe(
      "Endodoncia, Diseño de sonrisa · Poblado"
    );
    expect(descripcionDeAgenda(["Odontología general"], ["Poblado", "Laureles"])).toBe(
      "Odontología general · Poblado, Laureles"
    );
  });

  it("sin especialidades ni sedes es una cadena vacía, nunca null", () => {
    expect(descripcionDeAgenda([], [])).toBe("");
  });

  it("solo especialidades: sin el separador; solo sedes: el separador por delante", () => {
    expect(descripcionDeAgenda(["Endodoncia"], [])).toBe("Endodoncia");
    expect(descripcionDeAgenda([], ["Poblado"])).toBe("· Poblado");
  });
});

describe("catalogoParaCerebro", () => {
  it("con el modo apagado es null y ni se toca el catálogo", async () => {
    h.modo = false;
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", [], [])];
    expect(await catalogoParaCerebro("org_1", "ct_1")).toBeNull();
    expect(h.pidioInactivos).toEqual([]);
    expect(falsa.escrituras).toEqual([]);
  });

  it("pide solo los activos, de los dos catálogos", async () => {
    await catalogoParaCerebro("org_1", "ct_1");
    expect(h.pidioInactivos).toEqual([false, false]);
  });

  it("agendas: id, nombre y descripción de cada profesional, en el orden recibido", async () => {
    h.profesionales = [
      doctor("pr_a", "Dra. Ruiz", ["Odontología general", "Diseño de sonrisa"], ["Poblado"]),
      doctor("pr_b", "Dr. Gómez", [], []),
    ];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.agendas).toEqual([
      { id: "pr_a", name: "Dra. Ruiz", description: "Odontología general, Diseño de sonrisa · Poblado" },
      { id: "pr_b", name: "Dr. Gómez", description: "" },
    ]);
  });

  it("servicios: las llaves del contrato; bookable viene de agendablePorAgente y default de predeterminado", async () => {
    h.servicios = [
      servicio("sv_v", { nombre: "Valoración", descripcion: "Primera visita.", duracionMinutos: 30, predeterminado: true }),
      servicio("sv_e", { nombre: "Endodoncia", descripcion: null, duracionMinutos: 90, agendablePorAgente: false }),
      servicio("sv_x", { nombre: "Limpieza", descripcion: "   " }),
    ];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.servicios).toEqual([
      { id: "sv_v", name: "Valoración", description: "Primera visita.", durationMinutes: 30, bookable: true, default: true },
      { id: "sv_e", name: "Endodoncia", description: null, durationMinutes: 90, bookable: false, default: false },
      { id: "sv_x", name: "Limpieza", description: null, durationMinutes: 30, bookable: true, default: false },
    ]);
  });

  it("agendaHabitual: el profesional que atendió al contacto, solo id y nombre", async () => {
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", [], []), doctor("pr_b", "Dr. Gómez", [], [])];
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_a" }]);
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.agendaHabitual).toEqual({ id: "pr_a", name: "Dra. Ruiz" });
  });

  it("agendaHabitual es null sin habitual y también si el habitual ya no está entre los activos", async () => {
    h.profesionales = [doctor("pr_b", "Dr. Gómez", [], [])];
    falsa.con(schema.contact, [{ profesionalHabitualId: null }]);
    expect((await catalogoParaCerebro("org_1", "ct_1"))?.agendaHabitual).toBeNull();

    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_dado_de_baja" }]);
    expect((await catalogoParaCerebro("org_1", "ct_1"))?.agendaHabitual).toBeNull();

    falsa.con(schema.contact, []);
    expect((await catalogoParaCerebro("org_1", "ct_inexistente"))?.agendaHabitual).toBeNull();
  });

  it("sin catálogo cargado sigue siendo un objeto con listas vacías (no null): el modo está encendido", async () => {
    expect(await catalogoParaCerebro("org_1", "ct_1")).toEqual({ agendas: [], servicios: [], agendaHabitual: null });
  });
});
