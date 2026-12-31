/**
 * 081 — Qué plantillas enviadas ve el cerebro en `GET /api/bot/context`
 * (contrato § 3): como mucho 3; nunca de hace más de 30 días; solo las
 * posteriores al último mensaje del agente; la más vieja primero. Puro.
 */

export type MensajeSaliente = {
  createdAt: Date;
  text: string | null;
  origin: string;
  status: string;
};

export type PlantillaEnviada = { at: string; texto: string };

export const MAX_PLANTILLAS_EN_CONTEXTO = 3;
export const DIAS_DE_PLANTILLAS = 30;
export const MAX_TEXTO_DE_PLANTILLA = 1024;

/** Desde cuándo cuenta una plantilla. */
export const inicioDePlantillas = (ahora: Date) =>
  new Date(ahora.getTime() - DIAS_DE_PLANTILLAS * 24 * 60 * 60 * 1000);

export function resumirPlantillas(
  mensajes: MensajeSaliente[],
  ultimoDelAgente: Date | null,
  ahora: Date
): PlantillaEnviada[] {
  const desde = Math.max(inicioDePlantillas(ahora).getTime(), ultimoDelAgente?.getTime() ?? 0);
  return mensajes
    .filter(
      (m) =>
        m.origin === "template" &&
        m.status !== "failed" &&
        Boolean(m.text?.trim()) &&
        m.createdAt.getTime() > desde
    )
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(-MAX_PLANTILLAS_EN_CONTEXTO)
    .map((m) => ({
      at: m.createdAt.toISOString(),
      // Un emoji partido por el corte dejaría medio carácter, que un cerebro
      // en Python no puede volver a codificar: se quita.
      texto: m.text!.slice(0, MAX_TEXTO_DE_PLANTILLA).replace(/[\uD800-\uDBFF]$/, ""),
    }));
}
