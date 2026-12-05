import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { describeSendError } from "@/lib/meta/send-errors";
import { publish } from "@/server/events/bus";
import type { WebhookStatus } from "@/server/inbox/webhook";

/** Orden monotónico de estados: nunca degradar (un delivered tardío no pisa read). */
const STATUS_RANK: Record<string, number> = {
  pending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed";

export function isUpgrade(current: string, next: string): boolean {
  if (next === "failed") return current !== "failed";
  const c = STATUS_RANK[current];
  const n = STATUS_RANK[next];
  if (c === undefined || n === undefined) return false;
  return n > c;
}

/** 070: los estados que prueban que Meta aceptó el mensaje. */
const ACEPTADO_POR_META = new Set(["sent", "delivered", "read"]);

/** 070: lo que un estado dice de un envío sin confirmar; `null` si no dice nada. */
function desenlaceDelEnvio(status: string) {
  if (ACEPTADO_POR_META.has(status)) return { estado: "enviado" as const, motivo: null };
  return status === "failed" ? { estado: "fallido" as const, motivo: "meta_error" } : null;
}

/**
 * 070 (ADR-003) — El id del registro de un recordatorio o aviso (`env_…`) vuelve
 * en `biz_opaque_callback_data`. Si el envío quedó sin confirmar (`incierto`, o
 * todavía `enviando`), un estado de aceptado lo confirma y `failed` lo cierra
 * como fallido; ninguna otra fila se toca: un `enviado` que Meta rechaza después
 * se lee por su mensaje del hilo (`comoQuedo`).
 * `updatedAt` no se mueve: es la hora de lo último anotado, que en una fila que
 * el barrido cerró por plazo es la del cierre y no la del envío.
 */
async function conciliarEnvio(organizationId: string, status: WebhookStatus, messageId: string | undefined) {
  const envioId = status.biz_opaque_callback_data;
  if (typeof envioId !== "string" || !envioId.startsWith("env_")) return;
  const desenlace = desenlaceDelEnvio(status.status);
  if (!desenlace) return;
  const { envioCita } = schema;
  await getDb()
    .update(envioCita)
    .set({
      ...desenlace,
      ...(messageId ? { messageId: sql`coalesce(${envioCita.messageId}, ${messageId})` } : {}),
    })
    .where(
      scoped(
        envioCita.organizationId,
        organizationId,
        eq(envioCita.id, envioId),
        inArray(envioCita.estado, ["incierto", "enviando"])
      )
    );
}

export async function applyStatusUpdate(
  organizationId: string,
  status: WebhookStatus
): Promise<void> {
  const next = status.status;
  if (!(next in STATUS_RANK) && next !== "failed") return; // estado desconocido

  const db = getDb();
  const rows = await db
    .select({
      id: schema.message.id,
      conversationId: schema.message.conversationId,
      status: schema.message.status,
    })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, organizationId),
        eq(schema.message.waMessageId, status.id)
      )
    )
    .limit(1);
  const msg = rows[0];
  // 070: va aunque el hilo no tenga el mensaje: un envío sin confirmar suele no tenerlo.
  await conciliarEnvio(organizationId, status, msg?.id);
  if (!msg) return;
  if (!isUpgrade(msg.status, next)) return;

  const failure = status.errors?.[0];
  const error =
    next === "failed"
      ? describeSendError(failure?.code, failure?.message ?? failure?.title)
      : null;

  await db
    .update(schema.message)
    .set({ status: next as MessageStatus, error })
    .where(eq(schema.message.id, msg.id));

  publish(organizationId, {
    type: "message.status",
    data: {
      conversationId: msg.conversationId,
      messageId: msg.id,
      status: next,
      // Sin esto el operador ve el triángulo de fallo pero nunca el motivo.
      error,
    },
  });
}
