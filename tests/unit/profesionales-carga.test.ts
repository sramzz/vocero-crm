import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T27 — Cargar la entrada del motor. `repartirOcupacion` es PURA (a quién
 * ocupa cada fila de `booking`); `cargarEntrada` lee con la base de mentira
 * (regla 4) y anota cada `where` para comprobar que TODA lectura lleva la
 * organización (regla 3) y que la ventana de citas se lee por solapamiento.
 */

const h = vi.hoisted(() => ({
  /** Cada `where` que armó el cargador, con la tabla de su `from`. */
  consultas: [] as { tabla: unknown; condicion: unknown }[],
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const db = dbFalsa();
      const seleccionar = db.select as () => Record<string, (...a: unknown[]) => unknown>;
      db.select = () => {
        const cadena = seleccionar();
        let tabla: unknown;
        const from = cadena.from!;
        const where = cadena.where!;
        cadena.from = (t: unknown) => {
          tabla = t;
          return from(t);
        };
        cadena.where = (condicion: unknown) => {
          h.consultas.push({ tabla, condicion });
          return where(condicion);
        };
        return cadena;
      };
      return db;
    },
  };
});

import { cargarEntrada, leerPropuesta, repartirOcupacion, type FilaOcupacion } from "@/server/agenda/profesionales/carga";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";

