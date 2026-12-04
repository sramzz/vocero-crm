import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import { conConversacionBloqueada } from "@/server/inbox/tramos";
import { leerTrabajo, ponerEnCola } from "@/server/trabajo/estado";
import { publish, type SseEvent } from "@/server/events/bus";
import { avisarFueraDeHorario } from "@/server/bot/aviso-handoff";

/**
 * Motivos por los que un cerebro externo devuelve la conversación a un humano.
 *
 * El catálogo es cerrado, pero se aplica con FALLBACK, nunca rechazando: un
 * motivo fuera de lista no puede costar el handoff. Un 422 aquí dejaría al bot
 * hablándole a alguien que acaba de pedir una persona — el peor final posible
 * de esa ruta. Del otro lado hay un LLM: tarde o temprano manda "porque se
 * enojó" en vez de "hostilidad".
 */

export const HANDOFF_REASONS = [
  "cliente",
  "modelo",
  "error",
  "ventana",
  "hostilidad",
] as const;

export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export function toHandoffReason(raw: string | undefined | null): HandoffReason {
  const v = raw?.trim().toLowerCase() ?? "";
  return (HANDOFF_REASONS as readonly string[]).includes(v)
    ? (v as HandoffReason)
    : "modelo";
}


export async function registrarHandoff(
  tx: TransaccionEquipo,
  conversacion: typeof schema.conversation.$inferSelect,
  motivo: NonNullable<typeof schema.conversation.$inferSelect["handoffReason"]>,
  eventosAviso?: SseEvent[],
) {
  const { organizationId, id: conversationId, handoffAt, isTest } = conversacion;
  if (handoffAt) return { nuevo: false, trabajo: await leerTrabajo(organizationId, conversationId, tx) };
  const ahora = new Date();
  if (eventosAviso && !isTest && conversacion.aiEnabled) {
    eventosAviso.push(...await avisarFueraDeHorario(tx, organizationId, conversationId, ahora));
  }
  await tx.update(schema.conversation)
    .set({ aiEnabled: false, handoffAt: ahora, handoffReason: motivo, updatedAt: ahora })
    .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)));
  const trabajo = isTest ? null : await ponerEnCola(tx, { organizationId, conversationId }, ahora);
  return { nuevo: true, trabajo };
}

export async function dejarEnAtencionHumana(
  organizationId: string,
  conversationId: string,
  motivo: NonNullable<typeof schema.conversation.$inferSelect["handoffReason"]>,
  opciones: { avisarHorario?: boolean } = {},
) {
  const eventos: SseEvent[] = [];
  const resultado = await conConversacionBloqueada(organizationId, conversationId,
    (tx, conversacion) => registrarHandoff(tx, conversacion, motivo, opciones.avisarHorario ? eventos : undefined));
  for (const evento of eventos) publish(organizationId, evento);
  return resultado;
}
