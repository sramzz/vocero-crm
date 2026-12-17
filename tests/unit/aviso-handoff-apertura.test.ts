import { describe, expect, it } from "vitest";
import { horarioDeAtencionHumana, yaDiceLaApertura } from "@/server/bot/horario-handoff";
import { HORARIO_PREDETERMINADO, type ConfiguracionHorario } from "@/server/equipo/horarios";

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

describe("la etiqueta de la próxima apertura", () => {
  const etiqueta = (iso: string, cambios: Partial<ConfiguracionHorario> = {}) =>
    horarioDeAtencionHumana(new Date(iso), { ...HORARIO_PREDETERMINADO, ...cambios }).nextOpeningLabel?.replace(/\s/g, " ");

  // Oral 10, 16 dic 2026: a las 22:56 la despedida dio la fecha del jueves sin decir que era mañana.
  it("dice «mañana» si abre al día siguiente", () => {
    expect(etiqueta("2026-12-17T03:56:00Z")).toBe("mañana, jueves 17 de diciembre, a partir de las 9:00 a. m.");
  });

  it("dice «hoy» si todavía no abre, también pasada la medianoche", () => {
    expect(etiqueta("2026-12-17T05:30:00Z")).toBe("hoy, jueves 17 de diciembre, a partir de las 9:00 a. m.");
  });

  it("más adelante deja solo la fecha", () => {
    expect(etiqueta("2026-12-18T23:30:00Z")).toBe("el lunes, 21 de diciembre a partir de las 9:00 a. m.");
    expect(etiqueta("2026-12-17T03:56:00Z", { fechasCerradas: ["2026-12-17"] }))
      .toBe("el viernes, 18 de diciembre a partir de las 9:00 a. m.");
  });

  it("cuenta los días en la zona del negocio", () => {
    expect(etiqueta("2026-12-17T03:56:00Z", { timezone: "Europe/Madrid" }))
      .toBe("hoy, jueves 17 de diciembre, a partir de las 9:00 a. m.");
  });

  it("no manda un segundo aviso si la despedida dice el día de otra forma correcta", () => {
    const manana = etiqueta("2026-12-17T03:56:00Z")!;
    for (const cuando of [
      manana,
      "mañana jueves 17 de diciembre a partir de las 9:00 a.m.",
      "mañana a partir de las 9:00 a. m.",
      "el jueves, 17 de diciembre a partir de las 9:00 a. m.",
    ]) expect(yaDiceLaApertura(`El equipo podrá retomar el chat ${cuando}. Que esté bien.`, manana)).toBe(true);
    for (const cuando of [
      "mañana a partir de las 10:00 a. m.",
      "hoy a partir de las 9:00 a. m.",
      "el viernes 18 de diciembre a partir de las 9:00 a. m.",
    ]) expect(yaDiceLaApertura(`El equipo podrá retomar el chat ${cuando}`, manana)).toBe(false);
  });
});
