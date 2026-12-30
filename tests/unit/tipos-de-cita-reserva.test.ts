import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — Reservar respeta quién atiende cada tipo de cita. `resolverRecursos`
 * con la base y la fachada del motor simuladas (patrón de
 * `profesionales-reserva.test.ts`).
 */
const h = vi.hoisted(() => ({ consultas: [] as Record<string, unknown>[] }));

vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  buscarHueco: async (_org: string, startUtc: string, consulta: Record<string, unknown>) => {
    h.consultas.push(consulta);
    return {
      startUtc, endUtc: "2026-12-21T16:00:00.000Z", label: "lun 21 dic, 10:00",
      profesional: { id: "prof_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sede_1", nombre: "Poblado" },
      salaId: "sala_1", motivo: "pedido",
    };
  },
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({}) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { quienesPueden, resolverRecursos, type EntradaDeReasignacion } from "@/server/agenda/profesionales/reserva";
import { BookingError } from "@/server/agenda/service";

const resina = {
  id: "srv_resina", duracionMinutos: 60, especialidadId: "esp_sonrisa", equipamientoRequerido: null,
  agendablePorAgente: true, activo: true,
};
const reservar = (extra: Partial<Parameters<typeof resolverRecursos>[0]> = {}) =>
  resolverRecursos({
    organizationId: "org_1", startUtc: "2026-12-21T15:00:00.000Z", servicioId: resina.id, profesionalId: "prof_ruiz",
    sedeId: null, contactId: "ct_1", porAgente: false, settings: { bufferMinutes: 10 } as CalendarSettings,
    ...extra,
  });
const fallo = (promesa: Promise<unknown>) => promesa.then(() => null, (e: unknown) => e);

beforeEach(() => {
  falsa.reset();
  h.consultas = [];
  falsa.con(schema.servicio, [resina]);
  falsa.con(schema.profesional, [{ activo: true }]);
  falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "esp_sonrisa" }]);
});

describe("resolverRecursos — quién atiende el tipo", () => {
  it("079 ES5 reservar con un doctor que lo tiene excluido se rechaza", async () => {
    falsa.con(schema.profesionalServicioExcluido, [{ servicioId: resina.id }]);
    const error = await fallo(reservar());
    expect(error).toBeInstanceOf(BookingError);
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    // Se decide antes de buscar la hora.
    expect(h.consultas).toEqual([]);
  });

  it("con otro tipo excluido, este se reserva", async () => {
    falsa.con(schema.profesionalServicioExcluido, [{ servicioId: "srv_otro" }]);
    await expect(reservar()).resolves.toMatchObject({ profesionalId: "prof_ruiz", servicioId: resina.id });
    expect(h.consultas).toHaveLength(1);
  });

  it("un doctor desactivado no atiende ninguno", async () => {
    falsa.con(schema.profesional, [{ activo: false }]);
    expect(await fallo(reservar())).toMatchObject({ code: "invalid" });
    expect(h.consultas).toEqual([]);
  });
});

describe("quienesPueden — dónde se puede hacer el tipo", () => {
  const sala = (id: string, orden: number) => ({ id, sedeId: "sede_1", orden, equipamiento: [], limpiezaMinutos: 10 });
  const entrada = (salaIds: string[] | null): EntradaDeReasignacion => ({
    servicio: { id: resina.id, duracionMinutos: 60, especialidadId: null, equipamientoRequerido: null, salaIds },
    profesionales: [], franjas: [], salas: [sala("sala_1", 1), sala("sala_2", 2), sala("sala_3", 3)],
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [], horarioNegocio: {}, timezone: "America/Bogota",
  });
  const cita = {
    scheduledAt: new Date("2026-12-21T15:00:00.000Z"), duracionMinutos: 60, sedeId: "sede_1", profesionalId: "prof_ruiz", salaId: "sala_2",
  };

  it("079 TC3 al reasignar solo se ofrecen salas que sirven para el tipo", () => {
    expect(quienesPueden(entrada(["sala_2"]), cita).salaIds).toEqual([]);
    expect(quienesPueden(entrada(["sala_2", "sala_3"]), cita).salaIds).toEqual(["sala_3"]);
    expect(quienesPueden(entrada(null), cita).salaIds).toEqual(["sala_1", "sala_3"]);
  });
});

describe("resolverRecursos — un tipo oculto al agente", () => {
  const oculta = { ...resina, agendablePorAgente: false, ocultoAlAgente: true };

  it("079 AN2 el agente no reserva un tipo oculto", async () => {
    falsa.con(schema.servicio, [oculta]);
    // No dice que lo agenda el personal: para el agente ese tipo no existe.
    expect(await fallo(reservar({ porAgente: true }))).toMatchObject({ code: "invalid", message: "Ese servicio no existe." });
    expect(h.consultas).toEqual([]);
  });

  it("079 TC4 el personal sí reserva un tipo oculto", async () => {
    falsa.con(schema.servicio, [oculta]);
    await expect(reservar()).resolves.toMatchObject({ servicioId: resina.id });
    expect(h.consultas).toHaveLength(1);
  });
});