function en(hhmm: string, dia = LUNES): Date {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${dia} ${hhmm}`);
  return fecha;
}
const iso = (fecha: Date) => fecha.toISOString();

function fila(parcial: Partial<FilaOcupacion> & Pick<FilaOcupacion, "scheduledAt">): FilaOcupacion {
  return {
    id: "bk_1", kind: "session", durationMinutes: 60, limpiezaMinutos: 0, profesionalId: null, salaId: null,
    ...parcial,
  };
}

describe("repartirOcupacion", () => {
  it("una cita con profesional y sala (limpieza 10): el intervalo de la sala es 10 min más largo que el del profesional", () => {
    const r = repartirOcupacion([
      fila({ scheduledAt: en("10:00"), durationMinutes: 60, limpiezaMinutos: 10, profesionalId: "pr_1", salaId: "sa_1" }),
    ], TZ);
    expect(r.ocupadoProfesional).toEqual({ pr_1: [{ startUtc: iso(en("10:00")), endUtc: iso(en("11:00")) }] });
    expect(r.ocupadoSala).toEqual({ sa_1: [{ startUtc: iso(en("10:00")), endUtc: iso(en("11:10")) }] });
    expect(r.cierres).toEqual([]);
  });

  it("un bloqueo sin recursos es un cierre general", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_b", kind: "block", scheduledAt: en("12:00"), durationMinutes: 120 }),
    ], TZ);
    expect(r.cierres).toEqual([{ startUtc: iso(en("12:00")), endUtc: iso(en("14:00")) }]);
    expect(r.ocupadoProfesional).toEqual({});
    expect(r.ocupadoSala).toEqual({});
    expect(r.citasPorDia).toEqual({});
  });

  it("una ausencia (bloqueo con profesional) ocupa al profesional y no suma en citasPorDia", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_a", kind: "block", scheduledAt: en("10:00"), durationMinutes: 120, profesionalId: "pr_1" }),
    ], TZ);
    expect(r.ocupadoProfesional).toEqual({ pr_1: [{ startUtc: iso(en("10:00")), endUtc: iso(en("12:00")) }] });
    expect(r.citasPorDia).toEqual({});
    expect(r.cierres).toEqual([]);
    expect(r.ocupadoSala).toEqual({});
  });

  it("una ausencia de 10 días es un solo intervalo de 10 días", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_a", kind: "block", scheduledAt: en("00:00"), durationMinutes: 10 * 24 * 60, profesionalId: "pr_1" }),
    ], TZ);
    expect(r.ocupadoProfesional.pr_1).toHaveLength(1);
    const [intervalo] = r.ocupadoProfesional.pr_1!;
    expect(Date.parse(intervalo!.endUtc) - Date.parse(intervalo!.startUtc)).toBe(10 * 24 * 60 * 60_000);
  });

  it("075 R6 una cita de antes, sin profesional ni sala, no cierra la hora", () => {
    // La spec: las citas anteriores a la feature «no retienen doctor ni consultorio».
    const r = repartirOcupacion([
      fila({ scheduledAt: en("15:00"), durationMinutes: 30 }),
    ], TZ);
    expect(r.cierres).toEqual([]);
    expect(r.ocupadoProfesional).toEqual({});
    expect(r.ocupadoSala).toEqual({});
    expect(r.citasPorDia).toEqual({});
  });

  it("075 R6 un bloqueo sin profesional ni sala sí cierra la hora a todos", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_cierre", kind: "block", scheduledAt: en("15:00"), durationMinutes: 30 }),
    ], TZ);
    expect(r.cierres).toEqual([{ startUtc: iso(en("15:00")), endUtc: iso(en("15:30")) }]);
    expect(r.ocupadoProfesional).toEqual({});
    expect(r.ocupadoSala).toEqual({});
  });

  it("un bloqueo con sala (consultorio fuera de servicio) ocupa la sala y no al profesional ni a todos", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_s", kind: "block", scheduledAt: en("08:00"), durationMinutes: 600, salaId: "sa_1" }),
    ], TZ);
    expect(r.ocupadoSala).toEqual({ sa_1: [{ startUtc: iso(en("08:00")), endUtc: iso(en("18:00")) }] });
    expect(r.ocupadoProfesional).toEqual({});
    expect(r.cierres).toEqual([]);
  });

  it("075 R9 las citas se cuentan por día en la zona del negocio", () => {
    // 23:30 en Bogotá es ya el día siguiente en UTC (04:30Z): cuenta en SU día local.
    const tarde = en("23:30");
    expect(iso(tarde).slice(0, 10)).toBe("2026-12-22");
    const r = repartirOcupacion([
      fila({ id: "bk_1", scheduledAt: tarde, durationMinutes: 30, profesionalId: "pr_1", salaId: "sa_1" }),
      fila({ id: "bk_2", scheduledAt: en("09:00"), profesionalId: "pr_1", salaId: "sa_1" }),
      fila({ id: "bk_3", scheduledAt: en("09:00", "2026-12-22"), profesionalId: "pr_1", salaId: "sa_1" }),
      fila({ id: "bk_4", scheduledAt: en("11:00"), profesionalId: "pr_2", salaId: "sa_2" }),
    ], TZ);
    expect(r.citasPorDia).toEqual({
      pr_1: { [LUNES]: 2, "2026-12-22": 1 },
      pr_2: { [LUNES]: 1 },
    });
  });

  it("una cita con sala pero sin profesional ocupa la sala y no se cuenta para nadie", () => {
    const r = repartirOcupacion([
      fila({ scheduledAt: en("10:00"), limpiezaMinutos: 5, salaId: "sa_1" }),
    ], TZ);
    expect(r.ocupadoSala.sa_1).toEqual([{ startUtc: iso(en("10:00")), endUtc: iso(en("11:05")) }]);
    expect(r.citasPorDia).toEqual({});
    expect(r.cierres).toEqual([]);
  });

  it("varias filas del mismo profesional se acumulan", () => {
    const r = repartirOcupacion([
      fila({ id: "bk_1", scheduledAt: en("09:00"), profesionalId: "pr_1" }),
      fila({ id: "bk_2", scheduledAt: en("14:00"), profesionalId: "pr_1" }),
    ], TZ);
    expect(r.ocupadoProfesional.pr_1).toHaveLength(2);
  });

  it("sin filas, todo vacío", () => {
    expect(repartirOcupacion([], TZ)).toEqual({ ocupadoProfesional: {}, ocupadoSala: {}, cierres: [], citasPorDia: {} });
  });
});

describe("cargarEntrada", () => {
  const AHORA = en("08:00");
  const ajustes: CalendarSettings = {
    ...DEFAULT_CALENDAR_SETTINGS,
    weeklyHours: { mon: [{ start: "08:00", end: "18:00" }], tue: [{ start: "08:00", end: "18:00" }] },
    slotMinutes: 15,
    bufferMinutes: 10,
    minNoticeHours: 3,
    timezone: TZ,
    reglaProfesional: "menos_citas",
    agendarPorProfesional: true,
  };

  const servicio = (extra: Record<string, unknown> = {}) => ({
    id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null, activo: true, ...extra,
  });
  const doctor = (id: string, orden: number, extra: Record<string, unknown> = {}) => ({
    id, nombre: `Dr. ${id}`, orden, activo: true, ...extra,
  });
  const franja = (profesionalId: string, dia: FranjaDto["dia"], inicio: string, fin: string, extra: Record<string, unknown> = {}) => ({
    profesionalId, sedeId: "sd_p", dia, inicio, fin, servicioIds: null, ...extra,
  });
  const sala = (id: string, orden: number, extra: Record<string, unknown> = {}) => ({
    id, sedeId: "sd_p", nombre: id, orden, equipamiento: [], limpiezaMinutos: null, activa: true, ...extra,
  });
  const cita = (id: string, extra: Record<string, unknown> = {}) => ({
    id, kind: "session", status: "agendada", isTest: false, scheduledAt: en("10:00"), durationMinutes: 60,
    limpiezaMinutos: 0, profesionalId: null, salaId: null, ...extra,
  });

  /** Lo mínimo para cargar: un servicio, un doctor, una sala y la sede. */
  function base() {
    falsa.con(schema.servicio, [servicio()]);
    falsa.con(schema.profesional, [doctor("pr_1", 1)]);
    falsa.con(schema.profesionalEspecialidad, []);
    falsa.con(schema.franjaProfesional, [franja("pr_1", "mon", "08:00", "12:00")]);
    falsa.con(schema.solicitudCambio, []);
    falsa.con(schema.sala, [sala("sa_1", 1)]);
    falsa.con(schema.sede, [{ id: "sd_p", nombre: "Poblado", retiradaAt: null }]);
    falsa.con(schema.booking, []);
    falsa.con(schema.franjaFecha, []);
  }
  const cargar = (extra: Partial<Parameters<typeof cargarEntrada>[1]> = {}) =>
    cargarEntrada("org_1", { servicioId: "sv_val", fromISO: LUNES, toISO: LUNES, now: AHORA, settings: ajustes, ...extra });

  beforeEach(() => {
    falsa.reset();
    h.consultas.length = 0;
  });

  it("devuelve null si el servicio no existe", async () => {
    base();
    falsa.con(schema.servicio, []);
    expect(await cargar()).toBeNull();
  });

  it("devuelve null si el servicio está inactivo", async () => {
    base();
    falsa.con(schema.servicio, [servicio({ activo: false })]);
    expect(await cargar()).toBeNull();
  });

  it("arma la entrada con los ajustes: paso, regla, horario, zona, ventana y aviso mínimo", async () => {
    base();
    const r = await cargar();
    expect(r).not.toBeNull();
    const e = r!.entrada;
    expect(e.servicio).toEqual({ id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null });
    expect(e.pasoMinutos).toBe(15);
    expect(e.regla).toBe("menos_citas");
    expect(e.horarioNegocio).toEqual(ajustes.weeklyHours);
    expect(e.timezone).toBe(TZ);
    expect(e.desdeISO).toBe(LUNES);
    expect(e.hastaISO).toBe(LUNES);
    // ahora (08:00) + 3 h de aviso mínimo = 11:00.
    expect(e.minInicioMs).toBe(en("11:00").getTime());
  });

  it("los profesionales salen con sus especialidades y ordenados por orden", async () => {
    base();
    falsa.con(schema.profesional, [doctor("pr_b", 2), doctor("pr_a", 1)]);
    falsa.con(schema.profesionalEspecialidad, [
      { profesionalId: "pr_a", especialidadId: "es_1" },
      { profesionalId: "pr_a", especialidadId: "es_2" },
      { profesionalId: "pr_b", especialidadId: "es_2" },
    ]);
    const r = await cargar();
    expect(r!.entrada.profesionales).toEqual([
      { id: "pr_a", nombre: "Dr. pr_a", orden: 1, especialidadIds: ["es_1", "es_2"], serviciosExcluidos: [], peso: 1 },
      { id: "pr_b", nombre: "Dr. pr_b", orden: 2, especialidadIds: ["es_2"], serviciosExcluidos: [], peso: 1 },
    ]);
    expect(r!.nombres.profesional).toEqual({ pr_a: "Dr. pr_a", pr_b: "Dr. pr_b" });
    expect(r!.nombres.sede).toEqual({ sd_p: "Poblado" });
  });

  it("un profesional inactivo nunca llega al motor, ni sus franjas", async () => {
    base();
    falsa.con(schema.profesional, [doctor("pr_1", 1), doctor("pr_off", 2, { activo: false })]);
    falsa.con(schema.franjaProfesional, [franja("pr_1", "mon", "08:00", "12:00"), franja("pr_off", "mon", "08:00", "12:00")]);
    const r = await cargar();
    expect(r!.entrada.profesionales.map((p) => p.id)).toEqual(["pr_1"]);
    expect(r!.entrada.franjas.map((f) => f.profesionalId)).toEqual(["pr_1"]);
    expect(r!.nombres.profesional).toEqual({ pr_1: "Dr. pr_1" });
  });

  it("una sala inactiva nunca llega al motor", async () => {
    base();
    falsa.con(schema.sala, [sala("sa_1", 1), sala("sa_off", 2, { activa: false })]);
    const r = await cargar();
    expect(r!.entrada.salas.map((s) => s.id)).toEqual(["sa_1"]);
  });

  it("la limpieza de cada sala es la suya, o la del negocio si no tiene", async () => {
    base();
    falsa.con(schema.sala, [sala("sa_1", 1, { limpiezaMinutos: null }), sala("sa_2", 2, { limpiezaMinutos: 5 }), sala("sa_3", 3, { limpiezaMinutos: 0 })]);
    const r = await cargar();
    expect(r!.entrada.salas.map((s) => [s.id, s.limpiezaMinutos])).toEqual([["sa_1", 10], ["sa_2", 5], ["sa_3", 0]]);
  });

  it("una sala conserva su equipamiento y su sede", async () => {
    base();
    falsa.con(schema.sala, [sala("sa_l", 1, { sedeId: "sd_p", equipamiento: ["Rayos X"] })]);
    const r = await cargar();
    expect(r!.entrada.salas[0]).toEqual({ id: "sa_l", sedeId: "sd_p", orden: 1, equipamiento: ["Rayos X"], limpiezaMinutos: 10 });
  });

  it("las franjas y las salas de una sede retirada no se ofrecen", async () => {
    base();
    falsa.con(schema.sede, [
      { id: "sd_p", nombre: "Poblado", retiradaAt: null },
      { id: "sd_viejo", nombre: "Viejo", retiradaAt: new Date("2026-01-01T00:00:00Z") },
    ]);
    falsa.con(schema.franjaProfesional, [franja("pr_1", "mon", "08:00", "12:00"), franja("pr_1", "tue", "08:00", "12:00", { sedeId: "sd_viejo" })]);
    falsa.con(schema.sala, [sala("sa_1", 1), sala("sa_v", 2, { sedeId: "sd_viejo" })]);
    const r = await cargar();
    expect(r!.entrada.franjas.map((f) => f.sedeId)).toEqual(["sd_p"]);
    expect(r!.entrada.salas.map((s) => s.id)).toEqual(["sa_1"]);
    expect(r!.nombres.sede).toEqual({ sd_p: "Poblado" });
  });

  it("las franjas llevan su profesional, su sede y su límite de servicios", async () => {
    base();
    falsa.con(schema.franjaProfesional, [franja("pr_1", "thu", "09:00", "17:00", { servicioIds: ["sv_endo"] })]);
    const r = await cargar();
    expect(r!.entrada.franjas).toEqual([
      { profesionalId: "pr_1", sedeId: "sd_p", dia: "thu", inicio: "09:00", fin: "17:00", servicioIds: ["sv_endo"] },
    ]);
  });

  it("075 S3 con una solicitud de horario pendiente solo se ofrece lo que queda en las dos", async () => {
    base();
    falsa.con(schema.franjaProfesional, [franja("pr_1", "mon", "08:00", "12:00")]);
    falsa.con(schema.solicitudCambio, [{
      profesionalId: "pr_1", tipo: "horario", estado: "pendiente",
      propuesta: { tipo: "horario", franjas: [{ dia: "mon", inicio: "09:00", fin: "11:00", sedeId: "sd_p", servicioIds: null }] },
    }]);
    const r = await cargar();
    expect(r!.entrada.franjas).toEqual([
      { profesionalId: "pr_1", sedeId: "sd_p", dia: "mon", inicio: "09:00", fin: "11:00", servicioIds: null },
    ]);
  });

  it("una solicitud de ausencia pendiente ocupa al profesional en ese rango", async () => {
    base();
    falsa.con(schema.solicitudCambio, [{
      profesionalId: "pr_1", tipo: "ausencia", estado: "pendiente",
      propuesta: { tipo: "ausencia", desdeUtc: iso(en("14:00")), hastaUtc: iso(en("16:00")), motivo: null },
    }]);
    const r = await cargar();
    expect(r!.entrada.ocupadoProfesional.pr_1).toEqual([{ startUtc: iso(en("14:00")), endUtc: iso(en("16:00")) }]);
    // Y no entra en citasPorDia ni en los cierres.
    expect(r!.entrada.citasPorDia).toEqual({});
    expect(r!.entrada.cierres).toEqual([]);
  });

  it("las fechas sueltas de la ventana llegan como franjas con día y reservan su consultorio", async () => {
    base();
    falsa.con(schema.franjaFecha, [
      { id: "ff_1", profesionalId: "pr_1", sedeId: "sd_p", fecha: LUNES, inicio: "14:00", fin: "16:00", salaId: "sa_1" },
    ]);
    const r = await cargar();
    expect(r!.entrada.franjas).toContainEqual({
      profesionalId: "pr_1", sedeId: "sd_p", dia: "mon", inicio: "14:00", fin: "16:00", servicioIds: null, fecha: LUNES, salaId: "sa_1",
    });
    expect(r!.entrada.reservasSala).toEqual({
      sa_1: [{ startUtc: iso(en("14:00")), endUtc: iso(en("16:00")), profesionalId: "pr_1" }],
    });
  });

  it("una solicitud de fechas pendiente deja de ofrecer las que quita y ocupa con sus ausencias", async () => {
    base();
    falsa.con(schema.franjaFecha, [
      { id: "ff_1", profesionalId: "pr_1", sedeId: "sd_p", fecha: LUNES, inicio: "14:00", fin: "16:00", salaId: "sa_1" },
    ]);
    falsa.con(schema.solicitudCambio, [{
      profesionalId: "pr_1", tipo: "fechas", estado: "pendiente",
      propuesta: {
        tipo: "fechas", dias: [LUNES],
        operacion: {
          quitar: ["ff_1"], poner: [], quitarAusencias: [], series: [],
          ausencias: [{ desdeUtc: iso(en("08:00")), hastaUtc: iso(en("09:00")), motivo: null, serieId: null }],
        },
      },
    }]);
    const r = await cargar();
    expect(r!.entrada.franjas.filter((f) => f.fecha != null)).toEqual([]);
    expect(r!.entrada.reservasSala!.sa_1).toHaveLength(1);
    expect(r!.entrada.ocupadoProfesional.pr_1).toEqual([{ startUtc: iso(en("08:00")), endUtc: iso(en("09:00")) }]);
  });

  it("una solicitud ya resuelta no pesa", async () => {
    base();
    falsa.con(schema.solicitudCambio, [{
      profesionalId: "pr_1", tipo: "horario", estado: "rechazada",
      propuesta: { tipo: "horario", franjas: [] },
    }]);
    const r = await cargar();
    expect(r!.entrada.franjas).toHaveLength(1);
  });

  it("reparte las citas: profesional, sala con su limpieza, cierres y citas por día", async () => {
    base();
    falsa.con(schema.booking, [
      cita("bk_1", { scheduledAt: en("10:00"), durationMinutes: 60, limpiezaMinutos: 10, profesionalId: "pr_1", salaId: "sa_1" }),
      cita("bk_2", { kind: "block", scheduledAt: en("12:00"), durationMinutes: 120 }),
    ]);
    const r = await cargar();
    expect(r!.entrada.ocupadoProfesional.pr_1).toEqual([{ startUtc: iso(en("10:00")), endUtc: iso(en("11:00")) }]);
    expect(r!.entrada.ocupadoSala.sa_1).toEqual([{ startUtc: iso(en("10:00")), endUtc: iso(en("11:10")) }]);
    expect(r!.entrada.cierres).toEqual([{ startUtc: iso(en("12:00")), endUtc: iso(en("14:00")) }]);
    expect(r!.entrada.citasPorDia).toEqual({ pr_1: { [LUNES]: 1 } });
  });

  it("075 R6 al cargar, una cita de antes (sin doctor ni sala) no cierra nada y un bloqueo general sí", async () => {
    base();
    falsa.con(schema.booking, [
      cita("bk_vieja", { scheduledAt: en("09:00") }),
      cita("bk_cierre", { kind: "block", scheduledAt: en("15:00"), durationMinutes: 30 }),
    ]);
    const r = await cargar();
    expect(r!.entrada.cierres).toEqual([{ startUtc: iso(en("15:00")), endUtc: iso(en("15:30")) }]);
    expect(r!.entrada.ocupadoProfesional).toEqual({});
    expect(r!.entrada.ocupadoSala).toEqual({});
  });

  it("M6 una cita del Laboratorio (is_test) nunca ocupa a nadie", async () => {
    base();
    falsa.con(schema.booking, [
      cita("bk_test", { isTest: true, profesionalId: "pr_1", salaId: "sa_1" }),
      cita("bk_test_cierre", { isTest: true }),
    ]);
    const r = await cargar();
    expect(r!.entrada.ocupadoProfesional).toEqual({});
    expect(r!.entrada.ocupadoSala).toEqual({});
    expect(r!.entrada.cierres).toEqual([]);
    expect(r!.entrada.citasPorDia).toEqual({});
  });

  it("una cita cancelada o con «no_show» no ocupa", async () => {
    base();
    falsa.con(schema.booking, [
      cita("bk_c", { status: "cancelada", profesionalId: "pr_1", salaId: "sa_1" }),
      cita("bk_n", { status: "no_show", profesionalId: "pr_1", salaId: "sa_1" }),
      cita("bk_r", { status: "realizada", scheduledAt: en("15:00"), profesionalId: "pr_1", salaId: "sa_1" }),
    ]);
    const r = await cargar();
    expect(r!.entrada.ocupadoProfesional.pr_1).toEqual([{ startUtc: iso(en("15:00")), endUtc: iso(en("16:00")) }]);
  });

  it("la cita excluida (la que se está moviendo) se ignora", async () => {
    base();
    falsa.con(schema.booking, [
      cita("bk_mover", { profesionalId: "pr_1", salaId: "sa_1" }),
      cita("bk_otra", { scheduledAt: en("15:00"), profesionalId: "pr_1", salaId: "sa_1" }),
    ]);
    const r = await cargar({ excludeBookingId: "bk_mover" });
    expect(r!.entrada.ocupadoProfesional.pr_1).toEqual([{ startUtc: iso(en("15:00")), endUtc: iso(en("16:00")) }]);
  });

  describe("las lecturas", () => {
    const sqlDe = (condicion: unknown) => new PgDialect().sqlToQuery(condicion as SQL);
    const deTabla = (tabla: unknown) => h.consultas.filter((c) => c.tabla === tabla);

    it("toda lectura lleva la organización (regla 3)", async () => {
      base();
      await cargar();
      const tablas = [schema.servicio, schema.profesional, schema.profesionalEspecialidad, schema.franjaProfesional,
        schema.solicitudCambio, schema.sala, schema.sede, schema.booking, schema.franjaFecha];
      for (const tabla of tablas) {
        const lecturas = deTabla(tabla);
        expect(lecturas.length, "cada tabla se lee").toBeGreaterThan(0);
        for (const lectura of lecturas) {
          const { sql, params } = sqlDe(lectura.condicion);
          expect(sql).toContain("organization_id");
          expect(params).toContain("org_1");
        }
      }
    });

    it("la cita se lee por solapamiento con [fromISO − 1 día, toISO + 2 días), solo agendadas y realizadas, sin pruebas", async () => {
      base();
      await cargar({ fromISO: "2026-12-21", toISO: "2026-12-23" });
      const { sql, params } = sqlDe(deTabla(schema.booking)[0]!.condicion);
      expect(sql).toContain("make_interval");
      expect(sql).toContain("scheduled_at");
      expect(sql).toContain("is_test");
      expect(sql).toContain("status");
      expect(params).toEqual(expect.arrayContaining(["org_1", "agendada", "realizada", false]));
      // La ventana en UTC: desde 20-dic 00:00 y hasta 25-dic 00:00.
      const instantes = params.filter((p): p is string => typeof p === "string" && /^\d{4}-\d{2}-\d{2}T/.test(p));
      expect(instantes.map((p) => p.slice(0, 10)).sort()).toEqual(["2026-12-20", "2026-12-25"]);
    });

    it("075 R5 cargarEntrada lee con una ventana que Postgres entiende aunque pidan fechas imposibles", async () => {
      const ventanas: [string, string][] = [
        ["2027-13-45", "2027-13-46"],
        [LUNES, "9999-12-31"],
        ["9999-12-31", "9999-12-31"],
        ["0001-01-01", "0001-01-01"],
      ];
      for (const [fromISO, toISO] of ventanas) {
        h.consultas.length = 0;
        base();
        await expect(cargar({ fromISO, toISO }), `${fromISO}..${toISO}`).resolves.not.toBeNull();
        const { params } = sqlDe(deTabla(schema.booking)[0]!.condicion);
        const instantes = params.filter((p): p is string => typeof p === "string" && /T\d{2}:\d{2}:\d{2}/.test(p));
        expect(instantes, `${fromISO}..${toISO}`).toHaveLength(2);
        for (const instante of instantes) {
          expect(instante, `${fromISO}..${toISO}`).toMatch(/^\d{4}-\d{2}-\d{2}T/);
          expect(Number.isNaN(Date.parse(instante))).toBe(false);
        }
      }
    });

    it("al mover una cita, la lectura de citas excluye su id", async () => {
      base();
      await cargar({ excludeBookingId: "bk_mover" });
      const { params } = sqlDe(deTabla(schema.booking)[0]!.condicion);
      expect(params).toContain("bk_mover");
    });
  });
});

describe("leerPropuesta", () => {
  const operacion = { quitar: ["ff_1"], poner: [], quitarAusencias: [], ausencias: [], series: [] };

  it("078 Y2 leerPropuesta entiende una propuesta de fechas", () => {
    const propuesta = { tipo: "fechas", operacion, dias: ["2027-03-09"] };
    expect(leerPropuesta(propuesta)).toEqual(propuesta);
  });

  it("una propuesta de fechas que no se entiende no cambia nada", () => {
    expect(leerPropuesta({ tipo: "fechas", operacion: "x", dias: [] })).toBeNull();
    expect(leerPropuesta({ tipo: "fechas", operacion: null, dias: [] })).toBeNull();
    expect(leerPropuesta({ tipo: "fechas", operacion: { quitar: [] }, dias: [] })).toBeNull();
  });

  it("las de horario y ausencia se leen como siempre", () => {
    expect(leerPropuesta({ tipo: "horario", franjas: [] })).toEqual({ tipo: "horario", franjas: [] });
    expect(leerPropuesta({ tipo: "ausencia", desdeUtc: "a", hastaUtc: "b" }))
      .toEqual({ tipo: "ausencia", desdeUtc: "a", hastaUtc: "b", motivo: null });
    expect(leerPropuesta({ tipo: "otra" })).toBeNull();
  });
});
