import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";

export type Trabajo = typeof schema.trabajoConversacion.$inferSelect;
type Cambio = {
  estado: Trabajo["estado"];
  memberId: string | null;
  tipo: string;
  actorUserId?: string | null;
  motivo?: string | null;
  enColaAt?: Date;
  esperaHumanaAt?: Date | null;
};

export async function leerTrabajo(
  organizationId: string,
  conversationId: string,
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()
) {
  const { trabajoConversacion } = schema;
  const [trabajo] = await db.select().from(trabajoConversacion)
    .where(scoped(trabajoConversacion.organizationId, organizationId,
      eq(trabajoConversacion.conversationId, conversationId)));
  return trabajo ?? null;
}

/** Solo dentro del bloqueo de la conversación. Cada transición deja historial. */
export async function registrarCambioTrabajo(
  tx: TransaccionEquipo,
  clave: { organizationId: string; conversationId: string },
  cambio: Cambio
) {
  const { organizationId, conversationId } = clave;
  const { estado, memberId, tipo, actorUserId, motivo, enColaAt, esperaHumanaAt } = cambio;
  const { trabajoConversacion, eventoTrabajo } = schema;
  const [trabajo] = await tx.insert(trabajoConversacion).values({
    organizationId, conversationId, estado, memberId, enColaAt, esperaHumanaAt,
  }).onConflictDoUpdate({
    target: [trabajoConversacion.organizationId, trabajoConversacion.conversationId],
    set: { estado, memberId, enColaAt, esperaHumanaAt, version: sql`${trabajoConversacion.version} + 1` },
  }).returning();
  if (!trabajo) throw new Error("No se registró el cambio de atención");
  await tx.insert(eventoTrabajo).values({
    organizationId, conversationId, version: trabajo.version, tipo, responsableId: memberId,
    actorUserId, motivo,
  });
  return trabajo;
}

export async function ponerEnCola(
  tx: TransaccionEquipo,
  clave: { organizationId: string; conversationId: string },
  instante: Date
) {
  const actual = await leerTrabajo(clave.organizationId, clave.conversationId, tx);
  if (actual && actual.estado !== "finalizado") return actual;
  return registrarCambioTrabajo(tx, clave, {
    estado: "cola", tipo: "entrada", memberId: null, enColaAt: instante, esperaHumanaAt: instante,
  });
}

export async function saldarEsperaHumana(
  tx: TransaccionEquipo,
  organizationId: string,
  conversationId: string
) {
  const { trabajoConversacion } = schema;
  await tx.update(trabajoConversacion).set({ esperaHumanaAt: null })
    .where(scoped(trabajoConversacion.organizationId, organizationId,
      eq(trabajoConversacion.conversationId, conversationId)));
}
