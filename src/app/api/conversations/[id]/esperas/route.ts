import { apiError, withAuth } from "@/lib/api";
import { esperasDelHilo } from "@/server/trabajo/esperas";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
export const GET = withAuth(async (actor, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const lectura = await esperasDelHilo(actor, id);
  return lectura ? Response.json(lectura) : apiError(404, "not_found", "Conversación no encontrada");
});
