/**
 * 075 — Pendientes de la agenda: lo que el personal tiene por resolver
 * (plan § 8 «pendientes.ts»).
 *
 * Quién ve qué se decide aquí, no en la consulta: se leen los pendientes
 * abiertos de la organización y se filtran por las sedes del actor.
 * `avisoDisponible`, `citasSinProfesional` y `citasDeInactivos` valen `false`
 * y `0` hasta la T54.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import type { DetallePendiente, PendienteDto } from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { sedesConCapacidad } from "@/server/agenda/profesionales/acceso";
import { publish } from "@/server/events/bus";
import { listarSedes } from "@/server/equipo/acceso";
import { conversacionVisible } from "@/server/inbox/acceso-tramos";

type Tipo = PendienteDto["tipo"];
type Alcance = "todas" | string[];

/** Las sedes que el actor lee (avisos) y las que opera (solicitudes). */
async function alcancesDe(actor: SessionContext): Promise<{ lee: Alcance; opera: Alcance }> {
  const lee: Alcance = actor.politica["sedes.leer"] === "organizacion"
    ? "todas"
    : (await listarSedes(actor)).map((sede) => sede.id);
  const opera = await sedesConCapacidad(actor, "agenda.operar");
  return { lee, opera };
}

const incluye = (alcance: Alcance, sedeId: string | null) =>
  alcance === "todas" || (sedeId !== null && alcance.includes(sedeId));

/**
 * Tabla «Quién ve qué» (plan § 8). Una solicitud de cambio, quien opera la
 * agenda en esa sede; un aviso o un cambio aplicado, quien lee esa sede. Un
 * pendiente sin sede solo lo ve quien alcanza toda la organización.
 */
function puedeVer(tipo: Tipo, sedeId: string | null, alcances: { lee: Alcance; opera: Alcance }): boolean {
  return incluye(tipo === "solicitud_cambio" ? alcances.opera : alcances.lee, sedeId);
}

/** Los pendientes abiertos que el actor ve, el más viejo primero. */
async function abiertosVisibles(actor: SessionContext) {
  const alcances = await alcancesDe(actor);
  if (alcances.lee !== "todas" && alcances.lee.length === 0 && alcances.opera !== "todas" && alcances.opera.length === 0) {
    return [];
  }
  const { pendienteAgenda, sede, profesional } = schema;
  const filas = await getDb()
    .select({
      id: pendienteAgenda.id,
      tipo: pendienteAgenda.tipo,
      sedeId: pendienteAgenda.sedeId,
      sedeNombre: sede.nombre,
      profesionalId: pendienteAgenda.profesionalId,
      profesionalNombre: profesional.nombre,
      bookingId: pendienteAgenda.bookingId,
      solicitudId: pendienteAgenda.solicitudId,
      detalle: pendienteAgenda.detalle,
      createdAt: pendienteAgenda.createdAt,
    })
    .from(pendienteAgenda)
    .leftJoin(sede, and(
      eq(sede.organizationId, pendienteAgenda.organizationId),
      eq(sede.id, pendienteAgenda.sedeId)))
    .leftJoin(profesional, and(
      eq(profesional.organizationId, pendienteAgenda.organizationId),
      eq(profesional.id, pendienteAgenda.profesionalId)))
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId, eq(pendienteAgenda.estado, "abierto")))
    .orderBy(asc(pendienteAgenda.createdAt), asc(pendienteAgenda.id));
  return filas.filter((f) => puedeVer(f.tipo, f.sedeId, alcances));
}

/** Avisa a las pantallas abiertas que la lista cambió (sin datos: cada una pide su cuenta). */
export function avisarPendientes(organizationId: string): void {
  publish(organizationId, { type: "agenda.pendientes", data: {} });
}

/**
 * Crea un pendiente abierto y avisa a las pantallas. Con `tx` (dentro de una
 * transacción de quien llama) no avisa: quien llama publica con
 * `avisarPendientes` DESPUÉS de confirmar la transacción.
 */
