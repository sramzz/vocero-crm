import { bookingSegments, hhmm, longDayLabel } from "@/lib/time/calendar";
import type { CitaRejilla } from "@/lib/time/rejilla-recursos";

/**
 * 080 — La parte pura de la vista Semana con el modo por profesional (plan
 * § 8.1): qué cabe en cada bloque, qué queda en primer plano con el foco
 * puesto, qué dice el riel y qué horas están libres. `semana-recursos.tsx` y
 * `riel-recursos.tsx` solo pintan lo que esto devuelve.
 *
 * Todo en la zona del negocio: el día y el minuto de cada cita los decide
 * `bookingSegments`, no el reloj del navegador.
 */

/** Lo que la semana necesita de una cita (el `BookingListItem` lo cumple). */
export type CitaSemana = CitaRejilla & {
  contact: { name: string } | null;
  servicio: { nombre: string } | null;
  titulo?: string | null;
  notes?: string | null;
};

/** «Consultorio 2» → «C2»; «Sala azul» → «SA»; «Rayos» → «Ray»; vacío → «—». */
export function abreviarSala(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  const [primera, segunda] = palabras;
  if (!primera) return "—";
  const inicial = primera.charAt(0).toLocaleUpperCase("es");
  const numero = nombre.match(/\d+/g)?.at(-1);
  if (numero) return `${inicial}${numero}`;
  if (segunda) return `${inicial}${segunda.charAt(0).toLocaleUpperCase("es")}`;
  return primera.slice(0, 3);
}

const TRATAMIENTO = /^(?:dra?|lic)\.?\s+(?=\S)/i;

/** «Dra. Ruiz» → «RU» (sin el tratamiento); «Ana María Pérez» → «AP». */
export function inicialesDe(nombre: string): string {
  const palabras = nombre.trim().replace(TRATAMIENTO, "").split(/\s+/).filter(Boolean);
  const primera = palabras[0] ?? "";
  const ultima = palabras.at(-1) ?? "";
  const letras = palabras.length > 1 ? primera.charAt(0) + ultima.charAt(0) : primera.slice(0, 2);
  return letras.toLocaleUpperCase("es");
}

/**
 * Qué cabe en un bloque de `minutos` de alto (48 px por hora) repartido en
 * `columnas`. Lo primero que se recorta es el tipo y después el profesional; la
 * sala solo se abrevia: el tipo de retorno no deja ocultarla (V1).
 */
export function contenidoDeCita(input: { minutos: number; columnas: number }): {
  lineas: 1 | 2 | 3;
  servicio: boolean;
  profesional: "completo" | "iniciales" | "oculto";
  sala: "completa" | "corta";
} {
  const { minutos, columnas } = input;
  if (minutos >= 50 && columnas <= 2) {
    return { lineas: 3, servicio: true, profesional: "completo", sala: "completa" };
  }
  if (minutos >= 30) {
    return { lineas: 2, servicio: columnas === 1, profesional: "iniciales", sala: columnas >= 2 ? "corta" : "completa" };
  }
  return { lineas: 1, servicio: false, profesional: "oculto", sala: "corta" };
}

/** El nombre corto de una cita o de un bloqueo, para la primera línea de su bloque. */
export function personaDeCita(cita: Pick<CitaSemana, "kind" | "contact" | "profesional" | "titulo" | "notes" | "isTest">): string {
  if (cita.kind === "block") return cita.profesional ? "No atiende" : cita.notes?.trim() || "Bloqueo";
  const persona = cita.contact?.name || cita.titulo?.trim() || "Cita";
  return cita.isTest ? `Prueba · ${persona}` : persona;
}

/**
 * El nombre accesible de un bloque, siempre completo: «Ana, Valoración, con
 * Dra. Ruiz, Consultorio 1, lunes, 4 de enero de 10:00 a 10:30». Las partes que
 * falten no se nombran.
 */
export function nombreAccesibleDeCita(cita: CitaSemana, dia: string, timezone: string): string {
  const tramo = bookingSegments(cita.scheduledAtUtc, cita.durationMinutes, timezone).find((s) => s.day === dia);
  const horas = tramo ? ` de ${hhmm(tramo.startMin)} a ${hhmm(tramo.endMin)}` : "";
  return [
    personaDeCita(cita),
    cita.servicio?.nombre,
    cita.profesional && (cita.kind === "block" ? cita.profesional.nombre : `con ${cita.profesional.nombre}`),
    cita.sala?.nombre,
    `${longDayLabel(dia)}${horas}`,
  ].filter(Boolean).join(", ");
}
