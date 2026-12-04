import { apiError, withAuth } from "@/lib/api";
import { vistaPreviaBajaSede } from "@/server/equipo/baja-sede";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 069 S02c — Vista previa (solo propietario) de lo que resolver antes de retirar la sede. */
export const GET = withAuth(async (session, _req: Request, { params }: Params) => {
  if (session.politica["sedes.retirar"] !== "organizacion") {
    return apiError(403, "forbidden", "No tienes permiso para eliminar sedes");
  }
  const { id } = await params;
  const vista = await vistaPreviaBajaSede(session, id);
  if (vista === "sin_permiso") return apiError(403, "forbidden", "No tienes permiso para eliminar sedes");
  if (vista === "sede_inexistente") return apiError(404, "not_found", "Sede no encontrada");
  return Response.json({ dependencias: vista });
});
