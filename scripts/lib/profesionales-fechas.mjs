// 075 — Fechas de los guiones E2E de la agenda por profesional.
//
// Todo en America/Bogota, que es UTC−5 fijo (sin horario de verano): por eso
// se puede sumar o restar 5 h sin librerías. La prueba
// tests/unit/profesionales-e2e-fechas.test.ts lo contrasta con
// zonedWallClockToUtc de la app: si Bogotá cambiara de horario, falla.
//
// Un «día» es siempre un texto YYYY-MM-DD; un «instante», un ISO en UTC.

const CINCO_HORAS_MS = 5 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const SEMANA = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Medianoche UTC de un día YYYY-MM-DD, en milisegundos. */
function medianoche(diaISO) {
  return Date.parse(`${diaISO}T00:00:00.000Z`);
}

/** Día YYYY-MM-DD en Bogotá del instante dado (por defecto, ahora). */
export function hoyEnBogota(ahora = new Date()) {
  return diaDe(ahora.toISOString());
}

/** Suma `n` días de calendario (puede ser negativo) a un día YYYY-MM-DD. */
export function sumarDias(diaISO, n) {
  return new Date(medianoche(diaISO) + n * DIA_MS).toISOString().slice(0, 10);
}

/** «mon»…«sun» de un día YYYY-MM-DD. */
export function diaDeSemana(diaISO) {
  return SEMANA[new Date(medianoche(diaISO)).getUTCDay()];
}

/** Primer día con ese nombre estrictamente después de hoy en Bogotá (1 a 7 días). */
export function proximoDia(dia, ahora = new Date()) {
  const hoy = hoyEnBogota(ahora);
  for (let n = 1; n <= 7; n++) {
    const candidato = sumarDias(hoy, n);
    if (diaDeSemana(candidato) === dia) return candidato;
  }
  throw new Error(`día de la semana desconocido: ${dia}`);
}

/** 078 — Primer día con ese nombre que está al menos `minimo` días después de hoy en Bogotá. */
export function diaLejano(dia, minimo, ahora = new Date()) {
  const desde = sumarDias(hoyEnBogota(ahora), minimo);
  for (let n = 0; n < 7; n++) {
    const candidato = sumarDias(desde, n);
    if (diaDeSemana(candidato) === dia) return candidato;
  }
  throw new Error(`día de la semana desconocido: ${dia}`);
}

/** Instante UTC (ISO) de una hora de pared «HH:mm» de Bogotá en ese día. */
export function utcDe(diaISO, hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(medianoche(diaISO) + (h * 60 + m) * 60 * 1000 + CINCO_HORAS_MS).toISOString();
}

/** «HH:mm» en Bogotá de un instante ISO. */
export function horaDe(iso) {
  return new Date(Date.parse(iso) - CINCO_HORAS_MS).toISOString().slice(11, 16);
}

/** Día YYYY-MM-DD en Bogotá de un instante ISO. */
export function diaDe(iso) {
  return new Date(Date.parse(iso) - CINCO_HORAS_MS).toISOString().slice(0, 10);
}

/**
 * La semana de los guiones: `LUN` es el próximo lunes (estrictamente después
 * de hoy) y `MAR`…`SAB` son `LUN + 1…5`. Todo cae dentro de los 14 días de la
 * agenda.
 */
export function semana(ahora = new Date()) {
  const LUN = proximoDia("mon", ahora);
  return {
    LUN,
    MAR: sumarDias(LUN, 1),
    MIE: sumarDias(LUN, 2),
    JUE: sumarDias(LUN, 3),
    VIE: sumarDias(LUN, 4),
    SAB: sumarDias(LUN, 5),
  };
}
