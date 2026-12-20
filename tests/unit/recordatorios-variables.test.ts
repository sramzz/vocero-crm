import { describe, expect, it } from "vitest";
import type { VariableCita } from "@/lib/recordatorios";
import {
  fechaParaPlantilla,
  horaParaPlantilla,
  limpiarParametro,
  nombreParaPlantilla,
  valoresDePlantilla,
  type DatosCita,
} from "@/server/recordatorios/variables";

/** 070 — Lo que llena cada `{{n}}`: Meta rechaza parámetros vacíos o con saltos. */

const BOGOTA = "America/Bogota";
const CITA = new Date("2026-12-11T20:00:00Z");

function datos(over: Partial<DatosCita> = {}): DatosCita {
  return {
    contactName: "Ana Pérez",
    scheduledAt: CITA,
    anteriorAt: null,
    sedeNombre: "Norte",
    ubicacion: "Carrera 7 # 80-10",
    negocio: "Oral 10",
    timezone: BOGOTA,
    ...over,
  };
}

function valores(
  mapeo: VariableCita[],
  over: Partial<DatosCita> = {},
  ubicacionPorDefecto: string | null = null,
  nombreRespaldo = "paciente"
) {
  return valoresDePlantilla(mapeo, datos(over), { nombreRespaldo, ubicacionPorDefecto });
}

describe("070 nombre para la plantilla", () => {
  it.each([
    ["  Ana  María\nPérez ", "Ana María Pérez"],
    ["", "paciente"],
    ["+57 300 123 4567", "paciente"],
    ["Smarketing Digital", "Smarketing Digital"],
    ["😀 Luz", "😀 Luz"],
    ["(601) 123-4567", "paciente"],
    [" \n\t ", "paciente"],
    ["Contacto de WhatsApp", "paciente"],
  ])("%j → %j", (nombre, esperado) => {
    expect(nombreParaPlantilla(nombre, "paciente")).toBe(esperado);
  });

  it("usa el respaldo configurado, ya limpio", () => {
    expect(nombreParaPlantilla("", "  estimado\ncliente ")).toBe("estimado cliente");
  });

  it("un respaldo en blanco no deja el parámetro vacío", () => {
    expect(nombreParaPlantilla("", "  ")).toBe("paciente");
  });
});

describe("070 fecha y hora en la zona del negocio", () => {
  it("escribe la fecha larga y la hora de 12", () => {
    expect(fechaParaPlantilla(CITA, BOGOTA)).toBe("viernes 11 de diciembre");
    expect(horaParaPlantilla(CITA, BOGOTA)).toBe("3:00 p. m.");
  });

  it("una cita a las 8 de Bogotá dice 8, no la hora UTC", () => {
    expect(horaParaPlantilla(new Date("2026-12-11T13:00:00Z"), BOGOTA)).toBe("8:00 a. m.");
  });

  it("el cambio de día se resuelve en la zona", () => {
    const tarde = new Date("2026-12-12T03:00:00Z");
    expect(fechaParaPlantilla(tarde, BOGOTA)).toBe("viernes 11 de diciembre");
    expect(horaParaPlantilla(tarde, BOGOTA)).toBe("10:00 p. m.");
  });

  it("medianoche y mediodía son las 12", () => {
    expect(horaParaPlantilla(new Date("2026-12-11T05:00:00Z"), BOGOTA)).toBe("12:00 a. m.");
    expect(horaParaPlantilla(new Date("2026-12-11T17:05:00Z"), BOGOTA)).toBe("12:05 p. m.");
  });

  it("respeta la zona que le pasan", () => {
    expect(horaParaPlantilla(CITA, "America/Mexico_City")).toBe("2:00 p. m.");
  });
});

describe("070 limpiarParametro", () => {
  it("quita saltos y tabuladores y colapsa espacios", () => {
    expect(limpiarParametro("a\n\tb    c ")).toBe("a b c");
  });

  it("corta a 200 caracteres", () => {
    expect(limpiarParametro("a".repeat(250))).toHaveLength(200);
  });

  it("el corte no parte un emoji ni deja un espacio al final", () => {
    expect(limpiarParametro(`${"a".repeat(199)}😀b`)).toBe("a".repeat(199));
    expect(limpiarParametro(`${"a".repeat(199)} b`)).toBe("a".repeat(199));
  });
});

