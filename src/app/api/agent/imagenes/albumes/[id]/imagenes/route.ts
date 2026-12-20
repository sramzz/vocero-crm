import { LIMITES_BANCO } from "@/lib/banco-imagenes";
import { apiError, withAuth } from "@/lib/api";
import { subirImagen } from "@/server/imagenes/banco";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 076 — Subir una imagen a un álbum. El cuerpo va crudo, sin multipart, como
 * el icono de la marca. El `content-type` de la petición no se mira: el tipo
 * sale de los bytes (`subirImagen`).
 */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { id } = await ctx.params;

  if (new URL(req.url).searchParams.get("autorizo") !== "1") {
    return apiError(422, "sin_autorizacion", "Marca que tienes permiso para compartir la imagen");
  }

  // Si el cliente ya dice que pasa del límite, ni se lee el cuerpo.
  const declarado = Number(req.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > LIMITES_BANCO.maxBytes) {
    return apiError(413, "tamano", mensajeTamano());
  }

  const r = await subirImagen(session.organizationId, id, {
    data: new Uint8Array(await req.arrayBuffer()),
    userId: session.userId,
  });
  if (r === "vacio") return apiError(422, "vacio", "La imagen llegó vacía");
  if (r === "tamano") return apiError(413, "tamano", mensajeTamano());
  if (r === "formato") return apiError(422, "formato", "Formato no admitido. Usa JPEG, PNG o WebP");
  if (r === "album_no_encontrado") return apiError(404, "not_found", "Ese álbum no existe");
  if (r === "limite") {
    return apiError(409, "limite", `Este álbum ya tiene ${LIMITES_BANCO.imagenesPorAlbum} imágenes`);
  }
  return Response.json({ imagen: r.imagen }, { status: 201 });
});

function mensajeTamano(): string {
  return `La imagen pasa del límite de ${LIMITES_BANCO.maxBytes / 1024 / 1024} MB de WhatsApp`;
}
