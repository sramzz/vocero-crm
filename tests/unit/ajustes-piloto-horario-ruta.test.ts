import { describe, expect, it } from "vitest";
import { rutaDeLaSemana } from "@/lib/calendario-disponibilidad";

/** 081 · H7 — A dónde llevan las direcciones viejas del editor del horario. */
describe("081 — rutaDeLaSemana", () => {
  it("081 H7 la ruta de la hoja lleva doctor y accion", () => {
    expect(rutaDeLaSemana("prof_1")).toBe("/bookings/disponibilidad?profesional=prof_1&accion=semana");
  });

  it("081 H7 sin doctor la ruta es la de la cuenta propia", () => {
    expect(rutaDeLaSemana()).toBe("/bookings/disponibilidad?accion=semana");
  });

  it("un id con signos no añade parámetros", () => {
    expect(rutaDeLaSemana("a&accion=x")).toBe("/bookings/disponibilidad?profesional=a%26accion%3Dx&accion=semana");
  });
});
