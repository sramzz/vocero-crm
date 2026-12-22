import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import {
  borrarEspecialidad,
  renombrarEspecialidad,
} from "@/server/agenda/profesionales/especialidades";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { especialidadSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const noEncontrada = () => apiError(404, "not_found", "Especialidad no encontrada");

export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, especialidadSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await renombrarEspecialidad(session.organizationId, id, body.data.nombre);
  if (resultado === "no_encontrada") return noEncontrada();
  if (resultado === "duplicada") {
    return apiError(409, "duplicada", "Ya hay una especialidad con ese nombre");
  }
  return Response.json({ especialidad: resultado });
});

export const DELETE = withAuth(async (session, _req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const { id } = await params;
  const resultado = await borrarEspecialidad(session.organizationId, id);
  if (resultado === "no_encontrada") return noEncontrada();
  if (resultado === "en_uso") {
    return apiError(409, "en_uso", "Está en uso: quítala de donde se usa antes de borrarla");
  }
  return Response.json({ ok: true });
});
