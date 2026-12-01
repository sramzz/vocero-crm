import { and, eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { publish } from "@/server/events/bus";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { conConversacionBloqueada, tramoVigente } from "@/server/inbox/tramos";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { creditoAnterior, episodioAbierto } from "@/server/trabajo/episodios";
import { leerTrabajo, registrarCambioTrabajo } from "@/server/trabajo/estado";
import { barrerReparto } from "@/server/trabajo/worker";

export async function marcarCompraNueva(actor: SessionContext, conversationId: string, datos: {
  version: number; preferirAnterior: boolean;
}) {
  const { organizationId } = actor;
  const resultado = await conConversacionBloqueada(organizationId, conversationId, async (tx, conv) => {
    const { tramoConversacion, lead, pipelineStage, episodioComercial } = schema;
    const tramo = await tramoVigente(organizationId, conversationId, tx);
    if (!tramo?.sedeId || conv.isTest) return "inexistente";
    const [visible] = await tx.select({ id: tramoConversacion.id }).from(tramoConversacion)
      .where(scoped(tramoConversacion.organizationId, organizationId,
        eq(tramoConversacion.id, tramo.id), tramoVisible(actor, tramo.id, true)));
    if (!visible) return "inexistente";
    const trabajo = await leerTrabajo(organizationId, conversationId, tx);
    if (!trabajo || trabajo.memberId !== actor.memberId) return "prohibido";
    if (trabajo.version !== datos.version) return "conflicto";
    const [tarjeta] = await tx.select({ leadId: lead.id, kind: pipelineStage.kind }).from(lead)
      .innerJoin(pipelineStage, and(eq(pipelineStage.organizationId, lead.organizationId),
        eq(pipelineStage.id, lead.stageId)))
      .where(scoped(lead.organizationId, organizationId, eq(lead.contactId, conv.contactId)));
    if (!tarjeta || tarjeta.kind === "open") return "conflicto";
    const [inicio] = await tx.select({ id: pipelineStage.id }).from(pipelineStage)
      .where(scoped(pipelineStage.organizationId, organizationId, eq(pipelineStage.kind, "open")))
      .orderBy(pipelineStage.position).limit(1);
    if (!inicio) return "conflicto";
    const ahora = new Date();
    const abierto = await moveLeadToStage({
      organizationId, leadId: tarjeta.leadId, toStageId: inicio.id,
      actorUserId: actor.userId, source: "dueno", occurredAt: ahora,
    }, tx);
    if (!abierto.ok) return "conflicto";
    const episodio = await episodioAbierto(tx, { organizationId, contactId: conv.contactId, sedeId: tramo.sedeId, ahora });
    if (!episodio) throw new Error("No se abrió el episodio comercial");
    await tx.update(episodioComercial).set({
      abiertoPorUserId: actor.userId,
      preferidoMemberId: datos.preferirAnterior ? await creditoAnterior(tx, organizationId, tarjeta.leadId) : null,
    }).where(scoped(episodioComercial.organizationId, organizationId, eq(episodioComercial.id, episodio.id)));
    await registrarCambioTrabajo(tx, { organizationId, conversationId }, {
      estado: "cola", memberId: null, tipo: "compra_nueva", actorUserId: actor.userId,
      enColaAt: ahora, esperaHumanaAt: ahora,
    });
    return "ok";
  });
  if (resultado === "ok") {
    publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
    void barrerReparto();
  }
  return resultado ?? "inexistente";
}
