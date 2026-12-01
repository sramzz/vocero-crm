import { apiError, withAuth } from "@/lib/api";
import { PeriodError, periodFromRequest } from "@/server/analytics/period";
import { botBlock } from "@/server/analytics/bot";
import { exigirPropietarioParaInformeGlobal } from "@/server/analytics/acceso";

export const dynamic = "force-dynamic";

/** 019 — El trabajo del agente. Las citas, solo con la bandera AGENDA. */
export const GET = withAuth(async (session, req: Request) => {
  const denegada = exigirPropietarioParaInformeGlobal(session);
  if (denegada) return denegada;
  try {
    const period = await periodFromRequest(session.organizationId, new URL(req.url));
    return Response.json(await botBlock(session.organizationId, period));
  } catch (err) {
    if (err instanceof PeriodError) {
      return apiError(422, "invalid_period", err.message);
    }
    throw err;
  }
});
