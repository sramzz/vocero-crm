import { describe, expect, it } from "vitest";
import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import { columnasDelDia, type CitaRejilla } from "@/lib/time/rejilla-recursos";
import { VOCABULARIOS } from "@/lib/vocabulario";

/**
 * 075 T44b — La parte pura de la vista Día por recurso: qué columnas hay, qué
 * cita cae en cuál, qué horas se sombrean y qué se ve con cada filtro. La
 * pantalla (`recursos-grid.tsx`) solo pinta lo que esto devuelve.
 */

const TZ = "America/Bogota";
// El lunes 21 de diciembre de 2026 (Bogotá es UTC−5).
const LUNES = "2026-12-21";
const utc = (dia: string, hhmm: string) => new Date(Date.parse(`${dia}T${hhmm}:00.000Z`) + 5 * 3_600_000).toISOString();

const RECURSOS: RecursosCalendario = {
  modoProfesional: true,
  profesionales: [
    { id: "pr_ruiz", nombre: "Dra. Ruiz", especialidades: "Diseño de sonrisa, Odontología general" },
    { id: "pr_gomez", nombre: "Dr. Gómez", especialidades: "Endodoncia" },
  ],
  salas: [
    { id: "sl_c1", nombre: "Consultorio 1", sedeId: "sd_poblado", sedeNombre: "Poblado" },
    { id: "sl_c2", nombre: "Consultorio 2", sedeId: "sd_poblado", sedeNombre: "Poblado" },
    { id: "sl_l1", nombre: "L1", sedeId: "sd_laureles", sedeNombre: "Laureles" },
  ],
  franjas: [
    // Ruiz, lunes: turno partido en Poblado.
    { profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "mon", inicio: "08:00", fin: "12:00" },
    { profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "mon", inicio: "14:00", fin: "18:00" },
    { profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "tue", inicio: "08:00", fin: "12:00" },
    // Gómez: lunes en Laureles y Poblado.
    { profesionalId: "pr_gomez", sedeId: "sd_laureles", dia: "mon", inicio: "08:00", fin: "12:00" },
    { profesionalId: "pr_gomez", sedeId: "sd_poblado", dia: "mon", inicio: "14:00", fin: "18:00" },
  ],
  fechas: [],
  avisosAutomaticos: false, puedoAgendar: true,
};

type Cita = CitaRejilla & { n?: string };
const cita = (id: string, extra: Partial<Cita> = {}): Cita => ({
  id, kind: "session", status: "agendada", isTest: false,
  scheduledAtUtc: utc(LUNES, "09:00"), durationMinutes: 60, limpiezaMinutos: 0,
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz", activo: true },
  sala: { id: "sl_c1", nombre: "Consultorio 1" },
  sede: { id: "sd_poblado", nombre: "Poblado" },
  ...extra,
});

const entrada = (citas: Cita[], extra: Partial<Parameters<typeof columnasDelDia<Cita>>[0]> = {}) => ({
  citas, recursos: RECURSOS, modo: "profesional" as const, sedeId: null, dia: LUNES, timezone: TZ, ...extra,
});
const ids = (cols: { citas: { booking: { id: string } }[] }[]) => cols.map((c) => c.citas.map((p) => p.booking.id));