export async function crearPendiente(input: {
  organizationId: string;
  tipo: Tipo;
  sedeId: string | null;
  profesionalId?: string | null;
  bookingId?: string | null;
  solicitudId?: string | null;
  detalle: DetallePendiente;
  tx?: Pick<ReturnType<typeof getDb>, "insert">;
}): Promise<string> {
  const id = newId("pendienteAgenda");
  await (input.tx ?? getDb()).insert(schema.pendienteAgenda).values({
    id,
    organizationId: input.organizationId,
    tipo: input.tipo,
    sedeId: input.sedeId,
    profesionalId: input.profesionalId ?? null,
    bookingId: input.bookingId ?? null,
    solicitudId: input.solicitudId ?? null,
    detalle: input.detalle,
  });
  if (!input.tx) avisarPendientes(input.organizationId);
  return id;
}

export async function listarPendientes(
  actor: SessionContext
): Promise<{ pendientes: PendienteDto[]; citasSinProfesional: number; citasDeInactivos: number }> {
  const visibles = await abiertosVisibles(actor);

  // «Abrir chat»: la conversación de la cita, solo si el actor puede verla.
  const bookingIds = [...new Set(visibles.flatMap((f) => (f.bookingId ? [f.bookingId] : [])))];
  const conversacionDe = new Map<string, string>();
  if (bookingIds.length > 0) {
    const { booking, conversation } = schema;
    const filas = await getDb()
      .select({ bookingId: booking.id, conversationId: conversation.id })
      .from(booking)
      .innerJoin(conversation, and(
        eq(conversation.organizationId, booking.organizationId),
        eq(conversation.id, booking.conversationId)))
      .where(scoped(booking.organizationId, actor.organizationId,
        inArray(booking.id, bookingIds), conversacionVisible(actor, conversation.id)));
    for (const f of filas) conversacionDe.set(f.bookingId, f.conversationId);
  }

  const pendientes: PendienteDto[] = visibles.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    sede: f.sedeId && f.sedeNombre ? { id: f.sedeId, nombre: f.sedeNombre } : null,
    profesional: f.profesionalId && f.profesionalNombre
      ? { id: f.profesionalId, nombre: f.profesionalNombre } : null,
    bookingId: f.bookingId,
    solicitudId: f.solicitudId,
    conversationId: f.bookingId ? conversacionDe.get(f.bookingId) ?? null : null,
    detalle: f.detalle as DetallePendiente,
    // T54: el aviso por plantilla.
    avisoDisponible: false,
    createdAt: f.createdAt.toISOString(),
  }));
  // T54: las citas sin profesional y las de profesionales inactivos.
  return { pendientes, citasSinProfesional: 0, citasDeInactivos: 0 };
}

/** Lo que el contador de la barra suma: pendientes abiertos + los dos números de T54. */
export async function contarPendientes(actor: SessionContext): Promise<number> {
  return (await abiertosVisibles(actor)).length;
}

/** "no_resoluble": un `solicitud_cambio` no se cierra a mano (la ruta responde 422). */
export async function resolverPendiente(
  actor: SessionContext,
  id: string
): Promise<"ok" | "no_encontrado" | "no_resoluble"> {
  const { pendienteAgenda } = schema;
  const db = getDb();
  const [fila] = await db
    .select({ id: pendienteAgenda.id, tipo: pendienteAgenda.tipo, sedeId: pendienteAgenda.sedeId })
    .from(pendienteAgenda)
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .limit(1);
  if (!fila || !puedeVer(fila.tipo, fila.sedeId, await alcancesDe(actor))) return "no_encontrado";
  if (fila.tipo === "solicitud_cambio") return "no_resoluble";

  const [hecho] = await db
    .update(pendienteAgenda)
    .set({ estado: "resuelto", resueltoPorUserId: actor.userId, resueltoAt: new Date() })
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .returning({ id: pendienteAgenda.id });
  if (!hecho) return "no_encontrado";
  avisarPendientes(actor.organizationId);
  return "ok";
}
