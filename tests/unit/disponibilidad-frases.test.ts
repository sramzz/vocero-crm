import { describe, expect, it } from "vitest";
import { estadoDeSala, fraseDeSerie, MOTIVO_CITA, notaDelAgente } from "@/lib/disponibilidad-fechas";

/** 078 T09 — El estado del consultorio y las frases del formulario. */

describe("estadoDeSala", () => {
  const rangos = [{ inicio: "09:00", fin: "12:00" }];
  const dias = ["2027-03-09", "2027-03-16", "2027-03-23"].map((fecha) => ({ fecha, rangos }));
  const ocupacion = (fecha: string, inicio: string, fin: string, motivo = MOTIVO_CITA, salaId = "c1") =>
    ({ salaId, fecha, inicio, fin, motivo });

  it("078 K4 el estado del consultorio cuenta los días libres", () => {
    expect(estadoDeSala({ salaId: "c1", dias, ocupaciones: [ocupacion("2027-03-16", "11:30", "12:10")] }))
      .toEqual({ libres: 2, de: 3, ocupados: ["2027-03-16"], motivos: ["1 cita"] });
  });

  it("una ocupación pegada, de otra sala o de otro día no cuenta", () => {
    expect(estadoDeSala({
      salaId: "c1", dias,
      ocupaciones: [
        ocupacion("2027-03-16", "08:00", "09:00"),
        ocupacion("2027-03-16", "12:00", "13:00"),
        ocupacion("2027-03-16", "10:00", "11:00", MOTIVO_CITA, "c2"),
        ocupacion("2027-03-17", "10:00", "11:00"),
      ],
    })).toEqual({ libres: 3, de: 3, ocupados: [], motivos: [] });
  });

  it("los motivos no se repiten y las citas se cuentan", () => {
    const r = estadoDeSala({
      salaId: "c1", dias,
      ocupaciones: [
        ocupacion("2027-03-09", "09:00", "09:40"),
        ocupacion("2027-03-09", "10:00", "10:40"),
        ocupacion("2027-03-16", "09:00", "12:00", "reservado para Dra. Ruiz"),
        ocupacion("2027-03-23", "09:00", "12:00", "reservado para Dra. Ruiz"),
      ],
    });
    expect(r).toEqual({
      libres: 0, de: 3, ocupados: ["2027-03-09", "2027-03-16", "2027-03-23"],
      motivos: ["2 citas", "reservado para Dra. Ruiz"],
    });
  });
});

describe("fraseDeSerie", () => {
  it("078 E1 la frase dice la regla de la serie", () => {
    const serie = { dias: ["thu" as const, "tue" as const], hasta: "2027-03-31" };
    expect(fraseDeSerie(serie, 0)).toBe("Cada martes y jueves, hasta el 31 de marzo.");
    expect(fraseDeSerie(serie, 2))
      .toBe("Cada martes y jueves, hasta el 31 de marzo. Sin 2 días que se quitaron o se cambiaron aparte.");
    expect(fraseDeSerie(serie, 1))
      .toBe("Cada martes y jueves, hasta el 31 de marzo. Sin 1 día que se quitó o se cambió aparte.");
  });
});

describe("notaDelAgente", () => {
  const base = { hoy: "2026-12-29", maxDaysAhead: 120, clase: "atiende" as const };

  it("078 L7 la nota dice cuándo lo ofrecerá el agente", () => {
    // 120 días después es el 28 de abril: el último que ya se ofrece.
    expect(notaDelAgente({ ...base, fechas: ["2027-03-09", "2027-04-28"] })).toBe("El agente ya puede ofrecer estos días.");
    expect(notaDelAgente({ ...base, fechas: ["2027-03-09", "2027-04-29"] }))
      .toBe("El agente los ofrecerá cuando falten 120 días.");
    expect(notaDelAgente({ ...base, clase: "no_atiende", fechas: ["2027-03-09"] })).toBe("El agente no ofrecerá esos días.");
  });
});
