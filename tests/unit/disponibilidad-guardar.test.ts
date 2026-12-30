/**
 * 078 T17 — Preparar un guardado de fechas. `armarGuardado` es PURA: decide qué
 * días entran, con qué consultorio, y la operación que se aplica. Zona
 * `America/Bogota`; hoy es el martes 29 de diciembre de 2026.
 */
import { describe, expect, it } from "vitest";
import {
  armarGuardado, enTramosDeDia,
  type ContextoDeGuardado, type GuardadoArmado, type GuardadoFechas, type RechazoFechas,
} from "@/server/agenda/profesionales/fechas";
import type { FranjaFechaDto } from "@/lib/disponibilidad-fechas";

const AHORA = new Date("2026-12-29T15:00:00Z");
// Martes 9, jueves 11, martes 16 y martes 23 de marzo de 2027.
const [MAR9, JUE11, MAR16, MAR23] = ["2027-03-09", "2027-03-11", "2027-03-16", "2027-03-23"] as const;
const abierto = [{ start: "08:00", end: "18:00" }];

const fila = (id: string, fecha: string, extra: Partial<FranjaFechaDto> = {}): FranjaFechaDto =>
  ({ id, profesionalId: "pr_1", sedeId: "s1", fecha, inicio: "09:00", fin: "12:00", salaId: null, serieId: null, ...extra });
const ctx = (extra: Partial<ContextoDeGuardado> = {}): ContextoDeGuardado => ({
  profesionalId: "pr_1", timezone: "America/Bogota",
  weeklyHours: { mon: abierto, tue: abierto, wed: abierto, thu: abierto, fri: abierto, sat: abierto },
  sedesActivas: ["s1", "s2"],
  salas: [
    { id: "c1", nombre: "Consultorio 1", sedeId: "s1" },
    { id: "c2", nombre: "Consultorio 2", sedeId: "s1" },
    { id: "c9", nombre: "Consultorio 9", sedeId: "s2" },
  ],
  semanales: [], fechas: [], ausencias: [], serie: null, festivos: [], diasEnPendientes: [], ocupaciones: [],
  ...extra,
});
const pedir = (extra: Partial<GuardadoFechas> = {}): GuardadoFechas => ({
  profesionalId: "pr_1", clase: "atiende", dias: [MAR9], repetir: null,
  rangos: [{ inicio: "09:00", fin: "12:00" }], todoElDia: false, motivo: null,
  sedeId: "s1", salaId: null, reemplaza: null, ...extra,
});
const noAtiende = (extra: Partial<GuardadoFechas> = {}): GuardadoFechas =>
  pedir({ clase: "no_atiende", sedeId: null, rangos: [], todoElDia: true, ...extra });
function armado(c: ContextoDeGuardado, e: GuardadoFechas): GuardadoArmado {
  const r = armarGuardado(c, e, AHORA);
  if (r.estado !== "armado") throw new Error(`rechazado: ${r.codigo} ${r.mensaje}`);
  return r;
}
function rechazo(c: ContextoDeGuardado, e: GuardadoFechas): RechazoFechas {
  const r = armarGuardado(c, e, AHORA);
  if (r.estado !== "rechazado") throw new Error("se armó");
  return r;
}
const estados = (r: GuardadoArmado) => r.dias.map((d) => [d.fecha, d.motivo ?? d.estado]);
const cita = (fecha: string, inicio: string, fin: string, salaId = "c2") =>
  ({ salaId, fecha, inicio, fin, motivo: "1 cita", esCita: true });
const reserva = (fecha: string, inicio: string, fin: string, salaId: string) =>
  ({ salaId, fecha, inicio, fin, motivo: "reservado para Dra. Ruiz", esCita: false });

