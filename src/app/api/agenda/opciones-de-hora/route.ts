import { z } from "zod";
import { apiError, noParaProfesional, withAuth } from "@/lib/api";
import { profesionalesDisabledResponse, profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { opcionesDeHora } from "@/server/agenda/profesionales/opciones-hora";
import { listarServicios } from "@/server/agenda/profesionales/servicios";
import { esInstanteValido, MENSAJE_INSTANTE } from "@/server/agenda/profesionales/validacion";

export const dynamic = "force-dynamic";

const id = z.string().min(1).max(200);
const consultaSchema = z.object({
  startUtc: z.string().datetime().refine(esInstanteValido),
  servicioId: id,
  profesionalId: id.optional(),
  salaId: id.optional(),
  contactId: id.optional(),
});

/**
 * 080 § 3 — Quién y dónde puede atender una hora y un tipo de cita, con el
 * motivo cuando no. No reserva nada ni guarda oferta.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  if (!session.politica["agenda.agendar"]) return apiError(403, "forbidden", "No puedes agendar desde Citas.");
  if (!(await modoProfesional(session.organizationId))) return apiError(404, "not_found", "No disponible");

  const consulta = consultaSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!consulta.success) {
    const enInstante = consulta.error.issues.some((i) => i.path[0] === "startUtc");
    return apiError(422, "invalid_body", enInstante ? `startUtc: ${MENSAJE_INSTANTE}` : "Indica startUtc y servicioId");
  }

  const opciones = await opcionesDeHora(session.organizationId, session, consulta.data);
  if (opciones) return Response.json(opciones);
  const todos = await listarServicios(session.organizationId, { incluirInactivos: true });
  const existe = todos.some((s) => s.id === consulta.data.servicioId);
  return apiError(422, "invalid_body", existe ? "Ese servicio no está disponible." : "Ese servicio no existe.");
});
