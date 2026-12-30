import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { labelInTz } from "@/lib/time/slots";
import { CONNECTOR_META, type ConnectorId } from "@/lib/agenda-connectors";
import {
  computeAvailability,
  findSlot,
  type AvailableSlot,
} from "@/server/agenda/availability";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import {
  clearOffers,
  esDeOtroServicio,
  findOffered,
  getOffers,
  replaceOffers,
  type OfferedSlot,
} from "@/server/agenda/offers";
import {
  bindConnector,
  markConnectorAuthError,
} from "@/server/agenda/connectors";
import { ConnectorError } from "@/server/agenda/connectors/types";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { publish } from "@/server/events/bus";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import {
  eventoIdDeCita,
  pideVideollamada,
  resolverModalidad,
} from "@/server/agenda/modalidad";
import { resolverSedeDeCita, sedesActivas } from "@/server/agenda/sede";
import { tituloDeCita } from "@/server/agenda/titulo";
import { huecosProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { fijarHabitualAlAsistir } from "@/server/agenda/profesionales/habitual";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { resolverRecursos, type RecursosDeCita } from "@/server/agenda/profesionales/reserva";
import { tomarTurnoDeAgenda } from "@/server/agenda/profesionales/turno";
import { servicioPredeterminado } from "@/server/agenda/profesionales/servicios";

/**
 * 015 — Ciclo de vida de la cita y las dos reglas INNEGOCIABLES:
 *
 *  1. Quien conduce la conversación (agente in-process o cerebro externo) solo
 *     puede reservar un instante que ya se ofreció a ESA conversación
 *     (`offered_slot`, comparación por epoch exacto).
 *  2. Al confirmar se re-valida el hueco y la base lo cierra con su índice
 *     único parcial; si se ocupó, se responde `slot_taken` con alternativas
 *     frescas y NO se crea nada. Nunca se confirma una reserva que no se creó.
 *
 * Y una regla de honestidad: la entrega de la reunión (el conector) corre
 * DESPUÉS de escribir la verdad del CRM y es best-effort. Si el proveedor está
 * caído, la cita se crea igual con el enlace pendiente — un tercero no puede
 * costarnos la conversión, ni hacernos prometer un enlace que no existe.
 */

export type BookingErrorCode =
  | "slot_taken"
  | "slot_not_offered"
  | "servicio_distinto"
  | "not_found"
  | "invalid";

/** 077 · A3 — Fijo: de qué servicio es la oferta lo dice `booking.ofertaVigente` del contexto. */
export const MENSAJE_SERVICIO_DISTINTO =
  "Ese horario se ofreció para otro servicio, no para el que mandas. " +
  "Vuelve a consultar los horarios con el servicio correcto.";

export class BookingError extends Error {
  code: BookingErrorCode;
  /**
   * Horarios para re-ofrecer. En `slot_taken` son alternativas frescas YA
   * registradas como la nueva oferta de la conversación; en `slot_not_offered`
   * y `servicio_distinto` es lo que sí se había ofrecido (la oferta no cambia).
   */
  slots: OfferedSlot[];

  constructor(
    code: BookingErrorCode,
    message: string,
    slots: OfferedSlot[] = []
  ) {
    super(message);
    this.name = "BookingError";
    this.code = code;
    this.slots = slots;
  }
}

type BookingRow = typeof schema.booking.$inferSelect;

export type BookingResult = {
  booking: BookingRow;
  meetingLink: string | null;
  linkPending: boolean;
  label: string;
  /**
   * 075 — con el modo por profesional: quién atiende, qué y dónde, para la
   * respuesta de la API. Ausente en una cita sin profesional.
   */
  recursos?: {
    agenda: { id: string; name: string };
    servicio: { id: string; name: string };
    lugar: { name: string; address: string | null; mapsUrl: string | null };
  };
};

/** Cuántas alternativas se devuelven cuando el hueco se ocupó. */
const FRESH_ALTERNATIVES = 3;

export async function createSessionBooking(input: {
  organizationId: string;
  startUtc: string;
  source: "manual" | "ai";
  /** Obligatoria en el camino conversacional; de ella sale el contacto. */
  conversationId?: string | null;
  /** Camino manual del operador. */
  contactId?: string | null;
  /** Descripción visible del evento. */
  notes?: string | null;
  /**
   * 069 — `true`/`false` explícitos ganan; omitido ⇒ el valor de la
   * organización. Solo con el conector Google (si no, 422).
   */
  includeGoogleMeet?: boolean | null;
  /** 069 — resumen del evento; vacío ⇒ «Cita — nombre». */
  title?: string | null;
  /** 069 — ubicación del evento. */
  location?: string | null;
  /** 070 — sede elegida; omitida ⇒ la del hilo, la del contacto o la predeterminada. */
  sedeId?: string | null;
  /** 070 — el paciente rechazó los recordatorios de esta cita. */
  sinRecordatorios?: boolean;
  /**
   * 075 — qué se agenda y con quién (solo el modo por profesional; con el modo
   * apagado se ignoran). Con `requireOffer` (el agente) los dos salen de la
   * oferta encontrada y estos campos no cuentan.
   */
  servicioId?: string | null;
  profesionalId?: string | null;
  /** 080 — la sala que eligió la persona que agenda (solo el modo por profesional). */
  salaId?: string | null;
  /**
   * 077 — solo con `requireOffer`; lo que el cerebro dice estar reservando. No
   * elige el servicio: si no es el de la oferta, `servicio_distinto`. Con el
   * modo por profesional apagado se ignora.
   */
  servicioEsperado?: string | null;
  /**
   * true ⇒ exige que el instante figure entre los ofrecidos a la conversación
   * (agente/bot). El operador elige de la disponibilidad que está viendo, así
   * que reserva sin oferta previa.
   */
  requireOffer: boolean;
  now?: Date;
}): Promise<BookingResult> {
  const db = getDb();
  const settings = await getSettings(input.organizationId);

  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }

  // 069: la modalidad se resuelve AQUÍ, una sola vez, antes de tocar nada: una
  // opción inválida no consume el horario ni crea cita.
  const modalidad = resolverModalidad({
    connector: settings.connector,
    explicita: input.includeGoogleMeet,
    predeterminadaOrg: settings.googleMeetPorDefecto,
  });
  if (!modalidad) {
    throw new BookingError(
      "invalid",
      "La opción de Google Meet solo aplica cuando el conector de la agenda es Google"
    );
  }

  // Contexto de la conversación: contacto y si es del Laboratorio.
  let isTest = false;
  let contactId = input.contactId ?? null;
  let contactName = "";
  if (input.conversationId) {
    const rows = await db
      .select({
        contactId: schema.conversation.contactId,
        isTest: schema.conversation.isTest,
      })
      .from(schema.conversation)
      .where(
        scoped(
          schema.conversation.organizationId,
          input.organizationId,
          eq(schema.conversation.id, input.conversationId)
        )
      )
      .limit(1);
    const conv = rows[0];
    if (!conv) throw new BookingError("not_found", "Conversación no encontrada");
    isTest = conv.isTest;
    contactId = contactId ?? conv.contactId;
  }

  if (!contactId) {
    throw new BookingError("invalid", "La cita necesita un contacto");
  }
  contactName = await getContactName(input.organizationId, contactId);

  // 070: antes de tocar la agenda — una sede inválida no consume el horario.
  const sedeId = await resolverSedeDeCita({
    organizationId: input.organizationId,
    explicita: input.sedeId,
    conversationId: input.conversationId,
    contactId,
  });

  // REGLA 1: solo se reserva lo que se ofreció.
  let oferta: OfferedSlot | null = null;
  let ofrecidas: OfferedSlot[] = [];
  if (input.requireOffer) {
    if (!input.conversationId) {
      throw new BookingError(
        "invalid",
        "Se necesita la conversación para validar la oferta"
      );
    }
    ofrecidas = await getOffers(input.organizationId, input.conversationId);
    oferta = findOffered(ofrecidas, input.startUtc);
    if (!oferta) {
      throw new BookingError(
        "slot_not_offered",
        "Ese horario no se ofreció en esta conversación",
        ofrecidas
      );
    }
  }

  // 075: con el modo por profesional, el agente reserva lo que se le ofreció
  // (servicio y profesional salen de la oferta, no del cuerpo) y el operador
  // lo que eligió. El modo apagado es la agenda de hoy, sin tocar nada.
  const porProfesional = await modoProfesional(input.organizationId, settings);
  // 077 · A3: y reserva lo que dice reservar. La oferta no se toca: sigue valiendo.
  if (porProfesional && oferta && esDeOtroServicio(oferta, input.servicioEsperado ?? null)) {
    throw new BookingError("servicio_distinto", MENSAJE_SERVICIO_DISTINTO, ofrecidas);
  }
  const servicioPedido = (input.requireOffer ? oferta?.servicioId : input.servicioId) ?? null;
  const profesionalPedido = (input.requireOffer ? oferta?.profesionalId : input.profesionalId) ?? null;
  // Para re-ofrecer tras un choque: el operador conserva al profesional que
  // pidió; el agente no fija ninguno (el choque pudo ser de ese profesional).
  const opcionesRefresco = porProfesional
    ? {
        now: input.now,
        servicioId: servicioPedido,
        profesionalId: input.requireOffer ? null : profesionalPedido,
        contactId,
      }
    : { now: input.now };

  const leadRows = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);

  // REGLA 2: el hueco debe seguir libre AHORA (primera mitad) y la base cierra
  // la carrera exacta al escribir (segunda mitad). 075: en el modo por
  // profesional un choque de la base (`23P01`, o un deadlock `40P01` entre las
  // dos restricciones de exclusión) NO significa que la hora esté perdida —
  // otro doctor u otra sala pueden seguir libres—, así que se vuelve a resolver
  // y se reintenta la escritura, a lo sumo `REINTENTOS_DE_CHOQUE` veces. Si ya
  // no hay hueco, o se agotan, `slot_taken` con alternativas.
  let recursos: RecursosDeCita | null = null;
  let inicioUtc: string;
  let booking: BookingRow;
  let reintentos = 0;
  // M5: en el modo por profesional, resolver y escribir van dentro del turno
  // de la organización (`turno.ts`): las reservas simultáneas pasan de una en
  // una y cada una ve lo que escribió la anterior. Es orden, no seguridad: la
  // carrera la siguen cerrando la base y los reintentos de abajo.
  const soltarTurno = porProfesional ? await tomarTurnoDeAgenda(input.organizationId) : null;
  try {
    for (;;) {
      if (porProfesional) {
        try {
          recursos = await resolverRecursos({
            organizationId: input.organizationId,
            startUtc: input.startUtc,
            servicioId: servicioPedido,
            profesionalId: profesionalPedido,
            salaId: input.salaId,
            sedeId,
            contactId,
            conversationId: input.conversationId,
            porAgente: input.requireOffer,
            now: input.now,
            settings,
          });
        } catch (err) {
          if (err instanceof BookingError && err.code === "slot_taken") {
            throw new BookingError(
              "slot_taken",
              err.message,
              await refreshOffer(input.organizationId, input.conversationId, opcionesRefresco)
            );
          }
          throw err;
        }
        inicioUtc = recursos.hueco.startUtc;
      } else {
        const slot = await findSlot(input.organizationId, input.startUtc, {
          now: input.now,
          settings,
        });
        if (!slot) {
          throw new BookingError(
            "slot_taken",
            "Ese horario ya no está disponible",
            await refreshOffer(input.organizationId, input.conversationId, {
              now: input.now,
            })
          );
        }
        inicioUtc = slot.startUtc;
      }

      try {
        const id = newId("booking");
        // Una cita de Google real nace con el evento por crear y con su identidad
        // idempotente ya asignada: si el proceso muere o la respuesta se pierde, el
        // reintento sabe qué evento buscar. Las de prueba jamás llegan al proveedor.
        const sincronizaGoogle = settings.connector === "google" && !isTest;
        const inserted = await db
          .insert(schema.booking)
          .values({
            id,
            organizationId: input.organizationId,
            kind: "session",
            source: input.source === "ai" ? "ai" : "manual",
            contactId,
            conversationId: input.conversationId ?? null,
            leadId: leadRows[0]?.id ?? null,
            scheduledAt: new Date(inicioUtc),
            horarioFijadoAt: new Date(),
            durationMinutes: recursos?.duracionMinutos ?? settings.slotMinutes,
            sedeId: recursos?.sedeId ?? sedeId,
            // 075: solo el modo por profesional escribe estas cuatro columnas.
            ...(recursos
              ? {
                  profesionalId: recursos.profesionalId,
                  salaId: recursos.salaId,
                  servicioId: recursos.servicioId,
                  limpiezaMinutos: recursos.limpiezaMinutos,
                }
              : {}),
            sinRecordatorios: input.sinRecordatorios ?? false,
            // Copia histórica: si el negocio cambia de conector, esta cita conserva
            // el que le tocó y sigue hablando con él al moverse o cancelarse.
            connector: settings.connector,
            isTest,
            notes: input.notes ?? null,
            incluyeGoogleMeet: modalidad.incluyeGoogleMeet,
            titulo: input.title?.trim() || null,
            ubicacion: input.location?.trim() || null,
            calendarSyncPending: sincronizaGoogle,
            externalEventId: sincronizaGoogle ? eventoIdDeCita(id) : null,
          })
          .returning();
        booking = inserted[0]!;
        break;
      } catch (err) {
        // La escritura que falló no creó nada: reintentarla no duplica la cita.
        if (porProfesional && esChoqueDeRecursos(err) && reintentos < REINTENTOS_DE_CHOQUE) {
          reintentos++;
          continue;
        }
        // La llave única cierra la carrera exacta. Dos confirmaciones simultáneas
        // del mismo instante — la perdedora sale por aquí, sin cita creada.
        // 075: `23P01` es la restricción de exclusión (profesional o sala ya
        // ocupados) y `40P01` un deadlock entre las dos: la misma respuesta que
        // la llave única de hoy, nunca un 500.
        if (isUniqueViolation(err) || esChoqueDeRecursos(err)) {
          throw new BookingError(
            "slot_taken",
            "Ese horario acaba de ocuparse",
            await refreshOffer(input.organizationId, input.conversationId, opcionesRefresco)
          );
        }
        throw err;
      }
    }
  } finally {
    soltarTurno?.();
  }

  // La oferta cumplió su propósito.
  if (input.conversationId) {
    await clearOffers(input.organizationId, input.conversationId).catch(
      (err) => {
        console.warn(`[agenda] no pude limpiar la oferta: ${err}`);
      }
    );
  }

  // Efectos secundarios: ninguno puede revertir la cita.
  const delivered = await deliverMeeting(booking, settings, contactName);
  await advanceLeadStage(
    input.organizationId,
    contactId,
    input.source === "ai" ? "bot" : "dueno"
  ).catch((err) => {
    console.warn(`[agenda] avance de etapa falló: ${err}`);
  });

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });

  return {
    booking: delivered,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: recursos ? recursos.hueco.label : labelInTz(inicioUtc, settings.timezone),
    ...(recursos ? { recursos: await recursosParaRespuesta(input.organizationId, recursos) } : {}),
  };
}

