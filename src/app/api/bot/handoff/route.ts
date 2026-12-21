import { barrerReparto } from "@/server/trabajo/worker";
import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { publish } from "@/server/events/bus";
import { dejarEnAtencionHumana, toHandoffReason } from "@/server/bot/handoff";
import { conErroresDelCerebro } from "@/server/bot/errores";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  conversationId: z.string().min(1),
  /**
   * Texto libre a propósito: el catálogo se aplica después, con fallback
   * (ver `server/bot/handoff`). Un motivo raro no puede costar el handoff.
   */
  reason: z.string().optional(),
});

/**
 * Handoff pedido por el cerebro externo: pausa la IA y deja la conversación
 * para un humano. Idempotente — solo escribe en la transición, así que
 * reintentar no pisa la hora ni el motivo original.
 *
 * Es la misma pausa que el toggle de la bandeja, y publica el mismo evento,
 * así que la app lo ve en vivo sin refrescar.
 */
export const POST = conErroresDelCerebro(async (req: Request) => {
  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const { conversationId, reason } = body.data;
  const cambio = await dejarEnAtencionHumana(organizationId, conversationId, toHandoffReason(reason), { avisarHorario: true });
  if (!cambio) return apiError(404, "not_found", "Conversación no encontrada");
  if (cambio.nuevo) {
    publish(organizationId, {
      type: "conversation.updated",
      data: { conversation: { id: conversationId } },
    });
  }
  void barrerReparto();
  return Response.json({ ok: true });
});
