import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — Lo que la carga del motor añade: el lugar y el peso de cada doctor para
 * el tipo que se consulta, y lo que no atiende. `armarProfesionalesMotor` es
 * pura; `cargarEntrada` lee con la base de mentira.
 */
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { armarProfesionalesMotor, cargarEntrada } from "@/server/agenda/profesionales/carga";

const ruiz = { id: "prof_ruiz", nombre: "Dra. Ruiz", orden: 1 };
const gomez = { id: "prof_gomez", nombre: "Dr. Gómez", orden: 2 };
const enlaces = [
  { profesionalId: ruiz.id, especialidadId: "esp_a", orden: 2, peso: 30 },
  { profesionalId: gomez.id, especialidadId: "esp_a", orden: 1, peso: 70 },
  { profesionalId: ruiz.id, especialidadId: "esp_b", orden: 7, peso: 5 },
];
const armar = (cambios: Partial<Parameters<typeof armarProfesionalesMotor>[0]> = {}) =>
  armarProfesionalesMotor({ profesionales: [ruiz, gomez], enlaces, excluidos: [], especialidadId: "esp_a", ...cambios });

describe("armarProfesionalesMotor", () => {
  it("079 PF3 el orden efectivo es el de la especialidad del tipo", () => {
    expect(armar()).toEqual([
      { id: ruiz.id, nombre: "Dra. Ruiz", orden: 2, peso: 30, especialidadIds: ["esp_a", "esp_b"], serviciosExcluidos: [] },
      { id: gomez.id, nombre: "Dr. Gómez", orden: 1, peso: 70, especialidadIds: ["esp_a"], serviciosExcluidos: [] },
    ]);
  });

  it("un tipo sin especialidad usa el orden general y peso 1", () => {
    expect(armar({ especialidadId: null }).map((p) => [p.id, p.orden, p.peso])).toEqual([[ruiz.id, 1, 1], [gomez.id, 2, 1]]);
  });

  it("quien no tiene la especialidad conserva su orden general", () => {
    expect(armar({ especialidadId: "esp_b" }).map((p) => [p.id, p.orden, p.peso])).toEqual([[ruiz.id, 7, 5], [gomez.id, 2, 1]]);
  });

  it("un lugar 0 en la especialidad vale 0 y un peso 0 vale 0: no caen al general", () => {
    const [p] = armar({ enlaces: [{ profesionalId: ruiz.id, especialidadId: "esp_a", orden: 0, peso: 0 }] });
    expect([p?.orden, p?.peso]).toEqual([0, 0]);
  });

  it("lo excluido por otro doctor no se le pega a este", () => {
    const [r, g] = armar({ excluidos: [{ profesionalId: gomez.id, servicioId: "srv_1" }] });
    expect([r?.serviciosExcluidos, g?.serviciosExcluidos]).toEqual([[], ["srv_1"]]);
  });
});

describe("cargarEntrada", () => {
  beforeEach(() => {
    falsa.reset();
    falsa.con(schema.servicio, [{
      id: "srv_1", duracionMinutos: 60, especialidadId: "esp_a", equipamientoRequerido: null, activo: true,
    }]);
    falsa.con(schema.profesional, [{ ...ruiz, activo: true }, { ...gomez, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, enlaces);
  });
  const cargar = () => cargarEntrada("org_1", {
    servicioId: "srv_1", fromISO: "2026-12-21", toISO: "2026-12-21",
    now: new Date("2026-12-20T12:00:00Z"), settings: { ...DEFAULT_CALENDAR_SETTINGS, timezone: "America/Bogota" },
  });

  it("079 ES5 las exclusiones de ese tipo llegan al motor", async () => {
    falsa.con(schema.profesionalServicioExcluido, [{ profesionalId: ruiz.id, servicioId: "srv_1" }]);
    const r = await cargar();
    expect(r?.entrada.profesionales.map((p) => [p.id, p.orden, p.peso, p.serviciosExcluidos])).toEqual([
      [ruiz.id, 2, 30, ["srv_1"]],
      [gomez.id, 1, 70, []],
    ]);
  });

  it("los consultorios del tipo llegan al motor", async () => {
    expect((await cargar())?.entrada.servicio.salaIds).toBeUndefined();
    falsa.con(schema.servicio, [{
      id: "srv_1", duracionMinutos: 60, especialidadId: "esp_a", equipamientoRequerido: null, activo: true, salaIds: ["sala_2"],
    }]);
    expect((await cargar())?.entrada.servicio).toMatchObject({ id: "srv_1", salaIds: ["sala_2"] });
  });
});
