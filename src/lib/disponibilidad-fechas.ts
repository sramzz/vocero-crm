/**
 * 078 — Disponibilidad por fecha: tipos, límites y reglas PURAS.
 *
 * Lo usan el servidor y el navegador: sin base, sin reloj y sin entorno (el día
 * de hoy entra por parámetro). Fechas «YYYY-MM-DD» y horas «HH:mm», de pared, en
 * la zona de la agenda: se comparan como texto.
 */
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { weekdayKeyOfDate } from "@/lib/time/calendar";
import { addDaysISO, eachDateInRange, WEEKDAYS, type WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

export const LIMITES_078 = {
  rangosPorDia: 6,
  diasPorGuardado: 320,
  diasHaciaAdelante: 365,
  diasDeVista: 190,
  festivos: 100,
  nombreFestivo: 80,
  motivo: 200,
} as const;

export type FranjaFechaDto = {
  id: string;
  profesionalId: string;
  sedeId: string;
  fecha: string;          // «YYYY-MM-DD»
  inicio: string;         // «HH:mm»
  fin: string;
  salaId: string | null;  // null = cualquiera libre
  serieId: string | null;
};
export type FranjaFechaNueva = Omit<FranjaFechaDto, "id" | "profesionalId">;

export type SerieFechaDto = {
  id: string;
  clase: "atiende" | "no_atiende";
  repite: boolean;
  dias: WeekdayKey[];
  desde: string;
  hasta: string;
  omitirFestivos: boolean;
};

export type AusenciaDto = {
  id: string;             // id del bloqueo (`booking`)
  desdeUtc: string;
  hastaUtc: string;
  motivo: string | null;
  serieId: string | null;
};
export type AusenciaNueva = Omit<AusenciaDto, "id">;

export type FestivoDto = { fecha: string; nombre: string };

/** Lo que un guardado hace, ya expandido y validado. Es lo que se aplica y lo que guarda una solicitud. */
export type OperacionFechas = {
  quitar: string[];            // ids de `franja_fecha`
  poner: FranjaFechaNueva[];
  quitarAusencias: string[];   // ids de bloqueos del profesional
  ausencias: AusenciaNueva[];
  series: SerieFechaDto[];     // series nuevas, con el id ya generado
};

export type CodigoOmision =
  | "pasado" | "hoy" | "lejos" | "cerrado" | "fuera_de_horario"
  | "cruza_semanal" | "cruza_fecha" | "no_atiende" | "ya_no_atiende"
  | "festivo" | "en_pendientes" | "sin_consultorio" | "limite";

export type DiaEvaluado = {
  fecha: string;
  estado: "ok" | "omitido";
  motivo: CodigoOmision | null;
  /** La frase lista para mostrar: «ya atiende 09:00–13:00 cada semana». */
  detalle: string | null;
  /** Con consultorio fijo pedido: si ese día quedó con él o pasó a cualquiera libre. */
  sala: "fija" | "cualquiera" | null;
};

// ── decir un día ────────────────────────────────────────────────────────────

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const DIAS_EN_PALABRAS: Record<WeekdayKey, string> = {
  mon: "lunes", tue: "martes", wed: "miércoles", thu: "jueves", fri: "viernes", sat: "sábado", sun: "domingo",
};

/** «9 mar». */
export function diaCorto(fecha: string): string {
  return `${Number(fecha.slice(8, 10))} ${(MESES[Number(fecha.slice(5, 7)) - 1] ?? "").slice(0, 3)}`;
}

/** «9 de marzo». */
export function diaYMes(fecha: string): string {
  return `${Number(fecha.slice(8, 10))} de ${MESES[Number(fecha.slice(5, 7)) - 1] ?? ""}`;
}

/** «martes 9 de marzo». */
export function diaLargo(fecha: string): string {
  return `${DIAS_EN_PALABRAS[weekdayKeyOfDate(fecha)]} ${diaYMes(fecha)}`;
}

/** «a, b y c». */
export function enumerar(partes: readonly string[]): string {
  if (partes.length <= 1) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

// ── reglas ──────────────────────────────────────────────────────────────────

/** Un tramo de horas de pared, «HH:mm». */
export type Rango = { inicio: string; fin: string };

/** ¿Se cruzan dos rangos del mismo día? Pegados no se cruzan. */
export function seCruzan(a: Rango, b: Rango): boolean {
  return a.inicio < b.fin && b.inicio < a.fin;
}

const enMultiplosDeCinco = (hora: string) => Number(hora.slice(3, 5)) % 5 === 0;

/** Por qué unas horas no valen para un día (la primera frase que aplique), o `null`. */
export function validarRangos(rangos: Rango[]): string | null {
  if (rangos.length === 0) return "Falta al menos una franja de horas.";
  if (rangos.some((r) => !enMultiplosDeCinco(r.inicio) || !enMultiplosDeCinco(r.fin))) {
    return "Las horas van en múltiplos de 5 minutos.";
  }
  if (rangos.some((r) => r.fin <= r.inicio)) return "La hora final debe ser después de la inicial.";
  if (rangos.some((a, i) => rangos.slice(i + 1).some((b) => seCruzan(a, b)))) {
    return "Dos franjas se cruzan. Ajusta las horas.";
  }
  if (rangos.length > LIMITES_078.rangosPorDia) return `Un día admite hasta ${LIMITES_078.rangosPorDia} franjas.`;
  return null;
}

/**
 * Los días de una repetición semanal, los dos extremos incluidos. Con
 * `omitirFestivos`, los festivos salen aparte para poder listarlos (E2).
 */
export function expandirSerie(
  regla: { dias: WeekdayKey[]; desde: string; hasta: string; omitirFestivos: boolean },
  festivos: ReadonlySet<string>
): { fechas: string[]; festivosOmitidos: string[] } {
  const fechas: string[] = [];
  const festivosOmitidos: string[] = [];
  for (const fecha of eachDateInRange(regla.desde, regla.hasta)) {
    if (!regla.dias.includes(weekdayKeyOfDate(fecha))) continue;
    if (regla.omitirFestivos && festivos.has(fecha)) festivosOmitidos.push(fecha);
    else fechas.push(fecha);
  }
  return { fechas, festivosOmitidos };
}

/** Un tramo de un día concreto. */
export type TramoDeDia = Rango & { fecha: string };

const TODO_EL_DIA: Rango = { inicio: "00:00", fin: "24:00" };

/**
 * Qué pasa con UN día de un guardado: entra («ok») o se omite con el primer
 * motivo que aplique (el orden es el de la tabla del plan § 6). `festivo` y
 * `sin_consultorio` los pone el servidor.
 */
export function evaluarDia(input: {
  fecha: string;
  clase: "atiende" | "no_atiende";
  /** Con «todo el día»: []. */
  rangos: Rango[];
  todoElDia: boolean;
  hoy: string;
  horarioNegocio: WeeklyHours;
  /** El horario semanal del profesional. */
  semanales: FranjaDto[];
  /** Sus fechas sueltas, sin las que este guardado reemplaza. */
  fechas: TramoDeDia[];
  /** Sus ausencias en hora de pared, sin las que reemplaza. */
  ausencias: (TramoDeDia & { motivo: string | null })[];
  diasEnPendientes: ReadonlySet<string>;
}): Omit<DiaEvaluado, "sala"> {
  const { fecha, clase, hoy } = input;
  const omitir = (motivo: CodigoOmision, detalle: string) => ({ fecha, estado: "omitido" as const, motivo, detalle });

  if (fecha < hoy) return omitir("pasado", "ya pasó");
  if (fecha === hoy) return omitir("hoy", "hoy ya está en curso");
  if (fecha > addDaysISO(hoy, LIMITES_078.diasHaciaAdelante)) return omitir("lejos", "está a más de un año");
  if (input.diasEnPendientes.has(fecha)) return omitir("en_pendientes", "tiene un cambio en Pendientes");

  const rangos = input.todoElDia ? [TODO_EL_DIA] : input.rangos;
  const cruzaAlguno = (tramo: Rango) => rangos.some((r) => seCruzan(r, tramo));
  const ausencia = input.ausencias.find((a) => a.fecha === fecha && cruzaAlguno(a));

  if (clase === "atiende") {
    const dia = weekdayKeyOfDate(fecha);
    const abierto = input.horarioNegocio[dia] ?? [];
    if (abierto.length === 0) return omitir("cerrado", "el negocio no abre ese día");
    if (rangos.some((r) => !abierto.some((iv) => iv.start <= r.inicio && iv.end >= r.fin))) {
      return omitir("fuera_de_horario", `el negocio abre ${enumerar(abierto.map((iv) => `de ${iv.start} a ${iv.end}`))}`);
    }
    if (ausencia) return omitir("no_atiende", ausencia.motivo ? `no atiende: ${ausencia.motivo}` : "no atiende");
    const semanal = input.semanales.find((f) => f.dia === dia && cruzaAlguno(f));
    if (semanal) return omitir("cruza_semanal", `ya atiende ${semanal.inicio}–${semanal.fin} cada semana`);
    const delDia = input.fechas.filter((f) => f.fecha === fecha);
    const otra = delDia.find(cruzaAlguno);
    if (otra) return omitir("cruza_fecha", `ya tiene ${otra.inicio}–${otra.fin}`);
    if (delDia.length + rangos.length > LIMITES_078.rangosPorDia) {
      return omitir("limite", `ese día ya tiene ${delDia.length} ${delDia.length === 1 ? "franja" : "franjas"}`);
    }
  } else if (ausencia) {
    return omitir("ya_no_atiende", "ya está como No atiende");
  }
  return { fecha, estado: "ok", motivo: null, detalle: null };
}

// ── el consultorio y las frases del formulario ──────────────────────────────

/** El motivo de una cita que ocupa un consultorio; varias se cuentan («2 citas»). */
export const MOTIVO_CITA = "1 cita";

/** En cuántos de los días pedidos está libre un consultorio, y por qué no en los demás. */
export function estadoDeSala(input: {
  salaId: string;
  /** Los días «ok», con sus horas. */
  dias: { fecha: string; rangos: Rango[] }[];
  /** Lo que ocupa cada consultorio, en hora de pared, sin lo del propio profesional. */
  ocupaciones: (TramoDeDia & { salaId: string; motivo: string })[];
}): { libres: number; de: number; ocupados: string[]; motivos: string[] } {
  const propias = input.ocupaciones.filter((o) => o.salaId === input.salaId);
  const ocupados: string[] = [];
  const motivos: string[] = [];
  let citas = 0;
  for (const dia of input.dias) {
    const cruzan = propias.filter((o) => o.fecha === dia.fecha && dia.rangos.some((r) => seCruzan(r, o)));
    if (cruzan.length > 0) ocupados.push(dia.fecha);
    for (const o of cruzan) {
      if (o.motivo === MOTIVO_CITA) citas++;
      if (!motivos.includes(o.motivo)) motivos.push(o.motivo);
    }
  }
  return {
    libres: input.dias.length - ocupados.length,
    de: input.dias.length,
    ocupados,
    motivos: motivos.map((m) => (m === MOTIVO_CITA && citas > 1 ? `${citas} citas` : m)),
  };
}

/** «Cada martes y jueves, hasta el 31 de marzo.», y cuántos de sus días van aparte. */
export function fraseDeSerie(serie: Pick<SerieFechaDto, "dias" | "hasta">, quitados: number): string {
  const dias = enumerar(WEEKDAYS.filter((d) => serie.dias.includes(d)).map((d) => DIAS_EN_PALABRAS[d]));
  const frase = `Cada ${dias}, hasta el ${diaYMes(serie.hasta)}.`;
  if (quitados <= 0) return frase;
  return quitados === 1
    ? `${frase} Sin 1 día que se quitó o se cambió aparte.`
    : `${frase} Sin ${quitados} días que se quitaron o se cambiaron aparte.`;
}

/** Cuándo ofrecerá el agente esos días (spec L7). */
export function notaDelAgente(input: {
  fechas: string[]; hoy: string; maxDaysAhead: number; clase: "atiende" | "no_atiende";
}): string {
  if (input.clase === "no_atiende") return "El agente no ofrecerá esos días.";
  const horizonte = addDaysISO(input.hoy, input.maxDaysAhead);
  return input.fechas.some((f) => f > horizonte)
    ? `El agente los ofrecerá cuando falten ${input.maxDaysAhead} días.`
    : "El agente ya puede ofrecer estos días.";
}
