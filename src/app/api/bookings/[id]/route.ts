import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { esSoloProfesional } from "@/lib/auth/roles";
import { textoSinPermiso, type TipoAvisoCambio } from "@/lib/agenda-profesionales";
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
import { gestionaCitaSinChat, puedeOperarCita } from "@/server/agenda/acceso";
import { enviarEnlaceDeCita } from "@/server/agenda/enviar-enlace";
import { perfilDelActor, puedeGestionarCita, sedesDondeAgenda } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { crearPendiente } from "@/server/agenda/profesionales/pendientes";
import { reasignarCita } from "@/server/agenda/profesionales/reserva";
import { esInstanteValido, MENSAJE_INSTANTE } from "@/server/agenda/profesionales/validacion";
import { getSettings } from "@/server/agenda/settings";
import { publish } from "@/server/events/bus";
import { errorEscrituraHilo } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { avisarCambioDeCita, disponibilidadDeAvisos } from "@/server/recordatorios/avisos";
import { enviosDeCita } from "@/server/recordatorios/estado";
import { MODOS_DE_AVISO, type ModoDeAviso } from "@/server/recordatorios/tipos";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 070 — avisarle al paciente por WhatsApp una vez hecho el cambio. */
const notificar = z.boolean().optional();

/** 075 — cómo se avisa: el CRM, recepción a mano o nadie (solo con la bandera). */
const aviso = z.enum(MODOS_DE_AVISO).optional();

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
    aviso,
    profesionalId: z.string().min(1).optional(),
  }),
  z.object({ action: z.literal("cancel"), notificar, aviso }),
  accionesDeSiempre[2],
  accionesDeSiempre[3],
  accionesDeSiempre[4],
  accionesDeSiempre[5],
  z
    .object({
      action: z.literal("reassign"),
      profesionalId: z.string().min(1).optional(),
      salaId: z.string().min(1).optional(),
      aviso,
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
  // 075: la cuenta del doctor no recibe envíos, avisos ni recordatorios (son
  // del chat y de recepción): ni siquiera se leen.
  if (esSoloProfesional(session.role)) return Response.json({ booking });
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
  // 075 — mover Y cambiar de profesional: un instante que Postgres no entiende
  // (año 10000…) es 422, no un 500. Sin `profesionalId` la ruta es la de siempre.
  if (body.data.action === "reschedule" && body.data.profesionalId && !esInstanteValido(body.data.startUtc)) {
    return apiError(422, "invalid_body", `startUtc: ${MENSAJE_INSTANTE}`);
  }

  // La cita se lee una sola vez, con el filtro del actor (solo si hace falta).
  let leida: Awaited<ReturnType<typeof getBookingById>> | undefined;
  const leerCita = async () => (leida === undefined ? (leida = await getBookingById(session.organizationId, id, session)) : leida);
  const sinPermiso = async () => {
    const cita = await leerCita();
    if (!cita) return apiError(404, "not_found", "Cita no encontrada");
    return apiError(403, "forbidden", textoSinPermiso({
      agendaDesdeCitas: conProfesionales && session.politica["agenda.agendar"] !== undefined,
      action,
      conversationId: cita.conversationId ?? null,
    }));
  };

  if (!conProfesionales) {
    // El propietario cancela y mueve cualquier cita de su organización sin tomar
    // la conversación: tomarla dejaría a Nea en pausa.
    const comoPropietario = session.role === "owner" && (action === "cancel" || action === "reschedule");
    if (!comoPropietario && !(await puedeOperarCita(session, id))) return sinPermiso();
  } else if (!(await puedeOperarCita(session, id))) {
    // 075 — sin llevar el chat: gestionar la sede de la cita (propietario y
    // supervisor) abre mover, reasignar y cancelar; ser el profesional de la
    // cita, solo el resultado. Gestionar la sede NO abre el resultado ni el enlace.
    // 080 (P4 y P10): la cita SIN conversación de una sede donde el actor agenda
    // la mueve, reasigna y cancela él, y le marca el resultado.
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
    const sinChatEnSuSede =
      cita !== null && !gestiona && !esSuProfesional &&
      (action === "cancel" || action === "reschedule" || action === "reassign" || action === "status") &&
      gestionaCitaSinChat(await sedesDondeAgenda(session), {
        conversationId: cita.conversationId ?? null,
        sedeId: cita.sede?.id ?? null,
      });
    if (!gestiona && !esSuProfesional && !sinChatEnSuSede) return sinPermiso();
  }

  /** 070 — nunca lanza: el cambio ya está hecho y lo que pase con el aviso va en la respuesta. */
  const avisar = async (tipo: TipoAvisoCambio, anteriorAt: Date | null) => {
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

  /**
   * 075 — Cómo se avisa de un cambio ya hecho (reprogramar, cancelar, reasignar).
   * Solo con el modo por profesional encendido (la bandera y el interruptor): con
   * cualquiera apagado, `aviso` se ignora, `notificar` es lo de 070 y la
   * respuesta no gana llaves. `resumen` arma el texto del pendiente y solo se
   * llama si hace falta crearlo. Nunca lanza: un aviso o un pendiente que fallan
   * no deshacen el cambio (R8).
   */
  const resolverAviso = async (
    tipo: TipoAvisoCambio,
    anteriorAt: Date | null,
    resumen: () => Promise<{ texto: string; profesionalId: string | null }>
  ) => {
    const pedido = body.data as { aviso?: ModoDeAviso; notificar?: boolean };
    const conModo = conProfesionales && (await modoProfesional(session.organizationId));
    if (!conModo) {
      return { aviso: pedido.notificar ? await avisar(tipo, anteriorAt) : undefined, extra: {} };
    }
    const modo: ModoDeAviso = pedido.aviso ?? (pedido.notificar ? "crm" : "ninguno");
    const resultado = modo === "crm" ? await avisar(tipo, anteriorAt) : undefined;
    const sinSalir = modo === "recepcion" || (modo === "crm" && resultado?.estado !== "enviado");
    let pendienteId: string | null = null;
    if (sinSalir) {
      try {
        const cita = await leerCita();
        // El Laboratorio nunca llega a una persona: ni aviso ni pendiente.
        if (cita && !cita.isTest) {
          const { texto, profesionalId } = await resumen();
          pendienteId = await crearPendiente({
            organizationId: session.organizationId,
            tipo: "avisar_cliente",
            sedeId: cita.sede?.id ?? null,
            profesionalId,
            bookingId: id,
            detalle: {
              tipo: "avisar_cliente",
              aviso: tipo,
              resumen: texto,
              anteriorUtc: anteriorAt ? anteriorAt.toISOString() : null,
            },
          });
        }
      } catch (err) {
        console.warn(`[agenda] pendiente de aviso de la cita ${id}: no se creó (${err instanceof Error ? err.name : typeof err})`);
      }
    }
    return { aviso: resultado, extra: { pendienteId } };
  };

  /** La etiqueta de la cita (día y hora en la zona del negocio) y el nombre de quien la tiene. */
  const cliente = async () => (await leerCita())?.contact?.name ?? "el paciente";
  const etiquetaDe = async (isoUtc: string) => labelInTz(isoUtc, (await getSettings(session.organizationId)).timezone);

  try {
    switch (body.data.action) {
      case "reschedule": {
        const result = await rescheduleBooking({
          organizationId: session.organizationId,
          bookingId: id,
          startUtc: body.data.startUtc,
          ...(conProfesionales && body.data.profesionalId ? { profesionalId: body.data.profesionalId } : {}),
        });
        const { aviso, extra } = await resolverAviso("reprogramacion", new Date(result.anteriorUtc), async () => ({
          texto: `La cita de ${await cliente()} pasó al ${result.label}.`,
          profesionalId: (await leerCita())?.profesional?.id ?? null,
        }));
        return Response.json({ ok: true, label: result.label, aviso, ...extra });
      }
      case "cancel": {
        await cancelBooking({
          organizationId: session.organizationId,
          bookingId: id,
        });
        const { aviso, extra } = await resolverAviso("cancelacion", null, async () => {
          const cita = await leerCita();
          return {
            texto: `Se canceló la cita de ${await cliente()} del ${await etiquetaDe(cita?.scheduledAtUtc ?? "")}.`,
            profesionalId: cita?.profesional?.id ?? null,
          };
        });
        return Response.json({ ok: true, aviso, ...extra });
      }
      case "reassign": {
        // `reassign` solo llega con la bandera (el esquema). Una cita sin
        // profesional (la agenda de hoy, o una de antes) no tiene a quién cambiar.
        const cita = await leerCita();
        if (!cita) return apiError(404, "not_found", "Cita no encontrada");
        if (!cita.profesional) {
          return apiError(422, "invalid_body", "Esta cita no tiene profesional: no hay a quién reasignar");
        }
        const { booking, profesionalAnterior } = await reasignarCita({
          organizationId: session.organizationId,
          bookingId: id,
          ...(body.data.profesionalId ? { profesionalId: body.data.profesionalId } : {}),
          ...(body.data.salaId ? { salaId: body.data.salaId } : {}),
        });
        const etiqueta = await etiquetaDe(booking.scheduledAt.toISOString());
        // Cambiar de sala es interno: solo un cambio de profesional se le avisa al paciente.
        const cambioProfesional = booking.profesionalId !== profesionalAnterior;
        const conModo = conProfesionales && (await modoProfesional(session.organizationId));
        if (!cambioProfesional) {
          return Response.json({ ok: true, label: etiqueta, ...(conModo ? { pendienteId: null } : {}) });
        }
        const { aviso, extra } = await resolverAviso("cambio_profesional", null, async () => {
          // El nombre del profesional nuevo sale de la cita ya cambiada.
          leida = undefined;
          const ahora = await leerCita();
          return {
            texto: `La cita de ${await cliente()} del ${etiqueta} ahora es con ${ahora?.profesional?.nombre ?? "otro profesional"}.`,
            profesionalId: ahora?.profesional?.id ?? booking.profesionalId,
          };
        });
        return Response.json({ ok: true, label: etiqueta, aviso, ...extra });
      }
      case "status": {
        // 075 — la cuenta del doctor corrige la asistencia (realizada ↔ no_show),
        // pero no reabre una cita que recepción canceló: eso se vuelve a agendar.
        // Para los demás roles `markBookingStatus` es el de antes de la 075.
        if (esSoloProfesional(session.role) && (await leerCita())?.status === "cancelada") {
          return apiError(409, "estado_incompatible", "Esta cita está cancelada: pídele a recepción que la vuelva a agendar.");
        }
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
