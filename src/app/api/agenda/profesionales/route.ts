import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import {
  crearProfesional,
  listarProfesionales,
} from "@/server/agenda/profesionales/profesionales";
import { profesionalCrearSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

/**
 * 075 § 2.2 — Los activos, por `orden`; cualquier sesión los lee («Agendar
 * cita» los necesita). `?todos=1` suma los inactivos y es solo de quien
 * configura.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const incluirInactivos = new URL(req.url).searchParams.get("todos") === "1";
  if (incluirInactivos && !puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para ver los inactivos");
  }
  const profesionales = await listarProfesionales(session.organizationId, { incluirInactivos });
  return Response.json({ profesionales });
});

export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, profesionalCrearSchema);
  if (!body.ok) return body.response;
  const resultado = await crearProfesional(session, body.data);
  if (!resultado.ok) return respuestaDeError(resultado.error);
  return Response.json({ profesional: resultado.profesional }, { status: 201 });
});
