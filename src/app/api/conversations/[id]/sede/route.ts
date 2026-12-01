import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { destinosDeRuteo, moverConversacion } from "@/server/inbox/ruteo";

export const dynamic = "force-dynamic";

const datosDestino = z.object({
  tramoId: z.string().trim().min(1).max(200),
  sedeId: z.string().trim().min(1).max(200),
  nota: z.string().trim().min(1).max(4000).nullable().default(null),
}).strict();

type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(async (sesion, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const sedes = await destinosDeRuteo(sesion, id);
  if (!sedes) return apiError(404, "not_found", "Conversación no encontrada");
  return Response.json({ sedes });
});

export const POST = withAuth(async (sesion, req: Request, ctx: Params) => {
  const body = await parseBody(req, datosDestino);
  if (!body.ok) return body.response;
  const { id } = await ctx.params;
  const resultado = await moverConversacion(sesion, id, body.data);
  switch (resultado.estado) {
    case "ok":
      return Response.json({ tramoId: resultado.tramoId });
    case "no_encontrado":
      return apiError(404, "not_found", "Conversación o sede no encontrada");
    case "sin_permiso":
      return apiError(403, "forbidden", "No tienes permiso para mover esta conversación a esa sede");
    case "conflicto":
      return apiError(409, "tramo_cambiado", "La conversación cambió de destino");
    case "falta_nota":
      return apiError(422, "falta_nota", "Escribe una nota para la sede que recibe la conversación");
  }
});
