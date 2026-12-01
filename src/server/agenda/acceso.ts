import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { contactoVisible } from "@/server/inbox/acceso-tramos";
import { contactoOperable } from "@/server/trabajo/acceso";

/** El propietario puede leer la agenda global; los demás ven contactos legibles. */
export function filtroLecturaCitas(actor: SessionContext) {
  if (actor.politica["tramo.leer"] === "organizacion") return undefined;
  return contactoVisible(actor, schema.booking.contactId);
}

export async function puedeOperarContactoCita(
  actor: SessionContext,
  contactId: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        actor.organizationId,
        eq(schema.contact.id, contactId),
        contactoOperable(actor, schema.contact.id)
      )
    )
    .limit(1);
  return rows.length > 0;
}

export async function puedeOperarConversacionCita(
  actor: SessionContext,
  conversationId: string,
  contactId: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        actor.organizationId,
        eq(schema.conversation.id, conversationId),
        eq(schema.conversation.contactId, contactId),
        contactoOperable(actor, contactId)
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** Las citas sin contacto son bloqueos globales, editables por el propietario. */
export async function puedeOperarCita(
  actor: SessionContext,
  bookingId: string
): Promise<boolean> {
  const rows = await getDb()
    .select({ contactId: schema.booking.contactId })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        actor.organizationId,
        eq(schema.booking.id, bookingId)
      )
    )
    .limit(1);
  const booking = rows[0];
  if (!booking) return false;
  if (!booking.contactId) return actor.role === "owner";
  return puedeOperarContactoCita(actor, booking.contactId);
}
