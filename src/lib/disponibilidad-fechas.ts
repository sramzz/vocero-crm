/**
 * 078 — Disponibilidad por fecha: tipos, límites y reglas PURAS.
 *
 * Lo usan el servidor y el navegador: sin base, sin reloj y sin entorno (el día
 * de hoy entra por parámetro). Fechas «YYYY-MM-DD» y horas «HH:mm», de pared, en
 * la zona de la agenda: se comparan como texto.
 */
import { weekdayKeyOfDate } from "@/lib/time/calendar";
import { eachDateInRange, type WeekdayKey } from "@/lib/time/slots";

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
