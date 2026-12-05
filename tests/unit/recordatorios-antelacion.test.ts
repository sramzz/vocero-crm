import { describe, expect, it } from "vitest";
import {
  ETIQUETA_VARIABLE,
  MAX_MINUTOS,
  MAX_RECORDATORIOS,
  MIN_MINUTOS,
  MINUTOS_POR_DEFECTO,
  aMinutos,
  deMinutos,
  normalizarMinutos,
  textoAntelacion,
  validarMinutos,
} from "@/lib/recordatorios";

/** 070 — Cuánto antes de la cita sale cada recordatorio. */

describe("070 antelaciones", () => {
  it("usa los límites y el valor por defecto acordados", () => {
    expect([...MINUTOS_POR_DEFECTO]).toEqual([10080, 1440, 60]);
    expect(MAX_RECORDATORIOS).toBe(5);
    expect(MIN_MINUTOS).toBe(15);
    expect(MAX_MINUTOS).toBe(80_640);
  });

  it.each([
    [10080, "1 semana"],
    [20160, "2 semanas"],
    [1440, "1 día"],
    [4320, "3 días"],
    [60, "1 hora"],
    [120, "2 horas"],
    [90, "90 minutos"],
    [15, "15 minutos"],
  ])("textoAntelacion(%i) → %s", (minutos, texto) => {
    expect(textoAntelacion(minutos)).toBe(texto);
  });

  it("deMinutos escoge la unidad exacta más grande", () => {
    expect(deMinutos(10080)).toEqual({ cantidad: 1, unidad: "semanas" });
    expect(deMinutos(2880)).toEqual({ cantidad: 2, unidad: "dias" });
    expect(deMinutos(180)).toEqual({ cantidad: 3, unidad: "horas" });
    expect(deMinutos(90)).toEqual({ cantidad: 90, unidad: "minutos" });
  });

  it("aMinutos convierte cantidad y unidad a minutos", () => {
    expect(aMinutos(2, "dias")).toBe(2880);
    expect(aMinutos(1, "semanas")).toBe(10080);
    expect(aMinutos(3, "horas")).toBe(180);
    expect(aMinutos(45, "minutos")).toBe(45);
  });

  it("normalizarMinutos quita repetidos y ordena descendente", () => {
    expect(normalizarMinutos([60, 1440, 60, 10080])).toEqual([10080, 1440, 60]);
  });

  it("normalizarMinutos no toca la lista que recibe", () => {
    const lista = [60, 1440];
    normalizarMinutos(lista);
    expect(lista).toEqual([60, 1440]);
  });

  it("validarMinutos explica por qué una lista no sirve", () => {
    const rango = "Cada recordatorio va entre 15 minutos y 8 semanas antes";
    expect(validarMinutos([])).toBe("Agrega al menos un recordatorio");
    expect(validarMinutos([10])).toBe(rango);
    expect(validarMinutos([80641])).toBe(rango);
    expect(validarMinutos([60, 120, 180, 240, 300, 360])).toBe("Máximo 5 recordatorios");
    expect(validarMinutos([1.5])).toBe("Usa minutos enteros");
    expect(validarMinutos([10080, 1440, 60])).toBeNull();
  });

  it("validarMinutos acepta los extremos del rango", () => {
    expect(validarMinutos([15, 80_640])).toBeNull();
  });

  it("cada variable tiene etiqueta para la pantalla", () => {
    expect(ETIQUETA_VARIABLE.nombre).toBe("Nombre del paciente");
    expect(Object.keys(ETIQUETA_VARIABLE).sort()).toEqual(
      ["fecha", "fecha_anterior", "hora", "hora_anterior", "negocio", "nombre", "sede", "ubicacion"]
    );
  });
});