export async function createBlock(input: {
  organizationId: string;
  startUtc: string;
  durationMinutes: number;
  notes?: string | null;
  /** 075 — la ausencia de un profesional, o la sala fuera de servicio. */
  profesionalId?: string | null;
  salaId?: string | null;
  /** 078 — la serie o el grupo de «No atiende» con que se guardó. */
  serieFechaId?: string | null;
}): Promise<BookingRow> {
  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }
  const db = getDb();
  try {
    const inserted = await db
      .insert(schema.booking)
      .values({
        id: newId("booking"),
        organizationId: input.organizationId,
        kind: "block",
        source: "manual",
        scheduledAt: new Date(input.startUtc),
        durationMinutes: input.durationMinutes,
        notes: input.notes ?? null,
        profesionalId: input.profesionalId ?? null,
        salaId: input.salaId ?? null,
        serieFechaId: input.serieFechaId ?? null,
      })
      .returning();
    const block = inserted[0]!;
    publish(input.organizationId, {
      type: "booking.updated",
      data: { bookingId: block.id },
    });
    return block;
  } catch (err) {
    if (isUniqueViolation(err) || esChoqueDeRecursos(err)) {
      throw new BookingError("slot_taken", "Ese horario ya está ocupado");
    }
    throw err;
  }
}

