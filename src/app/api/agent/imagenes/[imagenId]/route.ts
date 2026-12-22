import { apiError, parseBody, withAuth } from "@/lib/api";
import { borrarImagen, editarImagen } from "@/server/imagenes/banco";
import { imagenEditarSchema } from "@/server/imagenes/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ imagenId: string }> };

/** 076 — Cambiar el pie de una imagen o moverla un lugar. */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { imagenId } = await ctx.params;
  const body = await parseBody(req, imagenEditarSchema);
  if (!body.ok) return body.response;

  const r = await editarImagen(session.organizationId, imagenId, body.data);
  if (r === "no_encontrada") return apiError(404, "not_found", "Esa imagen no existe");
  return Response.json({ imagen: r.imagen });
});

/** 076 — Borrar una imagen. Las ya enviadas siguen en sus conversaciones. */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { imagenId } = await ctx.params;
  const r = await borrarImagen(session.organizationId, imagenId);
  if (r === "no_encontrada") return apiError(404, "not_found", "Esa imagen no existe");
  return Response.json({ ok: true });
});
