import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — Guardar un doctor: lo que NO atiende reemplaza el conjunto, y cambiar
 * sus especialidades no le quita el lugar ni el peso en las que conserva.
 */
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { crearProfesional, editarProfesional } from "@/server/agenda/profesionales/profesionales";

const actor = {
  userId: "u_1", memberId: "mem_1", organizationId: "org_1", role: "owner", politica: politicaDelRol("owner"),
} as SessionContext;
const enlace = (profesionalId: string, especialidadId: string, orden: number, peso = 1) => ({
  organizationId: "org_1", profesionalId, especialidadId, orden, peso,
});
const excluido = (servicioId: string, profesionalId = "prof_1") => ({ organizationId: "org_1", profesionalId, servicioId });
const editar = (cambios: Parameters<typeof editarProfesional>[2]) => editarProfesional(actor, "prof_1", cambios);
const enlacesEscritos = (op?: "insert" | "update" | "delete") => falsa.de(schema.profesionalEspecialidad, op);
const exclusionesEscritas = (op?: "insert" | "update" | "delete") => falsa.de(schema.profesionalServicioExcluido, op);

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.profesional, [{ id: "prof_1", nombre: "Dra. Ruiz", orden: 1, activo: true, memberId: null }]);
  falsa.con(schema.especialidad, [{ id: "esp_a" }, { id: "esp_b" }]);
  falsa.con(schema.servicio, [{ id: "srv_1" }, { id: "srv_2" }]);
  falsa.con(schema.profesionalEspecialidad, [
    enlace("prof_1", "esp_a", 4, 60), enlace("prof_2", "esp_a", 9), enlace("prof_2", "esp_b", 2), enlace("prof_3", "esp_b", 3),
  ]);
});

describe("especialidades: solo se escribe la diferencia", () => {
  it("079 PF3 editar especialidades conserva orden y peso", async () => {
    expect((await editar({ especialidadIds: ["esp_a", "esp_b"] })).ok).toBe(true);
    // El enlace con esp_a no se borra ni se actualiza: sigue con orden 4 y peso 60.
    expect(enlacesEscritos("delete")).toEqual([]);
    expect(enlacesEscritos("update")).toEqual([]);
    expect(enlacesEscritos("insert").map((e) => e.valores)).toEqual([[enlace("prof_1", "esp_b", 4)]]);
  });

  it("079 PF3 un enlace nuevo entra al final con peso 1", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_b" }, { id: "esp_c" }]);
    expect((await crearProfesional(actor, { nombre: "Dr. Nuevo", especialidadIds: ["esp_b", "esp_c"] })).ok).toBe(true);
    const [insertado] = enlacesEscritos("insert");
    // esp_b ya tiene un 3 (va al 4); esp_c está vacía (empieza en 1).
    expect(insertado?.valores).toEqual([
      { ...enlace("prof_1", "esp_b", 4), profesionalId: expect.any(String) },
      { ...enlace("prof_1", "esp_c", 1), profesionalId: expect.any(String) },
    ]);
  });

  it("quitar una especialidad borra solo su enlace", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_b" }]);
    expect((await editar({ especialidadIds: ["esp_b"] })).ok).toBe(true);
    expect(enlacesEscritos("delete")).toHaveLength(1);
    expect(enlacesEscritos("insert").map((e) => e.valores)).toEqual([[enlace("prof_1", "esp_b", 4)]]);
  });

  it("sin especialidadIds ni serviciosExcluidos no se toca ninguna de las dos tablas", async () => {
    expect((await editar({ nombre: "Dra. Ruiz M." })).ok).toBe(true);
    expect(enlacesEscritos()).toEqual([]);
    expect(exclusionesEscritas()).toEqual([]);
  });
});

describe("serviciosExcluidos", () => {
  it("079 ES5 serviciosExcluidos reemplaza el conjunto", async () => {
    expect((await editar({ serviciosExcluidos: ["srv_1"] })).ok).toBe(true);
    expect((await editar({ serviciosExcluidos: ["srv_2"] })).ok).toBe(true);
    // Cada vez: borra lo que hubiera e inserta lo nuevo. Al final, solo srv_2.
    expect(exclusionesEscritas().map((e) => [e.op, e.valores])).toEqual([
      ["delete", undefined], ["insert", [excluido("srv_1")]],
      ["delete", undefined], ["insert", [excluido("srv_2")]],
    ]);
  });

  it("[] lo deja atendiendo todo", async () => {
    expect((await editar({ serviciosExcluidos: [] })).ok).toBe(true);
    expect(exclusionesEscritas().map((e) => e.op)).toEqual(["delete"]);
  });

  it("también al crear", async () => {
    expect((await crearProfesional(actor, { nombre: "Dr. Nuevo", especialidadIds: [], serviciosExcluidos: ["srv_1"] })).ok).toBe(true);
    expect(exclusionesEscritas("insert").map((e) => e.valores)).toEqual([
      [{ organizationId: "org_1", profesionalId: expect.any(String), servicioId: "srv_1" }],
    ]);
  });

  it("079 RG2 un servicio de otra organización cuenta como inexistente al excluir", async () => {
    // La consulta va por organización: el ajeno no aparece entre las filas.
    expect(await editar({ serviciosExcluidos: ["srv_de_otra"] })).toEqual({ ok: false, error: "servicio_invalido" });
    expect(await crearProfesional(actor, { nombre: "Dr. Nuevo", especialidadIds: [], serviciosExcluidos: ["srv_1", "srv_de_otra"] }))
      .toEqual({ ok: false, error: "servicio_invalido" });
    expect(falsa.escrituras).toEqual([]);
  });
});
