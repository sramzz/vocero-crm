/**
 * 075 — Las franjas del horario de un profesional (plan § 5).
 *
 * `validarFranjas`, `cruceConFechas`, `franjasOfrecibles` y `fueraDelHorario` son PURAS: no tocan
 * la base y comparan horas «HH:mm» como texto (vale porque llevan cero a la
 * izquierda). `leerFranjas` y `reemplazarFranjas` son las que leen y escriben.
 */
import { asc, eq } from "drizzle-orm";
import {
  DIAS,
  ETIQUETA_DIA,
  LIMITES_075,
  type FranjaDto,
} from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { diaCorto, enumerar, seCruzan, type FranjaFechaDto } from "@/lib/disponibilidad-fechas";
import { isValidInterval, weekdayKeyOf } from "@/lib/time/slots";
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

/** Cuántos días se nombran en la frase de un cruce. */
const DIAS_NOMBRADOS = 5;

/**
 * 078 (Y6) — Un horario semanal nuevo no puede pisar las fechas sueltas del
 * profesional: la frase con los días que se cruzan, o null. Cuenta aunque sean
 * de sedes distintas: no puede estar en las dos.
 */
export function cruceConFechas(franjas: FranjaDto[], fechas: FranjaFechaDto[], timezone: string): string | null {
  const cruzadas = fechas.filter((f) => {
    const dia = weekdayKeyOf(f.fecha, timezone);
    return franjas.some((franja) => franja.dia === dia && seCruzan(franja, f));
  });
  const dias = [...new Set(cruzadas.map((f) => f.fecha))].sort();
  if (dias.length === 0) return null;
  const nombrados = dias.slice(0, DIAS_NOMBRADOS).map(diaCorto);
  const resto = dias.length - nombrados.length;
  return `Se cruza con fechas sueltas: ${resto > 0 ? enumerar([nombrados.join(", "), `${resto} más`]) : nombrados.join(", ")}`;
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

/** Las franjas de un profesional, por día de la semana y hora de inicio. */
export async function leerFranjas(organizationId: string, profesionalId: string): Promise<FranjaDto[]> {
  const { franjaProfesional } = schema;
  const filas = await getDb()
    .select({
      dia: franjaProfesional.dia,
      inicio: franjaProfesional.inicio,
      fin: franjaProfesional.fin,
      sedeId: franjaProfesional.sedeId,
      servicioIds: franjaProfesional.servicioIds,
    })
    .from(franjaProfesional)
    .where(scoped(franjaProfesional.organizationId, organizationId, eq(franjaProfesional.profesionalId, profesionalId)))
    .orderBy(asc(franjaProfesional.inicio), asc(franjaProfesional.id));
  return filas
    .map((f): FranjaDto => ({ dia: f.dia, inicio: f.inicio, fin: f.fin, sedeId: f.sedeId, servicioIds: f.servicioIds }))
    .sort((a, b) => DIAS.indexOf(a.dia) - DIAS.indexOf(b.dia) || a.inicio.localeCompare(b.inicio));
}

/**
 * Reemplaza el horario entero: borra las franjas del profesional e inserta las
 * nuevas. Va dentro de la transacción de quien llama (`tx`), que valida antes.
 */
export async function reemplazarFranjas(
  tx: Pick<ReturnType<typeof getDb>, "delete" | "insert">,
  organizationId: string,
  profesionalId: string,
  franjas: FranjaDto[]
): Promise<void> {
  const { franjaProfesional } = schema;
  await tx.delete(franjaProfesional).where(
    scoped(franjaProfesional.organizationId, organizationId, eq(franjaProfesional.profesionalId, profesionalId)));
  if (franjas.length === 0) return;
  await tx.insert(franjaProfesional).values(franjas.map((f) => ({
    id: newId("franjaProfesional"),
    organizationId,
    profesionalId,
    sedeId: f.sedeId,
    dia: f.dia,
    inicio: f.inicio,
    fin: f.fin,
    servicioIds: f.servicioIds,
  })));
}