export async function rescheduleBooking(input: {
  organizationId: string;
  bookingId: string;
  startUtc: string;
  now?: Date;
  /**
   * 075 — mover Y cambiar de profesional. Omitido (o `null`) ⇒ el de la cita.
   * Solo cuenta para una cita que ya tiene profesional.
   */
  profesionalId?: string | null;
}): Promise<BookingResult & { anteriorUtc: string }> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") {
    throw new BookingError("invalid", "La cita está cancelada");
  }

  const settings = await getSettings(input.organizationId);

  // 075: una cita con profesional se mueve con el motor nuevo; una de antes
  // (sin profesional), o con el modo apagado, por el camino de hoy.
  const conMotorNuevo =
    booking.kind === "session" &&
    Boolean(booking.profesionalId) &&
    (await modoProfesional(input.organizationId, settings));
  // Si quien la atendía ya no atiende y nadie pidió otro, vale cualquier
  // apto (`null`), no el suyo.
  const profesionalAlMover = conMotorNuevo
    ? input.profesionalId ??
      ((await profesionalActivo(input.organizationId, booking.profesionalId!)) ? booking.profesionalId : null)
    : null;

  let recursos: RecursosDeCita | null = null;
  let inicioUtc: string;
  let etiqueta: string;
  let next: BookingRow;
  let reintentos = 0;
  // M5: como al crear, con el motor nuevo se resuelve y se escribe dentro del
  // turno de la organización.
  const soltarTurno = conMotorNuevo ? await tomarTurnoDeAgenda(input.organizationId) : null;
  try {
    for (;;) {
      if (conMotorNuevo) {
        recursos = await resolverRecursos({
          organizationId: input.organizationId,
          startUtc: input.startUtc,
          servicioId: booking.servicioId,
          profesionalId: profesionalAlMover,
          sedeId: booking.sedeId,
          contactId: booking.contactId ?? "",
          conversationId: booking.conversationId,
          porAgente: false,
          excludeBookingId: booking.id,
          duracionMinutos: booking.durationMinutes,
          now: input.now,
          settings,
        });
        inicioUtc = recursos.hueco.startUtc;
        etiqueta = recursos.hueco.label;
      } else {
        // excludeBookingId: la propia cita no debe bloquearse a sí misma.
        const slot = await findSlot(input.organizationId, input.startUtc, {
          excludeBookingId: booking.id,
          now: input.now,
          settings,
        });
        if (!slot) {
          throw new BookingError("slot_taken", "Ese horario ya no está disponible");
        }
        inicioUtc = slot.startUtc;
        etiqueta = labelInTz(slot.startUtc, settings.timezone);
      }

      try {
        const updated = await db
          .update(schema.booking)
          .set({
            scheduledAt: new Date(inicioUtc),
            horarioFijadoAt: new Date(),
            updatedAt: new Date(),
            ...(recursos
              ? {
                  profesionalId: recursos.profesionalId,
                  salaId: recursos.salaId,
                  sedeId: recursos.sedeId,
                  limpiezaMinutos: recursos.limpiezaMinutos,
                }
              : {}),
          })
          .where(eq(schema.booking.id, booking.id))
          .returning();
        next = updated[0]!;
        break;
      } catch (err) {
        // 075: como al crear, un choque de la base no es una hora perdida:
        // se vuelve a resolver (la propia cita sigue excluida) y se reintenta.
        if (conMotorNuevo && esChoqueDeRecursos(err) && reintentos < REINTENTOS_DE_CHOQUE) {
          reintentos++;
          continue;
        }
        if (isUniqueViolation(err) || esChoqueDeRecursos(err)) {
          throw new BookingError("slot_taken", "Ese horario acaba de ocuparse");
        }
        throw err;
      }
    }
  } finally {
    soltarTurno?.();
  }

  // Mover la reunión en el proveedor conserva el enlace: es la MISMA reunión,
  // en otra hora. Un fallo aquí no deshace nada — el enlace anterior sigue
  // sirviendo en la práctica.
  // Con el evento aún por confirmar no hay nada que mover: el reintento de la
  // sincronización ya lo crea (o lo recupera) en la hora nueva.
  if (next.externalRef) {
    await withConnector(next, settings, async (conn, externalRef) => {
      await conn.updateMeeting(externalRef, {
        startUtc: inicioUtc,
        durationMinutes: next.durationMinutes,
        timezone: settings.timezone,
      });
    });
  }

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: next.id },
  });
  // 075: mover Y cambiar de doctor (o de consultorio) deja el título del evento
  // diciendo lo viejo, igual que antes de T61 al reasignar: se pone al día, sin
  // esperarlo (nunca lanza, y una cita de prueba o sin evento no llega al conector).
  if (recursos && (next.profesionalId !== booking.profesionalId || next.salaId !== booking.salaId)) {
    void sincronizarTituloDeCita(input.organizationId, next.id);
  }
  return {
    booking: next,
    meetingLink: next.meetingLink,
    linkPending: next.linkPending,
    label: etiqueta,
    anteriorUtc: booking.scheduledAt.toISOString(),
    ...(recursos ? { recursos: await recursosParaRespuesta(input.organizationId, recursos) } : {}),
  };
}

