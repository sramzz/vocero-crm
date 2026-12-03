import { and, desc, eq, exists, gt, gte, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { isWindowOpen, replyWindow, windowRemainingMs } from "@/server/inbox/window";
import { capabilitiesFor, windowMsFor } from "@/server/channels/capabilities";
import type { ConversationDto } from "@/lib/types";
import { ambitoVisible, conversacionVisible, tramoVisible } from "@/server/inbox/acceso-tramos";
import { agendaEnabled } from "@/server/agenda/flag";

/**
 * 018 — El anuncio de origen viaja con la conversación. La llave única
 * (organización, conversación) garantiza a lo más una fila por renglón, así
 * que el LEFT JOIN no multiplica la lista.
 */
const anuncioDeLaConversacion = and(
  eq(schema.adAttribution.organizationId, schema.conversation.organizationId),
  eq(schema.adAttribution.conversationId, schema.conversation.id)
);

const anuncioDeLista = {
  id: schema.adAttribution.id,
  headline: schema.adAttribution.headline,
  sourceId: schema.adAttribution.sourceId,
  sourceType: schema.adAttribution.sourceType,
};

function aAnuncioDeLista(
  fila: {
    id: string | null;
    headline: string | null;
    sourceId: string | null;
    sourceType: string | null;
  } | null
): ConversationDto["anuncio"] {
  // Sin fila, drizzle devuelve el objeto con todo en null (o null a secas).
  if (!fila?.id) return null;
  return {
    headline: fila.headline,
    sourceId: fila.sourceId,
    sourceType: fila.sourceType,
  };
}

export async function listConversations(
  actor: SessionContext,
  since?: Date
): Promise<ConversationDto[]> {
  const { organizationId } = actor;
  const db = getDb();
  const { message, tramoConversacion } = schema;
  const todoElHistorial = actor.politica["tramo.leer"] === "organizacion";
  const visible = todoElHistorial ? sql`true` : tramoVisible(actor, message.tramoId);
  // 064 — `organization_id` primero: es la primera columna de
  // `message_org_conv_idx`. Sin ella Postgres recorre TODOS los mensajes por
  // cada conversación de la lista (segundos con unas decenas de miles).
  const previewSql = sql<string | null>`(
    select coalesce(${message.text}, ${message.type})
    from ${message}
    where ${message.organizationId} = ${schema.conversation.organizationId}
      and ${message.conversationId} = ${schema.conversation.id} and ${visible}
    order by ${message.createdAt} desc
    limit 1
  )`;
  const vigente = db.select({
    id: tramoConversacion.id,
    sedeId: tramoConversacion.sedeId,
    phoneNumberId: tramoConversacion.phoneNumberId,
  }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, organizationId,
      eq(tramoConversacion.conversationId, schema.conversation.id),
      isNull(tramoConversacion.cerradoAt), ambitoVisible(actor)))
    .as("tramo_vigente");
  const stageSql = sql<string | null>`(
    select s.name from lead l
    join pipeline_stage s on s.id = l.stage_id
    where l.contact_id = ${schema.contact.id}
    limit 1
  )`;
  const etapaCerrada = sql<boolean>`exists (
    select 1 from lead l join pipeline_stage s on s.id = l.stage_id
    where l.organization_id = ${organizationId} and l.contact_id = ${schema.contact.id}
      and s.kind in ('won', 'lost')
  )`;
  const { booking } = schema;
  const tieneCitaAgendada = agendaEnabled() ? exists(db.select({ id: booking.id }).from(booking)
    .where(scoped(booking.organizationId, organizationId,
      isNotNull(vigente.id), eq(booking.contactId, schema.conversation.contactId),
      eq(booking.kind, "session"), eq(booking.status, "agendada"), eq(booking.isTest, false),
      gte(booking.scheduledAt, new Date())))).mapWith(Boolean) : sql<boolean>`false`;

  const rows = await db
    .select({
      conversation: schema.conversation,
      contact: schema.contact,
      preview: previewSql,
      stageName: stageSql,
      anuncio: anuncioDeLista,
      tramo: { id: vigente.id, sedeId: vigente.sedeId, phoneNumberId: vigente.phoneNumberId },
      trabajo: schema.trabajoConversacion,
      responsable: schema.user.name,
      etapaCerrada,
      tieneCitaAgendada,
    })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .leftJoin(schema.adAttribution, anuncioDeLaConversacion)
    .leftJoinLateral(vigente, sql`true`)
    .leftJoin(schema.trabajoConversacion, and(
      eq(schema.trabajoConversacion.organizationId, schema.conversation.organizationId),
      eq(schema.trabajoConversacion.conversationId, schema.conversation.id),
    ))
    .leftJoin(schema.member, scoped(schema.member.organizationId, organizationId,
      eq(schema.member.id, schema.trabajoConversacion.memberId)))
    .leftJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.isTest, false),
        conversacionVisible(actor, schema.conversation.id),
        since ? gt(schema.conversation.updatedAt, since) : undefined
      )
    )
    .orderBy(desc(sql`coalesce(${schema.conversation.lastMessageAt}, ${schema.conversation.createdAt})`));

  return rows.map((r) => {
    const soloHistorial = !r.tramo && !todoElHistorial;
    const conversacion = soloHistorial ? {
      ...r.conversation, lastInboundAt: null, lastMessageAt: null, unreadCount: 0,
      handoffAt: null, handoffReason: null, aiEnabled: false,
    } : r.conversation;
    return {
      ...serializeConversation(conversacion, r.contact, r.preview,
        soloHistorial ? null : r.stageName, todoElHistorial ? aAnuncioDeLista(r.anuncio) : null),
      tramo: r.tramo,
      soloHistorial,
      trabajo: r.trabajo && !soloHistorial ? {
        estado: r.trabajo.estado,
        propio: r.trabajo.memberId === actor.memberId,
        version: r.trabajo.version,
        responsable: r.responsable,
      } : null,
      puedeMarcarCompraNueva: Boolean(r.trabajo?.memberId === actor.memberId && r.tramo?.sedeId && r.etapaCerrada),
      tieneCitaAgendada: r.tieneCitaAgendada,
    };
  });
}

