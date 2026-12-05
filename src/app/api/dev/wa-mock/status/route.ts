import { eq } from "drizzle-orm";
import { z } from "zod";
import { mockGuard } from "@/lib/dev-guard";
import { apiError, parseBody } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import {
  buildStatusPayload,
  deliverToWebhook,
} from "@/server/dev/wa-mock-inbound";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  waMessageId: z.string().min(1),
  status: z.enum(["sent", "delivered", "read", "failed"]),
  /** Reproduce el `errors[]` que Meta adjunta a los `failed`. */
  errorCode: z.number().int().optional(),
  errorMessage: z.string().optional(),
  /** 070: lo que se mandó con el mensaje; Meta lo repite en sus estados. */
  biz_opaque_callback_data: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  const guard = mockGuard();
  if (guard) return guard;

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  // Resolver el número desde el mensaje (el payload real lleva metadata).
  const db = getDb();
  let [origen] = await db
    .select({ organizationId: schema.message.organizationId })
    .from(schema.message)
    .where(eq(schema.message.waMessageId, body.data.waMessageId))
    .limit(1);
  // 070: un envío sin confirmar no dejó mensaje en el hilo; su registro sí.
  const envioId = body.data.biz_opaque_callback_data;
  if (!origen && envioId) {
    [origen] = await db
      .select({ organizationId: schema.envioCita.organizationId })
      .from(schema.envioCita)
      .where(eq(schema.envioCita.id, envioId))
      .limit(1);
  }
  if (!origen) return apiError(404, "not_found", "Mensaje no encontrado");

  const creds = await getCredentialsByOrg(origen.organizationId);
  if (!creds) return apiError(409, "not_connected", "Sin número conectado");

  const payload = buildStatusPayload({
    wabaId: creds.wabaId,
    phoneNumberId: creds.phoneNumberId,
    waMessageId: body.data.waMessageId,
    status: body.data.status,
    errorCode: body.data.errorCode,
    errorMessage: body.data.errorMessage,
    bizOpaqueCallbackData: envioId,
  });
  const res = await deliverToWebhook(payload);
  return res.ok
    ? Response.json({ delivered: true })
    : apiError(502, "webhook_error", `El webhook respondió ${res.status}`);
}
