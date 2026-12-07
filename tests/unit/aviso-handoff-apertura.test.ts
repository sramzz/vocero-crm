import { describe, expect, it } from "vitest";
import { yaDiceLaApertura } from "@/server/bot/horario-handoff";

// Oral 10, 6 dic 2026: la despedida de Nea decía «el lunes 7 de diciembre a
// partir de las 9:00 a. m.» (sin la coma) y el CRM mandó un segundo aviso con
// la misma hora, porque buscaba la etiqueta letra por letra.
const ETIQUETA = "el lunes, 7 de diciembre a partir de las 9:00 a. m.";

describe("yaDiceLaApertura", () => {
  it("reconoce la etiqueta tal cual", () => {
    expect(yaDiceLaApertura(`Podrán retomar el chat ${ETIQUETA}`, ETIQUETA)).toBe(true);
  });

  it("no exige la coma ni el mismo espaciado (el caso de Oral 10)", () => {
    const despedida =
      "Las cancelaciones las procesa recepción directamente, así que te dejo tu solicitud registrada y el equipo podrá retomar el chat el lunes 7 de diciembre a partir de las 9:00 a. m. para confirmarte la cancelación.";
    expect(yaDiceLaApertura(despedida, ETIQUETA)).toBe(true);
  });

  it("no distingue mayúsculas ni espacios duros de Intl", () => {
    expect(yaDiceLaApertura("El Lunes, 7 de Diciembre a partir de las 9:00 a. m.", ETIQUETA)).toBe(true);
  });

  it("acepta la etiqueta sin el «el» del principio", () => {
    expect(yaDiceLaApertura("Te escriben desde el lunes 7 de diciembre a partir de las 9:00 a. m.", ETIQUETA)).toBe(true);
  });

  it("no da por dicha otra hora u otro día", () => {
    expect(yaDiceLaApertura("Te escriben el lunes 7 de diciembre a partir de las 10:00 a. m.", ETIQUETA)).toBe(false);
    expect(yaDiceLaApertura("Te escriben el martes 8 de diciembre a partir de las 9:00 a. m.", ETIQUETA)).toBe(false);
    expect(yaDiceLaApertura("El equipo te responde pronto.", ETIQUETA)).toBe(false);
  });

  it("no confunde «9:00» con «19:00»", () => {
    expect(yaDiceLaApertura("el lunes, 7 de diciembre a partir de las 19:00 a. m.", ETIQUETA)).toBe(false);
  });
});
