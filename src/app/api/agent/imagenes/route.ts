import { LIMITES_BANCO } from "@/lib/banco-imagenes";
import { apiError, withAuth } from "@/lib/api";
import { listarAlbumes } from "@/server/imagenes/banco";

export const dynamic = "force-dynamic";

/** 076 — Los álbumes del banco de imágenes, con sus imágenes y los límites. */
export const GET = withAuth(async (session) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const albumes = await listarAlbumes(session.organizationId);
  return Response.json({
    albumes,
    limites: {
      albumes: LIMITES_BANCO.albumes,
      imagenesPorAlbum: LIMITES_BANCO.imagenesPorAlbum,
      maxBytes: LIMITES_BANCO.maxBytes,
    },
  });
});
