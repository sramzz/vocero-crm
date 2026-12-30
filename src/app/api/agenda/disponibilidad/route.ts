import { z } from "zod";
import { apiError, withAuth } from "@/lib/api";
import { LIMITES_078 } from "@/lib/disponibilidad-fechas";
import { eachDateInRange, esDiaDelCalendario } from "@/lib/time/slots";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { leerDisponibilidad } from "@/server/agenda/profesionales/fechas";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const consultaSchema = z.object({ profesionalId: z.string().min(1).max(200), from: fecha, to: fecha });

/**
 * 078 § 2.2 — Lo que la vista «Disponibilidad» dibuja de un profesional entre
 * dos días: su horario semanal, sus fechas, sus ausencias y lo que hay
 * pendiente. Solo para quien puede editar su horario.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const consulta = consultaSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!consulta.success) {
    return apiError(422, "datos_invalidos", "Indica profesionalId, from y to (AAAA-MM-DD)");
  }
  const { from, to } = consulta.data;
  if (!esDiaDelCalendario(from) || !esDiaDelCalendario(to) || to < from
    || eachDateInRange(from, to).length > LIMITES_078.diasDeVista) {
    return apiError(422, "rango_invalido", `Pide como mucho ${LIMITES_078.diasDeVista} días seguidos`);
  }
  const datos = await leerDisponibilidad(session, consulta.data);
  if (datos === "no_encontrado") return respuestaDeError("not_found");
  if (datos === "sin_permiso") return apiError(403, "forbidden", "No tienes permiso para ver o cambiar este horario");
  return Response.json(datos);
});
