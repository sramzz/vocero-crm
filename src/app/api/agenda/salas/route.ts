import { apiError, parseBody, withAuth } from "@/lib/api";
import { puedeConfigurarCatalogo, puedeConfigurarSede, sedesConCapacidad } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { crearSala, listarSalas } from "@/server/agenda/profesionales/salas";
import { salaCrearSchema } from "@/server/agenda/profesionales/validacion";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

/**
 * 075 § 2.5 — Las activas, por sede y `orden`; cualquier sesión las lee.
 * `?todas=1` suma las inactivas y es de quien configura; quien solo configura
 * algunas sedes ve únicamente las suyas.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const incluirInactivas = new URL(req.url).searchParams.get("todas") === "1";
  if (incluirInactivas && !puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para ver las inactivas");
  }
  const [todas, sedes, settings] = await Promise.all([
    listarSalas(session.organizationId, { incluirInactivas }),
    incluirInactivas ? sedesConCapacidad(session, "agenda.configurar") : Promise.resolve("todas" as const),
    getSettings(session.organizationId),
  ]);
  const salas = sedes === "todas" ? todas : todas.filter((s) => sedes.includes(s.sedeId));
  return Response.json({ salas, limpiezaPorDefecto: settings.bufferMinutes });
});

export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!puedeConfigurarCatalogo(session)) {
    return apiError(403, "forbidden", "No tienes permiso para configurar la agenda");
  }
  const body = await parseBody(req, salaCrearSchema);
  if (!body.ok) return body.response;
  if (!(await puedeConfigurarSede(session, body.data.sedeId))) {
    return apiError(403, "forbidden", "No tienes permiso para configurar esa sede");
  }
  const resultado = await crearSala(session.organizationId, body.data);
  if (!resultado.ok) {
    return resultado.error === "con_citas"
      ? respuestaDeError("con_citas", { citas: resultado.citas })
      : respuestaDeError(resultado.error);
  }
  return Response.json({ sala: resultado.sala }, { status: 201 });
});
