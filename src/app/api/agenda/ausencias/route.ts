import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import {
  buscarProfesional,
  respuestaDePropuesta,
  respuestaDeRechazo,
} from "@/server/agenda/profesionales/horario-http";
import { proponerCambio, simularCambio } from "@/server/agenda/profesionales/solicitudes";

export const dynamic = "force-dynamic";

const ausenciaSchema = z.object({
  profesionalId: z.string().min(1),
  // Las fechas se validan en `proponerCambio`, que responde `rango_invalido`.
  desdeUtc: z.string().min(1).max(40),
  hastaUtc: z.string().min(1).max(40),
  motivo: z.string().max(200).nullish(),
});

/** Un instante válido se normaliza a ISO con `Z`; uno que no lo es pasa tal cual (y se rechaza). */
const normalizar = (instante: string) => {
  const t = Date.parse(instante);
  return Number.isNaN(t) ? instante : new Date(t).toISOString();
};

/**
 * 075 § 2.4 — «No atiende»: una ausencia de un profesional. Sin citas encima
 * se aplica (200); con citas queda como solicitud (202). Con `?simular=1` no
 * escribe y devuelve las citas que quedarían encima.
 */
export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, ausenciaSchema);
  if (!body.ok) return body.response;
  const { profesionalId, desdeUtc, hastaUtc, motivo } = body.data;
  if (!(await buscarProfesional(session.organizationId, profesionalId))) return respuestaDeError("not_found");

  const propuesta = {
    tipo: "ausencia" as const,
    desdeUtc: normalizar(desdeUtc),
    hastaUtc: normalizar(hastaUtc),
    motivo: motivo?.trim() || null,
  };

  if (new URL(req.url).searchParams.get("simular") === "1") {
    const simulado = await simularCambio(session, profesionalId, propuesta);
    if (simulado.estado === "rechazado") return respuestaDeRechazo(simulado)!;
    return Response.json({ afectadas: simulado.afectadas });
  }
  return respuestaDePropuesta(await proponerCambio(session, profesionalId, propuesta));
});