/**
 * Reprograma la PRÓXIMA cita activa de la conversación. Es el camino del
 * agente: mover una cita no debería obligar a pausar la IA y pasarle el
 * problema a un humano.
 */
export async function rescheduleForConversation(input: {
  organizationId: string;
  conversationId: string;
  startUtc: string;
  now?: Date;
}): Promise<BookingResult> {
  const db = getDb();
  const now = input.now ?? new Date();

  const convRows = await db
    .select({ contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        input.organizationId,
        eq(schema.conversation.id, input.conversationId)
      )
    )
    .limit(1);
  const conv = convRows[0];
  if (!conv) throw new BookingError("not_found", "Conversación no encontrada");

  // Mismas reglas que al crear: el instante nuevo tiene que haberse ofrecido.
  const offers = await getOffers(input.organizationId, input.conversationId);
  const oferta = findOffered(offers, input.startUtc);
  if (!oferta) {
    throw new BookingError(
      "slot_not_offered",
      "Ese horario no se ofreció en esta conversación",
      offers
    );
  }

  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.contactId, conv.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(1);

  const target = rows[0];
  if (!target) {
    throw new BookingError("not_found", "No hay una cita activa que mover");
  }

  let result: BookingResult;
  try {
    result = await rescheduleBooking({
      organizationId: input.organizationId,
      bookingId: target.id,
      startUtc: input.startUtc,
      now: input.now,
      // 075: la cita toma el profesional de la oferta que se aceptó.
      profesionalId: oferta.profesionalId,
    });
  } catch (err) {
    // 075: con el modo por profesional, un choque al mover lleva alternativas
    // (las del mismo servicio, ya guardadas como la nueva oferta). Con una cita
    // de antes, o con el modo apagado, sigue sin ellas, como hoy.
    if (
      err instanceof BookingError &&
      err.code === "slot_taken" &&
      err.slots.length === 0 &&
      target.kind === "session" &&
      target.profesionalId &&
      (await modoProfesional(input.organizationId))
    ) {
      throw new BookingError(
        "slot_taken",
        err.message,
        await refreshOffer(input.organizationId, input.conversationId, {
          now: input.now,
          servicioId: target.servicioId,
          profesionalId: null,
          contactId: conv.contactId,
          excludeBookingId: target.id,
          duracionMinutos: target.durationMinutes,
        })
      );
    }
    throw err;
  }
  await clearOffers(input.organizationId, input.conversationId).catch(() => {});
  return result;
}

