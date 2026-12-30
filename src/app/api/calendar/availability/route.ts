import { z } from "zod";
import { withAuth } from "@/lib/api";
import { profesionalesDelServicio } from "@/lib/agenda-profesionales";
import { dayIsoInTz, timeInTz, dayLabelInTz } from "@/lib/time/slots";
import { contactoLegible, conversacionLegible } from "@/server/agenda/acceso";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { computeAvailability } from "@/server/agenda/availability";
import { bookingErrorResponse } from "@/server/agenda/http";
import { huecosProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { obtenerSala } from "@/server/agenda/profesionales/salas";
import { listarServicios, servicioPredeterminado } from "@/server/agenda/profesionales/servicios";
import { getBookingById } from "@/server/agenda/queries";
import { getSettings } from "@/server/agenda/settings";
import { sedesActivas } from "@/server/agenda/sede";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 075 — un id de la query: vacío, en blanco o desmedido cuenta como ausente. */
const idDeQuery = z.string().trim().min(1).max(100);
function leerId(url: URL, nombre: string): string | undefined {
  const leido = idDeQuery.safeParse(url.searchParams.get(nombre) ?? undefined);
  return leido.success ? leido.data : undefined;
}

/**
 * 015 — Los huecos libres, para el operador.
 *
 * A diferencia de la superficie del bot, esta NO registra oferta: es la vista
 * de quien ya está mirando la agenda y elige de lo que ve.
 *
 * Sin huecos responde `{"slots":[]}` con 200: agenda llena es una respuesta,
 * no un error.
 *
 * 075 — con la bandera `PROFESIONALES`, `opciones` gana `modoProfesional`,
 * `servicios` y `profesionales`. Con el modo por profesional encendido, las
 * horas salen del motor nuevo (cada una con su profesional, sede y motivo) y
 * la respuesta gana `preferido` y `motivoVacio`; con el modo apagado, la
 * respuesta es la de siempre y los parámetros nuevos se ignoran.
 *
 * 079 — cada servicio dice su especialidad y quién lo atiende
 * (`profesionalIds`, en el orden en que se ofrecen), su precio y sus sesiones.
 * Es la lista del personal: incluye los ocultos al agente.
 *
 * 080 — cada hora del motor nuevo dice además su sala, y con `salaId` solo
 * salen horas en esa (una que no existe o está inactiva se ignora).
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();

  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const fromISO = from && ISO_DATE.test(from) ? from : undefined;
  const toISO = to && ISO_DATE.test(to) ? to : undefined;

  const settings = await getSettings(session.organizationId);
  const now = new Date();
  const conProfesionales = profesionalesEnabled();
  const modo = conProfesionales && (await modoProfesional(session.organizationId, settings));

  const slots = modo
    ? []
    : await computeAvailability(session.organizationId, { fromISO, toISO, settings, now });
  const sedes = await sedesActivas(session.organizationId);
  const [servicios, profesionales] = modo
    ? await Promise.all([
        listarServicios(session.organizationId, { incluirInactivos: false }),
        listarProfesionales(session.organizationId, { incluirInactivos: false }),
      ])
    : [[], []];

  // 069: lo que el diálogo de agendar necesita saber del negocio. Es la misma
  // lectura que ya usa cualquier sesión que puede reservar; no abre los
  // ajustes administrativos (horario, credenciales…).
  const opciones = {
    connector: settings.connector,
    googleMeetPorDefecto: settings.googleMeetPorDefecto,
    // 070: entre cuáles se puede agendar.
    sedes: sedes.map(({ id, nombre }) => ({ id, nombre })),
    ...(conProfesionales
      ? {
          modoProfesional: modo,
          // La moneda en que van los precios; con el modo apagado no hay ninguno.
          ...(modo ? { moneda: (await getBranding(session.organizationId)).currency } : {}),
          servicios: servicios.map((s) => ({
            id: s.id, nombre: s.nombre, duracionMinutos: s.duracionMinutos, predeterminado: s.predeterminado,
            especialidad: s.especialidad ?? null,
            profesionalIds: profesionalesDelServicio(s, profesionales),
            precioCentavos: s.precioCentavos, sesiones: s.sesiones,
          })),
          profesionales: profesionales.map((p) => ({ id: p.id, nombre: p.nombre })),
        }
      : {}),
  };

  if (!modo) {
    return Response.json({
      opciones,
      slots: slots.map((s) => ({
        ...s,
        dayIso: dayIsoInTz(new Date(s.startUtc), settings.timezone),
        dayLabel: dayLabelInTz(s.startUtc, settings.timezone, now),
        time: timeInTz(s.startUtc, settings.timezone),
      })),
    });
  }

  // Al mover una cita su propio horario cuenta como libre, y la duración y el
  // servicio son los de esa cita. Una que el actor no puede leer se ignora.
  let servicioId = leerId(url, "servicioId");
  let excludeBookingId: string | undefined;
  let duracionMinutos: number | undefined;
  const aMover = leerId(url, "excludeBookingId");
  if (aMover) {
    const cita = await getBookingById(session.organizationId, aMover, session, settings);
    if (cita) {
      excludeBookingId = cita.id;
      duracionMinutos = cita.durationMinutes;
      servicioId = cita.servicio?.id ?? servicioId;
    }
  }
  servicioId ??= (await servicioPredeterminado(session.organizationId))?.id;

  // El motor usa el contacto para el doctor habitual y el hilo para su sede:
  // uno que el actor no puede leer se ignora (como `excludeBookingId`), para
  // que `preferido` no revele a quién atiende un paciente ajeno.
  const contactoPedido = leerId(url, "contactId");
  const hiloPedido = leerId(url, "conversationId");
  const contactId = contactoPedido && (await contactoLegible(session, contactoPedido)) ? contactoPedido : undefined;
  const conversationId = hiloPedido && (await conversacionLegible(session, hiloPedido)) ? hiloPedido : undefined;

  const salaPedida = leerId(url, "salaId");
  const sala = salaPedida ? await obtenerSala(session.organizationId, salaPedida) : null;

  try {
    const resultado = servicioId
      ? await huecosProfesional(session.organizationId, {
          servicioId,
          profesionalId: leerId(url, "profesionalId"),
          contactId,
          conversationId,
          sedeId: leerId(url, "sedeId"),
          ...(sala?.activa ? { salaId: sala.id } : {}),
          cualquierProfesional: ["1", "true"].includes(url.searchParams.get("cualquiera") ?? ""),
          fromISO,
          toISO,
          excludeBookingId,
          duracionMinutos,
          now,
          settings,
        })
      : { huecos: [], preferido: null, motivoVacio: "servicio_invalido" };
    return Response.json({
      opciones,
      slots: resultado.huecos.map((h) => ({
        startUtc: h.startUtc,
        endUtc: h.endUtc,
        label: h.label,
        dayIso: dayIsoInTz(new Date(h.startUtc), settings.timezone),
        dayLabel: dayLabelInTz(h.startUtc, settings.timezone, now),
        time: timeInTz(h.startUtc, settings.timezone),
        profesional: h.profesional,
        sede: h.sede,
        sala: h.sala,
        motivo: h.motivo,
      })),
      preferido: resultado.preferido,
      motivoVacio: resultado.motivoVacio,
    });
  } catch (err) {
    return bookingErrorResponse(err);
  }
});
