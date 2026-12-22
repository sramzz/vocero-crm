import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { ETIQUETA_VARIABLE, ETIQUETA_VARIABLE_CON_PROFESIONAL, type VariableCita } from "@/lib/recordatorios";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { sedesActivas } from "@/server/agenda/sede";
import {
  AjustesRecordatoriosError,
  guardarAjustesRecordatorios,
  leerAjustesRecordatorios,
  nombreDelNegocio,
  plantillasAprobadas,
} from "@/server/recordatorios/ajustes";

export const dynamic = "force-dynamic";

/** 070 — Los ajustes de recordatorios y avisos (plan §3). */
function puerta(session: SessionContext): Response | null {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (session.politica["negocio.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra configura los recordatorios");
  }
  return null;
}

export const GET = withAuth(async (session) => {
  const cerrada = puerta(session);
  if (cerrada) return cerrada;
  const [ajustes, plantillas, sedes, negocio] = await Promise.all([
    leerAjustesRecordatorios(session.organizationId),
    plantillasAprobadas(session.organizationId),
    sedesActivas(session.organizationId),
    nombreDelNegocio(session.organizationId),
  ]);
  return Response.json({ ajustes, plantillas, sedesMultiples: sedes.length > 1, negocio });
});

const plantillaId = z.string().min(1).nullable().optional();
const nombresDeVariable = (conProfesionales: boolean) =>
  Object.keys(conProfesionales ? ETIQUETA_VARIABLE_CON_PROFESIONAL : ETIQUETA_VARIABLE) as [
    VariableCita,
    ...VariableCita[],
  ];
const variables = (conProfesionales: boolean) =>
  z.array(z.enum(nombresDeVariable(conProfesionales))).max(10).optional();

/**
 * Todo es opcional: se guarda sobre lo vigente. `vigentesDesde` no está, así
 * que Zod lo descarta: lo decide el servidor. Los límites de `minutos` los pone
 * el servicio, para responder con `minutos_invalidos`.
 *
 * 075 — con la bandera `PROFESIONALES` entra la cuarta plantilla y la variable
 * «profesional». Apagada, el esquema es el de siempre: lo nuevo se ignora (los
 * campos) o se rechaza como cualquier valor desconocido (la variable).
 */
function putSchema(conProfesionales: boolean) {
  const base = z.object({
    activos: z.boolean().optional(),
    minutos: z.array(z.number()).optional(),
    plantillaRecordatorioId: plantillaId,
    variablesRecordatorio: variables(conProfesionales),
    plantillaCancelacionId: plantillaId,
    variablesCancelacion: variables(conProfesionales),
    plantillaReprogramacionId: plantillaId,
    variablesReprogramacion: variables(conProfesionales),
    nombreRespaldo: z.string().max(200).optional(),
    ubicacionPorDefecto: z.string().max(200).nullable().optional(),
  });
  return conProfesionales
    ? base.extend({ plantillaCambioProfesionalId: plantillaId, variablesCambioProfesional: variables(true) })
    : base;
}

export const PUT = withAuth(async (session, req: Request) => {
  const cerrada = puerta(session);
  if (cerrada) return cerrada;
  const body = await parseBody(req, putSchema(profesionalesEnabled()));
  if (!body.ok) return body.response;
  try {
    const ajustes = await guardarAjustesRecordatorios(session.organizationId, body.data);
    return Response.json({ ajustes });
  } catch (err) {
    if (err instanceof AjustesRecordatoriosError) {
      return apiError(422, err.code, err.message);
    }
    throw err;
  }
});
