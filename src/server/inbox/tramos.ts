import { eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";

export type Tramo = typeof schema.tramoConversacion.$inferSelect;
export type DestinoTramo =
  | { sedeId: string; phoneNumberId: null }
  | { sedeId: null; phoneNumberId: string };

type Conversacion = typeof schema.conversation.$inferSelect;

/** Ingesta, envíos y cambios de sede toman el mismo bloqueo antes de escribir. */
export function conConversacionBloqueada<T>(
  organizationId: string,
  conversationId: string,
  operar: (tx: TransaccionEquipo, conversacion: Conversacion) => Promise<T>
): Promise<T | null> {
  return getDb().transaction(async (tx) => {
    const [conversacion] = await tx.select().from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)))
      .for("update");
    return conversacion ? operar(tx, conversacion) : null;
  });
}

export async function tramoVigente(
  organizationId: string,
  conversationId: string,
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()
) {
  const { tramoConversacion } = schema;
  const [tramo] = await db.select().from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, organizationId,
      eq(tramoConversacion.conversationId, conversationId), isNull(tramoConversacion.cerradoAt)));
  return tramo ?? null;
}

export async function asegurarTramo(
  tx: TransaccionEquipo,
  conversacion: Conversacion,
  destino?: DestinoTramo
): Promise<Tramo | null> {
  if (conversacion.isTest) return null;
  const { organizationId, id: conversationId, contactId, createdAt } = conversacion;
  const existente = await tramoVigente(organizationId, conversationId, tx);
  if (existente) return existente;

  const { contact, sede, tramoConversacion } = schema;
  const filtroContacto = scoped(contact.organizationId, organizationId, eq(contact.id, contactId));
  const [cliente] = await tx.select({ sedeId: contact.sedeId, ficha: contact.ficha, notas: contact.notes })
    .from(contact).where(filtroContacto).for("update");
  if (!cliente) throw new Error("No se encontró el contacto del hilo");

  let ambito: DestinoTramo | undefined = cliente.sedeId
    ? { sedeId: cliente.sedeId, phoneNumberId: null }
    : destino;
  if (!ambito) {
    const [predeterminada] = await tx.select({ id: sede.id }).from(sede)
      .where(scoped(sede.organizationId, organizationId, eq(sede.predeterminada, true)));
    if (!predeterminada) throw new Error("La organización no tiene sede predeterminada");
    ambito = { sedeId: predeterminada.id, phoneNumberId: null };
  }
  if (ambito.sedeId && !cliente.sedeId) {
    await tx.update(contact).set({ sedeId: ambito.sedeId }).where(filtroContacto);
  }

  const [tramo] = await tx.insert(tramoConversacion).values({
    id: newId("tramo"), organizationId, conversationId, ...ambito,
    abiertoAt: createdAt, ficha: cliente.ficha, notasContacto: cliente.notas,
  }).returning();
  if (!tramo) throw new Error("No se creó el tramo del hilo");
  return tramo;
}
