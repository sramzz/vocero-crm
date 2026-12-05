import { and, count, countDistinct, eq, gte, inArray, isNotNull, isNull, lt, ne } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { listarSedes } from "@/server/equipo/acceso";
import { contactoVisible, tramoVisible } from "@/server/inbox/acceso-tramos";
import { contactoOperable } from "@/server/trabajo/acceso";
import type { ResolvedPeriod } from "@/server/analytics/period";

export async function resultadosDeEquipo(actor: SessionContext, periodo: ResolvedPeriod, sedeId?: string) {
  const sedes = (await listarSedes(actor, { incluirRetiradas: true })).filter((sede) => !sedeId || sede.id === sedeId);
  if (sedeId && !sedes.length) return null;
  const ids = sedes.map((sede) => sede.id);
  const db = getDb();
  const { message, conversation, tramoConversacion, trabajoConversacion, lead, pipelineStage, episodioComercial } = schema;
  const { organizationId } = actor;
  const personal = actor.role === "member";
  const periodoMensaje = scoped(message.organizationId, organizationId,
    eq(conversation.isTest, false), eq(message.direction, "out"), eq(message.aiGenerated, false),
    // 070: un recordatorio o aviso lo manda el sistema; nadie atendió con él.
    ne(message.origin, "automatico"),
    ne(message.status, "failed"), gte(message.createdAt, periodo.start), lt(message.createdAt, periodo.end),
    personal ? undefined : tramoVisible(actor, message.tramoId), sedeId ? eq(tramoConversacion.sedeId, sedeId) : undefined);
  const atendidos = db.select({ cantidad: countDistinct(conversation.contactId) }).from(message)
    .innerJoin(conversation, and(eq(conversation.organizationId, message.organizationId),
      eq(conversation.id, message.conversationId)))
    .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, message.organizationId),
      eq(tramoConversacion.id, message.tramoId)))
    .where(scoped(message.organizationId, organizationId, periodoMensaje,
      personal ? eq(message.authorUserId, actor.userId) : undefined));
  const porSede = db.select({ sedeId: tramoConversacion.sedeId, cantidad: countDistinct(conversation.contactId) })
    .from(message)
    .innerJoin(conversation, and(eq(conversation.organizationId, message.organizationId),
      eq(conversation.id, message.conversationId)))
    .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, message.organizationId),
      eq(tramoConversacion.id, message.tramoId)))
    .where(scoped(message.organizationId, organizationId, periodoMensaje, inArray(tramoConversacion.sedeId, ids)))
    .groupBy(tramoConversacion.sedeId);
  const cola = db.select({ sedeId: tramoConversacion.sedeId, cantidad: count() }).from(trabajoConversacion)
    .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
      eq(tramoConversacion.conversationId, trabajoConversacion.conversationId), isNull(tramoConversacion.cerradoAt)))
    .where(scoped(trabajoConversacion.organizationId, organizationId,
      eq(trabajoConversacion.estado, "cola"), inArray(tramoConversacion.sedeId, ids)))
    .groupBy(tramoConversacion.sedeId);
  const embudo = db.select({ etapa: pipelineStage.name, cantidad: count(lead.id), posicion: pipelineStage.position })
    .from(pipelineStage).leftJoin(lead, and(eq(lead.organizationId, pipelineStage.organizationId),
      eq(lead.stageId, pipelineStage.id),
      personal ? contactoOperable(actor, lead.contactId) : contactoVisible(actor, lead.contactId),
      sedeId ? inArray(lead.contactId, db.select({ id: schema.contact.id }).from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.sedeId, sedeId)))) : undefined))
    .where(scoped(pipelineStage.organizationId, organizationId)).groupBy(pipelineStage.id)
    .orderBy(pipelineStage.position);
  const oportunidades = db.select({ cantidad: count() }).from(episodioComercial)
    .where(scoped(episodioComercial.organizationId, organizationId,
      isNotNull(episodioComercial.creditoMemberId), gte(episodioComercial.creditoAsignadoAt, periodo.start),
      lt(episodioComercial.creditoAsignadoAt, periodo.end),
      !personal || sedeId ? inArray(episodioComercial.sedeOrigenId, ids) : undefined,
      personal ? eq(episodioComercial.creditoMemberId, actor.memberId) : undefined));

  const [[personas], sedesAtendidas, enCola, etapas, [recibidas]] =
    await Promise.all([atendidos, personal ? [] : porSede, cola, embudo, oportunidades]);
  return {
    alcance: personal ? "personal" : actor.role === "supervisor" ? "sedes" : "organizacion",
    atendidos: personas?.cantidad ?? 0,
    oportunidadesRecibidas: recibidas?.cantidad ?? 0,
    embudo: etapas.map(({ etapa, cantidad }) => ({ etapa, cantidad })),
    sedes: sedes.map(({ id, nombre }) => ({
      id, nombre,
      enCola: enCola.find((fila) => fila.sedeId === id)?.cantidad ?? 0,
      atendidos: personal ? null : sedesAtendidas.find((fila) => fila.sedeId === id)?.cantidad ?? 0,
    })),
  };
}
