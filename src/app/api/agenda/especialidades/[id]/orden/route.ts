import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { guardarOrdenDeEspecialidad } from "@/server/agenda/profesionales/especialidades";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { ordenDeEspecialidadSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 079 § 2.3 — A quién se ofrece primero en una especialidad, y con qué peso. */
export const PUT = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, ordenDeEspecialidadSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await guardarOrdenDeEspecialidad(session.organizationId, id, body.data.profesionales);
  if (!resultado.ok) return respuestaDeError(resultado.error);
  return Response.json({ especialidadId: id, profesionales: resultado.profesionales });
});
