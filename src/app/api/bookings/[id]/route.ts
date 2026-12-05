import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  cancelBooking,
  markBookingStatus,
  rescheduleBooking,
  retryCalendarSync,
  retryMeetingLink,
} from "@/server/agenda/service";
import { bookingErrorResponse } from "@/server/agenda/http";
import { getBookingById } from "@/server/agenda/queries";
import { puedeOperarCita } from "@/server/agenda/acceso";
import { enviarEnlaceDeCita } from "@/server/agenda/enviar-enlace";
import { errorEscrituraHilo } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { enviosDeCita } from "@/server/recordatorios/estado";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reschedule"), startUtc: z.string().min(1) }),
  z.object({ action: z.literal("cancel") }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["realizada", "no_show"]),
  }),
  z.object({ action: z.literal("retry_link") }),
  z.object({ action: z.literal("retry_sync") }),
  z.object({ action: z.literal("send_link") }),
]);

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const booking = await getBookingById(session.organizationId, id, session);
  if (!booking) return apiError(404, "not_found", "Cita no encontrada");
  // 070: los recordatorios y avisos solo van en el detalle; el calendario no los pinta.
  const { recordatoriosActivos, envios } = await enviosDeCita(session.organizationId, id);
  return Response.json({ booking: { ...booking, recordatoriosActivos, envios } });
});

/**
 * 015 — Reprogramar, cancelar (idempotente), marcar el resultado o reintentar
 * el enlace que el proveedor no entregó.
 */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const cancelaComoPropietario = body.data.action === "cancel" && session.role === "owner";
  if (!cancelaComoPropietario && !(await puedeOperarCita(session, id))) {
    if (await getBookingById(session.organizationId, id, session)) {
      return apiError(403, "forbidden", "Solo la persona responsable puede operar esta cita");
    }
    return apiError(404, "not_found", "Cita no encontrada");
  }

  try {
    switch (body.data.action) {
      case "reschedule": {
        const result = await rescheduleBooking({
          organizationId: session.organizationId,
          bookingId: id,
          startUtc: body.data.startUtc,
        });
        return Response.json({ ok: true, label: result.label });
      }
      case "cancel": {
        await cancelBooking({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({ ok: true });
      }
      case "status": {
        await markBookingStatus({
          organizationId: session.organizationId,
          bookingId: id,
          status: body.data.status,
        });
        return Response.json({ ok: true });
      }
      case "retry_link": {
        const result = await retryMeetingLink({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({
          ok: true,
          meetingLink: result.meetingLink,
          linkPending: result.linkPending,
        });
      }
      case "retry_sync": {
        const result = await retryCalendarSync({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({
          ok: true,
          meetingLink: result.meetingLink,
          linkPending: result.linkPending,
          calendarSyncPending: result.booking.calendarSyncPending,
        });
      }
      case "send_link": {
        const { messageId } = await enviarEnlaceDeCita(session, id);
        return Response.json({ ok: true, messageId });
      }
    }
  } catch (err) {
    const escritura = errorEscrituraHilo(err);
    if (escritura) return escritura;
    if (err instanceof SendError) {
      return apiError(err.code === "sandbox_violation" ? 403 : 409, err.code, err.message);
    }
    return bookingErrorResponse(err);
  }
});
