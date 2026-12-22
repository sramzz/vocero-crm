import { LIMITES_BANCO } from "@/lib/banco-imagenes";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { crearAlbum } from "@/server/imagenes/banco";
import { albumCrearSchema } from "@/server/imagenes/validacion";

export const dynamic = "force-dynamic";

/** 076 — Crear un álbum del banco de imágenes. */
export const POST = withAuth(async (session, req: Request) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const body = await parseBody(req, albumCrearSchema);
  if (!body.ok) return body.response;

  const r = await crearAlbum(session.organizationId, {
    nombre: body.data.nombre,
    // Sin la clave, el álbum nace sin «Cuándo enviarlas».
    cuando: body.data.cuando ?? null,
  });
  if (r === "duplicado") return apiError(409, "duplicado", "Ya hay un álbum con ese nombre");
  if (r === "limite") {
    return apiError(409, "limite", `Llegaste al máximo de ${LIMITES_BANCO.albumes} álbumes`);
  }
  return Response.json({ album: r.album }, { status: 201 });
});
