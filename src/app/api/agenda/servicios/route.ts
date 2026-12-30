import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { listarSalas } from "@/server/agenda/profesionales/salas";
import {
  avisosDeServicios,
  crearServicio,
  listarServicios,
} from "@/server/agenda/profesionales/servicios";
import { servicioCrearConCopiaSchema } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

/**
 * 075 § 2.6 — Los activos, por `orden`, con los avisos `sinProfesional`,
 * `sinSala` y `sinEspecialidad` (079 § 2.1). Cualquier sesión los lee;
 * `?todos=1` suma los inactivos y es de quien configura. La lista es la del
 * personal: incluye los tipos ocultos al agente.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const incluirInactivos = new URL(req.url).searchParams.get("todos") === "1";
  if (incluirInactivos && !puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para ver los inactivos");
  }
  const organizationId = session.organizationId;
  const [servicios, profesionales, salas] = await Promise.all([
    listarServicios(organizationId, { incluirInactivos }),
    listarProfesionales(organizationId, { incluirInactivos: false }),
    listarSalas(organizationId, { incluirInactivas: false }),
  ]);
  return Response.json({ servicios, ...avisosDeServicios({ servicios, profesionales, salas }) });
});

export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, servicioCrearConCopiaSchema);
  if (!body.ok) return body.response;
  const resultado = await crearServicio(session.organizationId, body.data);
  if (!resultado.ok) return respuestaDeError(resultado.error);
  return Response.json({ servicio: resultado.servicio }, { status: 201 });
});
