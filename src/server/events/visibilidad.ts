import { and, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { filtroCitasDelActor } from "@/server/agenda/acceso";
import type { SseEvent } from "@/server/events/bus";
import { conversacionVisible, tramoVisible } from "@/server/inbox/acceso-tramos";

const conId = z.object({ id: z.string() });
type Visible = { type: SseEvent["type"]; data: unknown };

export async function actorActual(actor: SessionContext): Promise<SessionContext | null> {
  const { member, session } = schema;
  const [fila] = await getDb().select({ role: member.role }).from(member)
    .leftJoin(session, actor.sesionId ? and(eq(session.id, actor.sesionId), eq(session.userId, member.userId))
      : eq(session.id, ""))
    .where(scoped(member.organizationId, actor.organizationId,
      eq(member.id, actor.memberId), eq(member.userId, actor.userId), eq(member.activo, true), isNull(member.retiradoAt),
      actor.sesionId ? and(gt(session.expiresAt, new Date()),
        or(isNull(member.accesoRevocadoAt), gt(session.createdAt, member.accesoRevocadoAt))) : undefined));
  const politica = politicaDelRol(fila?.role);
  return fila && politica ? { ...actor, role: fila.role, politica } : null;
}

export async function eventoVisible(actor: SessionContext, evento: SseEvent): Promise<Visible | null> {
  const { organizationId } = actor;
  if (evento.type === "access.changed") {
    return evento.memberId === actor.memberId ? evento : null;
  }
  // 075 — los pendientes de la agenda los ve quien lee sedes o puede operar la
  // agenda (cualquier alcance). Va antes del atajo de abajo: leer todos los
  // tramos no es motivo para enterarse de ellos.
  if (evento.type === "agenda.pendientes") {
    return actor.politica["sedes.leer"] || actor.politica["agenda.operar"] ? evento : null;
  }
  if (actor.politica["tramo.leer"] === "organizacion") return evento;
  const db = getDb();
  const { message, conversationNote, conversation, booking } = schema;

  switch (evento.type) {
    case "lab.run":
      return null;
    case "conversation.deleted":
      return { type: "access.changed", data: {} };
    case "conversation.scope":
    case "conversation.updated": {
      const datos = evento.type === "conversation.scope"
        ? { success: true as const, data: { id: evento.data.conversationId } }
        : conId.safeParse(evento.data.conversation);
      if (!datos.success) return null;
      const { id } = datos.data;
      const [visible] = await db.select({ id: conversation.id }).from(conversation)
        .where(scoped(conversation.organizationId, organizationId, eq(conversation.id, id),
          conversacionVisible(actor, id, evento.type === "conversation.updated")));
      if (!visible) return null;
      return evento.type === "conversation.scope" ? evento
        : { type: "conversation.updated", data: { conversation: { id } } };
    }
    case "booking.updated": {
      // 075 — «lo ve si lo puede leer»: lo de hoy (contacto visible), más las
      // citas de las sedes que opera el actor y las de su propio perfil.
      const [visible] = await db.select({ id: booking.id }).from(booking)
        .where(scoped(booking.organizationId, organizationId, eq(booking.id, evento.data.bookingId),
          await filtroCitasDelActor(actor)));
      return visible ? evento : null;
    }
    case "note.deleted": {
      if (!evento.tramoId) return null;
      const { tramoConversacion } = schema;
      const [visible] = await db.select({ id: tramoConversacion.id }).from(tramoConversacion)
        .where(scoped(tramoConversacion.organizationId, organizationId,
          eq(tramoConversacion.id, evento.tramoId), tramoVisible(actor, evento.tramoId)));
      return visible ? evento : null;
    }
    case "note.new": {
      const nota = conId.safeParse(evento.data.note);
      if (!nota.success) return null;
      const [visible] = await db.select({ id: conversationNote.id }).from(conversationNote)
        .where(scoped(conversationNote.organizationId, organizationId,
          eq(conversationNote.id, nota.data.id), tramoVisible(actor, conversationNote.tramoId)));
      return visible ? evento : null;
    }
    case "message.new":
    case "message.status":
    case "message.media": {
      const datos = evento.type === "message.new" ? conId.safeParse(evento.data.message)
        : { success: true as const, data: { id: evento.data.messageId } };
      if (!datos.success) return null;
      const { tramoConversacion } = schema;
      const [visible] = await db.select({ cerrado: tramoConversacion.cerradoAt }).from(message)
        .innerJoin(tramoConversacion, eq(tramoConversacion.id, message.tramoId))
        .where(scoped(message.organizationId, organizationId,
          eq(message.id, datos.data.id), tramoVisible(actor, message.tramoId),
          evento.type === "message.new" ? isNull(tramoConversacion.cerradoAt) : undefined));
      return visible ? evento : null;
    }
  }
}
