import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo, puedeConfigurarSede } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { editarSala, obtenerSala } from "@/server/agenda/profesionales/salas";
import { salaEditarSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 075 § 2.5 — Edita una sala; desactivarla es `activa: false`. El permiso es
 * sobre la sede de la sala, que no se cambia.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, salaEditarSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const sala = await obtenerSala(session.organizationId, id);
  if (!sala) return respuestaDeError("not_found");
  if (!(await puedeConfigurarSede(session, sala.sedeId))) {
    return apiError(403, "forbidden", "No tienes permiso para configurar esa sede");
  }
  const resultado = await editarSala(session.organizationId, id, body.data);
  if (!resultado.ok) {
    return resultado.error === "con_citas"
      ? respuestaDeError("con_citas", { citas: resultado.citas })
      : respuestaDeError(resultado.error);
  }
  return Response.json({ sala: resultado.sala });
});
