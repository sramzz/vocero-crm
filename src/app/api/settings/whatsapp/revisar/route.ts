import { apiError, withAuth } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { revisarConexionMeta } from "@/server/whatsapp/revisar-meta";

export const dynamic = "force-dynamic";

/**
 * 074 — Revisar la conexión con Meta, sin cambiar nada: por dónde llegan los
 * mensajes, si se puede enviar, si están las plantillas y cómo va el nombre
 * para mostrar. `?cuenta=<id>` (opcional) revisa también otra Cuenta de
 * mensajes, la que se quiere quitar.
 *
 * Solo quien ve el webhook (`canales.leer`). Cada revisión hace unas 16
 * llamadas a Meta: 6 por minuto por organización. El orden de las
 * comprobaciones es parte del contrato: 403, 422, 429, 409.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (session.politica["canales.leer"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra puede revisar la conexión con Meta");
  }

  const pedida = new URL(req.url).searchParams.get("cuenta");
  const cuentaExtra = pedida ? pedida : null;
  if (cuentaExtra !== null && !/^\d{1,32}$/.test(cuentaExtra)) {
    return apiError(422, "invalid", "El ID de la cuenta son solo números");
  }

  const limite = checkRateLimit(`revisar-meta:${session.organizationId}`, {
    windowMs: 60_000,
    max: 6,
  });
  if (!limite.allowed) {
    return apiError(429, "rate_limit", "Espera un minuto antes de volver a revisar");
  }

  const creds = await getCredentialsByOrg(session.organizationId);
  if (!creds) {
    return apiError(409, "sin_conexion", "Primero guarda la conexión de WhatsApp.");
  }
  if (creds.status === "reconnect_required") {
    return apiError(409, "reconnect_required", "El token expiró: reconecta el número.");
  }

  const diagnostico = await revisarConexionMeta({
    organizationId: session.organizationId,
    creds,
    cuentaExtra,
  });
  return Response.json(diagnostico, { headers: { "Cache-Control": "no-store" } });
});
