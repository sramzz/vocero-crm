import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  getContactById,
  getContactStage,
  serializeContact,
} from "@/server/contacts";
import { upsertFicha } from "@/server/bot/ficha";
import { cambiarHabitual, habitualDelContacto } from "@/server/agenda/profesionales/habitual";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { pauseConversations } from "@/server/contacts-import";
import { contactoVisible } from "@/server/inbox/acceso-tramos";
import { contactoEditable, contactoOperable, SIN_PERMISO_DE_EDITAR } from "@/server/trabajo/acceso";
import { cuentaComoAnuncio } from "@/lib/anuncios";
import {
  anuncioDelContacto,
  repararImagenSiFalta,
} from "@/server/attribution/store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const contact = await getContactById(session.organizationId, id, contactoVisible(session, id));
  if (!contact) return apiError(404, "not_found", "Contacto no encontrado");
  const [stageRow, anuncio] = await Promise.all([
    getContactStage(session.organizationId, id),
    anuncioDelContacto(session.organizationId, id),
  ]);
  // 018 — Sin imagen todavía: se reintenta en segundo plano y llega por SSE.
  if (anuncio && !anuncio.imageAssetId) {
    repararImagenSiFalta(session.organizationId, id);
  }
  return Response.json({
    contact: serializeContact(contact, null, null, cuentaComoAnuncio(anuncio)),
    // 018 — de qué anuncio llegó, o null si escribió por su cuenta.
    anuncio,
    stage: stageRow
      ? {
          id: stageRow.stage.id,
          name: stageRow.stage.name,
          position: stageRow.stage.position,
          kind: stageRow.stage.kind,
        }
      : null,
    lead: stageRow ? { id: stageRow.lead.id } : null,
    // 075 — solo con el modo por profesional encendido: con la bandera o el
    // interruptor apagados la respuesta no gana ni una llave.
    ...(await modoProfesional(session.organizationId)
      ? { profesionalHabitual: await habitualDelContacto(session.organizationId, id) }
      : {}),
  });
});

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(4000).nullable().optional(),
  /** 027 — El agente no le responde a esta persona; se lleva a su conversación. */
  aiPaused: z.boolean().optional(),
  /** 070 — «No enviar recordatorios»: los de sus citas quedan omitidos. */
  sinRecordatorios: z.boolean().optional(),
  archived: z.boolean().optional(),
  /**
   * Parche de la ficha: solo las claves que cambian. `null` borra una clave.
   * No es un reemplazo — el agente sigue escribiendo mientras el dueño
   * corrige, y mandar la ficha entera haría que el último en guardar le
   * borrara lo recién descubierto al otro.
   */
  ficha: z.record(z.string(), z.unknown()).optional(),
  /** 075 — el profesional habitual; `null` lo quita. Solo con el modo por profesional encendido; si no, se ignora. */
  profesionalHabitualId: z.string().min(1).nullable().optional(),
});

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  if (!await getContactById(session.organizationId, id, contactoVisible(session, id))) {
    return apiError(404, "not_found", "Contacto no encontrado");
  }
  if (!await getContactById(session.organizationId, id, contactoEditable(session, id))) {
    return apiError(403, "forbidden", SIN_PERMISO_DE_EDITAR);
  }
  // Pausar o reactivar al agente cambia la conversación en curso: es de quien la lleva.
  if (body.data.aiPaused !== undefined
    && !await getContactById(session.organizationId, id, contactoOperable(session, id))) {
    return apiError(
      403,
      "forbidden",
      "Para cambiar si el agente le responde tienes que llevar su conversación. Ábrela y pulsa «Tomar conversación», o pídeselo a quien la lleva."
    );
  }

  // 075 — el habitual: quien puede editar el contacto (arriba) puede cambiarlo.
  // Se valida ANTES de escribir nada: un id que no existe o ya no atiende es
  // 422 y el resto del parche no se aplica.
  const cambiaHabitual = body.data.profesionalHabitualId !== undefined
    && await modoProfesional(session.organizationId);
  if (cambiaHabitual) {
    const r = await cambiarHabitual(session.organizationId, id, body.data.profesionalHabitualId ?? null);
    if (r === "profesional_invalido") {
      return apiError(422, "invalid_body", "Ese profesional no existe o ya no atiende.");
    }
  }

  // La ficha va por su propia puerta —la MISMA que usa el cerebro externo en
  // `PUT /api/bot/ficha`— para heredar el merge y las cotas. Escribirla aquí
  // con un `set` plano sería un segundo camino con otras reglas.
  if (body.data.ficha !== undefined) {
    const res = await upsertFicha({
      organizationId: session.organizationId,
      contactId: id,
      ficha: body.data.ficha,
      actor: session,
    });
    if (!res) return apiError(404, "not_found", "Contacto no encontrado");
  }

  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (body.data.name !== undefined) {
    set.name = body.data.name;
    // Lo escribio una persona: a partir de aqui WhatsApp ya no lo pisa (#51).
    set.nameSource = "manual";
  }
  if (body.data.notes !== undefined) set.notes = body.data.notes;
  if (body.data.archived !== undefined) {
    set.archivedAt = body.data.archived ? new Date() : null;
  }
  if (body.data.aiPaused !== undefined) set.aiPaused = body.data.aiPaused;
  if (body.data.sinRecordatorios !== undefined) set.sinRecordatorios = body.data.sinRecordatorios;

  const db = getDb();
  const updated = await db
    .update(schema.contact)
    .set(set)
    .where(
      scoped(
        schema.contact.organizationId,
        session.organizationId,
        eq(schema.contact.id, id),
        (body.data.aiPaused !== undefined ? contactoOperable : contactoEditable)(session, id)
      )
    )
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Contacto no encontrado");
  // 027: la pausa se lleva a la conversación que ya exista; sin esto no
  // tendría efecto hasta que naciera otra.
  if (body.data.aiPaused !== undefined) {
    await pauseConversations(session.organizationId, [id], body.data.aiPaused);
  }
  const anuncio = await anuncioDelContacto(session.organizationId, id);
  return Response.json({
    contact: serializeContact(updated[0], null, null, cuentaComoAnuncio(anuncio)),
    ...(cambiaHabitual
      ? { profesionalHabitual: await habitualDelContacto(session.organizationId, id) }
      : {}),
  });
});
