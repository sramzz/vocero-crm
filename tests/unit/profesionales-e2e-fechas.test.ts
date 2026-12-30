import { describe, expect, it } from "vitest";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import {
  diaDe,
  diaDeSemana,
  diaLejano,
  horaDe,
  hoyEnBogota,
  proximoDia,
  semana,
  sumarDias,
  utcDe,
} from "../../scripts/lib/profesionales-fechas.mjs";

/**
 * 075 — Las fechas de los guiones E2E: todo en `America/Bogota` (UTC−5 fijo,
 * sin horario de verano), sin dependencias. Una fila de la tabla de
 * `specs/075-agenda-por-profesional/e2e.md` § 2 por caso.
 */

describe("fechas de los guiones", () => {
  it("hoyEnBogota: el día de Bogotá, no el de UTC", () => {
    expect(hoyEnBogota(new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-20");
    expect(hoyEnBogota(new Date("2026-12-21T05:00:00Z"))).toBe("2026-12-21");
  });

  it("sumarDias: días de calendario, también al cruzar el año", () => {
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(sumarDias("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("diaDeSemana: mon…sun", () => {
    expect(diaDeSemana("2026-12-21")).toBe("mon");
    expect(diaDeSemana("2026-12-20")).toBe("sun");
    expect(diaDeSemana("2026-12-26")).toBe("sat");
  });

  it("proximoDia: estrictamente después de hoy en Bogotá", () => {
    const lunes = new Date("2026-12-21T15:00:00Z");
    expect(proximoDia("mon", lunes)).toBe("2026-12-28");
    expect(proximoDia("tue", lunes)).toBe("2026-12-22");
    // Domingo 22:00 en Bogotá: el lunes de mañana cuenta.
    expect(proximoDia("mon", new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-21");
  });

  it("diaLejano: al menos `minimo` días después de hoy (078)", () => {
    const martes = new Date("2026-12-29T15:00:00Z");
    expect(diaLejano("tue", 70, martes)).toBe("2027-03-09");
    expect(diaLejano("thu", 70, martes)).toBe("2027-03-11");
    expect(diaLejano("tue", 0, martes)).toBe("2026-12-29");
    expect(() => diaLejano("martes", 70, martes)).toThrow("día de la semana desconocido");
  });

  it("utcDe: la hora de pared de Bogotá, en UTC", () => {
    expect(utcDe("2026-12-21", "08:00")).toBe("2026-12-21T13:00:00.000Z");
    expect(utcDe("2026-12-21", "20:00")).toBe("2026-12-22T01:00:00.000Z");
  });

  it("horaDe: «HH:mm» en Bogotá", () => {
    expect(horaDe("2026-12-21T13:00:00.000Z")).toBe("08:00");
  });

  it("diaDe: YYYY-MM-DD en Bogotá", () => {
    expect(diaDe("2026-12-22T04:30:00.000Z")).toBe("2026-12-21");
  });

  it("semana: LUN es el próximo lunes y MAR…SAB son LUN + 1…5", () => {
    expect(semana(new Date("2026-12-23T15:00:00Z"))).toEqual({
      LUN: "2026-12-28",
      MAR: "2026-12-29",
      MIE: "2026-12-30",
      JUE: "2026-12-31",
      VIE: "2027-01-01",
      SAB: "2027-01-02",
    });
  });

  it("utcDe coincide con zonedWallClockToUtc de la app (si Bogotá cambiara de horario, esto lo dice)", () => {
    for (const dia of ["2026-12-21", "2027-03-15", "2027-07-01"]) {
      expect(utcDe(dia, "08:00")).toBe(
        zonedWallClockToUtc(dia, "08:00", "America/Bogota")!.toISOString()
      );
    }
  });
});
