import { describe, expect, it } from "vitest";
import { diaCorto, diaLargo, diaYMes, enumerar, expandirSerie, validarRangos } from "@/lib/disponibilidad-fechas";

/** 078 T07 — Las horas de un día y los días de una repetición semanal. */

describe("validarRangos", () => {
  const r = (inicio: string, fin: string) => ({ inicio, fin });

  it.each([
    ["sin franjas", [], "Falta al menos una franja de horas."],
    ["minutos sueltos", [r("09:03", "12:00")], "Las horas van en múltiplos de 5 minutos."],
    ["al revés", [r("12:00", "09:00")], "La hora final debe ser después de la inicial."],
    ["vacía", [r("09:00", "09:00")], "La hora final debe ser después de la inicial."],
    ["cruzadas", [r("09:00", "12:00"), r("11:00", "13:00")], "Dos franjas se cruzan. Ajusta las horas."],
    [
      "más de seis",
      [8, 9, 10, 11, 12, 13, 14].map((h) => r(`${String(h).padStart(2, "0")}:00`, `${String(h).padStart(2, "0")}:30`)),
      "Un día admite hasta 6 franjas.",
    ],
  ])("%s", (_caso, rangos, frase) => {
    expect(validarRangos(rangos)).toBe(frase);
  });

  it("un turno partido vale, y dos franjas pegadas no se cruzan", () => {
    expect(validarRangos([r("09:00", "12:00"), r("14:00", "18:00")])).toBeNull();
    expect(validarRangos([r("09:00", "12:00"), r("12:00", "14:00")])).toBeNull();
  });
});

describe("expandirSerie", () => {
  const regla = { dias: ["tue" as const, "thu" as const], desde: "2027-03-09", hasta: "2027-03-25", omitirFestivos: true };

  it("078 E1 la serie genera los martes y jueves del rango", () => {
    expect(expandirSerie(regla, new Set())).toEqual({
      fechas: ["2027-03-09", "2027-03-11", "2027-03-16", "2027-03-18", "2027-03-23", "2027-03-25"],
      festivosOmitidos: [],
    });
  });

  it("078 E2 la serie omite los festivos y los devuelve aparte", () => {
    const festivos = new Set(["2027-03-16", "2027-03-17"]);
    expect(expandirSerie(regla, festivos)).toEqual({
      fechas: ["2027-03-09", "2027-03-11", "2027-03-18", "2027-03-23", "2027-03-25"],
      festivosOmitidos: ["2027-03-16"], // el 17 es miércoles: no era de la regla
    });
    expect(expandirSerie({ ...regla, omitirFestivos: false }, festivos).fechas).toContain("2027-03-16");
  });

  it("un rango al revés no da días", () => {
    expect(expandirSerie({ ...regla, hasta: "2027-03-01" }, new Set())).toEqual({ fechas: [], festivosOmitidos: [] });
  });
});

describe("decir un día", () => {
  it("corto, con mes y largo", () => {
    expect(diaCorto("2027-03-03")).toBe("3 mar");
    expect(diaYMes("2027-01-01")).toBe("1 de enero");
    expect(diaLargo("2027-03-09")).toBe("martes 9 de marzo");
  });

  it("enumera con «y» al final", () => {
    expect(enumerar([])).toBe("");
    expect(enumerar(["a"])).toBe("a");
    expect(enumerar(["a", "b", "c"])).toBe("a, b y c");
  });
});