describe("armarGuardado · qué días entran", () => {
  it("un solo día no crea serie y toca solo ese día", () => {
    const r = armado(ctx(), pedir());
    expect(r.operacion).toEqual({
      quitar: [], quitarAusencias: [], ausencias: [], series: [],
      poner: [{ sedeId: "s1", fecha: MAR9, inicio: "09:00", fin: "12:00", salaId: null, serieId: null }],
    });
    expect(r.diasTocados).toEqual([MAR9]);
    expect(r.dias).toEqual([{ fecha: MAR9, estado: "ok", motivo: null, detalle: null, sala: "cualquiera" }]);
  });

  it("078 F6 de varios días se guardan los que sirven", () => {
    const r = armado(ctx({ fechas: [fila("ff_1", MAR9)] }), pedir({ dias: [MAR16, MAR9, JUE11, JUE11] }));
    expect(estados(r)).toEqual([[MAR9, "cruza_fecha"], [JUE11, "ok"], [MAR16, "ok"]]);
    expect(r.operacion.poner.map((p) => p.fecha)).toEqual([JUE11, MAR16]);
    // E4: los que entran juntos comparten grupo.
    expect(r.operacion.series).toMatchObject([{ clase: "atiende", repite: false, dias: [], desde: JUE11, hasta: MAR16 }]);
    expect(new Set(r.operacion.poner.map((p) => p.serieId))).toEqual(new Set([r.operacion.series[0]!.id]));
  });

  it("078 F6 sin ningún día válido no se guarda nada", () => {
    const r = armado(ctx({ fechas: [fila("ff_1", MAR9)] }), pedir({ dias: [MAR9, "2026-12-29", "2026-12-28", "2027-03-14"] }));
    expect(estados(r)).toEqual([["2026-12-28", "pasado"], ["2026-12-29", "hoy"], [MAR9, "cruza_fecha"], ["2027-03-14", "cerrado"]]);
    expect(r.operacion).toEqual({ quitar: [], quitarAusencias: [], poner: [], ausencias: [], series: [] });
    expect(r.diasTocados).toEqual([]);
  });

  it("078 AO7 la respuesta trae todos los días con su estado", () => {
    const r = armado(
      ctx({ festivos: [{ fecha: MAR16, nombre: "Festivo de prueba" }], fechas: [fila("ff_1", MAR9)] }),
      pedir({ dias: null, repetir: { dias: ["tue", "thu"], desde: MAR9, hasta: MAR23, omitirFestivos: true } })
    );
    expect(estados(r)).toEqual([
      [MAR9, "cruza_fecha"], [JUE11, "ok"], [MAR16, "festivo"], ["2027-03-18", "ok"], [MAR23, "ok"],
    ]);
    expect(r.dias.find((d) => d.fecha === MAR16)?.detalle).toBe("es festivo");
    expect(r.operacion.series).toMatchObject([{ repite: true, dias: ["tue", "thu"], desde: MAR9, hasta: MAR23, omitirFestivos: true }]);
  });

  it("078 Y4 un día en Pendientes se omite", () => {
    const r = armado(ctx({ diasEnPendientes: [MAR9] }), pedir({ dias: [MAR9, JUE11] }));
    expect(estados(r)).toEqual([[MAR9, "en_pendientes"], [JUE11, "ok"]]);
    expect(r.operacion.poner.map((p) => p.fecha)).toEqual([JUE11]);
  });
});

describe("armarGuardado · el consultorio", () => {
  it("078 K4 el día con el fijo ocupado pasa a cualquiera libre", () => {
    const r = armado(ctx({ ocupaciones: [cita(MAR9, "11:30", "12:10")] }), pedir({ dias: [MAR9, JUE11], salaId: "c2" }));
    expect(r.dias.map((d) => d.sala)).toEqual(["cualquiera", "fija"]);
    expect(r.operacion.poner.map((p) => p.salaId)).toEqual([null, "c2"]);
    expect(r.salas).toEqual([
      { id: "c1", nombre: "Consultorio 1", libres: 2, de: 2, ocupados: [], motivos: [] },
      { id: "c2", nombre: "Consultorio 2", libres: 1, de: 2, ocupados: [MAR9], motivos: ["1 cita"] },
    ]);
  });

  it("con todos reservados para otros durante todas las horas, el día se omite", () => {
    const todo = [reserva(MAR9, "08:00", "12:00", "c1"), reserva(MAR9, "09:00", "10:30", "c2"), reserva(MAR9, "10:30", "13:00", "c2")];
    for (const salaId of [null, "c2"]) {
      const r = armado(ctx({ ocupaciones: todo }), pedir({ salaId }));
      expect(r.dias).toEqual([{ fecha: MAR9, estado: "omitido", motivo: "sin_consultorio", detalle: "no hay consultorio libre", sala: null }]);
    }
    // Si a uno le queda un rato libre, o lo que lo ocupa es una cita, el día sirve.
    expect(estados(armado(ctx({ ocupaciones: todo.slice(0, 2) }), pedir()))).toEqual([[MAR9, "ok"]]);
    expect(estados(armado(ctx({ ocupaciones: [todo[0]!, cita(MAR9, "08:00", "13:00")] }), pedir()))).toEqual([[MAR9, "ok"]]);
  });
});

