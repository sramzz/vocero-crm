import { apiError, parseBody } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { operacionRuteoSchema, operarRuteo } from "@/server/bot/routing";
import { conErroresDelCerebro } from "@/server/bot/errores";

export const dynamic = "force-dynamic";

export const POST = conErroresDelCerebro(async (req: Request) => {
  const denegada = requireBotKey(req);
  if (denegada) return denegada;
  const organizationId = await resolveInstanceOrg();
  if (!organizationId) return apiError(409, "no_org", "La instancia aún no tiene organización");
  const cuerpo = await parseBody(req, operacionRuteoSchema);
  if (!cuerpo.ok) return cuerpo.response;

  const resultado = await operarRuteo(organizationId, cuerpo.data);
  switch (resultado.estado) {
    case "ok":
      return Response.json(resultado.cuerpo);
    case "not_found":
      return apiError(404, resultado.estado, "Conversación no encontrada");
    case "herramienta_apagada":
      return apiError(409, resultado.estado, "La herramienta está apagada en el perfil");
    case "sandbox_violation":
      return apiError(409, resultado.estado, "El Laboratorio no usa el reparto real");
    case "destino_decidido":
      return apiError(409, resultado.estado, "La conversación ya tiene sede");
    case "operacion_reutilizada":
      return apiError(409, resultado.estado, "Este operationId ya corresponde a otra operación");
    case "ai_paused":
      return apiError(409, resultado.estado, "La IA está pausada en esta conversación");
  }
});