describe("078 — las fechas sueltas", () => {
  const conFechas = (fechas: RecursosCalendario["fechas"]): RecursosCalendario => ({
    ...RECURSOS, profesionales: [...RECURSOS.profesionales, { id: "pr_fechas", nombre: "Dra. Fechas", especialidades: "Periodoncia" }], fechas,
  });
  const fecha = (extra: Partial<RecursosCalendario["fechas"][number]> = {}) =>
    ({ profesionalId: "pr_fechas", sedeId: "sd_poblado", fecha: LUNES, inicio: "09:00", fin: "12:00", salaId: "sl_c2", ...extra });
  const columna = (id: string, extra: Parameters<typeof entrada>[1]) => columnasDelDia(entrada([], extra)).find((c) => c.id === id);

  it("078 K5 la columna del consultorio trae la reserva", () => {
    const recursos = conFechas([
      fecha(), fecha({ inicio: "14:00", fin: "16:00", salaId: null }), fecha({ fecha: "2026-12-22" }), fecha({ profesionalId: "pr_ruiz", inicio: "12:00", fin: "13:00" }),
    ]);
    expect(columna("sl_c2", { recursos, modo: "sala" })!.reservas).toEqual([
      { profesionalId: "pr_fechas", nombre: "Dra. Fechas", startMin: 540, endMin: 720 },
      { profesionalId: "pr_ruiz", nombre: "Dra. Ruiz", startMin: 720, endMin: 780 },
    ]);
    expect(columna("sl_c1", { recursos, modo: "sala" })!.reservas).toEqual([]);
    // Por doctor no hay nada que reservar.
    expect(columna("pr_fechas", { recursos })!.reservas).toEqual([]);
  });

  it("078 AO3 la fecha suelta no queda sombreada en la columna del doctor", () => {
    const recursos = conFechas([fecha(), fecha({ profesionalId: "pr_ruiz", inicio: "12:00", fin: "14:00" }), fecha({ fecha: "2026-12-28", inicio: "06:00" })]);
    expect(columna("pr_fechas", { recursos })!.sombras).toEqual([{ startMin: 0, endMin: 540 }, { startMin: 720, endMin: 1440 }]);
    // Se suma al horario semanal de ese día.
    expect(columna("pr_ruiz", { recursos })!.sombras).toEqual([{ startMin: 0, endMin: 480 }, { startMin: 1080, endMin: 1440 }]);
  });

  it("078 AO3 el doctor con solo fechas tiene columna al filtrar por sede", () => {
    const recursos = conFechas([fecha()]);
    expect(columna("pr_fechas", { recursos, sedeId: "sd_poblado" })).toBeDefined();
    expect(columna("pr_fechas", { recursos, sedeId: "sd_laureles" })).toBeUndefined();
  });
});