describe("070 valoresDePlantilla", () => {
  it("llena cada variable en el orden del mapeo", () => {
    expect(valores(["nombre", "negocio", "fecha", "hora"])).toEqual([
      "Ana Pérez",
      "Oral 10",
      "viernes 11 de diciembre",
      "3:00 p. m.",
    ]);
  });

  it("usa la sede y la ubicación de la cita cuando las hay", () => {
    expect(valores(["sede", "ubicacion"], {}, "Calle 10 # 5-20")).toEqual([
      "Norte",
      "Carrera 7 # 80-10",
    ]);
  });

  it("sin sede dice el negocio", () => {
    expect(valores(["sede"], { sedeNombre: null })).toEqual(["Oral 10"]);
  });

  it("sin ubicación usa la dirección por defecto, y si no, el negocio", () => {
    expect(valores(["ubicacion"], { ubicacion: null }, "Calle 10 # 5-20")).toEqual([
      "Calle 10 # 5-20",
    ]);
    expect(valores(["ubicacion"], { ubicacion: null }, null)).toEqual(["Oral 10"]);
  });

  it("dice la fecha y la hora anteriores", () => {
    const anteriorAt = new Date("2026-12-10T20:00:00Z");
    expect(valores(["fecha_anterior"], { anteriorAt })).toEqual(["jueves 10 de diciembre"]);
    expect(
      valores(["hora_anterior", "hora"], { anteriorAt: new Date("2026-12-10T19:00:00Z") })
    ).toEqual(["2:00 p. m.", "3:00 p. m."]);
  });

  it("sin horario anterior dice el actual", () => {
    expect(valores(["fecha_anterior", "hora_anterior"], { anteriorAt: null })).toEqual([
      "viernes 11 de diciembre",
      "3:00 p. m.",
    ]);
  });

  it("ningún valor sale vacío aunque los datos estén en blanco", () => {
    const blancos = { contactName: " ", sedeNombre: "", ubicacion: "  \n " };
    expect(valores(["nombre", "sede", "ubicacion"], blancos, " ", "")).toEqual([
      "paciente",
      "Oral 10",
      "Oral 10",
    ]);
    expect(valores(["negocio", "sede", "ubicacion"], { ...blancos, negocio: "" })).toEqual([
      "-",
      "-",
      "-",
    ]);
  });

  it("todo valor sale sin saltos de línea", () => {
    expect(
      valores(["sede", "ubicacion", "negocio"], {
        sedeNombre: "Sede\nNorte",
        ubicacion: "Calle 1\r\nPiso\t2",
        negocio: "Oral   10",
      })
    ).toEqual(["Sede Norte", "Calle 1 Piso 2", "Oral 10"]);
  });
});

describe("075 T40b quién atiende y la dirección de la sede", () => {
  it("«profesional» dice el nombre de quien atiende", () => {
    expect(valores(["profesional"], { profesionalNombre: "Dra. Ruiz" })).toEqual(["Dra. Ruiz"]);
  });

  it("sin nombre (null, ausente, en blanco) cae al negocio: nunca sale vacío", () => {
    expect(valores(["profesional"], { profesionalNombre: null })).toEqual(["Oral 10"]);
    expect(valores(["profesional"])).toEqual(["Oral 10"]);
    expect(valores(["profesional"], { profesionalNombre: "  \n " })).toEqual(["Oral 10"]);
  });

  it("el nombre sale limpio, sin saltos de línea", () => {
    expect(valores(["profesional"], { profesionalNombre: "Dra.\nRuiz  Gómez" })).toEqual(["Dra. Ruiz Gómez"]);
  });

  it("los cuatro valores del aviso de cambio salen en el orden de su plantilla", () => {
    expect(valores(["nombre", "hora", "fecha", "profesional"], { profesionalNombre: "Dr. Gómez" })).toEqual([
      "Ana Pérez",
      "3:00 p. m.",
      "viernes 11 de diciembre",
      "Dr. Gómez",
    ]);
  });

  it("«ubicacion»: la de la cita gana a la de la sede", () => {
    expect(valores(["ubicacion"], { ubicacion: "Consultorio 2", sedeDireccion: "Cra 7 # 80-10" }, "Calle 10")).toEqual([
      "Consultorio 2",
    ]);
  });

  it("«ubicacion»: sin la de la cita, la dirección de la sede antes que la de por defecto", () => {
    expect(valores(["ubicacion"], { ubicacion: null, sedeDireccion: "Cra 7 # 80-10" }, "Calle 10")).toEqual([
      "Cra 7 # 80-10",
    ]);
  });

  it("«ubicacion»: sin cita ni sede, la de por defecto; sin ninguna, el negocio", () => {
    expect(valores(["ubicacion"], { ubicacion: null, sedeDireccion: null }, "Calle 10")).toEqual(["Calle 10"]);
    expect(valores(["ubicacion"], { ubicacion: null, sedeDireccion: null }, null)).toEqual(["Oral 10"]);
  });

  it("una dirección de sede en blanco no tapa la de por defecto", () => {
    expect(valores(["ubicacion"], { ubicacion: null, sedeDireccion: "  " }, "Calle 10")).toEqual(["Calle 10"]);
  });

  it("sin los datos nuevos (la forma de antes) «ubicacion» es la de siempre", () => {
    expect(valores(["ubicacion"], { ubicacion: null }, "Calle 10")).toEqual(["Calle 10"]);
    expect(valores(["ubicacion"], { ubicacion: null }, null)).toEqual(["Oral 10"]);
    expect(valores(["ubicacion"])).toEqual(["Carrera 7 # 80-10"]);
  });
});
