/**
 * 075 — Si esta instancia agenda por profesional o no.
 *
 * Misma decisión que `AGENDA` (015) y los canales opcionales (ADR-001): el
 * código viaja siempre en main y lo que decide si EXISTE para el usuario es
 * una variable de despliegue, apagada por defecto. La migración se aplica
 * igual: unas tablas vacías son inertes.
 *
 * Exige también `AGENDA`: sin agenda no hay nada que agendar por profesional.
 * De `agenda/flag.ts` se importa solo `agendaEnabled`; `ON_VALUES` vive
 * duplicado aquí porque allí es privado, y varias pruebas simulan ese módulo
 * exportando solo `agendaEnabled` y `agendaDisabledResponse`.
 */
import { agendaEnabled } from "@/server/agenda/flag";

/** Valores que cuentan como "encendida". Cualquier otra cosa, apagada. */
const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parseProfesionalesFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}

/**
 * Se lee de `process.env` directo, como `agendaEnabled()`: preguntar si una
 * feature existe no puede depender de que todo el entorno valide.
 */
export function profesionalesEnabled(): boolean {
  return agendaEnabled() && parseProfesionalesFlag(process.env.PROFESIONALES);
}

/** 404 y no 403: apagada, esa superficie no existe en esta instancia. */
export function profesionalesDisabledResponse(): Response {
  return new Response(null, { status: 404 });
}
