/**
 * 078 T11 — Consultorio fijo y reserva en el motor. Dos consultorios (orden 1
 * y 2), limpieza de 10 minutos, paso de 30 y un servicio de 30. El día es el
 * miércoles 23 de diciembre de 2026 en `America/Bogota`.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos, elegirSala, reservadaParaOtro,
  type EntradaMotor, type FranjaMotor, type ReservaSala, type SalaMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc } from "@/lib/time/slots";

const TZ = "America/Bogota";
const DIA = "2026-12-23";
const ms = (hhmm: string) => zonedWallClockToUtc(DIA, hhmm, TZ)!.getTime();
const intervalo = (desde: string, hasta: string) =>
  ({ startUtc: new Date(ms(desde)).toISOString(), endUtc: new Date(ms(hasta)).toISOString() });
const reserva = (profesionalId: string, desde: string, hasta: string): ReservaSala =>
  ({ ...intervalo(desde, hasta), profesionalId });

const SALAS: SalaMotor[] = [
  { id: "c1", sedeId: "s1", orden: 1, equipamiento: [], limpiezaMinutos: 10 },
  { id: "c2", sedeId: "s1", orden: 2, equipamiento: [], limpiezaMinutos: 10 },
];
const fecha = (profesionalId: string, inicio: string, fin: string, salaId: string | null = null): FranjaMotor =>
  ({ profesionalId, sedeId: "s1", dia: "wed", inicio, fin, servicioIds: null, fecha: DIA, salaId });
const semanal = (profesionalId: string, inicio: string, fin: string): FranjaMotor =>
  ({ profesionalId, sedeId: "s1", dia: "wed", inicio, fin, servicioIds: null });

function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: { id: "sv", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
    profesionales: [
      { id: "A", nombre: "Dra. Fechas", orden: 1, especialidadIds: [] },
      { id: "B", nombre: "Dra. Ruiz", orden: 2, especialidadIds: [] },
    ],
    franjas: [], salas: SALAS,
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
    horarioNegocio: { wed: [{ start: "08:00", end: "18:00" }] }, timezone: TZ, pasoMinutos: 30,
    desdeISO: DIA, hastaISO: DIA, minInicioMs: 0,
    regla: "orden", citasPorDia: {},
    preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
    ...cambios,
  };
}
/** «HH:mm profesional consultorio» de cada hueco. */
const huecos = (e: EntradaMotor) => calcularHuecos(e).map((h) =>
  `${new Date(Date.parse(h.startUtc) - 5 * 3_600_000).toISOString().slice(11, 16)} ${h.profesionalId} ${h.salaId}`);

describe("consultorio fijo", () => {
  it("078 K2 con consultorio fijo solo sirve ese consultorio", () => {
    expect(huecos(entrada({ franjas: [fecha("A", "09:00", "10:30", "c2")] })))
      .toEqual(["09:00 A c2", "09:30 A c2", "10:00 A c2"]);
  });

  it("078 K2 con el fijo ocupado no hay hora", () => {
    expect(huecos(entrada({
      franjas: [fecha("A", "09:00", "11:00", "c2")],
      ocupadoSala: { c2: [intervalo("10:00", "10:30")] },
    }))).toEqual(["09:00 A c2", "10:30 A c2"]);
  });

  it("una fecha con consultorio fijo manda también si los datos traen un cruce semanal", () => {
    expect(huecos(entrada({
      franjas: [semanal("A", "08:30", "11:00"), fecha("A", "09:00", "10:00", "c2")],
    }))).toEqual(["08:30 A c1", "09:00 A c2", "09:30 A c2", "10:00 A c1", "10:30 A c1"]);
  });
});

describe("consultorio reservado", () => {
  const reservasSala = { c1: [reserva("A", "09:00", "12:00")] };

  it("078 K3 un consultorio reservado no se le da a otro", () => {
    expect(huecos(entrada({ franjas: [semanal("B", "09:00", "09:30")], reservasSala }))).toEqual(["09:00 B c2"]);
    expect(huecos(entrada({
      franjas: [semanal("B", "09:00", "09:30")], reservasSala,
      ocupadoSala: { c2: [intervalo("09:00", "09:30")] },
    }))).toEqual([]);
    // Al acabar la reserva vuelve a servir para todos.
    expect(huecos(entrada({ franjas: [semanal("B", "12:00", "12:30")], reservasSala }))).toEqual(["12:00 B c1"]);
  });

  it("078 K3 la limpieza de otro no entra en la reserva", () => {
    // 08:30 a 09:00, y la limpieza hasta las 09:10 ya es de la reserva.
    expect(huecos(entrada({ franjas: [semanal("B", "08:00", "09:00")], reservasSala })))
      .toEqual(["08:00 B c1", "08:30 B c2"]);
  });

  it("078 K3 quien reservó sí usa su consultorio", () => {
    expect(huecos(entrada({ franjas: [fecha("A", "09:00", "10:00", "c1")], reservasSala })))
      .toEqual(["09:00 A c1", "09:30 A c1"]);
  });
});

describe("reservadaParaOtro y elegirSala", () => {
  const reservas = [reserva("A", "09:00", "12:00")];

  it("sin saber quién, cualquier reserva que cruce cuenta", () => {
    expect(reservadaParaOtro(reservas, null, ms("11:30"), ms("12:30"))).toBe(true);
    expect(reservadaParaOtro(reservas, null, ms("12:00"), ms("12:30"))).toBe(false);
    expect(reservadaParaOtro(reservas, "A", ms("11:30"), ms("12:30"))).toBe(false);
    expect(reservadaParaOtro(reservas, "B", ms("08:30"), ms("09:00"))).toBe(false);
    expect(reservadaParaOtro(undefined, null, ms("11:30"), ms("12:30"))).toBe(false);
  });

  it("sin las entradas nuevas elige lo mismo que antes", () => {
    const base = { salas: SALAS, sedeId: "s1", equipamientoRequerido: null, ocupadoSala: {}, inicioMs: ms("09:00"), duracionMinutos: 30 };
    expect(elegirSala(base)?.id).toBe("c1");
    expect(elegirSala({ ...base, soloSalaId: null })?.id).toBe("c1");
    expect(elegirSala({ ...base, soloSalaId: "c2" })?.id).toBe("c2");
    expect(elegirSala({ ...base, soloSalaId: "no_existe" })).toBeNull();
    // Sin `profesionalId`, toda reserva cuenta como ajena.
    expect(elegirSala({ ...base, reservasSala: { c1: reservas } })?.id).toBe("c2");
  });
});
