import { and, asc, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { SessionContext } from "@/lib/auth/session";
import { esSoloProfesional } from "@/lib/auth/roles";
import type { DateRange } from "@/lib/time/calendar";
import { addDaysISO, partsInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { filtroCitasDelActor, gestionaCitaSinChat, sedesGestionables } from "@/server/agenda/acceso";
import { puedeGestionarCitaEn, sedesDondeAgenda } from "@/server/agenda/profesionales/acceso";
import { sedesActivas } from "@/server/agenda/sede";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import { sedeDelTitulo, tituloDeCita } from "@/server/agenda/titulo";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { contactoOperable } from "@/server/trabajo/acceso";

/** 015 — Listado de citas para la UI, con la hora en la zona del negocio. */

export type BookingListItem = {
  id: string;
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  source: "manual" | "ai";
  scheduledAtUtc: string;
  durationMinutes: number;
  date: string;
  time: string;
  weekday: string;
  contact: { id: string; name: string } | null;
  conversationId: string | null;
  /** Con qué conector nació la entrega de esta cita. */
  connector: string | null;
  meetingLink: string | null;
  /** El proveedor falló al crear la reunión: se puede reintentar. */
  linkPending: boolean;
  linkNeedsDelivery?: boolean;
  /** 069 — modalidad efectiva (Google): true con Meet, false sin videollamada, null no aplica. */
  incluyeGoogleMeet: boolean | null;
  /** 069 — título, ubicación del evento; la descripción es `notes`. */
  titulo: string | null;
  ubicacion: string | null;
  /** 069 — falta crear el EVENTO en Calendar (independiente del enlace). */
  calendarSyncPending: boolean;
  /** 070 — sede de la cita; se nombra aunque ya esté retirada. */
  sede: { id: string; nombre: string } | null;
  /** 070 — el título para pintar: con « · Sede» si hay más de una activa. */
  tituloMostrado: string;
  /** 070 — la sede que `tituloMostrado` lleva agregada; null si no lleva ninguna. */
  sedeEnTitulo: string | null;
  /** 070 — hay más de una sede activa: solo entonces tiene sentido nombrarla. */
  variasSedes: boolean;
  /** 075 — `activo: false` ⇒ ya no atiende: la cita espera a que la pasen o la cancelen. */
  profesional: { id: string; nombre: string; activo: boolean } | null;
  sala: { id: string; nombre: string } | null;
  servicio: { id: string; nombre: string } | null;
  /** 075 — minutos de limpieza de la sala tras la cita (0 en una cita de antes). */
  limpiezaMinutos: number;
  /** 075 — el actor puede mover, reasignar y cancelar esta cita sin llevar el chat (`agenda.operar` sobre su sede). */
  puedoGestionar: boolean;
  linkDelivery?: {
    messageId: string | null;
    author: string | null;
    status: typeof schema.message.$inferSelect["status"];
    hasReceipts: boolean;
  } | null;
  reconnectGoogle?: boolean;
  canManageLink?: boolean;
  isTest: boolean;
  notes: string | null;
};

/** Tope del listado sin rango: el de siempre, que leen los guiones E2E. */
export const LIST_LIMIT = 200;

/**
 * 215 — Tope de una consulta por rango. No es un límite del producto (92 días
 * de un negocio con 30 citas diarias son 2 760): es el seguro contra una
 * respuesta de megas. Si se alcanza, la respuesta lo dice (`truncated`) en vez
 * de esconder citas como hacía el tope de 200.
 */
export const RANGE_LIMIT = 3000;

/**
 * Cuánto mira hacia atrás la consulta por rango. La API acepta bloqueos de
 * hasta 600 minutos: uno que empezó a las 20:00 del día anterior al rango
 * sigue ocupando su madrugada y la rejilla lo tiene que pintar.
 */
const LOOKBACK_MS = 24 * 3_600_000;

/**
 * 075 — Una ausencia («No atiende») dura hasta 31 días: con el modo por
 * profesional, un bloqueo que empezó hasta 31 días antes del rango puede
 * seguir ocupándolo. Solo los bloqueos; las citas siguen mirando 24 horas.
 */
const LOOKBACK_BLOQUEOS_MS = 31 * 24 * 3_600_000;

type Row = {
  booking: typeof schema.booking.$inferSelect;
  contactId: string | null;
  contactName: string | null;
  sede: { id: string; nombre: string } | null;
  /** 075 — lo que el `leftJoin` encuentra; las filas de antes no lo traen. */
  profesional?: { id: string; nombre: string; activo: boolean } | null;
  sala?: { id: string; nombre: string } | null;
  servicio?: { id: string; nombre: string } | null;
  envio: {
    id: string | null;
    status: typeof schema.message.$inferSelect["status"] | null;
    author: string | null;
  } | null;
  channel: typeof schema.conversation.$inferSelect["channel"] | null;
  estadoGoogle: typeof schema.googleCredentials.$inferSelect["status"] | null;
  puedeGestionar?: boolean;
};

function baseQuery(actor: SessionContext) {
  const { booking, contact, conversation, message, user, googleCredentials, sede, profesional, sala, servicio } = schema;
  const mensajeVisible = actor.politica["tramo.leer"] === "organizacion"
    ? sql`true` : tramoVisible(actor, message.tramoId);
  return getDb()
    .select({
      booking,
      contactId: contact.id,
      contactName: contact.name,
      sede: { id: sede.id, nombre: sede.nombre },
      profesional: { id: profesional.id, nombre: profesional.nombre, activo: profesional.activo },
      sala: { id: sala.id, nombre: sala.nombre },
      servicio: { id: servicio.id, nombre: servicio.nombre },
      envio: {
        id: sql<string | null>`case when ${mensajeVisible} then ${message.id} end`,
        status: message.status,
        author: sql<string | null>`case when ${mensajeVisible} then ${user.name} end`,
      },
      channel: conversation.channel,
      estadoGoogle: googleCredentials.status,
      puedeGestionar: sql<boolean>`case when ${booking.linkPending} or ${booking.linkNeedsDelivery} or ${booking.calendarSyncPending}
        then coalesce(${contactoOperable(actor, booking.contactId)}, false) else false end`,
    })
    .from(booking)
    .leftJoin(contact, and(eq(booking.contactId, contact.id), eq(booking.organizationId, contact.organizationId)))
    .leftJoin(sede, and(eq(booking.sedeId, sede.id), eq(booking.organizationId, sede.organizationId)))
    .leftJoin(profesional, and(eq(booking.profesionalId, profesional.id), eq(booking.organizationId, profesional.organizationId)))
    .leftJoin(sala, and(eq(booking.salaId, sala.id), eq(booking.organizationId, sala.organizationId)))
    .leftJoin(servicio, and(eq(booking.servicioId, servicio.id), eq(booking.organizationId, servicio.organizationId)))
    .leftJoin(conversation, and(eq(booking.conversationId, conversation.id), eq(booking.organizationId, conversation.organizationId)))
    .leftJoin(message, and(eq(booking.linkMessageId, message.id), eq(booking.organizationId, message.organizationId),
      eq(booking.conversationId, message.conversationId)))
    .leftJoin(user, eq(message.authorUserId, user.id))
    .leftJoin(googleCredentials, and(eq(booking.organizationId, googleCredentials.organizationId),
      eq(booking.connector, "google"),
      or(eq(booking.linkPending, true), eq(booking.calendarSyncPending, true))));
}

/** Con una sola sede activa nombrarla no distingue nada. Una lectura por petición. */
async function hayVariasSedes(organizationId: string): Promise<boolean> {
  return (await sedesActivas(organizationId)).length > 1;
}

/** Las últimas 200 citas: el listado de siempre, para quien no pide rango. */
export async function listBookings(
  organizationId: string,
  actor: SessionContext,
  settings?: CalendarSettings
): Promise<BookingListItem[]> {
  const resolved = settings ?? (await getSettings(organizationId));
  const filtro = await filtroCitasDelActor(actor);
  const rows = await baseQuery(actor)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        filtro
      )
    )
    .orderBy(desc(schema.booking.scheduledAt))
    .limit(LIST_LIMIT);
  const mostrarSede = await hayVariasSedes(organizationId);
  const gestionables = await sedesGestionables(actor);
  const dondeAgenda = await sedesDondeAgenda(actor);
  const delRol = esSoloProfesional(actor.role);
  return rows.map((r) => toListItem(r, resolved.timezone, mostrarSede, gestionables, delRol, dondeAgenda));
}

