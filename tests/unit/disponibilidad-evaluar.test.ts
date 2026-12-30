import { describe, expect, it } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { evaluarDia } from "@/lib/disponibilidad-fechas";

/**
 * 078 T08 — Qué pasa con cada día de un guardado: entra («ok») o se omite con
 * su motivo. Hoy es martes 29 de diciembre de 2026; el negocio abre de lunes a
 * sábado de 08:00 a 18:00.
 */
const HOY = "2026-12-29";
const MARTES = "2027-03-09";
const DOMINGO = "2027-03-14";

const abierto = [{ start: "08:00", end: "18:00" }];
const semanal = (inicio: string, fin: string): FranjaDto => ({ dia: "tue", inicio, fin, sedeId: "s1", servicioIds: null });

type Entrada = Parameters<typeof evaluarDia>[0];
function evaluar(cambios: Partial<Entrada> = {}) {
  return evaluarDia({
    fecha: MARTES, clase: "atiende", rangos: [{ inicio: "09:00", fin: "12:00" }], todoElDia: false, hoy: HOY,
    horarioNegocio: { mon: abierto, tue: abierto, wed: abierto, thu: abierto, fri: abierto, sat: abierto },
    semanales: [], fechas: [], ausencias: [], diasEnPendientes: new Set(),
    ...cambios,
  });
}
const omitido = (motivo: string, detalle: string, fecha = MARTES) => ({ fecha, estado: "omitido", motivo, detalle });

describe("evaluarDia", () => {
  it("un día limpio entra", () => {
    expect(evaluar()).toEqual({ fecha: MARTES, estado: "ok", motivo: null, detalle: null });
  });

  it("078 F5 hoy y los días pasados se omiten", () => {
    expect(evaluar({ fecha: HOY })).toEqual(omitido("hoy", "hoy ya está en curso", HOY));
    expect(evaluar({ fecha: "2026-12-28" })).toEqual(omitido("pasado", "ya pasó", "2026-12-28"));
    // También las ausencias: lo de hoy ya está en curso.
    expect(evaluar({ fecha: HOY, clase: "no_atiende", todoElDia: true, rangos: [] }).motivo).toBe("hoy");
  });

  it("a más de un año se omite; justo a 365 días, no", () => {
    expect(evaluar({ fecha: "2027-12-29" }).estado).toBe("ok");
    expect(evaluar({ fecha: "2027-12-30" })).toEqual(omitido("lejos", "está a más de un año", "2027-12-30"));
  });

  it("un día con un cambio en Pendientes se omite", () => {
    expect(evaluar({ diasEnPendientes: new Set([MARTES]) }))
      .toEqual(omitido("en_pendientes", "tiene un cambio en Pendientes"));
  });

  it("078 F4 un día que el negocio no abre se omite", () => {
    expect(evaluar({ fecha: DOMINGO })).toEqual(omitido("cerrado", "el negocio no abre ese día", DOMINGO));
  });

  it("078 F4 fuera del horario del negocio se omite", () => {
    expect(evaluar({ rangos: [{ inicio: "17:00", fin: "19:00" }] }))
      .toEqual(omitido("fuera_de_horario", "el negocio abre de 08:00 a 18:00"));
  });

  it("una franja no cruza el descanso del negocio", () => {
    const partido = [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }];
    expect(evaluar({ rangos: [{ inicio: "11:00", fin: "15:00" }], horarioNegocio: { tue: partido } }))
      .toEqual(omitido("fuera_de_horario", "el negocio abre de 08:00 a 12:00 y de 14:00 a 18:00"));
  });

  it("si ese día no atiende, se omite con su motivo", () => {
    const ausencia = { fecha: MARTES, inicio: "11:00", fin: "13:00", motivo: null };
    expect(evaluar({ ausencias: [ausencia] })).toEqual(omitido("no_atiende", "no atiende"));
    expect(evaluar({ ausencias: [{ ...ausencia, motivo: "Congreso" }] }))
      .toEqual(omitido("no_atiende", "no atiende: Congreso"));
    // La de otro día, o la que acaba cuando empieza la franja, no cuenta.
    expect(evaluar({ ausencias: [{ ...ausencia, fecha: "2027-03-10" }] }).estado).toBe("ok");
    expect(evaluar({ ausencias: [{ ...ausencia, inicio: "08:00", fin: "09:00" }] }).estado).toBe("ok");
  });

  it("078 F3 un cruce con el horario semanal se omite", () => {
    expect(evaluar({ semanales: [semanal("09:00", "13:00")] }))
      .toEqual(omitido("cruza_semanal", "ya atiende 09:00–13:00 cada semana"));
    expect(evaluar({ semanales: [semanal("12:00", "18:00")] }).estado).toBe("ok"); // pegadas
    expect(evaluar({ semanales: [{ ...semanal("09:00", "13:00"), dia: "wed" }] }).estado).toBe("ok");
  });

  it("078 F3 un cruce con otra fecha se omite", () => {
    expect(evaluar({ fechas: [{ fecha: MARTES, inicio: "11:00", fin: "14:00" }] }))
      .toEqual(omitido("cruza_fecha", "ya tiene 11:00–14:00"));
    expect(evaluar({ fechas: [{ fecha: "2027-03-16", inicio: "11:00", fin: "14:00" }] }).estado).toBe("ok");
  });

  it("no pasa de seis franjas al día", () => {
    const fechas = [12, 13, 14, 15, 16, 17].map((h) => ({ fecha: MARTES, inicio: `${h}:00`, fin: `${h}:30` }));
    expect(evaluar({ fechas })).toEqual(omitido("limite", "ese día ya tiene 6 franjas"));
    expect(evaluar({ fechas: fechas.slice(1) }).estado).toBe("ok");
  });

  it("078 U2 una ausencia repetida se omite", () => {
    const ausencias = [{ fecha: MARTES, inicio: "00:00", fin: "24:00", motivo: null }];
    const pedido = { clase: "no_atiende" as const, ausencias };
    expect(evaluar({ ...pedido, rangos: [], todoElDia: true }))
      .toEqual(omitido("ya_no_atiende", "ya está como No atiende"));
    expect(evaluar({ ...pedido, rangos: [{ inicio: "09:00", fin: "10:00" }] }).motivo).toBe("ya_no_atiende");
  });

  it("«No atiende» no mira el horario del negocio ni el del doctor", () => {
    expect(evaluar({ clase: "no_atiende", todoElDia: true, rangos: [], fecha: DOMINGO }).estado).toBe("ok");
    expect(evaluar({
      clase: "no_atiende", rangos: [{ inicio: "19:00", fin: "20:00" }], semanales: [semanal("08:00", "20:00")],
    }).estado).toBe("ok");
  });

  it("con dos motivos manda el primero de la tabla", () => {
    expect(evaluar({
      semanales: [semanal("09:00", "13:00")], fechas: [{ fecha: MARTES, inicio: "09:00", fin: "10:00" }],
      ausencias: [{ fecha: MARTES, inicio: "09:00", fin: "10:00", motivo: null }],
    }).motivo).toBe("no_atiende");
    expect(evaluar({ fecha: DOMINGO, diasEnPendientes: new Set([DOMINGO]) }).motivo).toBe("en_pendientes");
  });
});
