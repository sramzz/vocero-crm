/**
 * 075 — El profesional habitual de un contacto (plan § 6 «Profesional
 * habitual»): quien lo atendió la última vez; el motor lo ofrece primero (M2).
 *
 * Dos caminos lo escriben: marcar «Asistió» (`fijarHabitualAlAsistir`) y la
 * edición manual desde la ficha (`cambiarHabitual`). Todo con `scoped()`.
 */
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/** ¿Existe ese profesional en la organización y sigue atendiendo? */
async function profesionalActivo(organizationId: string, profesionalId: string): Promise<boolean> {
  const { profesional } = schema;
  const [fila] = await getDb()
    .select({ id: profesional.id, activo: profesional.activo })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, profesionalId)))
    .limit(1);
  return fila?.activo === true;
}

async function guardarHabitual(organizationId: string, contactId: string, profesionalId: string | null): Promise<void> {
  const { contact } = schema;
  await getDb()
    .update(contact)
    .set({ profesionalHabitualId: profesionalId, updatedAt: new Date() })
    .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId)));
}

/**
 * Al marcar «Asistió»: el profesional de esa cita pasa a ser el habitual de su
 * contacto. No hace nada si la cita no existe, no es una `session`, es del
 * Laboratorio (`is_test`), no tiene profesional (la agenda de hoy) ni contacto,
 * o si ese profesional ya no atiende (una baja deja al contacto sin habitual y
 * esto no debe volver a ponerle uno que no puede agendar).
 */
export async function fijarHabitualAlAsistir(organizationId: string, bookingId: string): Promise<void> {
  const { booking } = schema;
  const [cita] = await getDb()
    .select({
      kind: booking.kind,
      isTest: booking.isTest,
      contactId: booking.contactId,
      profesionalId: booking.profesionalId,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId, eq(booking.id, bookingId)))
    .limit(1);
  if (!cita || cita.kind !== "session" || cita.isTest) return;
  if (!cita.profesionalId || !cita.contactId) return;
  if (!(await profesionalActivo(organizationId, cita.profesionalId))) return;
  await guardarHabitual(organizationId, cita.contactId, cita.profesionalId);
}

/**
 * El habitual de un contacto, para pintarlo en su ficha: `{ id, nombre }` o
 * `null` si no tiene o ya no atiende (una baja lo deja sin habitual; si el id
 * apunta a alguien inactivo no se enseña).
 */
export async function habitualDelContacto(
  organizationId: string,
  contactId: string
): Promise<{ id: string; nombre: string } | null> {
  const { contact, profesional } = schema;
  const [fila] = await getDb()
    .select({ id: profesional.id, nombre: profesional.nombre })
    .from(contact)
    .innerJoin(profesional, and(
      eq(profesional.organizationId, contact.organizationId),
      eq(profesional.id, contact.profesionalHabitualId)))
    .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId), eq(profesional.activo, true)))
    .limit(1);
  return fila ?? null;
}

/**
 * Edición manual desde la ficha; `null` lo quita. Valida que el profesional
 * exista (en esta organización) y esté activo: si no, `"profesional_invalido"`
 * y no escribe.
 */
export async function cambiarHabitual(
  organizationId: string,
  contactId: string,
  profesionalId: string | null
): Promise<"ok" | "profesional_invalido"> {
  if (profesionalId !== null && !(await profesionalActivo(organizationId, profesionalId))) {
    return "profesional_invalido";
  }
  await guardarHabitual(organizationId, contactId, profesionalId);
  return "ok";
}