/** Idempotente: cancelar una cita ya cancelada no falla ni cambia nada. */
export async function cancelBooking(input: {
  organizationId: string;
  bookingId: string;
}): Promise<void> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") return;

  await db
    .update(schema.booking)
    .set({ status: "cancelada", calendarSyncPending: false, updatedAt: new Date() })
    .where(scoped(schema.booking.organizationId, input.organizationId, eq(schema.booking.id, booking.id)));

  const settings = await getSettings(input.organizationId);
  await withConnector(booking, settings, async (conn, externalRef) => {
    await conn.deleteMeeting(externalRef);
  });

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

export async function markBookingStatus(input: {
  organizationId: string;
  bookingId: string;
  status: "realizada" | "no_show";
}): Promise<void> {
  const db = getDb();
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  try {
    await db
      .update(schema.booking)
      .set({ status: input.status, updatedAt: new Date() })
      .where(eq(schema.booking.id, booking.id));
  } catch (err) {
    // Reactivar a `realizada` un instante que otra cita ya ocupa.
    if (isUniqueViolation(err) || esChoqueDeRecursos(err)) {
      throw new BookingError("slot_taken", "Ese horario ya está ocupado");
    }
    throw err;
  }
  // 075: quien asistió pasa a ser el profesional habitual. No puede tumbar la
  // acción: la cita ya quedó marcada.
  if (input.status === "realizada") {
    await fijarHabitualAlAsistir(input.organizationId, booking.id).catch((e) =>
      console.warn("[075] habitual", e)
    );
  }
  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

/**
 * Reintenta la entrega de una cita que quedó sin enlace (o sin evento en
 * Calendar) porque el proveedor falló. Habla con el conector con el que NACIÓ
 * la cita, no con el activo, y reutiliza el evento que ya existe: nunca crea un
 * segundo.
 *
 * Sin esto, un hipo del proveedor sería una pérdida silenciosa que nadie
 * repara — que es exactamente lo que pasa hoy en el fork.
 */
export async function retryMeetingLink(input: {
  organizationId: string;
  bookingId: string;
}): Promise<BookingResult> {
  return reintentarEntrega(input, (b) => b.linkPending || b.calendarSyncPending,
    "Esta cita no tiene un enlace pendiente");
}

/** 069 — Reintenta crear el EVENTO de Calendar que falló (con o sin Meet). */
export async function retryCalendarSync(input: {
  organizationId: string;
  bookingId: string;
}): Promise<BookingResult> {
  return reintentarEntrega(input, (b) => b.calendarSyncPending,
    "Esta cita no tiene la sincronización con Calendar pendiente");
}

async function reintentarEntrega(
  input: { organizationId: string; bookingId: string },
  elegible: (b: BookingRow) => boolean,
  mensaje: string
): Promise<BookingResult> {
  const settings = await getSettings(input.organizationId);
  const delivered = await getDb().transaction(async (tx) => {
    const [booking] = await tx.select().from(schema.booking)
      .where(scoped(schema.booking.organizationId, input.organizationId, eq(schema.booking.id, input.bookingId)))
      .for("update");
    if (!booking) throw new BookingError("not_found", "Cita no encontrada");
    if (!elegible(booking) || booking.status === "cancelada") {
      throw new BookingError("invalid", mensaje);
    }
    const contactName = booking.contactId ? await getContactName(input.organizationId, booking.contactId) : "";
    return deliverMeeting(booking, settings, contactName, tx);
  });

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });
  return {
    booking: delivered,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: labelInTz(delivered.scheduledAt.toISOString(), settings.timezone),
  };
}