describe("columnasDelDia — una columna por recurso", () => {
  it("075 V1 cada cita cae en la columna de su profesional", () => {
    const columnas = columnasDelDia(entrada([
      cita("bk_ruiz"),
      cita("bk_gomez", { profesional: { id: "pr_gomez", nombre: "Dr. Gómez", activo: true }, sala: { id: "sl_c2", nombre: "Consultorio 2" } }),
    ]));
    expect(columnas.map((c) => c.id)).toEqual(["pr_ruiz", "pr_gomez"]);
    expect(columnas.map((c) => c.titulo)).toEqual(["Dra. Ruiz", "Dr. Gómez"]);
    expect(ids(columnas)).toEqual([["bk_ruiz"], ["bk_gomez"]]);
  });

  it("el encabezado dice las especialidades (modo profesional) y la posición de cada cita sale de su hora", () => {
    const [ruiz] = columnasDelDia(entrada([cita("bk_ruiz")]));
    expect(ruiz!.subtitulo).toBe("Diseño de sonrisa, Odontología general");
    expect(ruiz!.citas[0]).toMatchObject({ startMin: 540, endMin: 600, col: 0, cols: 1 });
  });

  it("por consultorio: cada cita cae en la columna de su consultorio y el encabezado dice la sede", () => {
    const columnas = columnasDelDia(entrada([
      cita("bk_a"),
      cita("bk_b", { sala: { id: "sl_c2", nombre: "Consultorio 2" } }),
    ], { modo: "sala" }));
    expect(columnas.map((c) => c.id)).toEqual(["sl_c1", "sl_c2", "sl_l1"]);
    expect(ids(columnas)).toEqual([["bk_a"], ["bk_b"], []]);
    expect(columnas.map((c) => c.subtitulo)).toEqual(["Poblado", "Poblado", "Laureles"]);
  });

  it("una cita sin doctor crea la columna «Sin doctor» (la última); sin citas sin doctor, no hay columna", () => {
    const sin = cita("bk_sin", { profesional: null, sala: null });
    const columnas = columnasDelDia(entrada([cita("bk_ruiz"), sin], { vocabulario: VOCABULARIOS.clinica }));
    expect(columnas.map((c) => c.id)).toEqual(["pr_ruiz", "pr_gomez", "sin-recurso"]);
    expect(columnas.at(-1)!.titulo).toBe("Sin doctor");
    expect(ids(columnas)).toEqual([["bk_ruiz"], [], ["bk_sin"]]);
    expect(columnasDelDia(entrada([cita("bk_ruiz")])).map((c) => c.id)).not.toContain("sin-recurso");
  });

  it("la palabra de «Sin …» sale del vocabulario", () => {
    const sin = cita("bk_sin", { profesional: null, sala: null });
    expect(columnasDelDia(entrada([sin])).at(-1)!.titulo).toBe("Sin profesional");
    expect(columnasDelDia(entrada([sin], { vocabulario: VOCABULARIOS.clinica })).at(-1)!.titulo).toBe("Sin doctor");
    expect(columnasDelDia(entrada([sin], { modo: "sala", vocabulario: VOCABULARIOS.clinica })).at(-1)!.titulo).toBe("Sin consultorio");
  });

  it("con sedeId Laureles, Ruiz (que no atiende ahí) no tiene columna", () => {
    const columnas = columnasDelDia(entrada([], { sedeId: "sd_laureles" }));
    expect(columnas.map((c) => c.id)).toEqual(["pr_gomez"]);
  });

  it("con sedeId solo se ven las citas de esa sede y solo los consultorios de esa sede", () => {
    const delLaureles = cita("bk_l", {
      profesional: { id: "pr_gomez", nombre: "Dr. Gómez", activo: true },
      sala: { id: "sl_l1", nombre: "L1" }, sede: { id: "sd_laureles", nombre: "Laureles" },
    });
    const citas = [cita("bk_p"), delLaureles];
    expect(ids(columnasDelDia(entrada(citas, { sedeId: "sd_laureles" })))).toEqual([["bk_l"]]);
    const salas = columnasDelDia(entrada(citas, { modo: "sala", sedeId: "sd_poblado" }));
    expect(salas.map((c) => c.id)).toEqual(["sl_c1", "sl_c2"]);
    expect(ids(salas)).toEqual([["bk_p"], []]);
  });

  it("dos citas que se solapan en la misma columna se reparten el ancho", () => {
    const [ruiz] = columnasDelDia(entrada([
      cita("bk_1"), cita("bk_2", { scheduledAtUtc: utc(LUNES, "09:30"), sala: { id: "sl_c2", nombre: "Consultorio 2" } }),
    ]));
    expect(ruiz!.citas.map((c) => [c.booking.id, c.col, c.cols])).toEqual([["bk_1", 0, 2], ["bk_2", 1, 2]]);
  });

  it("las citas de otro día no entran, y una que cruza la medianoche entra con su tramo", () => {
    const columnas = columnasDelDia(entrada([
      cita("bk_ayer", { scheduledAtUtc: utc("2026-12-20", "09:00") }),
      cita("bk_noche", { scheduledAtUtc: utc("2026-12-20", "23:30"), durationMinutes: 90 }),
    ]));
    expect(ids(columnas)).toEqual([["bk_noche"], []]);
    expect(columnas[0]!.citas[0]).toMatchObject({ startMin: 0, endMin: 60, continuesBefore: true });
  });

  it("la cita de un doctor que ya no atiende no desaparece: va en su propia columna, marcada", () => {
    const baja = cita("bk_baja", { profesional: { id: "pr_baja", nombre: "Dr. Baja", activo: false } });
    const columnas = columnasDelDia(entrada([baja, cita("bk_ruiz")]));
    expect(columnas.map((c) => c.id)).toEqual(["pr_ruiz", "pr_gomez", "pr_baja"]);
    expect(columnas.at(-1)).toMatchObject({ titulo: "Dr. Baja", subtitulo: "Ya no atiende" });
    expect(ids(columnas)).toEqual([["bk_ruiz"], [], ["bk_baja"]]);
  });
});