/** Detalle por URL: el mismo ámbito de lectura del calendario. */
export async function getBookingById(
  organizationId: string,
  bookingId: string,
  actor: SessionContext,
  settings?: CalendarSettings
): Promise<BookingListItem | null> {
  const resolved = settings ?? (await getSettings(organizationId));
  const filtro = await filtroCitasDelActor(actor);
  const rows = await baseQuery(actor)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.id, bookingId),
        filtro
      )
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return toListItem(
    row,
    resolved.timezone,
    await hayVariasSedes(organizationId),
    await sedesGestionables(actor),
    esSoloProfesional(actor.role),
    await sedesDondeAgenda(actor)
  );
}

/**
 * 215 — Las citas que TOCAN un rango de días en la zona del negocio, en orden.
 *
 * `from`/`to` son fechas de calendario inclusivas; el corte se hace a la
 * medianoche del negocio, no a la de UTC (con cortes en UTC, lo que pasa
 * después de las 18:00 en México caería en la columna del día siguiente).
 */
export async function listBookingsInRange(
  organizationId: string,
  range: DateRange,
  actor: SessionContext,
  settings?: CalendarSettings,
  opciones: { bloqueosLargos?: boolean } = {}
): Promise<{ bookings: BookingListItem[]; truncated: boolean }> {
  const resolved = settings ?? (await getSettings(organizationId));
  const tz = resolved.timezone;
  // Fechas ya validadas (`parseRangeQuery`): la conversión no puede fallar.
  const start = zonedWallClockToUtc(range.from, "00:00", tz)!;
  const end = zonedWallClockToUtc(addDaysISO(range.to, 1), "00:00", tz)!;

  // `bloqueosLargos` lo pide solo el modo por doctor encendido: con él, el
  // supervisor ve también las ausencias de los doctores de sus sedes.
  const filtro = await filtroCitasDelActor(actor, { ausenciasDeMisDoctores: opciones.bloqueosLargos === true });
  const rows = await baseQuery(actor)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        opciones.bloqueosLargos
          ? or(
              gte(schema.booking.scheduledAt, new Date(start.getTime() - LOOKBACK_MS)),
              and(
                eq(schema.booking.kind, "block"),
                gte(schema.booking.scheduledAt, new Date(start.getTime() - LOOKBACK_BLOQUEOS_MS))
              )
            )
          : gte(schema.booking.scheduledAt, new Date(start.getTime() - LOOKBACK_MS)),
        lt(schema.booking.scheduledAt, end),
        filtro
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(RANGE_LIMIT);

  // De lo que empezó el día anterior, solo lo que sigue ocupando el rango.
  const inRange = rows.filter(
    (r) =>
      r.booking.scheduledAt.getTime() + r.booking.durationMinutes * 60_000 >
      start.getTime()
  );
  const mostrarSede = await hayVariasSedes(organizationId);
  const gestionables = await sedesGestionables(actor);
  const dondeAgenda = await sedesDondeAgenda(actor);
  const delRol = esSoloProfesional(actor.role);
  return {
    bookings: inRange.map((r) => toListItem(r, tz, mostrarSede, gestionables, delRol, dondeAgenda)),
    truncated: rows.length === RANGE_LIMIT,
  };
}