/**
 * Crea la reunión en el proveedor y la guarda en la cita.
 *
 * SANDBOX: una cita del Laboratorio jamás llega a un conector. La aserción va
 * aquí, ANTES de resolver cuál es, para que valga igual para todos — hoy y
 * para el que agregue un fork mañana.
 */
async function deliverMeeting(
  booking: BookingRow,
  settings: CalendarSettings,
  contactName: string,
  db: TransaccionEquipo | ReturnType<typeof getDb> = getDb()
): Promise<BookingRow> {
  if (booking.isTest) return booking;
  const connectorId = (booking.connector ?? settings.connector) as ConnectorId;
  const esGoogle = connectorId === "google";
  // 069: «enlace pendiente» solo existe para una cita que pidió videollamada.
  const pideVideo = pideVideollamada(booking, settings.connector);

  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );

    // Si la cita YA tiene reunión, esto es un reintento: se vuelve a leer, no
    // se crea otra. Sin esta rama, reintentar el enlace de un evento de Google
    // dejaría al dueño con dos citas en su calendario.
    let meeting: { externalId: string | null; joinUrl: string | null };
    if (booking.externalRef && !(pideVideo && conn.refreshMeeting)) {
      // Evento ya sincronizado y nada que leer (sin Meet, o conector sin lectura).
      meeting = { externalId: booking.externalRef, joinUrl: booking.meetingLink };
    } else if (booking.externalRef && conn.refreshMeeting) {
      meeting = await conn.refreshMeeting(booking.externalRef);
    } else {
      meeting = await conn.createMeeting({
        topic: await tituloDelEvento(booking, contactName),
        startUtc: booking.scheduledAt.toISOString(),
        durationMinutes: booking.durationMinutes,
        timezone: settings.timezone,
        notes: booking.notes ?? undefined,
        location: booking.ubicacion ?? undefined,
        eventId: esGoogle ? booking.externalEventId ?? undefined : undefined,
        includeConference: esGoogle ? pideVideo : undefined,
      });
    }

    return await persistDelivery(booking, {
      externalRef: meeting.externalId ?? booking.externalRef,
      meetingLink: meeting.joinUrl,
      // Un conector que promete enlace por cita y no lo trajo todavía deja la
      // cita "sin enlace" — reintentable. `enlace-fijo` sin sala configurada,
      // y una cita de Google sin Meet, en cambio, no tienen nada pendiente.
      linkPending: pideVideo && CONNECTOR_META[connectorId].perBookingLink && !meeting.joinUrl,
      calendarSyncPending: false,
    }, db);
  } catch (err) {
    console.warn(
      `[agenda] el conector ${connectorId} no pudo entregar la reunión: ${err}`
    );
    if (err instanceof ConnectorError && err.isAuthError) {
      await markConnectorAuthError(booking.organizationId, connectorId).catch(
        () => {}
      );
    }
    // La cita ya existe y se queda. Se conserva la referencia externa si ya la
    // había, para que el reintento sepa que no debe crear otra reunión. El
    // estado de Calendar (falta el evento) y el del enlace (falta el Meet) son
    // independientes: una cita sin Meet puede faltar de sincronizar sin tener
    // jamás un enlace pendiente.
    return await persistDelivery(booking, {
      externalRef: booking.externalRef,
      meetingLink: booking.meetingLink,
      linkPending: pideVideo,
      calendarSyncPending: esGoogle && !booking.externalRef,
    }, db);
  }
}

/**
 * 070 — El evento se llama igual que la cita en Citas, con la sede de la cita.
 * 075 — y con su servicio, su profesional y su sala (cada uno solo si la cita
 * lo tiene: las de antes y las del modo apagado salen como siempre).
 */
async function tituloDelEvento(booking: BookingRow, contactName: string): Promise<string> {
  const { sede, profesional, sala, servicio } = schema;
  const org = booking.organizationId;
  const nombreDe = async (
    id: string | null,
    tabla: typeof sede | typeof profesional | typeof sala | typeof servicio
  ): Promise<string | null> => {
    if (!id) return null;
    const [fila] = await getDb()
      .select({ nombre: tabla.nombre })
      .from(tabla)
      .where(scoped(tabla.organizationId, org, eq(tabla.id, id)))
      .limit(1);
    return fila?.nombre ?? null;
  };
  const [activas, sedeNombre, profesionalNombre, salaNombre, servicioNombre] = await Promise.all([
    sedesActivas(org),
    nombreDe(booking.sedeId, sede),
    nombreDe(booking.profesionalId ?? null, profesional),
    nombreDe(booking.salaId ?? null, sala),
    nombreDe(booking.servicioId ?? null, servicio),
  ]);
  return tituloDeCita({
    titulo: booking.titulo,
    contactName,
    sedeNombre,
    mostrarSede: activas.length > 1,
    servicioNombre,
    profesionalNombre,
    salaNombre,
  });
}

/**
 * 075 — Al reasignar (profesional o sala) el título del evento externo debe
 * decir lo nuevo: hoy solo se escribe al crear. Lee la cita ya guardada,
 * calcula el mismo título que Citas y se lo manda al conector con la hora y la
 * duración de siempre.
 *
 * Best-effort, como todo efecto sobre un proveedor: NUNCA lanza (una caída de
 * Google no deshace una reasignación ya guardada). Una cita del Laboratorio no
 * llega ni a resolver el conector; sin evento externo —enlace fijo, o un
 * evento de Google aún por confirmar, que el reintento crea ya con el título
 * vigente— no hay nada que actualizar.
 */
