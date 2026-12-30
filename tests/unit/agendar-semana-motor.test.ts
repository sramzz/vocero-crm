/**
 * 080 T09 — El consultorio pedido (`salaPedidaId`): un filtro más del motor. No
 * salta la sede, el equipamiento, la ocupación, el consultorio fijo de una fecha
 * suelta ni la reserva (R1); quien no pide nada recibe lo de siempre. Puro, con
 * la clínica de prueba en memoria: Ruiz y Gómez en Poblado (C1 y C2), y
 * Laureles con L1.
 */
import { describe, expect, it } from "vitest";
import { calcularHuecos, type EntradaMotor, type FranjaMotor, type HuecoMotor, type IntervaloUtc } from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const POBLADO = "sd_poblado";
const LAURELES = "sd_laureles";
const RUIZ = "pr_ruiz";
const GOMEZ = "pr_gomez";
const C1 = "sa_c1";
const C2 = "sa_c2";
const L1 = "sa_l1";

const ocupa = (desde: string, hasta: string): IntervaloUtc => ({
  startUtc: zonedWallClockToUtc(LUNES, desde, TZ)!.toISOString(),
  endUtc: zonedWallClockToUtc(LUNES, hasta, TZ)!.toISOString(),
});
const formatoHora = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const horas = (huecos: HuecoMotor[]) => huecos.map((h) => formatoHora.format(Date.parse(h.startUtc)));

const franja = (profesionalId: string, sedeId: string, dia: WeekdayKey, inicio: string, fin: string): FranjaMotor =>
  ({ profesionalId, sedeId, dia, inicio, fin, servicioIds: null });

/** Un lunes de Ruiz en Poblado, de 08:00 a 12:00. */
function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
    profesionales: [
      { id: RUIZ, nombre: "Dra. Ruiz", orden: 1, especialidadIds: [] },
      { id: GOMEZ, nombre: "Dr. Gómez", orden: 2, especialidadIds: [] },
    ],
    franjas: [franja(RUIZ, POBLADO, "mon", "08:00", "12:00")],
    salas: [
      { id: C1, sedeId: POBLADO, orden: 1, equipamiento: [], limpiezaMinutos: 10 },
      { id: C2, sedeId: POBLADO, orden: 2, equipamiento: ["Rayos X panorámico"], limpiezaMinutos: 10 },
      { id: L1, sedeId: LAURELES, orden: 3, equipamiento: ["Rayos X panorámico"], limpiezaMinutos: 5 },
    ],
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
    horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }] },
    timezone: TZ, pasoMinutos: 30, desdeISO: LUNES, hastaISO: LUNES, minInicioMs: 0,
    regla: "orden", citasPorDia: {},
    preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
    ...cambios,
  };
}
const TODAS = ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30"];

describe("un consultorio pedido filtra, no manda", () => {
  it("080 R1 soloSalaId filtra después de sede y equipamiento", () => {
    // (a) Sin pedir nada, lo de siempre: la primera por orden.
    const deSiempre = calcularHuecos(entrada());
    expect(horas(deSiempre)).toEqual(TODAS);
    expect(new Set(deSiempre.map((h) => h.salaId))).toEqual(new Set([C1]));
    expect(calcularHuecos(entrada({ salaPedidaId: null }))).toEqual(deSiempre);
    // (e) Pedida una sala ocupada a las 10:00, esa hora no sale; las demás sí.
    // Con limpieza de 10 minutos, tampoco la de 09:30: chocaría con las 10:00.
    const ocupada = calcularHuecos(entrada({ salaPedidaId: C2, ocupadoSala: { [C2]: [ocupa("10:00", "10:30")] } }));
    expect(horas(ocupada)).toEqual(TODAS.filter((h) => h !== "09:30" && h !== "10:00"));
    expect(new Set(ocupada.map((h) => h.salaId))).toEqual(new Set([C2]));
  });

  it("080 R1 una sala pedida que no pasa los filtros no se asigna", () => {
    // (c) De otra sede que el tramo.
    expect(calcularHuecos(entrada({ salaPedidaId: L1 }))).toEqual([]);
    // (d) Sin el equipamiento que el tipo exige (C2 sí lo tiene).
    const rayosX = { id: "sv_rx", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: "Rayos X panorámico" };
    expect(calcularHuecos(entrada({ servicio: rayosX, salaPedidaId: C1 }))).toEqual([]);
    expect(horas(calcularHuecos(entrada({ servicio: rayosX, salaPedidaId: C2 })))).toEqual(TODAS);
    // Fuera de la lista de consultorios del tipo (079).
    const soloC1 = { id: "sv_c1", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null, salaIds: [C1] };
    expect(calcularHuecos(entrada({ servicio: soloC1, salaPedidaId: C2 }))).toEqual([]);
    // Una que no existe.
    expect(calcularHuecos(entrada({ salaPedidaId: "sa_fantasma" }))).toEqual([]);
  });

  it("080 R1 una sala pedida distinta de la fija del tramo no da hora", () => {
    // (f) Ruiz tiene ese día una fecha suelta con C1 fijo.
    const conFija = { franjas: [{ ...franja(RUIZ, POBLADO, "mon", "09:00", "12:00"), fecha: LUNES, salaId: C1 }] };
    const sinPedir = calcularHuecos(entrada(conFija));
    expect(horas(sinPedir)).toEqual(TODAS.slice(2));
    expect(calcularHuecos(entrada({ ...conFija, salaPedidaId: C2 }))).toEqual([]);
    expect(calcularHuecos(entrada({ ...conFija, salaPedidaId: C1 }))).toEqual(sinPedir);
    // (g) C1 reservada para Gómez de 09:00 a 12:00: Ruiz no la puede usar en ese rato.
    const reservada = calcularHuecos(entrada({
      salaPedidaId: C1, reservasSala: { [C1]: [{ ...ocupa("09:00", "12:00"), profesionalId: GOMEZ }] },
    }));
    expect(horas(reservada).filter((h) => h >= "09:00" && h < "12:00")).toEqual([]);
    expect(horas(reservada)).toContain("08:00");
  });

  it("080 H6 salaPedidaId deja solo horas en esa sala", () => {
    // (b) La segunda por orden: todas las horas salen en ella.
    const huecos = calcularHuecos(entrada({ salaPedidaId: C2 }));
    expect(horas(huecos)).toEqual(TODAS);
    expect(new Set(huecos.map((h) => h.salaId))).toEqual(new Set([C2]));
  });
});
