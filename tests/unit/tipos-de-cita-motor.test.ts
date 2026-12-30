/**
 * 079 — Lo que los tipos de cita y la preferencia añaden al motor. Puro: datos
 * en memoria, los de la clínica de prueba de la 075 (Ruiz y Gómez en Poblado el
 * lunes 21 de diciembre de 2026, dos consultorios). Zona `America/Bogota`.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos,
  type EntradaMotor,
  type FranjaMotor,
  type HuecoMotor,
  type ProfesionalMotor,
  type SalaMotor,
  type ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const RUIZ = "pr_ruiz";
const GOMEZ = "pr_gomez";

const enUtc = (hhmm: string) => zonedWallClockToUtc(LUNES, hhmm, TZ)!.toISOString();
const ocupa = (desde: string, hasta: string) => ({ startUtc: enUtc(desde), endUtc: enUtc(hasta) });
const deQuien = (huecos: HuecoMotor[], hhmm: string) => huecos.find((h) => h.startUtc === enUtc(hhmm))?.profesionalId ?? null;

const ruiz: ProfesionalMotor = { id: RUIZ, nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] };
const gomez: ProfesionalMotor = { id: GOMEZ, nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_diseno"] };
const resina: ServicioMotor = { id: "sv_resina", duracionMinutos: 60, especialidadId: "es_diseno", equipamientoRequerido: null };
const limpieza: ServicioMotor = { id: "sv_limpieza", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const salas: SalaMotor[] = [
  { id: "sa_1", sedeId: "sd_p", orden: 1, equipamiento: [], limpiezaMinutos: 10 },
  { id: "sa_2", sedeId: "sd_p", orden: 2, equipamiento: [], limpiezaMinutos: 10 },
];
const franja = (profesionalId: string, inicio: string, fin: string): FranjaMotor => ({
  profesionalId, sedeId: "sd_p", dia: "mon", inicio, fin, servicioIds: null,
});

function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: resina,
    profesionales: [ruiz, gomez],
    franjas: [franja(RUIZ, "08:00", "12:00"), franja(GOMEZ, "08:00", "13:00")],
    salas,
    ocupadoProfesional: {},
    ocupadoSala: {},
    cierres: [],
    horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }] },
    timezone: TZ,
    pasoMinutos: 30,
    desdeISO: LUNES,
    hastaISO: LUNES,
    minInicioMs: 0,
    regla: "orden",
    citasPorDia: {},
    preferidoId: null,
    motivoPreferido: null,
    soloPreferido: false,
    sedePreferidaId: null,
    ...cambios,
  };
}

describe("quién no atiende un tipo", () => {
  it("079 ES5 el motor no ofrece al doctor que lo tiene excluido", () => {
    const conExclusion = [{ ...ruiz, serviciosExcluidos: [resina.id] }, gomez];
    const huecos = calcularHuecos(entrada({ profesionales: conExclusion }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    // Los demás tipos de Ruiz siguen igual.
    const otro = { ...resina, id: "sv_diseno" };
    expect(deQuien(calcularHuecos(entrada({ servicio: otro, profesionales: conExclusion })), "09:00")).toBe(RUIZ);
  });

  it("vale también para un tipo sin especialidad", () => {
    const profesionales = [{ ...ruiz, serviciosExcluidos: [limpieza.id] }, gomez];
    const huecos = calcularHuecos(entrada({ servicio: limpieza, profesionales }));
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    expect(deQuien(calcularHuecos(entrada({ servicio: limpieza })), "09:00")).toBe(RUIZ);
  });

  it("si todos lo excluyen no hay horas", () => {
    const profesionales = [ruiz, gomez].map((p) => ({ ...p, serviciosExcluidos: [resina.id] }));
    expect(calcularHuecos(entrada({ profesionales }))).toEqual([]);
  });
});

/** Dos doctores, dos salas y citas de los dos: algo que decidir a cada hora. */
const conCitas: Partial<EntradaMotor> = {
  ocupadoProfesional: { [RUIZ]: [ocupa("09:00", "10:00")], [GOMEZ]: [ocupa("11:00", "12:00")] },
  ocupadoSala: { sa_1: [ocupa("09:00", "10:10")], sa_2: [ocupa("11:00", "12:10")] },
  citasPorDia: { [RUIZ]: { [LUNES]: 2 }, [GOMEZ]: { [LUNES]: 1 } },
};
/** La misma entrada con todo lo que añade la 079, en sus valores neutros. */
const conCamposNeutros = (e: EntradaMotor): EntradaMotor => ({
  ...e,
  servicio: { ...e.servicio, salaIds: null },
  profesionales: e.profesionales.map((p) => ({ ...p, serviciosExcluidos: [], peso: 1 })),
  semilla: "x",
});

describe("sin nada configurado", () => {
  it("079 RG1 sin exclusiones, sin lista de salas y con el orden copiado el motor decide igual", () => {
    for (const regla of ["orden", "menos_citas"] as const) {
      const antes = entrada({ ...conCitas, regla });
      const huecos = calcularHuecos(antes);
      expect(huecos.length).toBeGreaterThan(0);
      expect(calcularHuecos(conCamposNeutros(antes))).toEqual(huecos);
    }
  });
});
