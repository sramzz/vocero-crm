import { and, eq, exists, not, or, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { contactoVisible, conversacionVisible } from "@/server/inbox/acceso-tramos";

export function trabajoPropio(actor: SessionContext, conversationId: PgColumn | string) {
  const { trabajoConversacion } = schema;
  return exists(getDb().select({ id: trabajoConversacion.conversationId }).from(trabajoConversacion)
    .where(scoped(trabajoConversacion.organizationId, actor.organizationId,
      eq(trabajoConversacion.conversationId, conversationId), eq(trabajoConversacion.memberId, actor.memberId))));
}

export function contactoOperable(actor: SessionContext, contactId: PgColumn | string) {
  const { conversation } = schema;
  const db = getDb();
  const hilo = db.select({ id: conversation.id }).from(conversation)
    .where(scoped(conversation.organizationId, actor.organizationId,
      eq(conversation.contactId, contactId), eq(conversation.isTest, false)));
  const propio = exists(db.select({ id: conversation.id }).from(conversation)
    .where(scoped(conversation.organizationId, actor.organizationId,
      eq(conversation.contactId, contactId), eq(conversation.isTest, false),
      trabajoPropio(actor, conversation.id), conversacionVisible(actor, conversation.id, true))));
  const sinHilo = actor.politica["tramo.leer"] === "organizacion" ? not(exists(hilo)) : undefined;
  return and(contactoVisible(actor, contactId), or(propio, sinHilo)) ?? sql`false`;
}
