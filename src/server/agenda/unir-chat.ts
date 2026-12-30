/**
 * 080 — Las citas agendadas desde Citas y el chat de la persona (plan § 6.5): la
 * cita se une a la conversación que ya existe y, si no hay, a la que se cree
 * después.
 */
import { eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * La conversación REAL (no de prueba) del contacto, o `null`. Hay como mucho una
 * (`conversation_org_contact_real_uq`).
 */
export async function conversacionRealDe(organizationId: string, contactId: string): Promise<string | null> {
  const { conversation } = schema;
  const [fila] = await getDb()
    .select({ id: conversation.id })
    .from(conversation)
    .where(scoped(conversation.organizationId, organizationId,
      eq(conversation.contactId, contactId), eq(conversation.isTest, false)))
    .limit(1);
  return fila?.id ?? null;
}

/**
 * Une a `conversationId` las citas reales, agendadas y por venir del contacto que
 * no tienen conversación. Devuelve cuántas. No envía nada: los recordatorios que
 * aún no han llegado a su hora salen solos por el chat (070). No lanza: si falla,
 * lo registra y devuelve 0 — un fallo aquí no puede costar el mensaje que creó la
 * conversación (R8).
 */
export async function unirCitasSinChat(
  organizationId: string,
  contactId: string,
  conversationId: string
): Promise<number> {
  const { booking } = schema;
  try {
    const unidas = await getDb()
      .update(booking)
      .set({ conversationId, updatedAt: new Date() })
      .where(scoped(booking.organizationId, organizationId,
        eq(booking.contactId, contactId), isNull(booking.conversationId),
        eq(booking.kind, "session"), eq(booking.status, "agendada"), eq(booking.isTest, false),
        gt(booking.scheduledAt, new Date())))
      .returning({ id: booking.id });
    return unidas.length;
  } catch (err) {
    console.error(`[agenda] no se unieron las citas al chat nuevo: ${err instanceof Error ? err.name : typeof err}`);
    return 0;
  }
}