describe("armarGuardado · cambiar lo que ya hay", () => {
  const serie = { id: "sf_1", clase: "atiende", repite: true, dias: ["tue"], desde: MAR9, hasta: MAR23, omitirFestivos: true } as const;
  const deSerie = [MAR9, MAR16, MAR23].map((f, i) => fila(`ff_${i}`, f, { serieId: "sf_1" }));

  it("078 E3 solo este día saca la fila de su serie", () => {
    const r = armado(ctx({ fechas: deSerie }), pedir({
      dias: [MAR16], rangos: [{ inicio: "10:00", fin: "11:00" }], reemplaza: { alcance: "dia", ids: ["ff_1"], ausenciaIds: [] },
    }));
    expect(r.operacion.quitar).toEqual(["ff_1"]);
    expect(r.operacion.poner).toEqual([{ sedeId: "s1", fecha: MAR16, inicio: "10:00", fin: "11:00", salaId: null, serieId: null }]);
    expect(r.operacion.series).toEqual([]);
  });

  it("078 E3 toda la serie reemplaza los días por venir", () => {
    const hoy = fila("ff_hoy", "2026-12-29", { serieId: "sf_1" });
    const r = armado(ctx({ fechas: [hoy, ...deSerie], serie: { ...serie, dias: [...serie.dias] } }), pedir({
      dias: null, repetir: { dias: ["tue"], desde: MAR9, hasta: MAR16, omitirFestivos: true },
      rangos: [{ inicio: "14:00", fin: "16:00" }], reemplaza: { alcance: "serie", serieId: "sf_1" },
    }));
    expect(r.operacion.quitar).toEqual(["ff_0", "ff_1", "ff_2"]);
    expect(r.operacion.poner.map((p) => [p.fecha, p.inicio, p.serieId])).toEqual([[MAR9, "14:00", "sf_1"], [MAR16, "14:00", "sf_1"]]);
    // Conserva su id, con la regla nueva.
    expect(r.operacion.series).toMatchObject([{ id: "sf_1", hasta: MAR16 }]);
    expect(r.diasTocados).toEqual([MAR9, MAR16, MAR23]);
  });

  it("al cambiar la serie, un día con un cambio en Pendientes se queda como está", () => {
    const r = armado(ctx({ fechas: deSerie, serie: { ...serie, dias: [...serie.dias] }, diasEnPendientes: [MAR16] }), pedir({
      dias: null, repetir: { dias: ["tue"], desde: MAR9, hasta: MAR23, omitirFestivos: true },
      rangos: [{ inicio: "14:00", fin: "16:00" }], reemplaza: { alcance: "serie", serieId: "sf_1" },
    }));
    expect(r.operacion.quitar).toEqual(["ff_0", "ff_2"]);
    expect(r.diasTocados).toEqual([MAR9, MAR23]);
  });

  it("lo que reemplaza tiene que ser de ese doctor", () => {
    const deOtro = pedir({ reemplaza: { alcance: "dia", ids: ["ff_de_otro"], ausenciaIds: [] } });
    expect(rechazo(ctx({ fechas: deSerie }), deOtro).codigo).toBe("datos_invalidos");
    expect(rechazo(ctx(), pedir({ reemplaza: { alcance: "serie", serieId: "sf_otro" } })).codigo).toBe("datos_invalidos");
  });

  it("mover a otro día uno que está en Pendientes se rechaza", () => {
    const r = rechazo(ctx({ fechas: deSerie, diasEnPendientes: [MAR9] }),
      pedir({ dias: [JUE11], reemplaza: { alcance: "dia", ids: ["ff_0"], ausenciaIds: [] } }));
    expect(r.codigo).toBe("ya_hay_solicitud");
  });
});

