import { z } from "zod";
import { apiError, noParaProfesional, parseBody, withAuth } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import {
  aprobarSolicitud,
  listarSolicitud,
  rechazarSolicitud,
  retirarSolicitud,
} from "@/server/agenda/profesionales/solicitudes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const accionSchema = z.object({ accion: z.enum(["aprobar", "rechazar", "retirar"]) });

const ESTADO_FINAL = { aprobar: "aprobada", rechazar: "rechazada", retirar: "retirada" } as const;

/**
 * 075 § 2.7 — Una solicitud de cambio, con las citas que SIGUEN afectadas y lo
 * que quien llama puede hacer con ella. Una que no existe, o que quien llama no
 * ve (otra sede), es 404. La cuenta del doctor lee la suya dentro de su horario
 * (`GET …/franjas`), no por aquí: 403.
 */
export const GET = withAuth(async (session, _req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  const { id } = await params;
  const solicitud = await listarSolicitud(session, id);
  if (!solicitud) return respuestaDeError("not_found");
  return Response.json({ solicitud });
});

/**
 * 075 § 2.7 — Aprobar, rechazar o retirar. Aprobar exige que no quede ninguna
 * cita afectada (409 `citas_sin_resolver`); una solicitud ya resuelta es 409
 * `ya_resuelta`. El doctor solo retira la suya: aprobar y rechazar son de quien
 * opera la agenda de esas sedes (403).
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, accionSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const { accion } = body.data;

  const resultado =
    accion === "aprobar" ? await aprobarSolicitud(session, id)
    : accion === "rechazar" ? { resultado: await rechazarSolicitud(session, id) }
    : { resultado: await retirarSolicitud(session, id) };

  switch (resultado.resultado) {
    case "ok":
      return Response.json({ estado: ESTADO_FINAL[accion] });
    case "citas_sin_resolver": {
      const { afectadas } = resultado as { afectadas: number };
      return Response.json(
        {
          error: {
            code: "citas_sin_resolver",
            message: `Faltan ${afectadas} ${afectadas === 1 ? "cita" : "citas"} por resolver`,
          },
          afectadas,
        },
        { status: 409 }
      );
    }
    case "ya_resuelta":
      return apiError(409, "ya_resuelta", "Esa solicitud ya fue resuelta");
    case "sin_permiso":
      return apiError(403, "forbidden", "No tienes permiso para resolver esta solicitud");
    case "no_aplicable":
      return apiError(409, "no_aplicable", (resultado as { mensaje: string }).mensaje);
    default:
      return respuestaDeError("not_found");
  }
});
