import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { LIMITES_078 } from "@/lib/disponibilidad-fechas";
import { esDiaDelCalendario } from "@/lib/time/slots";
import { leerFestivos, reemplazarFestivos } from "@/server/agenda/profesionales/festivos";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

const festivosSchema = z.object({
  festivos: z.array(z.object({
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    nombre: z.string().trim().min(1).max(LIMITES_078.nombreFestivo),
  })).max(LIMITES_078.festivos),
});

/** 078 § 2.5 — Los festivos del negocio: los lee cualquiera que vea la agenda. */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  return Response.json({ festivos: await leerFestivos(session.organizationId) });
});

/** 078 § 2.5 — Reemplaza la lista entera. El permiso va antes de leer el cuerpo. */
export const PUT = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (session.politica["negocio.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien configura el negocio puede cambiar los festivos");
  }
  const body = await parseBody(req, festivosSchema);
  if (!body.ok) return body.response;

  const { festivos } = body.data;
  const inexistente = festivos.find((f) => !esDiaDelCalendario(f.fecha));
  if (inexistente) return apiError(422, "datos_invalidos", `La fecha ${inexistente.fecha} no existe.`);
  if (new Set(festivos.map((f) => f.fecha)).size !== festivos.length) {
    return apiError(422, "datos_invalidos", "Hay una fecha repetida en la lista.");
  }
  return Response.json({ festivos: await reemplazarFestivos(session.organizationId, festivos) });
});