describe("armarGuardado · no atiende", () => {
  it("todo el día es una ausencia por día, de medianoche a medianoche", () => {
    const r = armado(ctx(), noAtiende({ dias: [MAR9, JUE11], motivo: "  Congreso " }));
    const serieId = r.operacion.series[0]!.id;
    expect(r.operacion.ausencias).toEqual([
      { desdeUtc: "2027-03-09T05:00:00.000Z", hastaUtc: "2027-03-10T05:00:00.000Z", motivo: "Congreso", serieId },
      { desdeUtc: "2027-03-11T05:00:00.000Z", hastaUtc: "2027-03-12T05:00:00.000Z", motivo: "Congreso", serieId },
    ]);
    expect(r.operacion.series[0]!.clase).toBe("no_atiende");
    expect(r.salas).toEqual([]);
    expect(r.diasTocados).toEqual([MAR9, JUE11]);
  });

  it("por horas, una por franja; lo que ya está como No atiende se omite", () => {
    const ya = { id: "bk_1", desdeUtc: "2027-03-09T14:00:00.000Z", hastaUtc: "2027-03-09T15:00:00.000Z", motivo: null, serieId: null };
    const r = armado(ctx({ ausencias: [ya] }), noAtiende({
      dias: [MAR9, JUE11], todoElDia: false, rangos: [{ inicio: "09:00", fin: "10:00" }, { inicio: "15:00", fin: "16:00" }],
    }));
    expect(estados(r)).toEqual([[MAR9, "ya_no_atiende"], [JUE11, "ok"]]);
    expect(r.operacion.ausencias.map((a) => a.desdeUtc)).toEqual(["2027-03-11T14:00:00.000Z", "2027-03-11T20:00:00.000Z"]);
  });
});

describe("armarGuardado · lo que no vale", () => {
  it.each<[string, GuardadoFechas]>([
    ["ni días ni repetición", pedir({ dias: null })],
    ["las dos cosas", pedir({ repetir: { dias: ["tue"], desde: MAR9, hasta: MAR16, omitirFestivos: true } })],
    ["un día que no existe", pedir({ dias: ["2027-02-30"] })],
    ["una repetición al revés", pedir({ dias: null, repetir: { dias: ["tue"], desde: MAR16, hasta: MAR9, omitirFestivos: true } })],
    ["una repetición sin ningún día", pedir({ dias: null, repetir: { dias: ["sun"], desde: MAR9, hasta: JUE11, omitirFestivos: true } })],
    ["más de 320 días", pedir({ dias: null, repetir: { dias: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], desde: "2027-01-01", hasta: "2027-12-01", omitirFestivos: false } })],
    ["una repetición de años", pedir({ dias: null, repetir: { dias: ["tue"], desde: MAR9, hasta: "2030-01-01", omitirFestivos: false } })],
    ["sin sede", pedir({ sedeId: null })],
    ["una sede retirada", pedir({ sedeId: "s_vieja" })],
    ["un consultorio de otra sede", pedir({ salaId: "c9" })],
    ["sin horas", pedir({ rangos: [] })],
    ["horas al revés", pedir({ rangos: [{ inicio: "12:00", fin: "09:00" }] })],
    ["una ausencia con sede", noAtiende({ sedeId: "s1" })],
    ["una ausencia sin horas", noAtiende({ todoElDia: false })],
  ])("%s → datos_invalidos", (_nombre, entrada) => {
    expect(rechazo(ctx(), entrada).codigo).toBe("datos_invalidos");
  });
});

describe("enTramosDeDia", () => {
  it("parte lo que pasa de un día a otro y dice 24:00 al acabar a medianoche", () => {
    expect(enTramosDeDia(new Date("2027-03-09T19:00:00Z"), new Date("2027-03-11T05:00:00Z"), "America/Bogota")).toEqual([
      { fecha: "2027-03-09", inicio: "14:00", fin: "24:00" },
      { fecha: "2027-03-10", inicio: "00:00", fin: "24:00" },
    ]);
  });
});
