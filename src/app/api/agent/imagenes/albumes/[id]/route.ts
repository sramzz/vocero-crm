import { apiError, parseBody, withAuth } from "@/lib/api";
import { borrarAlbum, editarAlbum } from "@/server/imagenes/banco";
import { albumEditarSchema } from "@/server/imagenes/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 076 — Renombrar, cambiar «Cuándo enviarlas» o pausar un álbum. */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { id } = await ctx.params;
  const body = await parseBody(req, albumEditarSchema);
  if (!body.ok) return body.response;

  const r = await editarAlbum(session.organizationId, id, body.data);
  if (r === "no_encontrado") return apiError(404, "not_found", "Ese álbum no existe");
  if (r === "duplicado") return apiError(409, "duplicado", "Ya hay un álbum con ese nombre");
  return Response.json({ album: r.album });
});

/** 076 — Borrar un álbum y todas sus imágenes. */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { id } = await ctx.params;
  const r = await borrarAlbum(session.organizationId, id);
  if (r === "no_encontrado") return apiError(404, "not_found", "Ese álbum no existe");
  return Response.json({ ok: true });
});
