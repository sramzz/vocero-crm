import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { editarServicio } from "@/server/agenda/profesionales/servicios";
import { servicioEditarSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 075 § 2.6 — Edita un servicio; desactivarlo es `activo: false`. Marcar otro
 * como `predeterminado` desmarca al anterior en la misma transacción.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, servicioEditarSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await editarServicio(session.organizationId, id, body.data);
  if (!resultado.ok) return respuestaDeError(resultado.error);
  return Response.json({ servicio: resultado.servicio });
});
