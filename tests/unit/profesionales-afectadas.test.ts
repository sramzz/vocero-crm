import { describe, expect, it } from "vitest";
import type { FranjaDto, PropuestaCambio } from "@/lib/agenda-profesionales";
import type { FranjaFechaDto, OperacionFechas } from "@/lib/disponibilidad-fechas";
import { citasAfectadas, type CitaParaRevisar } from "@/server/agenda/profesionales/solicitudes";

/**
 * 075 T19 — Qué citas deja sin horario un cambio. Pura: nada de base ni de
 * `new Date()`. Zona del negocio: America/Bogota (UTC−5, sin horario de verano).
 * El lunes 21 de diciembre de 2026 es lunes en Bogotá.
 */

const TZ = "America/Bogota";
const POBLADO = "sede_poblado";
const LAURELES = "sede_laureles";

/** Instante (UTC) de una hora de pared de Bogotá: 15:00 locales = 20:00Z. */
const bogota = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-05:00`);

const cita = (over: Partial<CitaParaRevisar> & { dia?: string; hora?: string } = {}): CitaParaRevisar => ({
  id: "bk_1",
  scheduledAt: bogota(over.dia ?? "2026-12-21", over.hora ?? "15:00"),
  durationMinutes: 30,
  sedeId: POBLADO,
  servicioId: "svc_a",
  contactoNombre: "Ana",
  ...over,
});

const franja = (
  dia: FranjaDto["dia"],
  inicio: string,
  fin: string,
  sedeId = POBLADO,
  servicioIds: string[] | null = null
): FranjaDto => ({ dia, inicio, fin, sedeId, servicioIds });

const horario = (...franjas: FranjaDto[]): PropuestaCambio => ({ tipo: "horario", franjas });

const afectadas = (citas: CitaParaRevisar[], propuesta: PropuestaCambio, timezone = TZ) =>
  citasAfectadas({ citas, propuesta, timezone }).map((c) => c.id);

describe("citasAfectadas · propuesta de horario", () => {
  it("075 S2 una cita fuera de la franja propuesta queda afectada", () => {
    // Lunes 15:00 (30 min, Poblado) y la propuesta solo deja el lunes 08–12.
    expect(afectadas([cita()], horario(franja("mon", "08:00", "12:00")))).toEqual(["bk_1"]);
  });

  it("S2 una cita dentro de una franja propuesta de su sede no se afecta", () => {
    expect(afectadas([cita()], horario(franja("mon", "14:00", "18:00")))).toEqual([]);
  });

  it("S2 la misma hora en otra sede queda afectada (Laureles)", () => {
    expect(afectadas([cita()], horario(franja("mon", "14:00", "18:00", LAURELES)))).toEqual(["bk_1"]);
  });

  it("S2 un servicio que la franja no admite deja la cita afectada", () => {
    expect(afectadas([cita()], horario(franja("mon", "14:00", "18:00", POBLADO, ["svc_otro"])))).toEqual(["bk_1"]);
  });

  it("S2 un servicio que la franja sí admite no la afecta", () => {
    expect(afectadas([cita()], horario(franja("mon", "14:00", "18:00", POBLADO, ["svc_otro", "svc_a"])))).toEqual([]);
  });

  it("S2 una cita sin servicio solo cabe en una franja que admite todo", () => {
    const sinServicio = cita({ servicioId: null });
    expect(afectadas([sinServicio], horario(franja("mon", "14:00", "18:00", POBLADO, null)))).toEqual([]);
    expect(afectadas([sinServicio], horario(franja("mon", "14:00", "18:00", POBLADO, ["svc_a"])))).toEqual(["bk_1"]);
  });

  it("S2 cita 17:45 de 30 min con franja hasta 18:00 → afectada (acaba 18:15)", () => {
    expect(afectadas([cita({ hora: "17:45" })], horario(franja("mon", "14:00", "18:00")))).toEqual(["bk_1"]);
  });

  it("S2 el fin de la cita puede coincidir con el fin de la franja (17:30 + 30 min)", () => {
    expect(afectadas([cita({ hora: "17:30" })], horario(franja("mon", "14:00", "18:00")))).toEqual([]);
  });

  it("S2 el inicio de la cita puede coincidir con el inicio de la franja", () => {
    expect(afectadas([cita({ hora: "14:00" })], horario(franja("mon", "14:00", "18:00")))).toEqual([]);
  });

  it("S2 una cita que empieza un minuto antes de la franja queda afectada", () => {
    expect(afectadas([cita({ hora: "13:59" })], horario(franja("mon", "14:00", "18:00")))).toEqual(["bk_1"]);
  });

  it("S2 otro día de la semana no sirve", () => {
    expect(afectadas([cita()], horario(franja("tue", "14:00", "18:00")))).toEqual(["bk_1"]);
  });

  it("S2 sin franjas (deja de atender) todas quedan afectadas", () => {
    expect(afectadas([cita({ id: "a" }), cita({ id: "b", hora: "09:00" })], horario())).toEqual(["a", "b"]);
  });

  it("S2 turno partido: una cita en el hueco del mediodía queda afectada", () => {
    const partido = horario(franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"));
    expect(afectadas([cita({ hora: "12:30" })], partido)).toEqual(["bk_1"]);
  });

  it("S2 turno partido: una cita que cruza el hueco no cabe en ninguno de los dos bloques", () => {
    const partido = horario(franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"));
    expect(afectadas([cita({ hora: "11:45", durationMinutes: 2 * 60 })], partido)).toEqual(["bk_1"]);
  });

  it("S2 turno partido: cada cita cabe en su bloque", () => {
    const partido = horario(franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"));
    expect(afectadas([cita({ id: "m", hora: "09:00" }), cita({ id: "t", hora: "16:00" })], partido)).toEqual([]);
  });

  it("S2 devuelve solo las afectadas, en el orden en que llegan", () => {
    const citas = [
      cita({ id: "a", hora: "09:00" }),
      cita({ id: "b", hora: "15:00" }),
      cita({ id: "c", hora: "10:00" }),
      cita({ id: "d", hora: "16:00" }),
    ];
    expect(afectadas(citas, horario(franja("mon", "08:00", "12:00")))).toEqual(["b", "d"]);
  });

  it("S2 sin citas no hay afectadas", () => {
    expect(afectadas([], horario())).toEqual([]);
  });

  it("S2 devuelve las mismas citas que recibió (no copias)", () => {
    const c = cita();
    expect(citasAfectadas({ citas: [c], propuesta: horario(), timezone: TZ })[0]).toBe(c);
  });

  it("S2 el día es el de la zona del negocio, no el de UTC (lunes 22:00 Bogotá = martes UTC)", () => {
    const tarde = cita({ hora: "22:00" });
    expect(tarde.scheduledAt.toISOString()).toBe("2026-12-22T03:00:00.000Z");
    expect(afectadas([tarde], horario(franja("mon", "20:00", "23:00")))).toEqual([]);
    expect(afectadas([tarde], horario(franja("tue", "20:00", "23:00")))).toEqual(["bk_1"]);
  });

  it("S2 la hora es la de la zona del negocio, no la de UTC", () => {
    // 15:00 de Bogotá son las 20:00 UTC: una franja 19–21 (UTC) no la contiene.
    expect(afectadas([cita()], horario(franja("mon", "19:00", "21:00")))).toEqual(["bk_1"]);
  });

  it("S2 respeta el horario de verano de la zona (Nueva York, domingo 1 de noviembre)", () => {
    // 09:00 EST (tras el retroceso de la madrugada) = 14:00Z.
    const dom = cita({ scheduledAt: new Date("2026-11-01T14:00:00Z") });
    expect(afectadas([dom], horario(franja("sun", "08:00", "12:00")), "America/New_York")).toEqual([]);
    expect(afectadas([dom], horario(franja("sun", "13:00", "17:00")), "America/New_York")).toEqual(["bk_1"]);
  });

  it("S2 una cita que cruza la medianoche local cuenta como afectada", () => {
    const noche = cita({ hora: "23:45", durationMinutes: 30 });
    expect(afectadas([noche], horario(franja("mon", "00:00", "23:59")))).toEqual(["bk_1"]);
  });

  it("S2 una cita que acaba justo a la medianoche local también", () => {
    const noche = cita({ hora: "23:30", durationMinutes: 30 });
    expect(afectadas([noche], horario(franja("mon", "00:00", "23:59")))).toEqual(["bk_1"]);
  });

  it("S2 una cita que acaba a las 23:59 cabe en una franja hasta 23:59", () => {
    const noche = cita({ hora: "23:29", durationMinutes: 30 });
    expect(afectadas([noche], horario(franja("mon", "00:00", "23:59")))).toEqual([]);
  });

  it("S2 una cita sin sede no se descarta por la sede de la franja", () => {
    expect(afectadas([cita({ sedeId: null })], horario(franja("mon", "14:00", "18:00", LAURELES)))).toEqual([]);
    expect(afectadas([cita({ sedeId: null })], horario(franja("mon", "08:00", "12:00", LAURELES)))).toEqual(["bk_1"]);
  });
});

describe("citasAfectadas · propuesta de ausencia", () => {
  const ausencia = (desde: string, hasta: string): PropuestaCambio => ({
    tipo: "ausencia",
    desdeUtc: bogota("2026-12-21", desde).toISOString(),
    hastaUtc: bogota("2026-12-21", hasta).toISOString(),
    motivo: null,
  });

  it("S2 una ausencia que cruza la cita la afecta", () => {
    expect(afectadas([cita()], ausencia("14:00", "16:00"))).toEqual(["bk_1"]);
  });

  it("S2 una ausencia que cubre solo la mitad final de la cita la afecta", () => {
    expect(afectadas([cita()], ausencia("15:15", "17:00"))).toEqual(["bk_1"]);
  });

  it("S2 una ausencia que termina justo a las 15:00 no la afecta", () => {
    expect(afectadas([cita()], ausencia("12:00", "15:00"))).toEqual([]);
  });

  it("S2 una ausencia que empieza justo cuando acaba la cita (15:30) no la afecta", () => {
    expect(afectadas([cita()], ausencia("15:30", "18:00"))).toEqual([]);
  });

  it("S2 una ausencia que empieza un minuto antes de que acabe la cita sí la afecta", () => {
    expect(afectadas([cita()], ausencia("15:29", "18:00"))).toEqual(["bk_1"]);
  });

  it("S2 una ausencia de varios días afecta las citas de en medio", () => {
    const larga: PropuestaCambio = {
      tipo: "ausencia",
      desdeUtc: bogota("2026-12-21", "00:00").toISOString(),
      hastaUtc: bogota("2026-12-24", "00:00").toISOString(),
      motivo: "Congreso",
    };
    const citas = [
      cita({ id: "lun", dia: "2026-12-21" }),
      cita({ id: "mie", dia: "2026-12-23" }),
      cita({ id: "jue", dia: "2026-12-24" }),
    ];
    expect(afectadas(citas, larga)).toEqual(["lun", "mie"]);
  });

  it("S2 una ausencia no mira la sede ni el servicio de la cita", () => {
    expect(afectadas([cita({ sedeId: LAURELES, servicioId: null })], ausencia("14:00", "16:00"))).toEqual(["bk_1"]);
  });
});

describe("citasAfectadas · fechas sueltas (078)", () => {
  const LUNES = "2026-12-21";
  const suelta = (id: string, fecha: string, inicio: string, fin: string, sedeId = POBLADO): FranjaFechaDto =>
    ({ id, profesionalId: "pr_1", sedeId, fecha, inicio, fin, salaId: null, serieId: null });
  const poner = (fecha: string, inicio: string, fin: string, sedeId = POBLADO) =>
    ({ sedeId, fecha, inicio, fin, salaId: null, serieId: null });
  const cambio = (operacion: Partial<OperacionFechas>, dias: string[]): PropuestaCambio => ({
    tipo: "fechas", dias,
    operacion: { quitar: [], poner: [], quitarAusencias: [], ausencias: [], series: [], ...operacion },
  });
  const ids = (input: { citas: CitaParaRevisar[]; propuesta: PropuestaCambio; fechas?: FranjaFechaDto[]; semanales?: FranjaDto[] }) =>
    citasAfectadas({ ...input, timezone: TZ }).map((c) => c.id);

  it("078 Y5 una cita dentro de una fecha suelta no está afectada por el horario semanal", () => {
    const propuesta = horario(franja("tue", "08:00", "12:00"));
    const fechas = [suelta("ff_1", LUNES, "14:00", "16:00")];
    expect(ids({ citas: [cita()], propuesta })).toEqual(["bk_1"]);
    expect(ids({ citas: [cita()], propuesta, fechas })).toEqual([]);
    // Otra semana, otra sede o a medias: no la cubre.
    expect(ids({ citas: [cita()], propuesta, fechas: [suelta("ff_1", "2026-12-28", "14:00", "16:00")] })).toEqual(["bk_1"]);
    expect(ids({ citas: [cita()], propuesta, fechas: [suelta("ff_1", LUNES, "14:00", "16:00", LAURELES)] })).toEqual(["bk_1"]);
    expect(ids({ citas: [cita()], propuesta, fechas: [suelta("ff_1", LUNES, "14:00", "15:15")] })).toEqual(["bk_1"]);
    // Una cita sin sede no se descarta por la sede de la fecha.
    expect(ids({ citas: [cita({ sedeId: null })], propuesta, fechas })).toEqual([]);
  });

  it("078 Y2 quitar una fecha deja fuera la cita que contenía", () => {
    const fechas = [suelta("ff_1", LUNES, "14:00", "16:00"), suelta("ff_2", "2026-12-28", "14:00", "16:00")];
    const propuesta = cambio({ quitar: ["ff_1"] }, [LUNES]);
    const otraSemana = cita({ id: "bk_2", dia: "2026-12-28" });
    expect(ids({ citas: [cita(), otraSemana], propuesta, fechas, semanales: [] })).toEqual(["bk_1"]);
    // Si el horario semanal ya la cubre, no queda fuera.
    expect(ids({ citas: [cita()], propuesta, fechas, semanales: [franja("mon", "14:00", "18:00")] })).toEqual([]);
  });

  it("078 Y2 recortar una fecha no deja fuera la cita que sigue dentro", () => {
    const fechas = [suelta("ff_1", LUNES, "14:00", "18:00")];
    const recorte = cambio({ quitar: ["ff_1"], poner: [poner(LUNES, "14:00", "16:00")] }, [LUNES]);
    const tarde = cita({ id: "bk_2", hora: "17:00" });
    expect(ids({ citas: [cita(), tarde], propuesta: recorte, fechas, semanales: [] })).toEqual(["bk_2"]);
  });

  it("078 Y2 una ausencia nueva deja fuera la cita que cruza", () => {
    const ausencia = {
      desdeUtc: bogota(LUNES, "15:15").toISOString(), hastaUtc: bogota(LUNES, "17:00").toISOString(), motivo: null, serieId: null,
    };
    const antes = cita({ id: "bk_2", hora: "14:45" });
    expect(ids({ citas: [cita(), antes], propuesta: cambio({ ausencias: [ausencia] }, [LUNES]), fechas: [], semanales: [] }))
      .toEqual(["bk_1"]);
  });

  it("una cita de otro día, o que ya estaba fuera de todo horario, no se cuenta", () => {
    const fechas = [suelta("ff_1", LUNES, "14:00", "16:00")];
    expect(ids({ citas: [cita({ dia: "2026-12-22" })], propuesta: cambio({ quitar: ["ff_1"] }, [LUNES]), fechas, semanales: [] })).toEqual([]);
    // Lunes 09:00: antes del cambio no la contenía nada.
    expect(ids({ citas: [cita({ hora: "09:00" })], propuesta: cambio({ quitar: ["ff_1"] }, [LUNES]), fechas, semanales: [] })).toEqual([]);
    // El día no está entre los del cambio: nunca sale.
    expect(ids({ citas: [cita()], propuesta: cambio({ quitar: ["ff_1"] }, ["2026-12-28"]), fechas, semanales: [] })).toEqual([]);
  });
});
