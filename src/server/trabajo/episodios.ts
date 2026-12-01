import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";

type Episodio = typeof schema.episodioComercial.$inferSelect;

export async function episodioAbierto(tx: TransaccionEquipo, datos: {
  organizationId: string; contactId: string; sedeId: string; ahora: Date;
}) {
  const { organizationId, contactId, sedeId, ahora } = datos;
  const { episodioComercial, lead, pipelineStage } = schema;
  const [actual] = await tx.select({ id: lead.id }).from(lead)
    .innerJoin(pipelineStage, and(eq(pipelineStage.organizationId, lead.organizationId),
      eq(pipelineStage.id, lead.stageId)))
    .where(scoped(lead.organizationId, organizationId, eq(lead.contactId, contactId),
      eq(pipelineStage.kind, "open")));
  if (!actual) return null;
  const filtro = scoped(episodioComercial.organizationId, organizationId, eq(episodioComercial.leadId, actual.id),
    isNull(episodioComercial.cerradoAt));
  const [existente] = await tx.select().from(episodioComercial).where(filtro);
  if (existente) return existente;
  const [nuevo] = await tx.insert(episodioComercial).values({
    id: newId("episodio"), organizationId, leadId: actual.id, sedeOrigenId: sedeId, abiertoAt: ahora,
  }).onConflictDoNothing().returning();
  if (nuevo) return nuevo;
  const [concurrente] = await tx.select().from(episodioComercial).where(filtro);
  return concurrente ?? null;
}

export async function creditoAnterior(tx: TransaccionEquipo, organizationId: string, leadId: string) {
  const { episodioComercial } = schema;
  const [episodio] = await tx.select({ memberId: episodioComercial.creditoMemberId }).from(episodioComercial)
    .where(scoped(episodioComercial.organizationId, organizationId, eq(episodioComercial.leadId, leadId),
      isNotNull(episodioComercial.cerradoAt), isNotNull(episodioComercial.creditoMemberId)))
    .orderBy(desc(episodioComercial.cerradoAt), asc(episodioComercial.id)).limit(1);
  return episodio?.memberId ?? null;
}

export async function acreditarPrimeraAsignacion(tx: TransaccionEquipo, episodio: Episodio, memberId: string, ahora: Date) {
  const { episodioComercial } = schema;
  const [credito] = await tx.update(episodioComercial)
    .set({ creditoMemberId: memberId, creditoAsignadoAt: ahora })
    .where(scoped(episodioComercial.organizationId, episodio.organizationId,
      eq(episodioComercial.id, episodio.id), isNull(episodioComercial.creditoMemberId)))
    .returning({ id: episodioComercial.id });
  return Boolean(credito);
}

export async function cerrarEpisodio(tx: TransaccionEquipo, datos: {
  organizationId: string; leadId: string; tipo: "won" | "lost"; actorUserId: string | null; ahora: Date;
}) {
  const { episodioComercial } = schema;
  await tx.update(episodioComercial).set({
    cerradoAt: datos.ahora, cierreTipo: datos.tipo, cerradoPorUserId: datos.actorUserId,
  }).where(scoped(episodioComercial.organizationId, datos.organizationId,
    eq(episodioComercial.leadId, datos.leadId), isNull(episodioComercial.cerradoAt)));
}
