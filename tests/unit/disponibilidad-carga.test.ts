/**
 * 078 T12 — Repartir las fechas sueltas entre el motor (horas que se ofrecen)
 * y las reservas de consultorio. PURA, en la zona `America/Bogota`.
 */
import { describe, expect, it } from "vitest";
import { repartirFechas, type FilaFecha } from "@/server/agenda/profesionales/carga";

const MARTES = "2027-03-09";
const fila = (extra: Partial<FilaFecha> = {}): FilaFecha =>
  ({ id: "ff_1", profesionalId: "pr_1", sedeId: "s1", fecha: MARTES, inicio: "09:00", fin: "12:00", salaId: "sa_1", ...extra });
const ctx = (extra: Partial<Parameters<typeof repartirFechas>[1]> = {}): Parameters<typeof repartirFechas>[1] => ({
  timezone: "America/Bogota",
  profesionalesActivos: new Set(["pr_1", "pr_2"]),
  sedesActivas: new Set(["s1", "s2"]),
  salasActivas: new Map([["sa_1", "s1"], ["sa_2", "s2"]]),
  enSolicitud: new Set<string>(),
  ...extra,
});
const FRANJA = { profesionalId: "pr_1", sedeId: "s1", dia: "tue", inicio: "09:00", fin: "12:00", servicioIds: null, fecha: MARTES };
const RESERVA = { startUtc: "2027-03-09T14:00:00.000Z", endUtc: "2027-03-09T17:00:00.000Z", profesionalId: "pr_1" };

describe("repartirFechas", () => {
  it("078 RG7 la reserva usa la hora de pared de la zona", () => {
    expect(repartirFechas([fila()], ctx())).toEqual({
      franjas: [{ ...FRANJA, salaId: "sa_1" }],
      reservasSala: { sa_1: [RESERVA] },
    });
    // Con horario de verano, el mismo reloj es otro instante (New York: −5 el 9 de marzo, −4 el 16).
    const enNuevaYork = repartirFechas([fila(), fila({ id: "ff_2", fecha: "2027-03-16" })], ctx({ timezone: "America/New_York" }));
    expect(enNuevaYork.reservasSala.sa_1!.map((r) => r.startUtc))
      .toEqual(["2027-03-09T14:00:00.000Z", "2027-03-16T13:00:00.000Z"]);
  });

  it("078 K6 un consultorio inactivo se lee como cualquiera libre", () => {
    const esperado = { franjas: [{ ...FRANJA, salaId: null }], reservasSala: {} };
    expect(repartirFechas([fila({ salaId: "sa_retirado" })], ctx())).toEqual(esperado);
    // De otra sede: tampoco vale.
    expect(repartirFechas([fila({ salaId: "sa_2" })], ctx())).toEqual(esperado);
    expect(repartirFechas([fila({ salaId: null })], ctx())).toEqual(esperado);
  });

  it("un doctor inactivo o una sede retirada no dan ni horas ni reserva", () => {
    const nada = { franjas: [], reservasSala: {} };
    expect(repartirFechas([fila({ profesionalId: "pr_off" })], ctx())).toEqual(nada);
    expect(repartirFechas([fila()], ctx({ sedesActivas: new Set(["s2"]) }))).toEqual(nada);
  });

  it("078 Y2 la fecha que una solicitud quita no se ofrece y sigue reservando", () => {
    expect(repartirFechas([fila()], ctx({ enSolicitud: new Set(["ff_1"]) })))
      .toEqual({ franjas: [], reservasSala: { sa_1: [RESERVA] } });
  });

  it("una fecha que no es un día se descarta", () => {
    expect(repartirFechas([fila({ fecha: "no-es-un-dia" })], ctx())).toEqual({ franjas: [], reservasSala: {} });
  });
});
