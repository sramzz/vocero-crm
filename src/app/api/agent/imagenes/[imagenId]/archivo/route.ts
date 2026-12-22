import { apiError, withAuth } from "@/lib/api";
import { leerImagen } from "@/server/imagenes/banco";
import { mediaResponseHeaders } from "@/server/whatsapp/media-headers";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ imagenId: string }> };

/**
 * 076 — El binario de una imagen del banco, para la miniatura de la pantalla.
 * Solo con sesión y permiso; una imagen de otra organización responde 404.
 * Mismas cabeceras seguras que un adjunto (`nosniff`, `sandbox`), con caché
 * privada de una hora.
 */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { imagenId } = await ctx.params;
  const imagen = await leerImagen(session.organizationId, imagenId);
  if (!imagen) return apiError(404, "not_found", "Esa imagen no existe");

  return new Response(new Uint8Array(imagen.data), {
    headers: {
      ...mediaResponseHeaders(
        { mimeType: imagen.mimeType, fileName: null },
        imagen.data.byteLength
      ),
      "cache-control": "private, max-age=3600",
    },
  });
});