describe("columnasDelDia — sombras (las horas en que el doctor no atiende)", () => {
  it("las sombras de Ruiz un lunes son antes de 08:00, 12:00–14:00 y después de 18:00", () => {
    const [ruiz] = columnasDelDia(entrada([]));
    expect(ruiz!.sombras).toEqual([
      { startMin: 0, endMin: 480 },
      { startMin: 720, endMin: 840 },
      { startMin: 1080, endMin: 1440 },
    ]);
  });

  it("un día sin franjas se sombrea entero", () => {
    const columnas = columnasDelDia(entrada([], { dia: "2026-12-23" })); // miércoles
    expect(columnas.map((c) => c.sombras)).toEqual([[{ startMin: 0, endMin: 1440 }], [{ startMin: 0, endMin: 1440 }]]);
  });

  it("con sedeId solo cuentan las franjas de esa sede", () => {
    const columnas = columnasDelDia(entrada([], { sedeId: "sd_poblado" }));
    const gomez = columnas.find((c) => c.id === "pr_gomez")!;
    expect(gomez.sombras).toEqual([{ startMin: 0, endMin: 840 }, { startMin: 1080, endMin: 1440 }]);
  });

  it("el día de la semana sale del día pedido, no del reloj", () => {
    const martes = columnasDelDia(entrada([], { dia: "2026-12-22" }));
    expect(martes[0]!.sombras).toEqual([{ startMin: 0, endMin: 480 }, { startMin: 720, endMin: 1440 }]);
  });

  it("franjas pegadas o cruzadas no dejan una sombra de cero minutos", () => {
    const recursos = { ...RECURSOS, franjas: [
      { profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "mon" as const, inicio: "08:00", fin: "12:00" },
      { profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "mon" as const, inicio: "12:00", fin: "14:00" },
    ] };
    const [ruiz] = columnasDelDia(entrada([], { recursos }));
    expect(ruiz!.sombras).toEqual([{ startMin: 0, endMin: 480 }, { startMin: 840, endMin: 1440 }]);
  });

  it("por consultorio se sombrea lo que el negocio no abre", () => {
    const columnas = columnasDelDia(entrada([], {
      modo: "sala", weeklyHours: { mon: [{ start: "08:00", end: "18:00" }] },
    }));
    expect(columnas[0]!.sombras).toEqual([{ startMin: 0, endMin: 480 }, { startMin: 1080, endMin: 1440 }]);
  });
});

