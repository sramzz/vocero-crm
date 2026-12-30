import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  perfilDelActor,
  puedeAgendarEnSede,
  puedeGestionarCitaEn,
  sedesConCapacidad,
} from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { contactoVisible, conversacionVisible } from "@/server/inbox/acceso-tramos";
import { contactoOperable } from "@/server/trabajo/acceso";

/** El propietario puede leer la agenda global; los demás ven contactos legibles. */
export function filtroLecturaCitas(actor: SessionContext) {
  if (actor.politica["tramo.leer"] === "organizacion") return undefined;
  return contactoVisible(actor, schema.booking.contactId);
}

/**
 * 075 — El filtro de hoy, más: las citas de mis sedes (`agenda.operar` de
 * sedes, o `agenda.agendar` de sedes: el operador, 080 P7) y las mías (si mi
 * cuenta está vinculada a un profesional activo).
 *
 * Es una SUMA: quien ya leía algo no deja de leerlo. Sin cláusula nueva
 * devuelve el mismo filtro de hoy, tal cual. El propietario (que lee todo)
 * recibe `undefined` sin consultar nada. Se llama dentro de `scoped()`: la
 * organización nunca depende de este filtro.
 *
 * Solo el alcance «sedes» suma por sede: una política que algún día tenga
 * `agenda.operar` o `agenda.agendar` de toda la organización sin leer todos los
 * tramos no gana lectura por eso (ante la duda, no enseñar).
 *
 * `ausenciasDeMisDoctores` (solo con el modo por profesional encendido, lo
 * decide quien llama): la ausencia de un doctor se guarda con su
 * `profesional_id` y SIN sede, así que «las citas de mis sedes» no la
 * alcanza. Quien ve la columna de un doctor —el supervisor o el operador de una
 * sede donde ese doctor tiene franjas— ve sus ausencias. Al propietario no hace falta
 * (lee todo) y al doctor lo cubre su propio perfil.
 */
export async function filtroCitasDelActor(
  actor: SessionContext,
  opciones: { ausenciasDeMisDoctores?: boolean } = {}
): Promise<SQL | undefined> {
  const base = filtroLecturaCitas(actor);
  if (base === undefined) return undefined;
  // Con la bandera apagada la lectura es exactamente la de hoy: nadie gana
  // citas por sede ni por perfil, y no se consulta nada de más.
  if (!profesionalesEnabled()) return base;

  // 075 — las sedes donde opera; 080 — más las sedes donde agenda (P7).
  // `sedesConCapacidad` devuelve lo mismo para las dos capacidades (las sedes
  // del actor), así que basta preguntar una vez por la que tenga.
  const capacidad =
    actor.politica["agenda.operar"] === "sedes" ? "agenda.operar"
    : actor.politica["agenda.agendar"] === "sedes" ? "agenda.agendar"
    : null;
  const sedes = capacidad ? await sedesConCapacidad(actor, capacidad) : [];
  const enMisSedes = Array.isArray(sedes) && sedes.length > 0
    ? inArray(schema.booking.sedeId, sedes)
    : undefined;
  const { franjaProfesional } = schema;
  const ausenciasDeMisDoctores = opciones.ausenciasDeMisDoctores && Array.isArray(sedes) && sedes.length > 0
    ? and(
        eq(schema.booking.kind, "block"),
        sql`${schema.booking.profesionalId} in (select ${franjaProfesional.profesionalId} from ${franjaProfesional}
          where ${franjaProfesional.organizationId} = ${schema.booking.organizationId}
            and ${inArray(franjaProfesional.sedeId, sedes)})`
      )
    : undefined;

  const perfil = await perfilDelActor(actor);
  const soyElProfesional = perfil ? eq(schema.booking.profesionalId, perfil.id) : undefined;

  if (!enMisSedes && !soyElProfesional) return base;
  return or(base, enMisSedes, ausenciasDeMisDoctores, soyElProfesional);
}

/**
 * 075 — Las sedes donde el actor mueve, reasigna y cancela citas sin llevar
 * el chat (`puedoGestionar`). Con la bandera apagada, ninguna: gestionar por
 * sede no existe y la lectura de citas responde `puedoGestionar: false`.
 */
export async function sedesGestionables(actor: SessionContext): Promise<"todas" | string[]> {
  if (!profesionalesEnabled()) return [];
  return sedesConCapacidad(actor, "agenda.operar");
}

/**
 * 075 — ¿Puede el actor LEER a este contacto? (el mismo filtro de lectura de
 * las citas). Para los parámetros de la API que el motor usa para decidir el
 * doctor habitual: uno que el actor no ve se ignora, no se contesta.
 */
export async function contactoLegible(actor: SessionContext, contactId: string): Promise<boolean> {
  if (actor.politica["tramo.leer"] === "organizacion") return true;
  const filas = await getDb()
    .select({ id: schema.contact.id })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, actor.organizationId,
      eq(schema.contact.id, contactId), contactoVisible(actor, schema.contact.id)))
    .limit(1);
  return filas.length > 0;
}

/** 075 — ¿Puede el actor LEER esta conversación? Igual que `contactoLegible`, para el hilo. */
export async function conversacionLegible(actor: SessionContext, conversationId: string): Promise<boolean> {
  if (actor.politica["tramo.leer"] === "organizacion") return true;
  const filas = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(scoped(schema.conversation.organizationId, actor.organizationId,
      eq(schema.conversation.id, conversationId), conversacionVisible(actor, schema.conversation.id)))
    .limit(1);
  return filas.length > 0;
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

/**
 * 080 — Agendar desde Citas sin llevar el chat: la persona tiene que ser
 * visible y la sede, una donde el actor agenda.
 */
export async function puedeAgendarDesdeCitas(
  actor: SessionContext,
  input: { contactId: string; sedeId: string }
): Promise<"si" | "sin_contacto" | "fuera_de_sede"> {
  if (!(await contactoLegible(actor, input.contactId))) return "sin_contacto";
  return (await puedeAgendarEnSede(actor, input.sedeId)) ? "si" : "fuera_de_sede";
}

/**
 * 080 — PURA (P4 y P10): una cita sin conversación la gestiona, y le marca el
 * resultado, quien agenda en su sede (`sedes`: las de `sedesDondeAgenda`).
 */
export function gestionaCitaSinChat(
  sedes: "todas" | string[],
  cita: { conversationId: string | null; sedeId: string | null }
): boolean {
  return cita.conversationId === null && puedeGestionarCitaEn(sedes, cita.sedeId);
}