/**
 * `gestionables`: las sedes donde el actor puede mover, reasignar y cancelar
 * (`sedesGestionables(actor)`, leída UNA vez por petición).
 * Sin él nadie gestiona: la regla de hoy.
 *
 * `paraProfesional` (075 · T51): el actor es la cuenta del doctor. Es el ÚNICO
 * sitio donde se decide, y lo que sale pasa por `citaParaElRol`.
 *
 * `dondeAgenda` (080 P4): las sedes donde el actor agenda (`sedesDondeAgenda`);
 * de esas gestiona también las citas sin conversación.
 */
export function toListItem(
  r: Row,
  timezone: string,
  mostrarSede: boolean,
  gestionables: "todas" | string[] = [],
  paraProfesional = false,
  dondeAgenda: "todas" | string[] = []
): BookingListItem {
  if (paraProfesional) {
    // El título se arma con el nombre del paciente: el nombre que se le
    // enseña al doctor también debe ser el del título.
    r = { ...r, contactName: r.contactName === null ? null : nombreParaElRol(r.contactName) };
  }
  const item = armarItem(r, timezone, mostrarSede, gestionables, dondeAgenda);
  return paraProfesional ? citaParaElRol(item) : item;
}

/** Lo que el doctor lee en lugar de un nombre que es un teléfono. */
export const PACIENTE_SIN_NOMBRE = "Paciente sin nombre";
/** Lo que se pone en lugar de un teléfono escrito dentro de un texto libre. */
const TELEFONO_OCULTO = "(teléfono oculto)";
/**
 * 9 dígitos seguidos con hasta tres separadores (espacio, punto, guion,
 * paréntesis, barra o coma) entre uno y otro: `(300) 123-4567`,
 * `300 - 123 - 4567`, `300/123/4567`, `300,123,4567`. Una fecha de 8 dígitos
 * no cuenta; enmascarar de más es aceptable, dejar pasar un teléfono no.
 */
