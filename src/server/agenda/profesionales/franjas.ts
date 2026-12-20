/**
 * 075 — Las franjas del horario de un profesional (plan § 5).
 *
 * Esta parte es PURA: validar, intersectar con una solicitud pendiente y
 * medir lo que queda fuera del horario del negocio. Ninguna función toca la
 * base. Todas comparan horas «HH:mm» como texto (vale porque llevan cero a la
 * izquierda).
 */
import {
  ETIQUETA_DIA,
  LIMITES_075,
  type FranjaDto,
} from "@/lib/agenda-profesionales";
import { isValidInterval } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

function nombreDelDia(dia: FranjaDto["dia"]): string {
  return (ETIQUETA_DIA[dia] ?? dia).toLowerCase();
}

/**
 * null si son válidas; si no, la frase del primer problema.
 *
 * - «HH:mm» válidas y fin > inicio;
 * - dos franjas del mismo día no se cruzan (aunque sean de sedes distintas);
 *   una que acaba donde empieza otra NO se cruza (el intervalo es [inicio, fin));
 * - como mucho `LIMITES_075.franjasPorProfesional`.
 */
export function validarFranjas(franjas: FranjaDto[]): string | null {
  if (franjas.length > LIMITES_075.franjasPorProfesional) return "Son demasiadas franjas.";

  for (const franja of franjas) {
    if (!isValidInterval({ start: franja.inicio, end: franja.fin })) {
      return `La hora de fin debe ser posterior a la de inicio (${nombreDelDia(franja.dia)}).`;
    }
  }

  const porDia = new Map<FranjaDto["dia"], FranjaDto[]>();
  for (const franja of franjas) {
    const lista = porDia.get(franja.dia) ?? [];
    lista.push(franja);
    porDia.set(franja.dia, lista);
  }
  for (const [dia, lista] of porDia) {
    const ordenadas = [...lista].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fin.localeCompare(b.fin));
    // Ordenadas por inicio: basta comparar con el fin más tardío de las previas.
    let finMax = "";
    for (const franja of ordenadas) {
      if (finMax !== "" && franja.inicio < finMax) return `Dos franjas del ${nombreDelDia(dia)} se cruzan.`;
      if (franja.fin > finMax) finMax = franja.fin;
    }
  }
  return null;
}

/** Intersección de las listas de servicios: `null` = todo lo que el profesional hace. */
function intersecarServicios(a: string[] | null, b: string[] | null): string[] | null {
  if (a === null) return b === null ? null : [...b];
  if (b === null) return [...a];
  const enB = new Set(b);
  return a.filter((id) => enB.has(id));
}

/**
 * Lo que se puede OFRECER mientras hay una solicitud de horario pendiente:
 * solo lo que está en el horario vigente Y en el propuesto. Sin solicitud
 * (`null`), devuelve las vigentes.
 *
 * Intersección de dos franjas: mismo `dia` y misma `sedeId`; `inicio` = el
 * mayor, `fin` = el menor; se descarta si `fin <= inicio`. `servicioIds`: si
 * una es `null`, vale la otra; si las dos listan, la intersección. Una franja
 * cuya lista de servicios queda vacía se descarta.
 */
export function franjasOfrecibles(vigentes: FranjaDto[], propuestas: FranjaDto[] | null): FranjaDto[] {
  if (propuestas === null) return vigentes;
  const salida: FranjaDto[] = [];
  for (const v of vigentes) {
    for (const p of propuestas) {
      if (v.dia !== p.dia || v.sedeId !== p.sedeId) continue;
      const inicio = v.inicio > p.inicio ? v.inicio : p.inicio;
      const fin = v.fin < p.fin ? v.fin : p.fin;
      if (fin <= inicio) continue;
      const servicioIds = intersecarServicios(v.servicioIds, p.servicioIds);
      if (servicioIds !== null && servicioIds.length === 0) continue;
      salida.push({ dia: v.dia, inicio, fin, sedeId: v.sedeId, servicioIds });
    }
  }
  return salida;
}

/**
 * Por cada franja, los tramos que NO caen dentro de ningún intervalo del
 * negocio ese día. Si el negocio no abre ese día, la franja entera. Los
 * intervalos del negocio se ordenan y se unen antes de restar, así que no
 * importa si llegan desordenados o encimados.
 */
export function fueraDelHorario(
  franjas: FranjaDto[],
  horarioNegocio: WeeklyHours
): { dia: FranjaDto["dia"]; inicio: string; fin: string }[] {
  const fuera: { dia: FranjaDto["dia"]; inicio: string; fin: string }[] = [];
  for (const franja of franjas) {
    const abierto = [...(horarioNegocio[franja.dia] ?? [])].sort((a, b) => a.start.localeCompare(b.start));
    let cursor = franja.inicio;
    for (const intervalo of abierto) {
      if (cursor >= franja.fin) break;
      if (intervalo.end <= cursor) continue;
      if (intervalo.start >= franja.fin) break;
      if (intervalo.start > cursor) fuera.push({ dia: franja.dia, inicio: cursor, fin: intervalo.start });
      if (intervalo.end > cursor) cursor = intervalo.end;
    }
    if (cursor < franja.fin) fuera.push({ dia: franja.dia, inicio: cursor, fin: franja.fin });
  }
  return fuera;
}
