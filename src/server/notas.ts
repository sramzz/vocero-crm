import { asc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { NOTA_MAX, puedeBorrarNota, type NotaDto } from "@/lib/notas";
import { publish } from "@/server/events/bus";
import type { SessionContext } from "@/lib/auth/session";
import { ambitoVisible, conversacionVisible, tramoVisible } from "@/server/inbox/acceso-tramos";
import { asegurarTramo, conConversacionBloqueada } from "@/server/inbox/tramos";
import { leerTrabajo } from "@/server/trabajo/estado";

/**
 * 050 — Notas internas de una conversación.
 *
 * Nunca tocan `message`: ni se envían, ni se despachan, ni cuentan como
 * respuesta. Por eso viven aquí y no en `inbox/`.
 */

export class NotaError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export const notaSchema = z.object({
  texto: z.string().trim().min(1, "la nota no puede ir vacía").max(NOTA_MAX),
});

type Quien = SessionContext & { configura: boolean };

async function comprobarConversacion(quien: Quien, conversationId: string, vigente = false) {
  const [conv] = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(scoped(schema.conversation.organizationId, quien.organizationId,
      eq(schema.conversation.id, conversationId), conversacionVisible(quien, conversationId, vigente)))
    .limit(1);
  if (!conv) throw new NotaError(404, "not_found", "Conversación no encontrada");
}

function aDto(
  fila: typeof schema.conversationNote.$inferSelect,
  autorNombre: string | null,
  quien: Quien
): NotaDto {
  return {
    id: fila.id,
    conversationId: fila.conversationId,
    texto: fila.texto,
    createdAt: fila.createdAt.toISOString(),
    autor: fila.authorUserId ? { id: fila.authorUserId, nombre: autorNombre ?? "Alguien del equipo" } : null,
    puedeBorrar: puedeBorrarNota(fila.authorUserId, quien.userId, quien.configura),
  };
}

export async function listarNotas(quien: Quien, conversationId: string): Promise<NotaDto[]> {
  await comprobarConversacion(quien, conversationId);
  const filas = await getDb()
    .select({ nota: schema.conversationNote, autor: schema.user.name })
    .from(schema.conversationNote)
    .leftJoin(schema.user, eq(schema.user.id, schema.conversationNote.authorUserId))
    .where(
      scoped(
        schema.conversationNote.organizationId,
        quien.organizationId,
        eq(schema.conversationNote.conversationId, conversationId),
        quien.politica["tramo.leer"] === "organizacion"
          ? undefined : tramoVisible(quien, schema.conversationNote.tramoId)
      )
    )
    .orderBy(asc(schema.conversationNote.createdAt));
  const { tramoConversacion } = schema;
  const traspasos = await getDb().select({ tramo: tramoConversacion, autor: schema.user.name })
    .from(tramoConversacion)
    .leftJoin(schema.user, eq(schema.user.id, tramoConversacion.actorUserId))
    .where(scoped(tramoConversacion.organizationId, quien.organizationId,
      eq(tramoConversacion.conversationId, conversationId), isNotNull(tramoConversacion.notaTraspaso),
      ambitoVisible(quien)));
  const notas = filas.map((f) => aDto(f.nota, f.autor, quien));
  for (const { tramo, autor } of traspasos) {
    if (!tramo.notaTraspaso) continue;
    notas.push({
      id: tramo.id, conversationId, texto: tramo.notaTraspaso,
      createdAt: tramo.abiertoAt.toISOString(), puedeBorrar: false,
      autor: tramo.actorUserId ? { id: tramo.actorUserId, nombre: autor ?? "Alguien del equipo" } : null,
    });
  }
  return notas.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function crearNota(
  quien: Quien,
  conversationId: string,
  texto: string
): Promise<NotaDto> {
  const { organizationId } = quien;
  const [autor] = await getDb()
    .select({ name: schema.user.name })
    .from(schema.user)
    .where(eq(schema.user.id, quien.userId))
    .limit(1);
  const fila = await conConversacionBloqueada(organizationId, conversationId, async (tx, conversacion) => {
    const [acceso] = await tx.select({ id: schema.conversation.id }).from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, organizationId,
        eq(schema.conversation.id, conversationId), conversacionVisible(quien, conversationId, true)));
    if (!acceso) return null;
    const tramo = await asegurarTramo(tx, conversacion);
    const trabajo = tramo ? await leerTrabajo(organizationId, conversationId, tx) : null;
    if (tramo && trabajo?.memberId !== quien.memberId) {
      throw new NotaError(403, "forbidden", "Solo la persona responsable puede escribir notas");
    }
    const [nota] = await tx.insert(schema.conversationNote).values({
      id: newId("conversationNote"),
      organizationId,
      conversationId,
      tramoId: tramo?.id,
      authorUserId: quien.userId,
      texto,
    }).returning();
    return nota ?? null;
  });
  if (!fila) throw new NotaError(404, "not_found", "Conversación no encontrada");
  const dto = aDto(fila, autor?.name ?? null, quien);
  // Al resto del equipo le llega con `puedeBorrar` calculado para el autor;
  // cada cliente lo corrige con lo que sabe de sí mismo (ver inbox-client).
  publish(quien.organizationId, { type: "note.new", data: { conversationId, note: dto } });
  return dto;
}

export async function borrarNota(quien: Quien, conversationId: string, noteId: string): Promise<void> {
  await comprobarConversacion(quien, conversationId, true);
  const trabajo = await leerTrabajo(quien.organizationId, conversationId);
  if (trabajo?.memberId !== quien.memberId) {
    throw new NotaError(403, "forbidden", "Solo la persona responsable puede borrar notas");
  }
  const db = getDb();
  const [fila] = await db
    .select()
    .from(schema.conversationNote)
    .where(
      scoped(
        schema.conversationNote.organizationId,
        quien.organizationId,
        eq(schema.conversationNote.id, noteId),
        eq(schema.conversationNote.conversationId, conversationId),
        quien.politica["tramo.leer"] === "organizacion"
          ? undefined : tramoVisible(quien, schema.conversationNote.tramoId, true)
      )
    )
    .limit(1);
  if (!fila) throw new NotaError(404, "not_found", "Nota no encontrada");
  if (!puedeBorrarNota(fila.authorUserId, quien.userId, quien.configura)) {
    throw new NotaError(403, "forbidden", "Solo quien la escribió o quien administra puede borrarla");
  }
  await db
    .delete(schema.conversationNote)
    .where(scoped(schema.conversationNote.organizationId, quien.organizationId, eq(schema.conversationNote.id, noteId)));
  publish(quien.organizationId, { type: "note.deleted", tramoId: fila.tramoId, data: { conversationId, noteId } });
}
