/**
 * 078 T17 — Preparar un guardado de fechas. `armarGuardado` es PURA: decide qué
 * días entran, con qué consultorio, y la operación que se aplica. Zona
 * `America/Bogota`; hoy es el martes 29 de diciembre de 2026.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

const h = vi.hoisted(() => ({
  citas: [] as unknown[],
  bloqueos: [] as Record<string, unknown>[],
  /** Los `startUtc` que ya tienen una cita encima. */
  ocupados: [] as string[],
  permiso: "directo" as "directo" | "propio" | "no",
  turnos: [] as string[],
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => {
    const abierto = [{ start: "08:00", end: "18:00" }];
    return { timezone: "America/Bogota", maxDaysAhead: 60, weeklyHours: { tue: abierto, thu: abierto } };
  },
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  puedeEditarHorario: async () => h.permiso,
}));
vi.mock("@/server/agenda/profesionales/solicitudes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/solicitudes")>()),
  citasFuturas: async () => h.citas,
}));
vi.mock("@/server/agenda/profesionales/turno", () => ({
  tomarTurnoDeAgenda: async () => {
    h.turnos.push("toma");
    return () => h.turnos.push("suelta");
  },
}));
vi.mock("@/server/agenda/service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/service")>();
  return {
    ...original,
    createBlock: async (input: { startUtc: string }) => {
      if (h.ocupados.includes(input.startUtc)) throw new original.BookingError("slot_taken", "ocupado");
      h.bloqueos.push(input);
      return { id: `bk_${h.bloqueos.length}` };
    },
  };
});

import {
  armarGuardado, enTramosDeDia, guardarFechas,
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

describe("guardarFechas", () => {
  const actor = { userId: "usr_1", organizationId: "org_1", memberId: "mem_1", role: "owner", politica: {} } as never;
  const guardar = (extra: Partial<GuardadoFechas> = {}) => guardarFechas(actor, pedir(extra), AHORA);
  const escritas = (tabla: unknown, op?: "insert" | "delete") => falsa.de(tabla, op).length;

  beforeEach(() => {
    falsa.reset();
    h.citas = [];
    h.bloqueos = [];
    h.ocupados = [];
    h.permiso = "directo";
    h.turnos = [];
    falsa.con(schema.profesional, [{ id: "pr_1", nombre: "Dra. Fechas" }]);
    falsa.con(schema.sede, [{ id: "s1", nombre: "Poblado", predeterminada: true }]);
    falsa.con(schema.sala, [{ id: "c1", sedeId: "s1", nombre: "Consultorio 1", orden: 1, equipamiento: [], limpiezaMinutos: null, activa: true }]);
  });

  it("sin citas afectadas aplica al instante, dentro del turno", async () => {
    const r = await guardar({ dias: [MAR9, JUE11] });
    expect(r).toMatchObject({ estado: "aplicado", quitadas: [], dias: [{ fecha: MAR9, estado: "ok" }, { fecha: JUE11, estado: "ok" }] });
    const [filas] = falsa.de(schema.franjaFecha, "insert").map((e) => e.valores as Record<string, unknown>[]);
    expect(filas).toMatchObject([
      { organizationId: "org_1", profesionalId: "pr_1", fecha: MAR9, autorUserId: "usr_1" },
      { organizationId: "org_1", profesionalId: "pr_1", fecha: JUE11, autorUserId: "usr_1" },
    ]);
    expect(escritas(schema.serieFecha, "insert")).toBe(1);
    expect(h.turnos.filter((t) => t === "toma")).toHaveLength(1);
    expect(h.turnos.at(-1)).toBe("suelta");
    // Quien configura no se avisa a sí mismo.
    expect(escritas(schema.pendienteAgenda)).toBe(0);
  });

  it("078 Y2 con citas afectadas se crea la solicitud y nada cambia", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", MAR9)]);
    h.citas = [{
      id: "bk_1", scheduledAt: new Date("2027-03-09T14:00:00Z"), durationMinutes: 45, sedeId: "s1", servicioId: null,
      contactoNombre: "Ana", servicioNombre: null,
    }];
    const r = await guardar({ rangos: [{ inicio: "10:00", fin: "12:00" }], reemplaza: { alcance: "dia", ids: ["ff_1"], ausenciaIds: [] } });
    expect(r).toMatchObject({ estado: "pendiente", afectadas: 1, dias: [{ fecha: MAR9, estado: "ok" }] });
    expect(falsa.de(schema.solicitudCambio, "insert")[0]!.valores).toMatchObject({
      tipo: "fechas", profesionalId: "pr_1", propuesta: { tipo: "fechas", dias: [MAR9], operacion: { quitar: ["ff_1"] } },
    });
    expect(falsa.de(schema.pendienteAgenda, "insert")[0]!.valores).toMatchObject({ tipo: "solicitud_cambio", sedeId: "s1" });
    expect(escritas(schema.franjaFecha)).toBe(0);
    expect(escritas(schema.serieFecha)).toBe(0);
    expect(h.bloqueos).toEqual([]);
  });

  it("si ningún día entra no se escribe nada, tampoco lo que se iba a reemplazar", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", MAR9)]);
    const r = await guardar({ rangos: [{ inicio: "17:00", fin: "19:00" }], reemplaza: { alcance: "dia", ids: ["ff_1"], ausenciaIds: [] } });
    expect(r).toMatchObject({ estado: "rechazado", codigo: "sin_dias_validos" });
    expect((r as RechazoFechas).mensaje).toContain("el negocio abre de 08:00 a 18:00");
    expect(falsa.escrituras).toEqual([]);
  });

  it("si todos los días están en Pendientes responde ya_hay_solicitud", async () => {
    falsa.con(schema.solicitudCambio, [{ id: "sol_1", propuesta: { tipo: "fechas", operacion: {}, dias: [MAR9] } }]);
    const r = await guardar();
    expect(r).toMatchObject({ estado: "rechazado", codigo: "ya_hay_solicitud", mensaje: "Ya hay un cambio en Pendientes para el 9 mar." });
  });

  it("sin permiso no se escribe nada y el turno se suelta", async () => {
    h.permiso = "no";
    expect(await guardar()).toMatchObject({ estado: "rechazado", codigo: "sin_permiso" });
    expect(falsa.escrituras).toEqual([]);
    expect(h.turnos).toEqual(["toma", "suelta"]);
  });

  it("una ausencia que choca con una cita de última hora se dice y las demás entran", async () => {
    h.ocupados = ["2027-03-09T05:00:00.000Z"];
    const r = await guardarFechas(actor, noAtiende({ dias: [MAR9, JUE11] }), AHORA);
    expect(r).toMatchObject({
      estado: "aplicado",
      ausenciasCreadas: [{ id: "bk_1", desdeUtc: "2027-03-11T05:00:00.000Z" }],
      dias: [
        { fecha: MAR9, estado: "omitido", detalle: "tiene una cita o una ausencia en esas horas" },
        { fecha: JUE11, estado: "ok" },
      ],
    });
    expect(h.bloqueos).toMatchObject([{ profesionalId: "pr_1", durationMinutes: 1440, serieFechaId: expect.stringMatching(/^sf_/) }]);
  });

  it("si lo hace el propio doctor queda un aviso en Pendientes", async () => {
    h.permiso = "propio";
    expect((await guardar()).estado).toBe("aplicado");
    expect(falsa.de(schema.pendienteAgenda, "insert")[0]!.valores).toMatchObject({ tipo: "cambio_aplicado", profesionalId: "pr_1" });
  });
});
