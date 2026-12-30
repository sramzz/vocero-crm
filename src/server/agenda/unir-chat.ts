/**
 * 080 — Las citas agendadas desde Citas y el chat de la persona (plan § 6.5): la
 * cita se une a la conversación que ya existe y, si no hay, a la que se cree
 * después.
 */
import { eq } from "drizzle-orm";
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
