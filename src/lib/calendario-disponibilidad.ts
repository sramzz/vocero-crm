/**
 * 078 — La vista «Disponibilidad», lo PURO: qué meses y días se dibujan, qué
 * barras lleva cada día, cómo se dice en voz alta y qué días quedan elegidos.
 * Sin reloj ni navegador: todo entra por parámetro. Fechas y horas de pared, en
 * la zona de la agenda.
 */
import type { FranjaDto } from "@/lib/agenda-profesionales";
import {
  diaLargo,
  enumerar,
  expandirSerie,
  fraseDeSerie,
  LIMITES_078,
  type AusenciaDto,
  type FestivoDto,
  type FranjaFechaDto,
  type SerieFechaDto,
  type TramoDeDia,
} from "@/lib/disponibilidad-fechas";
import { addMonths, startOfMonth, weekdayKeyOfDate } from "@/lib/time/calendar";
import { addDaysISO, dayIsoInTz, eachDateInRange, timeInTz, WEEKDAYS, type WeekdayKey } from "@/lib/time/slots";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";
import type { WeeklyHours } from "@/server/agenda/settings";

/** De `GET /api/agenda/disponibilidad`, lo que el calendario dibuja. */
export type DatosDelCalendario = {
  timezone: string;
  hoy: string;
  weeklyHours: WeeklyHours;
  salas: { id: string; nombre: string; sedeId: string }[];
  semanal: FranjaDto[];
  fechas: FranjaFechaDto[];
  series: SerieFechaDto[];
  ausencias: AusenciaDto[];
  solicitudes: { tipo: "horario" | "ausencia" | "fechas"; dias: string[] }[];
  citasPorDia: Record<string, number>;
  festivos: FestivoDto[];
};

/** 081 · H7 — La dirección que abre la hoja «Horario de la semana». Sin doctor, la del propio (cuenta del doctor). */
export function rutaDeLaSemana(profesionalId?: string): string {
  const doctor = profesionalId === undefined ? "" : `profesional=${encodeURIComponent(profesionalId)}&`;
  return `/bookings/disponibilidad?${doctor}accion=semana`;
}

// ── los meses ───────────────────────────────────────────────────────────────

export type MesVisible = {
  /** Su primer día, «YYYY-MM-01». */
  mes: string;
  /** «marzo de 2027». */
  nombre: string;
  /** Los días de la semana que el negocio abre, de lunes a domingo. */
  columnas: WeekdayKey[];
  /** Una casilla por columna; `null` si ese día es de otro mes. */
  semanas: (string | null)[][];
};

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const nombreDelMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1] ?? "";

const abre = (weeklyHours: WeeklyHours, dia: WeekdayKey) => (weeklyHours[dia] ?? []).length > 0;

/** `cuantos` meses desde el de `mesISO` (cualquier día suyo), solo con los días que el negocio abre (L2). */
export function mesesVisibles(mesISO: string, cuantos: number, weeklyHours: WeeklyHours): MesVisible[] {
  const columnas = WEEKDAYS.filter((dia) => abre(weeklyHours, dia));
  return Array.from({ length: cuantos }, (_, i) => {
    const mes = addMonths(startOfMonth(mesISO), i);
    const semanas: (string | null)[][] = [];
    for (let lunes = addDaysISO(mes, -WEEKDAYS.indexOf(weekdayKeyOfDate(mes))); lunes < addMonths(mes, 1); lunes = addDaysISO(lunes, 7)) {
      const semana = columnas.map((dia) => {
        const fecha = addDaysISO(lunes, WEEKDAYS.indexOf(dia));
        return fecha.slice(0, 7) === mes.slice(0, 7) ? fecha : null;
      });
      if (semana.some((d) => d !== null)) semanas.push(semana);
    }
    return { mes, nombre: `${nombreDelMes(mes)} de ${mes.slice(0, 4)}`, columnas, semanas };
  });
}

/** El rango que se pide al servidor: del primer día del primer mes al último del último. */
export function rangoDeMeses(mesISO: string, cuantos: number): { from: string; to: string } {
  const from = startOfMonth(mesISO);
  return { from, to: addDaysISO(addMonths(from, cuantos), -1) };
}