describe("columnasDelDia — ausencias, bloqueos y limpieza", () => {
  const ausencia = (id: string, extra: Partial<Cita> = {}): Cita => cita(id, {
    kind: "block", sala: null, sede: null, scheduledAtUtc: utc(LUNES, "16:00"), durationMinutes: 120, ...extra,
  });

  it("la ausencia de Ruiz va en la columna de Ruiz, marcada como ausencia", () => {
    const [ruiz, gomez] = columnasDelDia(entrada([ausencia("bk_aus")]));
    expect(ruiz!.citas[0]).toMatchObject({ ausencia: true, startMin: 960, endMin: 1080 });
    expect(gomez!.citas).toEqual([]);
  });

  it("075 D3 una ausencia de varios días se recorta al día que se pinta", () => {
    // Empezó el viernes 18 a las 10:00 y dura 72 h: el lunes 21 ocupa 00:00–10:00.
    const larga = ausencia("bk_larga", { scheduledAtUtc: utc("2026-12-18", "10:00"), durationMinutes: 72 * 60 });
    const lunes = columnasDelDia(entrada([larga]));
    expect(lunes[0]!.citas[0]).toMatchObject({ startMin: 0, endMin: 600, continuesBefore: true, continuesAfter: false });
    const sabado = columnasDelDia(entrada([larga], { dia: "2026-12-19" }));
    expect(sabado[0]!.citas[0]).toMatchObject({ startMin: 0, endMin: 1440 });
    const martes = columnasDelDia(entrada([larga], { dia: "2026-12-22" }));
    expect(martes[0]!.citas).toEqual([]);
  });

  it("la ausencia de un doctor sin columna (otra sede) no crea columna", () => {
    const columnas = columnasDelDia(entrada([ausencia("bk_aus")], { sedeId: "sd_laureles" }));
    expect(columnas.map((c) => c.id)).toEqual(["pr_gomez"]);
    expect(ids(columnas)).toEqual([[]]);
  });

  it("un cierre de toda la agenda sale en todas las columnas; la ausencia de un doctor, solo en la suya", () => {
    const cierre = ausencia("bk_cierre", { profesional: null });
    const columnas = columnasDelDia(entrada([cierre, ausencia("bk_aus")]));
    expect(ids(columnas)).toEqual([["bk_cierre", "bk_aus"], ["bk_cierre"]]);
    const salas = columnasDelDia(entrada([cierre, ausencia("bk_aus")], { modo: "sala" }));
    expect(ids(salas)).toEqual([["bk_cierre"], ["bk_cierre"], ["bk_cierre"]]);
  });

  it("un consultorio fuera de servicio sale en su columna por consultorio y no en las de los doctores", () => {
    const fuera = ausencia("bk_fuera", { profesional: null, sala: { id: "sl_c1", nombre: "Consultorio 1" } });
    expect(ids(columnasDelDia(entrada([fuera], { modo: "sala" })))).toEqual([["bk_fuera"], [], []]);
    expect(ids(columnasDelDia(entrada([fuera])))).toEqual([[], []]);
  });

  it("por consultorio, tras la cita queda la limpieza (la de esa cita), recortada al día", () => {
    const [c1] = columnasDelDia(entrada([cita("bk_1", { limpiezaMinutos: 10 })], { modo: "sala" }));
    expect(c1!.limpiezas).toEqual([{ bookingId: "bk_1", startMin: 600, endMin: 610 }]);
    const [tarde] = columnasDelDia(entrada(
      [cita("bk_2", { scheduledAtUtc: utc(LUNES, "23:30"), durationMinutes: 30, limpiezaMinutos: 15 })],
      { modo: "sala" }
    ));
    // Termina a medianoche: la limpieza cae en el día siguiente y aquí no se pinta.
    expect(tarde!.limpiezas).toEqual([]);
    const [temprano] = columnasDelDia(entrada(
      [cita("bk_3", { scheduledAtUtc: utc(LUNES, "23:00"), durationMinutes: 30, limpiezaMinutos: 60 })],
      { modo: "sala" }
    ));
    expect(temprano!.limpiezas).toEqual([{ bookingId: "bk_3", startMin: 1410, endMin: 1440 }]);
  });

  it("la limpieza solo la dejan las citas que retienen el consultorio: no las canceladas, no las de prueba, no el modo profesional", () => {
    const citas = [
      cita("bk_ok", { limpiezaMinutos: 10 }),
      cita("bk_canc", { status: "cancelada", limpiezaMinutos: 10, scheduledAtUtc: utc(LUNES, "11:00") }),
      cita("bk_test", { isTest: true, limpiezaMinutos: 10, scheduledAtUtc: utc(LUNES, "13:00") }),
      cita("bk_cero", { limpiezaMinutos: 0, scheduledAtUtc: utc(LUNES, "15:00") }),
    ];
    const [c1] = columnasDelDia(entrada(citas, { modo: "sala" }));
    expect(c1!.limpiezas.map((l) => l.bookingId)).toEqual(["bk_ok"]);
    const [ruiz] = columnasDelDia(entrada(citas));
    expect(ruiz!.limpiezas).toEqual([]);
  });
});
