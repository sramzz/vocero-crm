import { apiError, parseBody, withAuth } from "@/lib/api";
import {
  crearEspecialidad,
  listarEspecialidades,
} from "@/server/agenda/profesionales/especialidades";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { especialidadSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

/** 075 § 2.1 — Cualquier sesión las lee: «Agendar cita» las necesita. */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  return Response.json({ especialidades: await listarEspecialidades(session.organizationId) });
});

export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, especialidadSchema);
  if (!body.ok) return body.response;
  const resultado = await crearEspecialidad(session.organizationId, body.data.nombre);
  if (resultado === "duplicada") {
    return apiError(409, "duplicada", "Ya hay una especialidad con ese nombre");
  }
  return Response.json({ especialidad: resultado }, { status: 201 });
});
