import { describe, expect, it } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { hayCambiosDeHorario } from "@/lib/copiar-horario";

/** 081 · H5 — Saber si el horario de la semana tiene cambios sin guardar. */
const franja = (cambio: Partial<FranjaDto> = {}): FranjaDto => ({
  dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_a", servicioIds: null, ...cambio,
});
const tarde = franja({ inicio: "14:00", fin: "18:00" });

describe("081 — hayCambiosDeHorario", () => {
  it("081 H5 un horario igual en otro orden no tiene cambios", () => {
    expect(hayCambiosDeHorario([franja(), tarde], [tarde, franja()])).toBe(false);
  });

  it("081 H5 cambiar una hora es un cambio", () => {
    expect(hayCambiosDeHorario([franja(), tarde], [franja({ fin: "11:00" }), tarde])).toBe(true);
  });

  it("081 H5 cambiar lo que atiende una franja es un cambio", () => {
    expect(hayCambiosDeHorario([franja()], [franja({ servicioIds: ["srv_a"] })])).toBe(true);
    expect(hayCambiosDeHorario([franja({ servicioIds: ["srv_a"] })], [franja({ servicioIds: ["srv_a", "srv_b"] })])).toBe(true);
  });

  it("081 H5 Solo algunos sin nada marcado no es Todo", () => {
    expect(hayCambiosDeHorario([franja()], [franja({ servicioIds: [] })])).toBe(true);
  });

  it("dos horarios vacíos son iguales", () => {
    expect(hayCambiosDeHorario([], [])).toBe(false);
  });

  it("una franja de más es un cambio, aunque sea repetida", () => {
    expect(hayCambiosDeHorario([franja()], [franja(), tarde])).toBe(true);
    expect(hayCambiosDeHorario([franja()], [franja(), franja()])).toBe(true);
  });

  it("los mismos tipos en otro orden no son un cambio", () => {
    expect(hayCambiosDeHorario([franja({ servicioIds: ["a", "b"] })], [franja({ servicioIds: ["b", "a"] })])).toBe(false);
  });

  it("cambiar el día o la sede es un cambio, y no toca las listas", () => {
    const original = [franja({ servicioIds: ["b", "a"] })];
    expect(hayCambiosDeHorario(original, [franja({ dia: "tue", servicioIds: ["b", "a"] })])).toBe(true);
    expect(hayCambiosDeHorario(original, [franja({ sedeId: "sede_b", servicioIds: ["b", "a"] })])).toBe(true);
    expect(original[0]!.servicioIds).toEqual(["b", "a"]);
  });
});
