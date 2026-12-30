import { apiError, withAuth } from "@/lib/api";
import { listarParaDisponibilidad } from "@/server/agenda/profesionales/fechas";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

/**
 * 078 § 2.1 — El panel de la vista «Disponibilidad»: los profesionales activos
 * cuyo horario puede editar quien llama. La cuenta de un doctor recibe solo el suyo.
 */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const profesionales = await listarParaDisponibilidad(session);
  if (profesionales === "sin_permiso") {
    return apiError(403, "forbidden", "No tienes permiso para editar horarios");
  }
  return Response.json({ profesionales });
});
