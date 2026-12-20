import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { editarProfesional } from "@/server/agenda/profesionales/profesionales";
import { profesionalEditarSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 075 § 2.2 — Edita un profesional; desactivarlo es `activo: false`. Con citas
 * por venir pide `confirmarConCitas: true` y, aun así, no las toca.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, profesionalEditarSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await editarProfesional(session, id, body.data);
  if (!resultado.ok) {
    return resultado.error === "con_citas"
      ? respuestaDeError("con_citas", { citas: resultado.citas })
      : respuestaDeError(resultado.error);
  }
  return Response.json({ profesional: resultado.profesional });
});
