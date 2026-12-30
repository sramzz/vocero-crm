import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { parseRangeQuery } from "@/lib/time/calendar";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listBookings, listBookingsInRange } from "@/server/agenda/queries";
import { getSettings } from "@/server/agenda/settings";
import { recursosParaCalendario } from "@/server/agenda/profesionales/contexto";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { puedeConfigurarSede } from "@/server/agenda/profesionales/acceso";
import { obtenerSala } from "@/server/agenda/profesionales/salas";
import { esInstanteValido, MENSAJE_INSTANTE } from "@/server/agenda/profesionales/validacion";
import { BookingError, createBlock, createSessionBooking } from "@/server/agenda/service";
import { camposCitaShape } from "@/server/agenda/modalidad";
import { bookingErrorResponse, bookingPayload } from "@/server/agenda/http";
import {
  puedeOperarContactoCita,
  puedeOperarConversacionCita,
} from "@/server/agenda/acceso";

export const dynamic = "force-dynamic";

/**
 * 215 — Con `?from=AAAA-MM-DD&to=AAAA-MM-DD` (días del negocio, inclusivos,
 * máximo 92), TODAS las citas de ese rango para el calendario, en orden, más
 * lo que la pantalla necesita para pintarlas: `timezone`, `weeklyHours`,
 * `range` y `truncated` (tope de seguridad de 3 000).
 *
 * 075 — Con el modo por profesional encendido (la bandera Y el interruptor),
 * la respuesta con rango gana `recursos` (contrato § 3.5) y la consulta mira
 * 31 días atrás por las ausencias largas. Con cualquiera de los dos apagados
 * trae exactamente las mismas llaves de siempre.
 *
 * Sin parámetros responde EXACTAMENTE lo de siempre (`{ bookings }`, las
 * últimas 200): es lo que leen los guiones E2E de 015. Un rango que no cuadra
 * (uno solo de los dos, fecha inexistente, al revés o demasiado largo) es 422
 * `invalid_range`.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const url = new URL(req.url);
  const query = parseRangeQuery(url.searchParams.get("from"), url.searchParams.get("to"));
  if (!query.ok) return apiError(422, "invalid_range", query.message);
  if (!query.range) {
    const bookings = await listBookings(session.organizationId, session);
    return Response.json({ bookings });
  }

  const settings = await getSettings(session.organizationId);
  const porProfesional = await modoProfesional(session.organizationId, settings);
  const { bookings, truncated } = await listBookingsInRange(
    session.organizationId,
    query.range,
    session,
    settings,
    porProfesional ? { bloqueosLargos: true } : undefined
  );
  return Response.json({
    bookings,
    timezone: settings.timezone,
    weeklyHours: settings.weeklyHours,
    range: query.range,
    truncated,
    ...(porProfesional
      ? { recursos: await recursosParaCalendario(session.organizationId, session, settings, query.range) }
      : {}),
  });
});

const postSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("session"),
    contactId: z.string().min(1),
    conversationId: z.string().min(1).nullish(),
    startUtc: z.string().min(1),
    /** Descripción visible del evento de Calendar. */
    notes: z.string().nullish(),
    /** 070 — sede de la cita; omitida ⇒ la del hilo. El cerebro no la elige. */
    sedeId: z.string().min(1).nullish(),
    /** 075 — qué se agenda y con quién (solo el modo por profesional; si no, se ignoran). */
    servicioId: z.string().min(1).nullish(),
    profesionalId: z.string().min(1).nullish(),
    ...camposCitaShape,
  }),
  z.object({
    kind: z.literal("block"),
    startUtc: z.string().min(1),
    durationMinutes: z.number().int().min(5).max(600),
    notes: z.string().nullish(),
    /**
     * 075 — sala fuera de servicio. Solo cuenta con el modo por profesional
     * encendido (la bandera Y el interruptor); si no, se ignora.
     */
    salaId: z.string().min(1).nullish(),
  }),
]);

/**
 * 015 — El operador agenda o bloquea.
 *
 * Responde **201**, igual que la superficie del bot: el código de creación es
 * contrato, no un detalle.
 *
 * A diferencia del agente, el operador NO pasa por `offered_slot`: elige de la
 * disponibilidad que está viendo en pantalla. La re-validación y el candado
 * anti doble-booking sí aplican igual.
 */
export const POST = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  try {
    if (body.data.kind === "block") {
      const salaId = body.data.salaId ?? null;
      // 075: con `salaId` el permiso es el de la sede de esa sala (el
      // supervisor bloquea la suya); sin él —o con el modo apagado, que lo
      // ignora— sigue siendo solo el propietario, como siempre.
      if (salaId && (await modoProfesional(session.organizationId))) {
        // Un instante que Postgres no entiende (año 10000…) es 422, no un 500.
        if (!esInstanteValido(body.data.startUtc)) {
          return apiError(422, "invalid_body", `startUtc: ${MENSAJE_INSTANTE}`);
        }
        const sala = await obtenerSala(session.organizationId, salaId);
        if (!sala) return apiError(404, "not_found", "La sala no existe");
        if (!(await puedeConfigurarSede(session, sala.sedeId))) {
          return apiError(403, "forbidden", "No puedes bloquear una sala de otra sede");
        }
        if (!sala.activa) return apiError(422, "invalid_body", "Esa sala ya no está activa.");
        try {
          const block = await createBlock({
            organizationId: session.organizationId,
            startUtc: body.data.startUtc,
            durationMinutes: body.data.durationMinutes,
            notes: body.data.notes ?? null,
            salaId,
          });
          return Response.json({ booking: { id: block.id } }, { status: 201 });
        } catch (err) {
          if (err instanceof BookingError && err.code === "slot_taken") {
            return bookingErrorResponse(
              new BookingError("slot_taken", "Hay citas en esa sala a esa hora. Muévelas primero.")
            );
          }
          throw err;
        }
      }
      if (session.role !== "owner") {
        return apiError(403, "forbidden", "Solo el propietario puede crear bloqueos globales");
      }
      const block = await createBlock({
        organizationId: session.organizationId,
        startUtc: body.data.startUtc,
        durationMinutes: body.data.durationMinutes,
        notes: body.data.notes ?? null,
      });
      return Response.json({ booking: { id: block.id } }, { status: 201 });
    }

    if (!(await puedeOperarContactoCita(session, body.data.contactId))) {
      return apiError(404, "not_found", "Contacto no encontrado");
    }
    const conversationId = body.data.conversationId ?? null;
    if (
      conversationId &&
      !(await puedeOperarConversacionCita(session, conversationId, body.data.contactId))
    ) {
      return apiError(404, "not_found", "Conversación no encontrada");
    }

    const result = await createSessionBooking({
      organizationId: session.organizationId,
      contactId: body.data.contactId,
      conversationId,
      startUtc: body.data.startUtc,
      notes: body.data.notes ?? null,
      includeGoogleMeet: body.data.includeGoogleMeet,
      title: body.data.title,
      location: body.data.location,
      sedeId: body.data.sedeId,
      servicioId: body.data.servicioId,
      profesionalId: body.data.profesionalId,
      source: "manual",
      requireOffer: false,
    });
    return Response.json(
      { booking: { id: result.booking.id }, ...bookingPayload(result) },
      { status: 201 }
    );
  } catch (err) {
    return bookingErrorResponse(err);
  }
});
