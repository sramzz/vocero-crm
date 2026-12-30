import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { CONNECTOR_ORDER } from "@/lib/agenda-connectors";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { requisitosDelModo } from "@/server/agenda/profesionales/modo";
import {
  CalendarSettingsError,
  getSettings,
  upsertSettings,
} from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

/**
 * 015 — La configuración de la agenda del negocio.
 *
 * Una instancia sin configurar responde 200 con los defaults, no 404: la
 * agenda ya es usable el día que se enciende.
 *
 * Jamás devuelve credenciales de un conector — esas viven en su propio
 * endpoint y solo salen como últimos 4 dígitos.
 *
 * 075: con la bandera `PROFESIONALES` encendida añade
 * `profesionales: { disponible, requisitos }`, lo que falta para encender el
 * interruptor «Agendar por doctor» (vacío ⇒ se puede). Apagada, la llave no
 * existe.
 */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (session.politica["negocio.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra configura la agenda del negocio");
  }
  const settings = await getSettings(session.organizationId);
  if (!profesionalesEnabled()) return Response.json({ settings });
  const requisitos = await requisitosDelModo(session.organizationId);
  return Response.json({ settings, profesionales: { disponible: true, requisitos } });
});

const intervalSchema = z.object({
  start: z.string(),
  end: z.string(),
});

const putSchema = z.object({
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).optional(),
  slotMinutes: z.number().optional(),
  bufferMinutes: z.number().optional(),
  minNoticeHours: z.number().optional(),
  maxDaysAhead: z.number().optional(),
  timezone: z.string().optional(),
  // El catálogo manda: un conector que no existe se rechaza aquí, y el
  // servicio lo vuelve a comprobar por si el llamador no es esta ruta.
  connector: z
    .string()
    .refine((v) => (CONNECTOR_ORDER as readonly string[]).includes(v), {
      message: "Conector desconocido",
    })
    .optional(),
  meetingLink: z.string().nullish(),
  googleMeetPorDefecto: z.boolean().optional(),
  // 075: el interruptor «Agendar por doctor», la regla de a quién se ofrece
  // una hora y si los avisos de cambio salen solos.
  agendarPorProfesional: z.boolean().optional(),
  reglaProfesional: z.enum(["orden", "menos_citas", "azar", "reparto"]).optional(),
  avisosAutomaticos: z.boolean().optional(),
});

/**
 * Guarda lo que se pueda salvar: los enteros fuera de rango se recortan y los
 * intervalos mal escritos se descartan, en vez de tumbar el horario entero por
 * una celda. Lo que sí se rechaza es lo que rompería el motor después: una
 * zona horaria que el runtime no conoce, o un conector inexistente.
 */
export const PUT = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (session.politica["negocio.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra configura la agenda del negocio");
  }
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;

  // 069: «Con Meet / Sin Meet» por defecto lo cambia solo el propietario
  // activo. Reenviar el valor vigente (la pantalla manda el formulario entero)
  // no es un cambio.
  if (body.data.googleMeetPorDefecto !== undefined && session.role !== "owner") {
    const vigente = await getSettings(session.organizationId);
    if (body.data.googleMeetPorDefecto !== vigente.googleMeetPorDefecto) {
      return apiError(403, "forbidden", "Solo el propietario cambia si las citas llevan Google Meet por defecto");
    }
  }

  try {
    const settings = await upsertSettings(session.organizationId, {
      ...body.data,
      // `undefined` = no lo tocaron; `null` = lo vaciaron a propósito.
      meetingLink:
        body.data.meetingLink === undefined ? undefined : body.data.meetingLink,
    });
    return Response.json({ settings });
  } catch (err) {
    if (err instanceof CalendarSettingsError) {
      return apiError(422, "invalid_body", err.message);
    }
    throw err;
  }
});
