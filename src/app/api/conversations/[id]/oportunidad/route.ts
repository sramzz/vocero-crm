import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { marcarCompraNueva } from "@/server/trabajo/compra-nueva";

export const dynamic = "force-dynamic";

const compra = z.object({
  version: z.number().int().nonnegative().max(2147483647),
  preferirAnterior: z.boolean().default(false),
}).strict();

type Params = { params: Promise<{ id: string }> };
export const POST = withAuth(async (actor, req: Request, ctx: Params) => {
  const body = await parseBody(req, compra);
  if (!body.ok) return body.response;
  const { id } = await ctx.params;
  const estado = await marcarCompraNueva(actor, id, body.data);
  if (estado === "ok") return Response.json({ ok: true }, { status: 201 });
  if (estado === "inexistente") return apiError(404, "not_found", "Conversación no encontrada");
  if (estado === "prohibido") return apiError(403, "forbidden", "Solo la persona responsable puede abrir una oportunidad");
  return apiError(409, "estado_incompatible", "La conversación cambió o ya tiene una oportunidad abierta");
});
