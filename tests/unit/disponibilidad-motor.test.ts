/**
 * 078 T10 — El motor acepta franjas con fecha: horas de un doctor en un día
 * concreto, que se suman a su horario semanal. Zona `America/Bogota`; el
 * miércoles es el 23 de diciembre de 2026.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos, ventanasDelDia,
  type EntradaMotor, type FranjaMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const MIERCOLES = "2026-12-23";
const MIERCOLES_SIGUIENTE = "2026-12-30";
const DOMINGO = "2026-12-27";

const ms = (dia: string, hhmm: string) => zonedWallClockToUtc(dia, hhmm, TZ)!.getTime();
const abierto = [{ start: "08:00", end: "18:00" }];
const NEGOCIO = { mon: abierto, tue: abierto, wed: abierto, thu: abierto, fri: abierto, sat: abierto };

const semanal = (dia: WeekdayKey, inicio: string, fin: string): FranjaMotor =>
  ({ profesionalId: "pr_1", sedeId: "s1", dia, inicio, fin, servicioIds: null });
const suelta = (fecha: string, dia: WeekdayKey, inicio: string, fin: string, salaId: string | null = null): FranjaMotor =>
  ({ ...semanal(dia, inicio, fin), fecha, salaId });

function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: { id: "sv", duracionMinutos: 60, especialidadId: null, equipamientoRequerido: null },
    profesionales: [{ id: "pr_1", nombre: "Dra. Fechas", orden: 1, especialidadIds: [] }],
    franjas: [],
    salas: [{ id: "c1", sedeId: "s1", orden: 1, equipamiento: [], limpiezaMinutos: 0 }],
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
    horarioNegocio: NEGOCIO, timezone: TZ, pasoMinutos: 60,
    desdeISO: LUNES, hastaISO: "2027-01-02", minInicioMs: 0,
    regla: "orden", citasPorDia: {},
    preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
    ...cambios,
  };
}
const cuando = (e: EntradaMotor) =>
  calcularHuecos(e).map((h) => new Date(Date.parse(h.startUtc) - 5 * 3_600_000).toISOString().slice(0, 16));
const ventanas = (diaISO: string, franjas: FranjaMotor[]) =>
  ventanasDelDia({ diaISO, timezone: TZ, servicioId: "sv", franjas, horarioNegocio: NEGOCIO });

describe("ventanasDelDia con fechas sueltas", () => {
  it("078 F1 una fecha suelta abre una ventana ese día", () => {
    const franjas = [suelta(MIERCOLES, "wed", "09:00", "12:00", "c1")];
    expect(ventanas(MIERCOLES, franjas)).toEqual([
      { sedeId: "s1", desdeMs: ms(MIERCOLES, "09:00"), hastaMs: ms(MIERCOLES, "12:00"), salaId: "c1", deFecha: true },
    ]);
    // Ese miércoles y ninguno más.
    expect(ventanas(MIERCOLES_SIGUIENTE, franjas)).toEqual([]);
  });

  it("con consultorio libre, `salaId` es null; la semanal no es de fecha", () => {
    expect(ventanas(MIERCOLES, [suelta(MIERCOLES, "wed", "09:00", "12:00"), semanal("wed", "14:00", "16:00")]))
      .toMatchObject([{ salaId: null, deFecha: true }, { salaId: null, deFecha: false }]);
  });

  it("078 F4 el motor no abre una fecha en un día que el negocio no abre", () => {
    expect(ventanas(DOMINGO, [suelta(DOMINGO, "sun", "09:00", "12:00")])).toEqual([]);
  });

  it("la fecha se recorta al horario del negocio", () => {
    expect(ventanas(MIERCOLES, [suelta(MIERCOLES, "wed", "16:00", "20:00")]))
      .toMatchObject([{ desdeMs: ms(MIERCOLES, "16:00"), hastaMs: ms(MIERCOLES, "18:00") }]);
  });
});

describe("calcularHuecos con fechas sueltas", () => {
  it("078 F2 la fecha se suma a la franja semanal", () => {
    expect(cuando(entrada({
      franjas: [semanal("mon", "09:00", "11:00"), suelta(MIERCOLES, "wed", "14:00", "16:00")],
    }))).toEqual([
      "2026-12-21T09:00", "2026-12-21T10:00",
      "2026-12-23T14:00", "2026-12-23T15:00",
      "2026-12-28T09:00", "2026-12-28T10:00",
    ]);
  });

  it("sin horario semanal, solo se ofrece en su fecha", () => {
    expect(cuando(entrada({ franjas: [suelta(MIERCOLES, "wed", "14:00", "16:00")] })))
      .toEqual(["2026-12-23T14:00", "2026-12-23T15:00"]);
  });

  it("078 F3 si los datos traen un cruce manda la fecha suelta", () => {
    const horas = calcularHuecos(entrada({
      desdeISO: MIERCOLES, hastaISO: MIERCOLES,
      salas: ["c1", "c2"].map((id, i) => ({ id, sedeId: "s1", orden: i + 1, equipamiento: [], limpiezaMinutos: 0 })),
      franjas: [semanal("wed", "09:00", "13:00"), suelta(MIERCOLES, "wed", "10:00", "12:00", "c2")],
    })).map((h) => [new Date(Date.parse(h.startUtc) - 5 * 3_600_000).toISOString().slice(11, 16), h.salaId]);
    // Cada hora sale una sola vez.
    expect(horas.map(([h]) => h)).toEqual(["09:00", "10:00", "11:00", "12:00"]);
  });
});
