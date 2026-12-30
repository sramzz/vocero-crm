/**
 * 075 — El profesional habitual de un contacto (plan § 6 «Profesional
 * habitual»): quien lo atendió la última vez; el motor lo ofrece primero (M2).
 *
 * Dos caminos lo escriben: marcar «Asistió» (`fijarHabitualAlAsistir`) y la
 * edición manual desde la ficha (`cambiarHabitual`). Todo con `scoped()`.
 *
 * 079 — Sin habitual que sirva, el doctor anterior es el de su última cita
 * (`doctorAnterior`): un negocio que no marca «Asistió» también lo recuerda.
 */
import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import type { OrigenAnterior } from "@/lib/agenda-profesionales";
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

/** 079 — Lo que `doctorAnterior` mira de una cita. */
export type CitaConDoctor = {
  profesionalId: string | null;
  scheduledAt: Date;
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  kind: "session" | "block";
  isTest: boolean;
};

/**
 * 079 — Con quién se atiende esa persona, para ofrecérselo primero (PF2). PURA:
 * 1. su habitual, si atiende el servicio: asistió con él o se puso a mano;
 * 2. si no, el de su cita más reciente (pasada o por venir) con alguien que lo
 *    atienda; no cuentan las canceladas, las del Laboratorio ni los bloqueos.
 */
export function doctorAnterior(input: {
  /** `contact.profesional_habitual_id` */
  habitualId: string | null;
  /** Los activos que atienden el servicio. */
  aptos: string[];
  /** Las del contacto, en cualquier orden. */
  citas: CitaConDoctor[];
}): { id: string; origen: OrigenAnterior } | null {
  const { habitualId, aptos, citas } = input;
  if (habitualId !== null && aptos.includes(habitualId)) return { id: habitualId, origen: "asistio" };
  const [ultima] = citas
    .filter((c) => c.kind === "session" && !c.isTest && c.status !== "cancelada")
    .filter((c) => c.profesionalId !== null && aptos.includes(c.profesionalId))
    .sort((a, b) => b.scheduledAt.getTime() - a.scheduledAt.getTime());
  return ultima ? { id: ultima.profesionalId!, origen: "ultima_cita" } : null;
}

/** 079 — Las últimas 20 citas de esa persona con doctor, la más reciente primero. */
export async function leerCitasConDoctor(organizationId: string, contactId: string): Promise<CitaConDoctor[]> {
  const { booking } = schema;
  return getDb()
    .select({
      profesionalId: booking.profesionalId, scheduledAt: booking.scheduledAt,
      status: booking.status, kind: booking.kind, isTest: booking.isTest,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.contactId, contactId), eq(booking.kind, "session"), eq(booking.isTest, false),
      ne(booking.status, "cancelada"), isNotNull(booking.profesionalId)))
    .orderBy(desc(booking.scheduledAt))
    .limit(20);
}
