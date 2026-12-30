import { describe, expect, it } from "vitest";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import type { FranjaMotor } from "@/server/agenda/profesionales/motor";
import { armarOcupacion } from "@/server/agenda/profesionales/ocupacion-semana";

/** 080 T14 — La ocupación anónima de la semana (V5, L2). Pura. */

const TZ = "America/Bogota";
const LUN = "2027-01-04";
const MAR = "2027-01-05";
const instante = (hora: string, dia = LUN) => zonedWallClockToUtc(dia, hora, TZ)!.toISOString();
/** Como las que arma `cargarAgenda`, con un dato de más: lo que no son los dos instantes no puede salir. */
const cita = (desde: string, hasta: string, dia = LUN) =>
  ({ id: "bk_secreto", persona: "Persona Secreta", startUtc: instante(desde, dia), endUtc: instante(hasta, dia) });
const franja = (profesionalId: string, sedeId: string, dia: WeekdayKey, inicio: string, fin: string): FranjaMotor =>
  ({ profesionalId, sedeId, dia, inicio, fin, servicioIds: null });

type Entrada = Parameters<typeof armarOcupacion>[0];
function armar(cambios: Partial<Entrada> = {}) {
  return armarOcupacion({
    agenda: {
      franjas: [
        franja("ruiz", "poblado", "mon", "14:00", "18:00"),
        franja("ruiz", "poblado", "mon", "08:00", "12:00"),
        franja("ruiz", "laureles", "tue", "09:00", "11:00"),
        franja("oculto", "poblado", "mon", "08:00", "12:00"),
        { ...franja("perez", "poblado", "tue", "09:00", "11:00"), fecha: MAR, salaId: "c2" },
      ],
      salas: [],
      ocupadoProfesional: { ruiz: [cita("10:00", "10:30")], oculto: [cita("08:00", "09:00")], perez: [] },
      ocupadoSala: { c1: [cita("10:00", "10:40")], oculta: [cita("08:00", "09:10")] },
      cierres: [cita("22:00", "23:00", "2027-01-03"), cita("20:00", "23:30", MAR)],
      horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }], tue: [{ start: "08:00", end: "18:00" }] },
      timezone: TZ, pasoMinutos: 30, desdeISO: LUN, hastaISO: "2027-01-12",
      minInicioMs: Date.parse(instante("09:00", "2026-12-30")),
      regla: "orden", citasPorDia: {},
    },
    fromISO: LUN, toISO: "2027-01-12", profesionalIds: ["ruiz", "perez"], salaIds: ["c1", "c2"], sedes: "todas",
    ahoraMs: Date.parse(instante("08:00", "2026-12-30")), maxDiasAdelante: 30,
    ...cambios,
  });
}

describe("armarOcupacion", () => {
  it("080 V5 armarOcupacion resuelve las ventanas por fecha", () => {
    const { ventanas, ...resto } = armar();
    expect(resto).toMatchObject({ timezone: TZ, pasoMinutos: 30, desdeUtc: instante("09:00", "2026-12-30"), hastaDia: "2027-01-29" });
    // El horario de cada semana sale todas las semanas, en orden y sin consultorio fijo.
    expect(ventanas.filter((v) => v.profesionalId === "ruiz" && v.sedeId === "poblado")).toEqual(
      [LUN, "2027-01-11"].flatMap((dia) => [["08:00", "12:00"], ["14:00", "18:00"]].map(([inicio, fin]) =>
        ({ profesionalId: "ruiz", sedeId: "poblado", dia, inicio, fin, salaId: null })))
    );
    // La fecha suelta, solo ese martes y con su consultorio.
    expect(ventanas.filter((v) => v.profesionalId === "perez")).toEqual([
      { profesionalId: "perez", sedeId: "poblado", dia: MAR, inicio: "09:00", fin: "11:00", salaId: "c2" },
    ]);
  });

  it("080 L2 armarOcupacion no lleva ids de citas ni nombres", () => {
    const salida = armar();
    const texto = JSON.stringify(salida);
    expect(texto).not.toContain("bk_secreto");
    expect(texto).not.toContain("Persona Secreta");
    expect(salida.ocupado.profesionales).toEqual({ ruiz: [{ startUtc: instante("10:00"), endUtc: instante("10:30") }] });
    expect(salida.ocupado.salas).toEqual({ c1: [{ startUtc: instante("10:00"), endUtc: instante("10:40") }] });
    // Lo de fuera del rango no sale: el bloqueo del domingo anterior.
    expect(salida.ocupado.cierres).toEqual([{ startUtc: instante("20:00", MAR), endUtc: instante("23:30", MAR) }]);
    // Lo que se pasa del rango se recorta a su último minuto.
    expect(armar({ toISO: LUN, agenda: { ...armarAgenda(), cierres: [cita("20:00", "23:30", LUN), { startUtc: instante("23:00"), endUtc: instante("03:00", MAR) }] } })
      .ocupado.cierres.at(-1)).toEqual({ startUtc: instante("23:00"), endUtc: instante("00:00", MAR) });
  });

  it("080 L2 solo salen los recursos visibles", () => {
    const salida = armar();
    expect(JSON.stringify(salida)).not.toContain("ocult");
    expect(Object.keys(salida.ocupado.profesionales)).toEqual(["ruiz"]);
    // Una doctora visible que atiende en dos sedes: solo las horas de las que el actor ve.
    const sedesDe = (sedes: Entrada["sedes"]) =>
      new Set(armar({ sedes }).ventanas.filter((v) => v.profesionalId === "ruiz").map((v) => v.sedeId));
    expect(sedesDe(["poblado"])).toEqual(new Set(["poblado"]));
    expect(sedesDe("todas")).toEqual(new Set(["poblado", "laureles"]));
  });
});

/** Una agenda vacía con los ajustes de siempre. */
function armarAgenda(): Entrada["agenda"] {
  return {
    franjas: [], salas: [], ocupadoProfesional: {}, ocupadoSala: {}, cierres: [], horarioNegocio: {},
    timezone: TZ, pasoMinutos: 30, desdeISO: LUN, hastaISO: LUN, minInicioMs: 0,
    regla: "orden", citasPorDia: {},
  };
}