export async function sincronizarTituloDeCita(
  organizationId: string,
  bookingId: string
): Promise<void> {
  try {
    const [booking] = await getDb()
      .select()
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.id, bookingId)
        )
      )
      .limit(1);
    if (!booking || booking.isTest || !booking.externalRef) return;

    const settings = await getSettings(organizationId);
    const contactName = booking.contactId
      ? await getContactName(organizationId, booking.contactId)
      : "";
    const topic = await tituloDelEvento(booking, contactName);
    await withConnector(booking, settings, async (conn, externalRef) => {
      await conn.updateMeeting(externalRef, {
        topic,
        startUtc: booking.scheduledAt.toISOString(),
        durationMinutes: booking.durationMinutes,
        timezone: settings.timezone,
      });
    });
  } catch (e) {
    console.warn("[075] titulo", e);
  }
}

async function persistDelivery(
  booking: Pick<BookingRow, "id" | "organizationId">,
  values: {
    externalRef: string | null;
    meetingLink: string | null;
    linkPending: boolean;
    calendarSyncPending: boolean;
  },
  db: TransaccionEquipo | ReturnType<typeof getDb>
): Promise<BookingRow> {
  const rows = await db
    .update(schema.booking)
    .set({
      ...values,
      linkNeedsDelivery: sql`${schema.booking.linkNeedsDelivery} or ${schema.booking.linkPending} or ${values.linkPending}`,
      updatedAt: new Date(),
    })
    .where(scoped(schema.booking.organizationId, booking.organizationId, eq(schema.booking.id, booking.id)))
    .returning();
  return rows[0]!;
}

/**
 * Corre un efecto sobre el proveedor de una cita ya creada (mover, borrar).
 * Best-effort y con el mismo guardarraíl de sandbox. Sin `external_ref` no hay
 * nada que mover: el conector no generó reunión (p. ej. el enlace fijo).
 */
async function withConnector(
  booking: BookingRow,
  settings: CalendarSettings,
  run: (
    conn: Awaited<ReturnType<typeof bindConnector>>,
    externalRef: string
  ) => Promise<void>
): Promise<void> {
  if (booking.isTest) return;
  const connectorId = (booking.connector ?? settings.connector) as ConnectorId;
  // Una cita de Google con el evento por confirmar (respuesta perdida) puede
  // tenerlo ya creado bajo su identidad idempotente: cancelar debe borrarlo.
  const externalRef =
    booking.externalRef ??
    (connectorId === "google" && booking.calendarSyncPending ? booking.externalEventId : null);
  if (!externalRef) return;
  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );
    await run(conn, externalRef);
  } catch (err) {
    console.warn(`[agenda] efecto en ${connectorId} falló: ${err}`);
    if (err instanceof ConnectorError && err.isAuthError) {
      await markConnectorAuthError(booking.organizationId, connectorId).catch(
        () => {}
      );
    }
  }
}

/**
 * Alternativas frescas para re-ofrecer. Si hay conversación, quedan
 * REGISTRADAS como su nueva oferta: el cliente puede aceptar una de inmediato
 * y la validación seguirá siendo válida.
 */
async function refreshOffer(
  organizationId: string,
  conversationId: string | null | undefined,
  opts: {
    now?: Date;
    /**
     * 075 — con el modo por profesional, un `servicioId` (o `null` ⇒ el que se
     * agenda por defecto) pide las alternativas al motor nuevo: las mismas
     * horas de ese servicio, con quién y dónde. Sin él, las de hoy.
     */
    servicioId?: string | null;
    /** 075 — el profesional que se pidió: las alternativas son solo de él. */
    profesionalId?: string | null;
    contactId?: string;
    /** 075 — al mover: la propia cita cuenta como libre y se respeta su duración. */
    excludeBookingId?: string;
    duracionMinutos?: number;
  }
): Promise<OfferedSlot[]> {
  let offers: OfferedSlot[] = [];
  try {
    const settings = opts.servicioId !== undefined ? await getSettings(organizationId) : null;
    if (settings && (await modoProfesional(organizationId, settings))) {
      const servicioId = opts.servicioId ?? (await servicioPredeterminado(organizationId))?.id ?? null;
      if (!servicioId) return [];
      const { huecos } = await huecosProfesional(organizationId, {
        servicioId,
        profesionalId: opts.profesionalId ?? null,
        contactId: opts.contactId ?? null,
        conversationId: conversationId ?? null,
        excludeBookingId: opts.excludeBookingId,
        duracionMinutos: opts.duracionMinutos,
        now: opts.now,
        settings,
      });
      offers = huecos.slice(0, FRESH_ALTERNATIVES).map((h) => ({
        startUtc: h.startUtc,
        label: h.label,
        profesionalId: h.profesional.id,
        servicioId,
        sedeId: h.sede.id,
      }));
    } else {
      const fresh: AvailableSlot[] = (
        await computeAvailability(organizationId, { now: opts.now })
      ).slice(0, FRESH_ALTERNATIVES);
      offers = fresh.map((s) => ({ startUtc: s.startUtc, label: s.label }));
    }
  } catch (err) {
    console.warn(`[agenda] no pude calcular alternativas: ${err}`);
    return [];
  }
  if (conversationId && offers.length > 0) {
    await replaceOffers(organizationId, conversationId, offers).catch((err) => {
      console.warn(`[agenda] no pude registrar la nueva oferta: ${err}`);
    });
  }
  return offers;
}