const TELEFONO_EN_TEXTO = /\+?\d(?:[\s().,/-]{0,3}\d){8,}/g;
/** Lo mismo para un nombre, que además se lleva el paréntesis que abre el teléfono. */
const TELEFONO_EN_NOMBRE = /\(?\+?\d(?:[\s().,/-]{0,3}\d){8,}\)?/g;

/**
 * El nombre que se le enseña al doctor: sin ningún teléfono dentro («Ana
 * 573001234567» → «Ana») y, si no queda ninguna letra (la ingesta pone el
 * teléfono como nombre cuando WhatsApp no trae perfil), «Paciente sin nombre».
 */
function nombreParaElRol(nombre: string): string {
  const limpio = nombre.replace(TELEFONO_EN_NOMBRE, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  return /\p{L}/u.test(limpio) ? limpio : PACIENTE_SIN_NOMBRE;
}

function sinTelefonos(texto: string | null): string | null {
  return texto === null ? null : texto.replace(TELEFONO_EN_TEXTO, TELEFONO_OCULTO);
}

/**
 * 075 · T51 — La cita tal como la recibe la cuenta del doctor (contrato § 3.5).
 *
 * Se arma por LISTA de lo que se queda, llave por llave: si mañana
 * `BookingListItem` gana un campo, el rol no lo recibe hasta que alguien lo
 * escriba aquí. Lo que no es suyo va con su valor neutro, para que quien lee la
 * lista no note una llave de menos: el hilo (`conversationId`), el envío del
 * enlace, lo que mueve el conector (`connector`, `linkPending`,
 * `calendarSyncPending`, `incluyeGoogleMeet`, `ubicacion`), el permiso de
 * gestionar. `contact` es `{ id, name }` y ningún texto libre lleva un teléfono.
 */
export function citaParaElRol(c: BookingListItem): BookingListItem {
  return {
    id: c.id,
    kind: c.kind,
    status: c.status,
    source: c.source,
    scheduledAtUtc: c.scheduledAtUtc,
    durationMinutes: c.durationMinutes,
    date: c.date,
    time: c.time,
    weekday: c.weekday,
    contact: c.contact ? { id: c.contact.id, name: c.contact.name } : null,
    conversationId: null,
    connector: null,
    meetingLink: c.meetingLink,
    linkPending: false,
    incluyeGoogleMeet: null,
    titulo: sinTelefonos(c.titulo),
    ubicacion: null,
    calendarSyncPending: false,
    sede: c.sede,
    tituloMostrado: sinTelefonos(c.tituloMostrado) ?? "",
    sedeEnTitulo: c.sedeEnTitulo,
    variasSedes: c.variasSedes,
    profesional: c.profesional,
    sala: c.sala,
    servicio: c.servicio,
    limpiezaMinutos: c.limpiezaMinutos,
    puedoGestionar: false,
    linkDelivery: null,
    reconnectGoogle: false,
    canManageLink: false,
    isTest: c.isTest,
    notes: sinTelefonos(c.notes),
  };
}

function armarItem(
  r: Row,
  timezone: string,
  mostrarSede: boolean,
  gestionables: "todas" | string[],
  dondeAgenda: "todas" | string[]
): BookingListItem {
  const scheduledAtUtc = r.booking.scheduledAt.toISOString();
  const parts = partsInTz(scheduledAtUtc, timezone);
  const titulo = {
    titulo: r.booking.titulo,
    contactName: r.contactName,
    sedeNombre: r.sede?.nombre ?? null,
    mostrarSede,
    servicioNombre: r.servicio?.nombre ?? null,
    profesionalNombre: r.profesional?.nombre ?? null,
    salaNombre: r.sala?.nombre ?? null,
  };
  return {
    id: r.booking.id,
    kind: r.booking.kind,
    status: r.booking.status,
    source: r.booking.source,
    scheduledAtUtc,
    durationMinutes: r.booking.durationMinutes,
    date: parts.date,
    time: parts.time,
    weekday: parts.weekday,
    contact: r.contactId ? { id: r.contactId, name: r.contactName ?? "" } : null,
    conversationId: r.booking.conversationId,
    connector: r.booking.connector,
    meetingLink: r.booking.meetingLink,
    linkPending: r.booking.linkPending,
    linkNeedsDelivery: r.booking.linkNeedsDelivery,
    incluyeGoogleMeet: r.booking.incluyeGoogleMeet,
    titulo: r.booking.titulo,
    ubicacion: r.booking.ubicacion,
    calendarSyncPending: r.booking.calendarSyncPending,
    sede: r.sede,
    tituloMostrado: tituloDeCita(titulo),
    sedeEnTitulo: sedeDelTitulo(titulo),
    variasSedes: mostrarSede,
    profesional: r.profesional ?? null,
    sala: r.sala ?? null,
    servicio: r.servicio ?? null,
    limpiezaMinutos: r.booking.limpiezaMinutos ?? 0,
    puedoGestionar: puedeGestionarCitaEn(gestionables, r.booking.sedeId)
      || gestionaCitaSinChat(dondeAgenda, { conversationId: r.booking.conversationId, sedeId: r.booking.sedeId }),
    linkDelivery: r.envio?.status ? { messageId: r.envio.id, author: r.envio.author, status: r.envio.status,
      hasReceipts: r.channel ? capabilitiesFor(r.channel).deliveryReceipts : true } : null,
    reconnectGoogle: r.booking.connector === "google" &&
      (r.booking.linkPending || r.booking.calendarSyncPending) && r.estadoGoogle !== "connected",
    canManageLink: Boolean(r.puedeGestionar),
    isTest: r.booking.isTest,
    notes: r.booking.notes,
  };
}
