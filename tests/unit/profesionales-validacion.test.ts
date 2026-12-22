import { describe, expect, it } from "vitest";
import {
  ausenciaSchema,
  especialidadSchema,
  franjaSchema,
  franjasSchema,
  normalizarEquipamiento,
  nombreSchema,
  profesionalCrearSchema,
  profesionalEditarSchema,
  salaCrearSchema,
  salaEditarSchema,
  servicioCrearSchema,
  servicioEditarSchema,
} from "@/server/agenda/profesionales/validacion";

/** 075 T07 — Un caso válido y uno inválido por esquema, más los bordes con nombre. */

const franja = { dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_1", servicioIds: null };

describe("nombreSchema", () => {
  it("recorta y acepta hasta 80 caracteres", () => {
    expect(nombreSchema.parse("  Dra. Ruiz ")).toBe("Dra. Ruiz");
    expect(nombreSchema.safeParse("a".repeat(80)).success).toBe(true);
  });
  it("rechaza vacío y más de 80", () => {
    expect(nombreSchema.safeParse("   ").success).toBe(false);
    expect(nombreSchema.safeParse("a".repeat(81)).success).toBe(false);
  });
});

describe("especialidadSchema", () => {
  it("válido e inválido", () => {
    expect(especialidadSchema.safeParse({ nombre: "Ortodoncia" }).success).toBe(true);
    expect(especialidadSchema.safeParse({ nombre: "" }).success).toBe(false);
  });
});

describe("profesionalCrearSchema", () => {
  it("válido: con y sin cuenta", () => {
    expect(profesionalCrearSchema.safeParse({ nombre: "Dra. Ruiz", especialidadIds: ["esp_1"] }).success).toBe(true);
    expect(profesionalCrearSchema.safeParse({
      nombre: "Dra. Ruiz", especialidadIds: [], orden: 3, memberId: null,
    }).success).toBe(true);
  });
  it("inválido: repetidos, más de 20, orden fuera de rango", () => {
    expect(profesionalCrearSchema.safeParse({ nombre: "X", especialidadIds: ["a", "a"] }).success).toBe(false);
    const veintiuna = Array.from({ length: 21 }, (_, i) => `esp_${i}`);
    expect(profesionalCrearSchema.safeParse({ nombre: "X", especialidadIds: veintiuna }).success).toBe(false);
    expect(profesionalCrearSchema.safeParse({ nombre: "X", especialidadIds: [], orden: 1000 }).success).toBe(false);
    expect(profesionalCrearSchema.safeParse({ nombre: "X", especialidadIds: [], orden: -1 }).success).toBe(false);
  });
});

describe("profesionalEditarSchema", () => {
  it("todo es opcional y acepta activo", () => {
    expect(profesionalEditarSchema.safeParse({}).success).toBe(true);
    expect(profesionalEditarSchema.safeParse({ activo: false }).success).toBe(true);
  });
  it("activo debe ser booleano", () => {
    expect(profesionalEditarSchema.safeParse({ activo: "no" }).success).toBe(false);
  });
});

describe("salaCrearSchema", () => {
  it("válido", () => {
    const r = salaCrearSchema.parse({
      sedeId: "sede_1", nombre: "Consultorio 1", equipamiento: ["Rayos X"], limpiezaMinutos: null,
    });
    expect(r.limpiezaMinutos).toBeNull();
  });
  it("limpieza 120 pasa y 121 falla", () => {
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", limpiezaMinutos: 120 }).success).toBe(true);
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", limpiezaMinutos: 121 }).success).toBe(false);
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", limpiezaMinutos: -1 }).success).toBe(false);
  });
  it("máximo 10 etiquetas de hasta 40 caracteres, ninguna vacía", () => {
    const once = Array.from({ length: 11 }, (_, i) => `e${i}`);
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", equipamiento: once }).success).toBe(false);
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", equipamiento: ["x".repeat(41)] }).success).toBe(false);
    expect(salaCrearSchema.safeParse({ sedeId: "s", nombre: "a", equipamiento: ["  "] }).success).toBe(false);
  });
  it("exige sedeId", () => {
    expect(salaCrearSchema.safeParse({ nombre: "a" }).success).toBe(false);
  });
});

describe("salaEditarSchema", () => {
  it("parcial, con activa y sin sedeId", () => {
    expect(salaEditarSchema.safeParse({ activa: false }).success).toBe(true);
    expect(salaEditarSchema.safeParse({ limpiezaMinutos: 121 }).success).toBe(false);
    expect("sedeId" in salaEditarSchema.parse({ sedeId: "otra", nombre: "n" })).toBe(false);
  });
});

describe("servicioCrearSchema", () => {
  it("válido mínimo y completo", () => {
    expect(servicioCrearSchema.safeParse({ nombre: "Limpieza", duracionMinutos: 30 }).success).toBe(true);
    expect(servicioCrearSchema.safeParse({
      nombre: "Ortodoncia", duracionMinutos: 45, descripcion: "Control", especialidadId: "esp_1",
      equipamientoRequerido: "rayos x", agendablePorAgente: false, predeterminado: true, orden: 2,
    }).success).toBe(true);
  });
  it("duración 4 y 481 fallan; 5 y 480 pasan", () => {
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 4 }).success).toBe(false);
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 481 }).success).toBe(false);
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 5 }).success).toBe(true);
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 480 }).success).toBe(true);
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 30.5 }).success).toBe(false);
  });
  it("descripción de más de 300 falla", () => {
    expect(servicioCrearSchema.safeParse({ nombre: "a", duracionMinutos: 30, descripcion: "x".repeat(301) }).success).toBe(false);
  });
});

