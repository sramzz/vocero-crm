import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { labelInTz } from "@/lib/time/slots";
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
import { perfilDelActor, puedeGestionarCita } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { reasignarCita } from "@/server/agenda/profesionales/reserva";
import { getSettings } from "@/server/agenda/settings";
import { publish } from "@/server/events/bus";
import { errorEscrituraHilo } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { avisarCambioDeCita, disponibilidadDeAvisos } from "@/server/recordatorios/avisos";
import { enviosDeCita } from "@/server/recordatorios/estado";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const SIN_LA_CONVERSACION =
  "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.";

/** 070 — avisarle al paciente por WhatsApp una vez hecho el cambio. */
const notificar = z.boolean().optional();

/** Las acciones de siempre; con la bandera apagada, el esquema es solo esto. */
const accionesDeSiempre = [
  z.object({ action: z.literal("reschedule"), startUtc: z.string().min(1), notificar }),
  z.object({ action: z.literal("cancel"), notificar }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["realizada", "no_show"]),
  }),
  z.object({ action: z.literal("retry_link") }),
  z.object({ action: z.literal("retry_sync") }),
  z.object({ action: z.literal("send_link") }),
] as const;

/**
 * 075 — con la bandera `PROFESIONALES`, `reschedule` acepta `profesionalId` y
 * existe `reassign` (al menos uno de `profesionalId` y `salaId`).
 */
const conProfesionalesSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule"),
    startUtc: z.string().min(1),
    notificar,
    profesionalId: z.string().min(1).optional(),
  }),
  accionesDeSiempre[1],
  accionesDeSiempre[2],
  accionesDeSiempre[3],
  accionesDeSiempre[4],
  accionesDeSiempre[5],
  z
    .object({
      action: z.literal("reassign"),
      profesionalId: z.string().min(1).optional(),
      salaId: z.string().min(1).optional(),
    })
    .refine((d) => d.profesionalId !== undefined || d.salaId !== undefined, {
      message: "Indica el profesional o la sala a la que pasa la cita",
    }),
]);

type Patch = z.infer<typeof conProfesionalesSchema>;

/**
 * Apagada la bandera, el esquema es el de siempre: `profesionalId` se descarta
 * y `reassign` es una acción desconocida (422 `invalid_body`). Lo que ese
 * esquema entrega es un subconjunto de `Patch`.
 */
const deSiempreSchema = z.discriminatedUnion("action", accionesDeSiempre) as unknown as z.ZodType<Patch>;

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const booking = await getBookingById(session.organizationId, id, session);
  if (!booking) return apiError(404, "not_found", "Cita no encontrada");
  // 070: los recordatorios y avisos solo van en el detalle; el calendario no los pinta.
  const [{ recordatoriosActivos, envios }, avisos] = await Promise.all([
    enviosDeCita(session.organizationId, id),
    disponibilidadDeAvisos(session.organizationId, id),
  ]);
  return Response.json({ booking: { ...booking, recordatoriosActivos, envios, avisos } });
});

/**
 * 015 — Reprogramar, cancelar (idempotente), marcar el resultado o reintentar
 * el enlace que el proveedor no entregó.
 */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const conProfesionales = profesionalesEnabled();
  const body = await parseBody(req, conProfesionales ? conProfesionalesSchema : deSiempreSchema);
  if (!body.ok) return body.response;
  const { action } = body.data;

  // La cita se lee una sola vez, con el filtro del actor (solo si hace falta).
  let leida: Awaited<ReturnType<typeof getBookingById>> | undefined;
  const leerCita = async () => (leida === undefined ? (leida = await getBookingById(session.organizationId, id, session)) : leida);
  const sinPermiso = async () =>
    (await leerCita())
      ? apiError(403, "forbidden", SIN_LA_CONVERSACION)
      : apiError(404, "not_found", "Cita no encontrada");

  if (!conProfesionales) {
    // El propietario cancela y mueve cualquier cita de su organización sin tomar
    // la conversación: tomarla dejaría a Nea en pausa.
    const comoPropietario = session.role === "owner" && (action === "cancel" || action === "reschedule");
    if (!comoPropietario && !(await puedeOperarCita(session, id))) return sinPermiso();
  } else if (!(await puedeOperarCita(session, id))) {
    // 075 — sin llevar el chat: gestionar la sede de la cita (propietario y
    // supervisor) abre mover, reasignar y cancelar; ser el profesional de la
    // cita, solo el resultado. Gestionar la sede NO abre el resultado ni el enlace.
    const cita = await leerCita();
    const gestiona =
      cita !== null &&
      (action === "cancel" || action === "reschedule" || action === "reassign") &&
      (await puedeGestionarCita(session, { sedeId: cita.sede?.id ?? null }));
    const esSuProfesional =
      cita !== null &&
      action === "status" &&
      cita.profesional !== null &&
      (await perfilDelActor(session))?.id === cita.profesional.id;
    if (!gestiona && !esSuProfesional) return sinPermiso();
  }

  /** 070 — nunca lanza: el cambio ya está hecho y lo que pase con el aviso va en la respuesta. */
  const avisar = async (tipo: "cancelacion" | "reprogramacion", anteriorAt: Date | null) => {
    const aviso = await avisarCambioDeCita({
      organizationId: session.organizationId,
      bookingId: id,
      tipo,
      anteriorAt,
      actorUserId: session.userId,
    });
    // El `booking.updated` del cambio salió antes del aviso: sin otro, quien
    // tenga la cita abierta se queda viendo «Enviando…».
    publish(session.organizationId, { type: "booking.updated", data: { bookingId: id } });
    return aviso;
  };

  try {
    switch (body.data.action) {
      case "reschedule": {
        const result = await rescheduleBooking({
          organizationId: session.organizationId,
          bookingId: id,
          startUtc: body.data.startUtc,
          ...(conProfesionales && body.data.profesionalId ? { profesionalId: body.data.profesionalId } : {}),
        });
        const aviso = body.data.notificar
          ? await avisar("reprogramacion", new Date(result.anteriorUtc))
          : undefined;
        return Response.json({ ok: true, label: result.label, aviso });
      }
      case "cancel": {
        await cancelBooking({
          organizationId: session.organizationId,
          bookingId: id,
        });
        const aviso = body.data.notificar ? await avisar("cancelacion", null) : undefined;
        return Response.json({ ok: true, aviso });
      }
      case "reassign": {
        // `reassign` solo llega con la bandera (el esquema). Una cita sin
        // profesional (la agenda de hoy, o una de antes) no tiene a quién cambiar.
        const cita = await leerCita();
        if (!cita) return apiError(404, "not_found", "Cita no encontrada");
        if (!cita.profesional) {
          return apiError(422, "invalid_body", "Esta cita no tiene profesional: no hay a quién reasignar");
        }
        const { booking } = await reasignarCita({
          organizationId: session.organizationId,
          bookingId: id,
          ...(body.data.profesionalId ? { profesionalId: body.data.profesionalId } : {}),
          ...(body.data.salaId ? { salaId: body.data.salaId } : {}),
        });
        const { timezone } = await getSettings(session.organizationId);
        return Response.json({ ok: true, label: labelInTz(booking.scheduledAt.toISOString(), timezone) });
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
