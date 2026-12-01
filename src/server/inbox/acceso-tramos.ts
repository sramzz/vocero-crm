import { and, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { alias } from "drizzle-orm/pg-core";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

type Actor = Pick<SessionContext, "organizationId" | "memberId" | "politica">;

export function ambitoVisible(actor: Actor): SQL {
  if (actor.politica["tramo.leer"] === "organizacion") return sql`true`;
  const { miembroSede, miembroRecepcion, tramoConversacion } = schema;
  const db = getDb();
  const sede = actor.politica["tramo.leer"] === "sedes"
    ? exists(db.select({ id: miembroSede.sedeId }).from(miembroSede)
      .where(scoped(miembroSede.organizationId, actor.organizationId,
        eq(miembroSede.memberId, actor.memberId), eq(miembroSede.sedeId, tramoConversacion.sedeId))))
    : undefined;
  const recepcion = actor.politica["recepcion.leer"] === "numeros"
    ? exists(db.select({ id: miembroRecepcion.phoneNumberId }).from(miembroRecepcion)
      .where(scoped(miembroRecepcion.organizationId, actor.organizationId,
        eq(miembroRecepcion.memberId, actor.memberId),
        eq(miembroRecepcion.phoneNumberId, tramoConversacion.phoneNumberId))))
    : undefined;
  return or(sede, recepcion) ?? sql`false`;
}

export function tramoVisible(actor: Actor, tramoId: PgColumn | string, vigente = false) {
  const { tramoConversacion } = schema;
  return exists(getDb().select({ id: tramoConversacion.id }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, actor.organizationId,
      eq(tramoConversacion.id, tramoId), vigente ? isNull(tramoConversacion.cerradoAt) : undefined,
      ambitoVisible(actor))));
}

export function conversacionVisible(actor: Actor, conversationId: PgColumn | string, vigente = false) {
  if (actor.politica["tramo.leer"] === "organizacion") return sql`true`;
  const { tramoConversacion } = schema;
  return exists(getDb().select({ id: tramoConversacion.id }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, actor.organizationId,
      eq(tramoConversacion.conversationId, conversationId),
      vigente ? isNull(tramoConversacion.cerradoAt) : undefined, ambitoVisible(actor))));
}

export function contactoVisible(actor: Actor, contactId: PgColumn | string) {
  if (actor.politica["tramo.leer"] === "organizacion") return sql`true`;
  const { contact, conversation, miembroSede } = schema;
  const cliente = alias(contact, "contacto_del_ambito");
  const db = getDb();
  const conConversacion = exists(db.select({ id: conversation.id }).from(conversation)
    .where(scoped(conversation.organizationId, actor.organizationId,
      eq(conversation.contactId, contactId), eq(conversation.isTest, false),
      conversacionVisible(actor, conversation.id, true))));
  const vinculado = actor.politica["tramo.leer"] === "sedes"
    ? exists(db.select({ id: miembroSede.sedeId }).from(miembroSede)
      .innerJoin(cliente, and(eq(cliente.sedeId, miembroSede.sedeId),
        eq(cliente.organizationId, miembroSede.organizationId)))
      .where(scoped(miembroSede.organizationId, actor.organizationId,
        eq(miembroSede.memberId, actor.memberId), eq(cliente.id, contactId))))
    : undefined;
  return or(conConversacion, vinculado) ?? sql`false`;
}