describe("servicioEditarSchema", () => {
  it("parcial con activo", () => {
    expect(servicioEditarSchema.safeParse({ activo: false }).success).toBe(true);
    expect(servicioEditarSchema.safeParse({ duracionMinutos: 4 }).success).toBe(false);
  });
});

describe("franjaSchema y franjasSchema", () => {
  it("válida", () => {
    expect(franjaSchema.safeParse(franja).success).toBe(true);
    expect(franjaSchema.safeParse({ ...franja, servicioIds: ["srv_1"] }).success).toBe(true);
  });
  it("inválida: día, hora y servicioIds vacíos", () => {
    expect(franjaSchema.safeParse({ ...franja, dia: "lun" }).success).toBe(false);
    expect(franjaSchema.safeParse({ ...franja, inicio: "8:00" }).success).toBe(false);
    expect(franjaSchema.safeParse({ ...franja, servicioIds: [] }).success).toBe(false);
  });
  it("máximo 60 franjas", () => {
    expect(franjasSchema.safeParse({ franjas: Array(60).fill(franja) }).success).toBe(true);
    expect(franjasSchema.safeParse({ franjas: Array(61).fill(franja) }).success).toBe(false);
  });
});

describe("ausenciaSchema", () => {
  const ok = { profesionalId: "prof_1", desdeUtc: "2026-12-21T13:00:00.000Z", hastaUtc: "2026-12-22T13:00:00.000Z" };
  it("válida", () => {
    expect(ausenciaSchema.safeParse({ ...ok, motivo: "Congreso" }).success).toBe(true);
  });
  it("inválida: sin Z o motivo largo", () => {
    expect(ausenciaSchema.safeParse({ ...ok, desdeUtc: "2026-12-21T08:00:00-05:00" }).success).toBe(false);
    expect(ausenciaSchema.safeParse({ ...ok, desdeUtc: "2026-12-21" }).success).toBe(false);
    expect(ausenciaSchema.safeParse({ ...ok, motivo: "x".repeat(121) }).success).toBe(false);
  });
});

describe("normalizarEquipamiento", () => {
  it("quita vacías y duplicadas conservando la primera forma", () => {
    expect(normalizarEquipamiento(["Rayos X", " rayos  x ", ""])).toEqual(["Rayos X"]);
  });
  it("recorta y respeta el orden", () => {
    expect(normalizarEquipamiento([" Autoclave ", "Rayos X"])).toEqual(["Autoclave", "Rayos X"]);
  });
});
