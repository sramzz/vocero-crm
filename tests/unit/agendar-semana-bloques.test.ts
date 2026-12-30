import { describe, expect, it } from "vitest";
import {
  abreviarSala,
  contenidoDeCita,
  inicialesDe,
  nombreAccesibleDeCita,
  personaDeCita,
  type CitaSemana,
} from "@/lib/time/semana-recursos";

/** 080 — Qué muestra cada cita de la semana (V1). */

const ZONA = "America/Bogota";
const cita = (extra: Partial<CitaSemana> = {}): CitaSemana => ({
  id: "bk_1", kind: "session", status: "agendada", scheduledAtUtc: "2027-01-05T15:00:00.000Z", durationMinutes: 60,
  isTest: false, limpiezaMinutos: 10,
  contact: { name: "Persona 1" },
  servicio: { nombre: "Diseño de sonrisa" },
  profesional: { id: "prof_ruiz", nombre: "Dra. Ruiz", activo: true },
  sala: { id: "sala_1", nombre: "Consultorio 1" },
  sede: { id: "sede_1", nombre: "Poblado" },
  ...extra,
});

describe("abreviarSala e inicialesDe", () => {
  it.each([
    ["Consultorio 2", "C2"],
    ["Consultorio L1", "C1"],
    ["Sala azul", "SA"],
    ["Rayos", "Ray"],
    ["", "—"],
  ])("080 V1 abreviarSala deja letra y número: «%s» → «%s»", (nombre, corta) => {
    expect(abreviarSala(nombre)).toBe(corta);
  });

  it("080 V1 abreviarSala deja letra y número", () => {
    expect(abreviarSala("  consultorio  12 ")).toBe("C12");
    expect(abreviarSala("Piso 3 sala 4")).toBe("P4");
  });

  it.each([
    ["Dra. Ruiz", "RU"],
    ["Dr. Gómez", "GÓ"],
    ["Ana María Pérez", "AP"],
    ["Lic. Ana Mora", "AM"],
    ["Dra.", "DR"],
    ["Drake", "DR"],
  ])("inicialesDe quita el tratamiento solo si queda algo: «%s» → «%s»", (nombre, iniciales) => {
    expect(inicialesDe(nombre)).toBe(iniciales);
  });
});

describe("contenidoDeCita", () => {
  const corta = { lineas: 1, servicio: false, profesional: "oculto", sala: "corta" };
  const alta = { lineas: 3, servicio: true, profesional: "completo", sala: "completa" };
  it.each([
    [29, 1, corta],
    [29, 2, corta],
    [29, 3, corta],
    [30, 1, { lineas: 2, servicio: true, profesional: "iniciales", sala: "completa" }],
    [30, 2, { lineas: 2, servicio: false, profesional: "iniciales", sala: "corta" }],
    [30, 3, { lineas: 2, servicio: false, profesional: "iniciales", sala: "corta" }],
    [49, 1, { lineas: 2, servicio: true, profesional: "iniciales", sala: "completa" }],
    [49, 2, { lineas: 2, servicio: false, profesional: "iniciales", sala: "corta" }],
    [49, 3, { lineas: 2, servicio: false, profesional: "iniciales", sala: "corta" }],
    [50, 1, alta],
    [50, 2, alta],
    [50, 3, { lineas: 2, servicio: false, profesional: "iniciales", sala: "corta" }],
  ])("%i minutos en %i columnas", (minutos, columnas, esperado) => {
    expect(contenidoDeCita({ minutos, columnas })).toEqual(esperado);
  });

  it("080 V1 el consultorio nunca se oculta", () => {
    for (const minutos of [5, 15, 29, 30, 49, 50, 90, 600]) {
      for (const columnas of [1, 2, 3, 6]) {
        expect(["completa", "corta"]).toContain(contenidoDeCita({ minutos, columnas }).sala);
      }
    }
  });
});

describe("el nombre accesible", () => {
  it("080 V1 el nombre accesible lleva persona, tipo, doctor, consultorio y hora", () => {
    expect(nombreAccesibleDeCita(cita(), "2027-01-05", ZONA)).toBe(
      "Persona 1, Diseño de sonrisa, con Dra. Ruiz, Consultorio 1, martes, 5 de enero de 10:00 a 11:00"
    );
  });

  it("omite lo que falta: una cita de antes no tiene tipo, ni quién, ni dónde", () => {
    const deAntes = cita({ servicio: null, profesional: null, sala: null });
    expect(nombreAccesibleDeCita(deAntes, "2027-01-05", ZONA)).toBe("Persona 1, martes, 5 de enero de 10:00 a 11:00");
  });

  it("un bloqueo no tiene persona: dice qué es y de quién", () => {
    const ausencia = cita({ kind: "block", contact: null, servicio: null, sala: null });
    expect(nombreAccesibleDeCita(ausencia, "2027-01-05", ZONA)).toBe(
      "No atiende, Dra. Ruiz, martes, 5 de enero de 10:00 a 11:00"
    );
    const cierre = cita({ kind: "block", contact: null, servicio: null, sala: null, profesional: null });
    expect(personaDeCita(cierre)).toBe("Bloqueo");
    expect(personaDeCita({ ...cierre, notes: "Reunión" })).toBe("Reunión");
  });

  it("una cita de prueba lo dice", () => {
    expect(personaDeCita(cita({ isTest: true }))).toBe("Prueba · Persona 1");
  });

  it("una cita que cruza la medianoche dice las horas de ESE día", () => {
    const larga = cita({ scheduledAtUtc: "2027-01-06T04:00:00.000Z", durationMinutes: 120 });
    expect(nombreAccesibleDeCita(larga, "2027-01-05", ZONA)).toMatch(/de 23:00 a 00:00$/);
    expect(nombreAccesibleDeCita(larga, "2027-01-06", ZONA)).toMatch(/de 00:00 a 01:00$/);
  });
});