/** «ene – mar 2027», «nov 2026 – ene 2027». */
export function tituloDeMeses(mesISO: string, cuantos: number): string {
  const { from, to } = rangoDeMeses(mesISO, cuantos);
  const corto = (dia: string) => nombreDelMes(dia).slice(0, 3);
  const [a, b] = [from.slice(0, 4), to.slice(0, 4)];
  return `${corto(from)}${a === b ? "" : ` ${a}`} – ${corto(to)} ${b}`;
}

// ── un día ──────────────────────────────────────────────────────────────────

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

/** De la primera a la última hora del negocio en toda la semana, en minutos. */
function jornada(weeklyHours: WeeklyHours): { desde: number; hasta: number } {
  const tramos = WEEKDAYS.flatMap((dia) => weeklyHours[dia] ?? []);
  if (tramos.length === 0) return { desde: 0, hasta: 24 * 60 };
  return {
    desde: Math.min(...tramos.map((t) => minutos(t.start))),
    hasta: Math.max(...tramos.map((t) => minutos(t.end))),
  };
}

/** La parte de una ausencia que cae en `dia`, en hora de pared, o `null`. */
export function ausenciaEnDia(a: Pick<AusenciaDto, "desdeUtc" | "hastaUtc">, dia: string, timezone: string): TramoDeDia | null {
  const desde = new Date(a.desdeUtc);
  const hasta = new Date(a.hastaUtc);
  const primero = dayIsoInTz(desde, timezone);
  const ultimo = dayIsoInTz(new Date(hasta.getTime() - 1), timezone);
  if (dia < primero || dia > ultimo) return null;
  return {
    fecha: dia,
    inicio: dia === primero ? timeInTz(a.desdeUtc, timezone) : "00:00",
    fin: dia === ultimo && dayIsoInTz(hasta, timezone) === dia ? timeInTz(a.hastaUtc, timezone) : "24:00",
  };
}

export const esTodoElDia = (t: { inicio: string; fin: string }) => t.inicio === "00:00" && t.fin === "24:00";
export const horasDe = (t: { inicio: string; fin: string }) => `${t.inicio}–${t.fin}`;
const porInicio = (a: { inicio: string }, b: { inicio: string }) => a.inicio.localeCompare(b.inicio);

/** Todo lo que un profesional tiene en un día. */
export function loDelDia(dia: string, datos: DatosDelCalendario) {
  const semana = weekdayKeyOfDate(dia);
  return {
    semanales: datos.semanal.filter((f) => f.dia === semana).sort(porInicio),
    fechas: datos.fechas.filter((f) => f.fecha === dia).sort(porInicio),
    ausencias: datos.ausencias.flatMap((ausencia) => {
      const tramo = ausenciaEnDia(ausencia, dia, datos.timezone);
      return tramo ? [{ ausencia, tramo }] : [];
    }),
    festivo: datos.festivos.find((f) => f.fecha === dia) ?? null,
    enPendientes: datos.solicitudes.some((s) => s.tipo === "fechas" && s.dias.includes(dia)),
    citas: datos.citasPorDia[dia] ?? 0,
  };
}

/** Los seis tipos de la leyenda (spec L3). */
export type ClaseDeBarra = "semanal" | "fija" | "cualquiera" | "no-atiende" | "pendiente" | "festivo";
export type Barra = { clase: ClaseDeBarra; desdePct: number; hastaPct: number; texto: string };

/**
 * Lo que se dibuja en un día, en porcentaje de la jornada del negocio. El
 * festivo y el cambio en Pendientes son del día entero: van de 0 a 100.
 */
export function barrasDelDia(dia: string, datos: DatosDelCalendario): Barra[] {
  const { desde, hasta } = jornada(datos.weeklyHours);
  const pct = (hora: string) => Math.min(100, Math.max(0, ((minutos(hora) - desde) / (hasta - desde)) * 100));
  const barra = (clase: ClaseDeBarra, t: { inicio: string; fin: string }, texto: string): Barra =>
    ({ clase, desdePct: pct(t.inicio), hastaPct: pct(t.fin), texto });
  const entero = (clase: ClaseDeBarra, texto: string): Barra => ({ clase, desdePct: 0, hastaPct: 100, texto });
  const d = loDelDia(dia, datos);
  return [
    ...d.semanales.map((f) => barra("semanal", f, horasDe(f))),
    ...d.fechas.map((f) => {
      const sala = f.salaId === null ? null : datos.salas.find((s) => s.id === f.salaId);
      // Un consultorio desactivado ya no está en la lista: el motor lo trata como «cualquiera libre» (K6).
      return sala ? barra("fija", f, sala.nombre) : barra("cualquiera", f, horasDe(f));
    }),
    ...d.ausencias.map(({ ausencia, tramo }) => barra("no-atiende", tramo, ausencia.motivo ?? "No atiende")),
    ...(d.festivo ? [entero("festivo", d.festivo.nombre)] : []),
    ...(d.enPendientes ? [entero("pendiente", "En Pendientes")] : []),
  ].filter((b) => b.hastaPct > b.desdePct);
}

