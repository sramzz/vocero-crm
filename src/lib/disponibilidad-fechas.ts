/**
 * 078 — Disponibilidad por fecha: tipos, límites y reglas PURAS.
 *
 * Lo usan el servidor y el navegador: sin base, sin reloj y sin entorno (el día
 * de hoy entra por parámetro). Fechas «YYYY-MM-DD» y horas «HH:mm», de pared, en
 * la zona de la agenda: se comparan como texto.
 */
import type { WeekdayKey } from "@/lib/time/slots";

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
