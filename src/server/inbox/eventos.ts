import { and, asc, eq, exists, gt, isNull, lte, or } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { textoEventoEtapa, textoTraspaso, type EventoHiloDto } from "@/lib/eventos-hilo";
import { ambitoVisible, conversacionVisible } from "@/server/inbox/acceso-tramos";

/**
 * 054 — Los eventos del hilo de una conversación, por hora: los cambios de
 * etapa de su lead (de `lead_stage_event`) y el traspaso vigente a una
 * persona. `null` si la conversación no es de la organización.
 */
export async function eventosDeConversacion(
  actor: SessionContext,
  conversationId: string
): Promise<EventoHiloDto[] | null> {
  const { organizationId } = actor;
  const db = getDb();
  const { tramoConversacion, leadStageEvent } = schema;
  const tramoDeEtapa = db.select({ id: tramoConversacion.id }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, organizationId,
      eq(tramoConversacion.conversationId, conversationId),
      lte(tramoConversacion.abiertoAt, leadStageEvent.occurredAt),
      or(isNull(tramoConversacion.cerradoAt), gt(tramoConversacion.cerradoAt, leadStageEvent.occurredAt)),
      ambitoVisible(actor)));
  const todoElHistorial = actor.politica["tramo.leer"] === "organizacion";
  const convRows = await db
    .select({
      contactId: schema.conversation.contactId,
      isTest: schema.conversation.isTest,
      handoffAt: schema.conversation.handoffAt,
      handoffReason: schema.conversation.handoffReason,
    })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId),
        conversacionVisible(actor, conversationId)
      )
    )
    .limit(1);
  const conv = convRows[0];
  if (!conv) return null;

  const eventos: EventoHiloDto[] = [];

  // El Laboratorio no tiene lead en el embudo (D5).
  if (!conv.isTest) {
    const filas = await db
      .select({
        id: schema.leadStageEvent.id,
        fromStageName: schema.leadStageEvent.fromStageName,
        toStageName: schema.leadStageEvent.toStageName,
        lossReason: schema.leadStageEvent.lossReason,
        source: schema.leadStageEvent.source,
        occurredAt: schema.leadStageEvent.occurredAt,
        // Solo el nombre: ni el correo ni el id de quien lo movió (D5).
        actorNombre: schema.user.name,
      })
      .from(schema.leadStageEvent)
      .leftJoin(schema.user, eq(schema.leadStageEvent.actorUserId, schema.user.id))
      .where(
        scoped(
          schema.leadStageEvent.organizationId,
          organizationId,
          and(
            eq(schema.leadStageEvent.contactId, conv.contactId),
            // Una fecha sembrada en una migración no se observó (D1).
            eq(schema.leadStageEvent.approximate, false),
            todoElHistorial ? undefined : exists(tramoDeEtapa)
          )
        )
      )
      .orderBy(asc(schema.leadStageEvent.occurredAt));
    for (const f of filas) {
      eventos.push({
        id: f.id,
        tipo: "etapa",
        texto: textoEventoEtapa(f),
        createdAt: f.occurredAt.toISOString(),
      });
    }
  }

  const tramos = await db.select().from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, organizationId,
      eq(tramoConversacion.conversationId, conversationId), ambitoVisible(actor)));
  if (conv.handoffAt && (todoElHistorial || tramos.some((tramo) =>
    conv.handoffAt && conv.handoffAt >= tramo.abiertoAt &&
    (!tramo.cerradoAt || conv.handoffAt < tramo.cerradoAt)))) {
    eventos.push({
      id: `traspaso-${conversationId}`,
      tipo: "traspaso",
      texto: textoTraspaso(conv.handoffReason),
      createdAt: conv.handoffAt.toISOString(),
    });
  }

  return eventos.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