/** Por qué un día no se puede elegir, o `null` (F5). */
export function motivoNoElegible(dia: string, datos: Pick<DatosDelCalendario, "hoy" | "weeklyHours">): string | null {
  if (dia < datos.hoy) return "ya pasó";
  if (dia === datos.hoy) return "hoy ya está en curso";
  if (dia > addDaysISO(datos.hoy, LIMITES_078.diasHaciaAdelante)) return "está a más de un año";
  if (!abre(datos.weeklyHours, weekdayKeyOfDate(dia))) return "el negocio no abre ese día";
  return null;
}

export function diasElegibles(dias: readonly string[], datos: Pick<DatosDelCalendario, "hoy" | "weeklyHours">): string[] {
  return dias.filter((dia) => motivoNoElegible(dia, datos) === null);
}

/** «martes 9 de marzo: atiende 09:00–13:00 en Consultorio 2; cada semana 14:00–18:00; 2 citas». */
export function resumenDelDia(dia: string, datos: DatosDelCalendario, vocabulario: Vocabulario): string {
  const d = loDelDia(dia, datos);
  const partes = [
    ...d.fechas.map((f) => {
      const sala = datos.salas.find((s) => s.id === f.salaId)?.nombre ?? `cualquier ${enFrase(vocabulario.sala.uno)} libre`;
      return `atiende ${horasDe(f)} en ${sala}`;
    }),
    ...(d.semanales.length > 0 ? [`cada semana ${enumerar(d.semanales.map(horasDe))}`] : []),
    ...d.ausencias.map(({ ausencia, tramo }) =>
      `no atiende ${esTodoElDia(tramo) ? "en todo el día" : horasDe(tramo)}${ausencia.motivo ? ` (${ausencia.motivo})` : ""}`),
    ...(d.citas > 0 ? [`${d.citas} ${d.citas === 1 ? "cita" : "citas"}`] : []),
    ...(d.festivo ? [`festivo, ${d.festivo.nombre}`] : []),
    ...(d.enPendientes ? ["tiene un cambio en Pendientes"] : []),
  ];
  const motivo = motivoNoElegible(dia, datos);
  if (motivo) partes.push(motivo);
  return `${diaLargo(dia)}: ${partes.length > 0 ? partes.join("; ") : "sin horario"}`;
}

// ── elegir días (spec L6) ───────────────────────────────────────────────────

export type Seleccion = {
  dias: string[];
  /** Desde dónde cuenta Mayús + clic: el último día tocado. */
  ancla: string | null;
  /** Con varios, un clic agrega o quita; sin varios, elige ese día y abre el formulario. */
  varios: boolean;
};
export const SIN_SELECCION: Seleccion = { dias: [], ancla: null, varios: false };

/** `elegibles`: los días que se pueden elegir; los demás nunca entran. */
export function seleccionar(
  s: Seleccion,
  accion:
    | { tipo: "clic"; fecha: string }
    | { tipo: "mayus_clic"; fecha: string }
    | { tipo: "arrastre"; desde: string; hasta: string }
    | { tipo: "limpiar" },
  elegibles: readonly string[]
): Seleccion {
  const entre = (a: string, b: string) => {
    const [desde, hasta] = a <= b ? [a, b] : [b, a];
    return elegibles.filter((d) => d >= desde && d <= hasta).sort();
  };
  switch (accion.tipo) {
    case "limpiar":
      return SIN_SELECCION;
    case "arrastre": {
      const dias = entre(accion.desde, accion.hasta);
      if (dias.length === 0) return s;
      return { dias, ancla: dias.includes(accion.hasta) ? accion.hasta : dias[dias.length - 1]!, varios: dias.length > 1 };
    }
    case "clic":
    case "mayus_clic": {
      const { fecha } = accion;
      if (!elegibles.includes(fecha)) return s;
      if (accion.tipo === "mayus_clic") return { dias: entre(s.ancla ?? fecha, fecha), ancla: s.ancla ?? fecha, varios: true };
      if (!s.varios) return { dias: [fecha], ancla: fecha, varios: false };
      const dias = s.dias.includes(fecha) ? s.dias.filter((d) => d !== fecha) : [...s.dias, fecha].sort();
      return { dias, ancla: fecha, varios: true };
    }
  }
}

