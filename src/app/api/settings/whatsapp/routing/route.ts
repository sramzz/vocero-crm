import { apiError, parseBody, withAuth } from "@/lib/api";
import { listarConfigurableWhatsapp, guardarConfiguracionWhatsapp } from "@/server/equipo/ruteo-whatsapp";
import { configuracionWhatsappSchema } from "@/server/equipo/validacion";
import { z } from "zod";

export const dynamic = "force-dynamic";

function puedeConfigurar(role: string) {
  return role === "owner";
}

export const GET = withAuth(async (session) => {
  if (!puedeConfigurar(session.role)) return apiError(403, "forbidden", "Solo el propietario puede configurar la recepción");
  return Response.json(await listarConfigurableWhatsapp(session.organizationId));
});

const bodySchema = z.object({
  phoneNumberId: z.string().trim().min(1).max(200),
  configuracion: configuracionWhatsappSchema,
}).strict();

export const PUT = withAuth(async (session, req: Request) => {
  if (!puedeConfigurar(session.role)) return apiError(403, "forbidden", "Solo el propietario puede configurar la recepción");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const resultado = await guardarConfiguracionWhatsapp(
    session.organizationId,
    body.data.phoneNumberId,
    body.data.configuracion
  );
  if (resultado === "numero_inexistente") return apiError(404, "not_found", "Número de WhatsApp no conectado");
  if (resultado === "sede_inexistente") return apiError(404, "not_found", "Una de las sedes no pertenece a la organización");
  if (resultado === "respuesta_duplicada") return apiError(422, "duplicate_response", "Cada respuesta debe ser distinta después de normalizar espacios, tildes y puntuación");
  return Response.json({ ok: true });
});