export async function getConversation(
  actor: SessionContext,
  conversationId: string,
  vigente = false
) {
  const { organizationId } = actor;
  const db = getDb();
  const rows = await db
    .select({
      conversation: schema.conversation,
      contact: schema.contact,
      anuncio: anuncioDeLista,
    })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      eq(schema.conversation.contactId, schema.contact.id)
    )
    .leftJoin(schema.adAttribution, anuncioDeLaConversacion)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId),
        conversacionVisible(actor, schema.conversation.id, vigente)
      )
    )
    .limit(1);
  const row = rows[0];
  return row ? { ...row, anuncio: aAnuncioDeLista(row.anuncio) } : null;
}

export async function listMessages(
  actor: SessionContext,
  conversationId: string,
  since?: Date
) {
  const { organizationId } = actor;
  const db = getDb();
  return db
    .select({ message: schema.message, media: schema.mediaAsset })
    .from(schema.message)
    .leftJoin(
      schema.mediaAsset,
      eq(schema.message.mediaAssetId, schema.mediaAsset.id)
    )
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        eq(schema.message.conversationId, conversationId),
        actor.politica["tramo.leer"] === "organizacion" ? undefined : tramoVisible(actor, schema.message.tramoId),
        since ? gt(schema.message.createdAt, since) : undefined
      )
    )
    .orderBy(schema.message.createdAt);
}

export function serializeConversation(
  c: typeof schema.conversation.$inferSelect,
  contact: typeof schema.contact.$inferSelect,
  preview: string | null = null,
  stageName: string | null = null,
  anuncio: ConversationDto["anuncio"] = null
): ConversationDto {
  const caps = capabilitiesFor(c.channel);
  // 024: la extensión humana solo existe en los canales que la declaran.
  const reply =
    caps.humanAgentWindowMs !== null
      ? replyWindow(c.channel, c.lastInboundAt)
      : null;
  return {
    id: c.id,
    channel: c.channel,
    contact: { id: contact.id, name: contact.name, phone: contact.phone },
    stageName,
    aiEnabled: c.aiEnabled,
    handoffAt: c.handoffAt?.toISOString() ?? null,
    handoffReason: c.handoffReason,
    lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
    lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
    unreadCount: c.unreadCount,
    // 022: la ventana es la del canal (48 h en TikTok, 24 en los demás).
    windowOpen: isWindowOpen(c.lastInboundAt, new Date(), windowMsFor(c.channel)),
    windowRemainingMs: windowRemainingMs(
      c.lastInboundAt,
      new Date(),
      windowMsFor(c.channel)
    ),
    humanWindow: reply
      ? { open: reply.humanAgentTag, remainingMs: reply.humanAgentTag ? reply.operatorRemainingMs : 0 }
      : null,
    composer: {
      media: caps.outboundMedia,
      structured: caps.structuredMessages,
      // 039: la UI solo ofrece «Responder» donde el canal cita.
      quoteReply: caps.quoteReplies,
    },
    preview,
    anuncio,
  };
}

export async function updateConversation(
  organizationId: string,
  conversationId: string,
  patch: { aiEnabled?: boolean; reactivate?: boolean; markRead?: boolean },
  ...acceso: (SQL | undefined)[]
) {
  const db = getDb();
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.aiEnabled !== undefined) set.aiEnabled = patch.aiEnabled;
  if (patch.reactivate) {
    set.handoffAt = null;
    set.handoffReason = null;
    set.aiEnabled = patch.aiEnabled ?? true;
  }
  if (patch.markRead) set.unreadCount = 0;

  const updated = await db
    .update(schema.conversation)
    .set(set)
    .where(
      scoped(schema.conversation.organizationId, organizationId,
        eq(schema.conversation.id, conversationId), ...acceso)
    )
    .returning();
  return updated[0] ?? null;
}