// ── lo que lista el panel ───────────────────────────────────────────────────

/** Un renglón de «Días agregados» o de «No atiende»: un día suelto, un grupo o una serie. */
export type Entrada = {
  clase: "atiende" | "no_atiende";
  /** El primero, en orden: es el que se abre para editar. */
  dias: string[];
  serie: SerieFechaDto | null;
  /** Sus filas de `franja_fecha` o sus ausencias, según la clase. */
  ids: string[];
  /** Las horas distintas que tiene: «09:00–12:00», «Todo el día». */
  horas: string[];
  salaIds: (string | null)[];
  motivo: string | null;
};

/** Lo por venir (hoy incluido) que se ve en el rango pedido, agrupado por serie o por día. */
export function entradasDelPanel(datos: DatosDelCalendario): Entrada[] {
  const porLlave = new Map<string, Entrada>();
  const agregar = (
    clase: Entrada["clase"], serieId: string | null, suelto: string,
    f: { id: string; dia: string; horas: string; salaId: string | null; motivo: string | null }
  ) => {
    const llave = `${clase}|${serieId ?? suelto}`;
    const e = porLlave.get(llave) ?? {
      clase, dias: [], serie: datos.series.find((s) => s.id === serieId) ?? null, ids: [], horas: [], salaIds: [], motivo: f.motivo,
    };
    if (!e.dias.includes(f.dia)) e.dias.push(f.dia);
    if (!e.horas.includes(f.horas)) e.horas.push(f.horas);
    if (!e.salaIds.includes(f.salaId)) e.salaIds.push(f.salaId);
    e.ids.push(f.id);
    porLlave.set(llave, e);
  };
  for (const f of [...datos.fechas].sort((a, b) => a.fecha.localeCompare(b.fecha) || porInicio(a, b))) {
    if (f.fecha < datos.hoy) continue;
    agregar("atiende", f.serieId, f.fecha, { id: f.id, dia: f.fecha, horas: horasDe(f), salaId: f.salaId, motivo: null });
  }
  for (const a of [...datos.ausencias].sort((x, y) => x.desdeUtc.localeCompare(y.desdeUtc))) {
    const dias = diasDeAusencia(a, datos.timezone).filter((d) => d >= datos.hoy);
    for (const dia of dias) {
      const tramo = ausenciaEnDia(a, dia, datos.timezone)!;
      const horas = esTodoElDia(tramo) ? "Todo el día" : horasDe(tramo);
      agregar("no_atiende", a.serieId, a.id, { id: a.id, dia, horas, salaId: null, motivo: a.motivo });
    }
  }
  return [...porLlave.values()]
    .map((e) => ({ ...e, ids: [...new Set(e.ids)] }))
    .sort((a, b) => a.dias[0]!.localeCompare(b.dias[0]!));
}

export function diasDeAusencia(a: Pick<AusenciaDto, "desdeUtc" | "hastaUtc">, timezone: string): string[] {
  return eachDateInRange(dayIsoInTz(new Date(a.desdeUtc), timezone), dayIsoInTz(new Date(Date.parse(a.hastaUtc) - 1), timezone));
}

/**
 * «Cada martes y jueves, hasta el 31 de marzo.» de una entrada que repite, con
 * los días de la regla que faltan en lo que se ve (`rango`), sin los festivos.
 */
export function fraseDeEntrada(e: Entrada, datos: DatosDelCalendario, rango: { from: string; to: string }): string | null {
  if (!e.serie?.repite) return null;
  const { serie } = e;
  const desde = [serie.desde, rango.from, addDaysISO(datos.hoy, 1)].sort().at(-1)!;
  const hasta = serie.hasta < rango.to ? serie.hasta : rango.to;
  const esperados = desde > hasta ? [] : expandirSerie({ ...serie, desde, hasta }, new Set(datos.festivos.map((f) => f.fecha))).fechas;
  return fraseDeSerie(serie, esperados.filter((d) => !e.dias.includes(d)).length);
}