/**
 * 075 — Con quién, qué y dónde, para la respuesta de la API (contrato § 1.3).
 * Corre DESPUÉS de crear o mover la cita: un fallo al leer el nombre del
 * servicio o la dirección de la sede no puede tumbar una cita que ya existe,
 * así que cae a lo que el motor ya sabía (la dirección y el enlace, en `null`).
 */
async function recursosParaRespuesta(
  organizationId: string,
  recursos: RecursosDeCita
): Promise<NonNullable<BookingResult["recursos"]>> {
  const respuesta = {
    agenda: { id: recursos.profesionalId, name: recursos.hueco.profesional.nombre },
    servicio: { id: recursos.servicioId, name: "" },
    lugar: { name: recursos.hueco.sede.nombre, address: null as string | null, mapsUrl: null as string | null },
  };
  try {
    const { servicio, sede } = schema;
    const db = getDb();
    const [[elServicio], [laSede]] = await Promise.all([
      db.select({ nombre: servicio.nombre }).from(servicio)
        .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, recursos.servicioId))).limit(1),
      db.select({ nombre: sede.nombre, direccion: sede.direccion, mapsUrl: sede.mapsUrl }).from(sede)
        .where(scoped(sede.organizationId, organizationId, eq(sede.id, recursos.sedeId))).limit(1),
    ]);
    if (elServicio) respuesta.servicio.name = elServicio.nombre;
    if (laSede) {
      respuesta.lugar = { name: laSede.nombre, address: laSede.direccion ?? null, mapsUrl: laSede.mapsUrl ?? null };
    }
  } catch (err) {
    console.warn(`[agenda] no pude leer el servicio y la sede de la respuesta: ${err}`);
  }
  return respuesta;
}

/** 075 — ¿el profesional de una cita sigue atendiendo? */
async function profesionalActivo(organizationId: string, profesionalId: string): Promise<boolean> {
  const { profesional } = schema;
  const [fila] = await getDb()
    .select({ activo: profesional.activo })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, profesionalId)))
    .limit(1);
  return fila?.activo === true;
}

async function getOwnBooking(
  organizationId: string,
  bookingId: string
): Promise<BookingRow> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.id, bookingId)
      )
    )
    .limit(1);
  if (!rows[0]) throw new BookingError("not_found", "Cita no encontrada");
  return rows[0];
}

async function getContactName(
  organizationId: string,
  contactId: string
): Promise<string> {
  const db = getDb();
  const rows = await db
    .select({ name: schema.contact.name })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    )
    .limit(1);
  return rows[0]?.name ?? "";
}

/**
 * El lead avanza a la siguiente etapa abierta al agendar — solo hacia adelante,
 * nunca retrocede.
 *
 * Pasa por `moveLeadToStage`, la única puerta que puede escribir `stage_id`:
 * mover el lead y registrar el movimiento en la bitácora son la misma
 * operación. Escribir el UPDATE aquí no truena, solo hace que las gráficas
 * mientan meses después — y hay un test de vigilancia que lo impide.
 */
async function advanceLeadStage(
  organizationId: string,
  contactId: string,
  source: "bot" | "dueno"
): Promise<void> {
  const db = getDb();
  const leads = await db
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);
  const lead = leads[0];
  if (!lead) return;

  const stages = await db
    .select({
      id: schema.pipelineStage.id,
      position: schema.pipelineStage.position,
      kind: schema.pipelineStage.kind,
    })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, organizationId))
    .orderBy(asc(schema.pipelineStage.position));

  const currentIdx = stages.findIndex((s) => s.id === lead.stageId);
  if (currentIdx < 0) return;
  const nextOpen = stages.find((s, i) => i > currentIdx && s.kind === "open");
  if (!nextOpen) return; // ya está en la última etapa abierta (o en un ancla)

  await moveLeadToStage({
    organizationId,
    leadId: lead.id,
    toStageId: nextOpen.id,
    source,
    extra: { lastActivityAt: new Date() },
  });
}

/** Citas que ocupan agenda de verdad. */
export const ACTIVE_STATUSES = ["agendada", "realizada"] as const;

/** ¿Hay alguna cita activa para este contacto? Lo usa el agente. */
export async function hasActiveBooking(
  organizationId: string,
  contactId: string,
  now = new Date()
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.kind, "session"),
          inArray(schema.booking.status, [...ACTIVE_STATUSES]),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** 23505 = unique_violation de Postgres. */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (code === "23505") return true;
  // Drizzle envuelve el error del driver: el código real viaja en `cause`.
  const cause = (err as { cause?: unknown }).cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === "23505"
  );
}

/** Un código de error de Postgres, venga en el error o en su `cause` (Drizzle lo envuelve). */
function tieneCodigo(err: unknown, codigo: string): boolean {
  if (typeof err !== "object" || err === null) return false;
  if ((err as { code?: unknown }).code === codigo) return true;
  const cause = (err as { cause?: unknown }).cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === codigo
  );
}

/**
 * 075 — Un choque con las restricciones de exclusión de la agenda por
 * profesional: `23P01` (profesional o sala ya ocupados) o `40P01` (deadlock:
 * dos escrituras simultáneas se esperaron entre las dos restricciones y la
 * base abortó a una). En los dos casos la escritura no dejó nada.
 */
function esChoqueDeRecursos(err: unknown): boolean {
  return tieneCodigo(err, "23P01") || tieneCodigo(err, "40P01");
}

/** Cuántas veces se vuelve a resolver y escribir tras un choque (además del primer intento). */
const REINTENTOS_DE_CHOQUE = 2;
