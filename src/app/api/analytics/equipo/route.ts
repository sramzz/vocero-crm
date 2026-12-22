import { z } from "zod";
import { apiError, noParaProfesional, withAuth } from "@/lib/api";
import { resultadosDeEquipo } from "@/server/analytics/equipo";
import { PeriodError, periodFromRequest } from "@/server/analytics/period";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (actor, req: Request) => {
  const cerrada = noParaProfesional(actor);
  if (cerrada) return cerrada;
  const url = new URL(req.url);
  const sede = z.string().min(1).max(200).nullable().safeParse(url.searchParams.get("sede"));
  if (!sede.success) return apiError(422, "sede_invalida", "Sede inválida");
  try {
    const periodo = await periodFromRequest(actor.organizationId, url);
    const resultados = await resultadosDeEquipo(actor, periodo, sede.data ?? undefined);
    return resultados ? Response.json(resultados) : apiError(404, "not_found", "Sede no encontrada");
  } catch (error) {
    if (error instanceof PeriodError) return apiError(422, "invalid_period", error.message);
    throw error;
  }
});
