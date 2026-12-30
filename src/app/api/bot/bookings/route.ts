import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  BookingError,
  createSessionBooking,
  rescheduleForConversation,
} from "@/server/agenda/service";
import { leerServicioEsperado } from "@/server/agenda/offers";
import { ofertaParaCerebro } from "@/server/agenda/profesionales/oferta-cerebro";
import { camposCitaShape } from "@/server/agenda/modalidad";
import { bookingErrorResponse, bookingPayload } from "@/server/agenda/http";
import { conErroresDelCerebro } from "@/server/bot/errores";

export const dynamic = "force-dynamic";

/**
 * 015 — Reservar y mover citas, para quien conduce la conversación.
 *
 * CONTRATO: crear responde **201**, mover responde **200**. No es purismo: en
 * un sistema real un cliente que validaba `status === 200` dejó a TODOS los
 * leads sin poder agendar durante horas, y los mocks no lo detectaron porque
 * respondían 200. Si escribes un cliente, acepta 2xx.
 *
 * Y el sobre del error va ANIDADO (`{"error":{"code":…}}`) con `slots` como
 * hermano: un mock con la forma plana escondió el camino de re-oferta durante
 * semanas en ese mismo sistema.
 */

const createSchema = z.object({
  conversationId: z.string().min(1),
  startUtc: z.string().min(1),
  /** Descripción visible del evento de Calendar. */
  notes: z.string().nullish(),
  /** 070 — `false` ⇒ el paciente no quiere recordatorios de esta cita; omitido ⇒ los recibe. */
  recordatoriosAceptados: z.boolean().optional(),
  /** 077 — no se valida: solo se lee. Ningún cuerpo que hoy vale pasa a ser un 422. */
  servicioId: z.unknown().optional(),
  ...camposCitaShape,
});

const rescheduleSchema = z.object({
  conversationId: z.string().min(1),
  startUtc: z.string().min(1),
});

export const POST = conErroresDelCerebro(async (req: Request) => {
  const gate = await guard(req);
  if ("response" in gate) return gate.response;

  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  try {
    const result = await createSessionBooking({
      organizationId: gate.organizationId,
      conversationId: body.data.conversationId,
      startUtc: body.data.startUtc,
      notes: body.data.notes ?? null,
      includeGoogleMeet: body.data.includeGoogleMeet,
      title: body.data.title,
      location: body.data.location,
      sinRecordatorios: body.data.recordatoriosAceptados === false,
      source: "ai",
      // 077: no elige el servicio (sale de la oferta); si no coincide, 409.
      servicioEsperado: leerServicioEsperado(body.data.servicioId),
      // La regla innegociable: el agente solo reserva lo que ya ofreció.
      requireOffer: true,
    });
    return Response.json(bookingPayload(result), { status: 201 });
  } catch (err) {
    return await errorParaCerebro(gate.organizationId, err);
  }
});

export const PATCH = conErroresDelCerebro(async (req: Request) => {
  const gate = await guard(req);
  if ("response" in gate) return gate.response;

  const body = await parseBody(req, rescheduleSchema);
  if (!body.ok) return body.response;

  try {
    const result = await rescheduleForConversation({
      organizationId: gate.organizationId,
      conversationId: body.data.conversationId,
      startUtc: body.data.startUtc,
    });
    // 200 y no 201: mover una cita no crea un recurso nuevo.
    return Response.json(bookingPayload(result));
  } catch (err) {
    return await errorParaCerebro(gate.organizationId, err);
  }
});

/**
 * 075 — El sobre de error de siempre, con las horas presentadas como las ve el
 * cerebro: `startUtc` y `label` (más `agenda` y `lugar` con el modo por
 * profesional), nunca los ids internos de la oferta guardada.
 */
async function errorParaCerebro(organizationId: string, err: unknown): Promise<Response> {
  if (!(err instanceof BookingError)) return bookingErrorResponse(err);
  return bookingErrorResponse(err, await ofertaParaCerebro(organizationId, err.slots));
}

/* Cancelar NO existe por esta superficie a propósito: esa decisión es del
 * dueño del negocio, no del agente. El camino es el handoff. */

type Gate = { organizationId: string } | { response: Response };

async function guard(req: Request): Promise<Gate> {
  if (!agendaEnabled()) return { response: agendaDisabledResponse() };
  const denied = requireBotKey(req);
  if (denied) return { response: denied };
  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return {
      response: apiError(409, "no_org", "La instancia aún no tiene organización"),
    };
  }
  return { organizationId };
}

