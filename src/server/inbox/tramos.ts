import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { exigirSedesActivas, type TransaccionEquipo } from "@/server/equipo/bloqueo";

export type Tramo = typeof schema.tramoConversacion.$inferSelect;
export type DestinoTramo =
  /**
   * `recepcion` (069 S05b): el número por el que llegó el contacto. Si la sede
   * de destino ya no está activa, el tramo nace en la recepción de ese número
   * en lugar de adscribir el contacto a una sede retirada.
   */
  | { sedeId: string; phoneNumberId: null; recepcion?: string }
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
  // 069 S05b: ningún contacto ni tramo nuevo queda en una sede retirada. El candado
  // compartido de la fila de la sede se mantiene hasta el commit (ver `exigirSedesActivas`).
  if (ambito?.sedeId && !(await exigirSedesActivas(tx, organizationId, [ambito.sedeId]))) {
    ambito = destino?.sedeId && destino.recepcion
      ? { sedeId: null, phoneNumberId: destino.recepcion }
      : undefined;
  }
  if (!ambito) {
    const [predeterminada] = await tx.select({ id: sede.id }).from(sede)
      .where(and(scoped(sede.organizationId, organizationId, eq(sede.predeterminada, true)), isNull(sede.retiradaAt)));
    if (!predeterminada) throw new Error("La organización no tiene sede predeterminada");
    if (!(await exigirSedesActivas(tx, organizationId, [predeterminada.id]))) {
      throw new Error("La sede predeterminada cambió; reintenta");
    }
    ambito = { sedeId: predeterminada.id, phoneNumberId: null };
  }
  if (ambito.sedeId && ambito.sedeId !== cliente.sedeId) {
    await tx.update(contact).set({ sedeId: ambito.sedeId }).where(filtroContacto);
  }

  const [tramo] = await tx.insert(tramoConversacion).values({
    id: newId("tramo"), organizationId, conversationId, sedeId: ambito.sedeId, phoneNumberId: ambito.phoneNumberId,
    abiertoAt: createdAt, ficha: cliente.ficha, notasContacto: cliente.notas,
  }).returning();
  if (!tramo) throw new Error("No se creó el tramo del hilo");
  return tramo;
}
