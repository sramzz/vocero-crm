import { apiError, withAuth } from "@/lib/api";
import { gestionaCitaSinChat, puedeOperarCita } from "@/server/agenda/acceso";
import { bookingErrorResponse } from "@/server/agenda/http";
import { puedeGestionarCita, sedesDondeAgenda } from "@/server/agenda/profesionales/acceso";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { opcionesDeReasignacion } from "@/server/agenda/profesionales/reserva";
import { getBookingById } from "@/server/agenda/queries";
import { BookingError } from "@/server/agenda/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SIN_PERMISO = "No puedes reasignar esta cita.";

/**
 * 075 § 3.4 — Quién y dónde puede atender ESA cita a SU hora (sin contar al
 * profesional ni la sala que ya tiene). Mismo permiso que `reassign`: gestionar
 * la sede de la cita, lo de hoy (llevar la conversación) o, si la cita no tiene
 * conversación, agendar en su sede (080). 404 si el actor ni siquiera puede
 * leerla; 403 si la lee pero no la gestiona.
 */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const { id } = await ctx.params;
  const cita = await getBookingById(session.organizationId, id, session);
  if (!cita) return apiError(404, "not_found", "Cita no encontrada");
  const puede =
    (await puedeGestionarCita(session, { sedeId: cita.sede?.id ?? null })) ||
    (await puedeOperarCita(session, id)) ||
    gestionaCitaSinChat(await sedesDondeAgenda(session), {
      conversationId: cita.conversationId ?? null,
      sedeId: cita.sede?.id ?? null,
    });
  if (!puede) return apiError(403, "forbidden", SIN_PERMISO);
  try {
    return Response.json(await opcionesDeReasignacion(session.organizationId, id));
  } catch (err) {
    if (err instanceof BookingError) return bookingErrorResponse(err);
    throw err;
  }
});
