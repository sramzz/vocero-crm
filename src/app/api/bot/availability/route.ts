import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { apiError } from "@/lib/api";
import { scoped } from "@/lib/db/tenant";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { addDaysISO, todayInTz } from "@/lib/time/slots";
import {
  buildCandidateSlots,
  computeAvailability,
} from "@/server/agenda/availability";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import { armarHuecos, daysWithAgenda } from "@/server/agenda/spread";
import { replaceOffers } from "@/server/agenda/offers";
import { huecosProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { listarServicios } from "@/server/agenda/profesionales/servicios";
import { conErroresDelCerebro } from "@/server/bot/errores";

export const dynamic = "force-dynamic";

/**
 * 015 — Los horarios que se le van a ofrecer al cliente, para quien conduce la
 * conversación.
 *
 * A diferencia de la vista del operador, esta REGISTRA la oferta: es ese
 * registro lo que después habilita la reserva. Sin él, `POST /api/bot/bookings`
 * rechaza cualquier instante.
 *
 * El catálogo reservable (`limit`) es más ancho que el menú que el agente
 * enseña: guardar solo los tres que se muestran deja al agente sin nada
 * legítimo que aceptar cuando el cliente pide otro día.
 *
 * Sin `date` es un REPARTO (hasta `perDay` horas de cada día) y `query` dice
 * hasta dónde llega. Con `date=YYYY-MM-DD` (día en la zona del negocio)
 * devuelve las horas libres de ESE día, repartidas a lo largo del día, y
 * `query.status` dice por qué no hay ninguna. Sin esto, a «¿mañana en la
 * tarde?» el cerebro solo veía las tres primeras horas de mañana y contestaba
 * que solo había mañana (`src/server/agenda/spread.ts`, `armarHuecos`).
 */

const LIMITS = {
  limit: { min: 1, max: 48, def: 12 },
  perDay: { min: 1, max: 8, def: 3 },
  days: { min: 1, max: 14, def: 5 },
};

function clamp(raw: string | null, l: { min: number; max: number; def: number }) {
  // Ausente o vacío ⇒ el default del contrato. `Number(null)` es 0, no NaN:
  // sin este corte, pedir sin parámetros daba UN hueco de UN día.
  if (raw === null || raw.trim() === "") return l.def;
  const n = Number(raw);
  if (!Number.isFinite(n)) return l.def;
  return Math.max(l.min, Math.min(l.max, Math.round(n)));
}

export const GET = conErroresDelCerebro(async (req: Request) => {
  // La bandera se evalúa ANTES que la llave: si esta instancia no tiene
  // agenda, el endpoint no existe — no hay nada que autenticar.
  if (!agendaEnabled()) return agendaDisabledResponse();

  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }

  const url = new URL(req.url);
  const conversationId = url.searchParams.get("conversationId");
  if (!conversationId) {
    return apiError(422, "invalid_body", "Falta conversationId");
  }
  // `date` es opcional; vacío cuenta como ausente. Mal formada o inexistente
  // en el calendario (2026-02-31) → 422, nunca un 500 ni el reparto callado.
  const date = url.searchParams.get("date")?.trim() || null;
  if (date !== null && !fechaValida(date)) {
    return apiError(
      422,
      "invalid_body",
      "date debe ser una fecha real en formato YYYY-MM-DD"
    );
  }

  const db = getDb();
  const rows = await db
    .select({ id: schema.conversation.id, contactId: schema.conversation.contactId })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  if (!rows[0]) return apiError(404, "not_found", "Conversación no encontrada");

  const limit = clamp(url.searchParams.get("limit"), LIMITS.limit);
  const perDay = clamp(url.searchParams.get("perDay"), LIMITS.perDay);
  const days = clamp(url.searchParams.get("days"), LIMITS.days);

  const settings = await getSettings(organizationId);
  const now = new Date();
  const hoy = todayInTz(now, settings.timezone);
  // Un día fuera de lo agendable ni se calcula: no hay nada que buscar.
  const dentro =
    !date || (date >= hoy && date <= addDaysISO(hoy, settings.maxDaysAhead));

  // 075 — Con el modo por profesional (bandera y interruptor encendidos) la
  // ruta pide las horas al motor nuevo. Apagado, lo de abajo es el código de
  // hoy, sin tocar.
  if (await modoProfesional(organizationId, settings)) {
    return await ofrecerPorProfesional({
      organizationId,
      conversationId,
      contactId: rows[0].contactId,
      settings,
      now,
      date,
      dentro,
      limit,
      perDay,
      days,
      servicioId: url.searchParams.get("servicioId"),
      agendaId: url.searchParams.get("agendaId"),
      cualquierProfesional: url.searchParams.get("cualquierProfesional"),
    });
  }

  const todos = dentro
    ? await computeAvailability(organizationId, {
        settings,
        now,
        ...(date ? { fromISO: date, toISO: date } : {}),
      })
    : [];
  const { slots, query } = armarHuecos({
    todos,
    timezone: settings.timezone,
    now,
    maxDaysAhead: settings.maxDaysAhead,
    limit,
    perDay,
    days,
    date,
    candidatosDelDia:
      date && dentro ? buildCandidateSlots(settings, date, date).length : 0,
  });

  // Reemplazo completo: la oferta vigente es siempre la última. Pero una
  // consulta por día que no encontró nada NO borra lo ya ofrecido: el cliente
  // que pregunta por el sábado y oye «ese día no abrimos» todavía puede
  // quedarse con el viernes que se le dio antes.
  if (!date || slots.length > 0) {
    await replaceOffers(
      organizationId,
      conversationId,
      slots.map((s) => ({ startUtc: s.startUtc, label: s.label }))
    );
  }

  return Response.json({
    slots: slots.map((s) => ({
      startUtc: s.startUtc,
      endUtc: s.endUtc,
      label: s.label,
      dayIso: s.dayIso,
      dayLabel: s.dayLabel,
      time: s.time,
    })),
    // Los días que NO están aquí no tienen agenda HASTA `query.coveredUntil`:
    // lo posterior no se revisó, y de cada día se ven hasta `query.perDay`
    // horas. Para un día concreto, se pregunta con `date`.
    diasConAgenda: daysWithAgenda(slots),
    query,
  });
});

/** YYYY-MM-DD que además existe en el calendario (nada de 2026-02-31). */
function fechaValida(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/* ------------------------------------------------------------------ */
/* 075 — el modo por profesional                                       */
/* ------------------------------------------------------------------ */

/**
 * Un id pedido por el cerebro: `null` si falta o viene vacío. Cualquier otro
 * texto —larguísimo, con bytes nulos— se compara EN MEMORIA contra el catálogo
 * activo y simplemente no existe: nunca se usa como parámetro de una consulta,
 * así que no hay nada que lo haga reventar.
 */
function leerId(raw: string | null): string | null {
  return raw?.trim() || null;
}

type PorProfesional = {
  organizationId: string;
  conversationId: string;
  contactId: string;
  settings: CalendarSettings;
  now: Date;
  date: string | null;
  dentro: boolean;
  limit: number;
  perDay: number;
  days: number;
  servicioId: string | null;
  agendaId: string | null;
  cualquierProfesional: string | null;
};

type ServicioOfrecido = { id: string; name: string; durationMinutes: number };

async function ofrecerPorProfesional(p: PorProfesional): Promise<Response> {
  const { settings, now, date, dentro } = p;
  const candidatosDelDia = date && dentro ? buildCandidateSlots(settings, date, date).length : 0;

  /**
   * Un `200` sin horas (contrato § 1.2). Con `motivo` dice por qué; sin él
   * (un día fuera de lo agendable) `query.status` lo explica. NO toca la oferta
   * vigente: el cliente que oyó «ese servicio lo agenda el equipo» todavía
   * puede quedarse con lo que se le ofreció antes.
   */
  const vacio = (motivo: string | null, servicio: ServicioOfrecido | null): Response => {
    const { query } = armarHuecos({
      todos: [],
      timezone: settings.timezone,
      now,
      maxDaysAhead: settings.maxDaysAhead,
      limit: p.limit,
      perDay: p.perDay,
      days: p.days,
      date,
      candidatosDelDia,
    });
    return Response.json({
      slots: [],
      diasConAgenda: [],
      query: { ...query, servicio, agendaPreferida: null, motivoVacio: motivo },
    });
  };

  // El servicio pedido, o el que se agenda por defecto. Solo los activos que el
  // cerebro conoce: uno oculto al agente (079 AN2) responde como si no existiera.
  const pedido = leerId(p.servicioId);
  const activos = (await listarServicios(p.organizationId, { incluirInactivos: false }))
    .filter((s) => !s.ocultoAlAgente);
  const elegido = pedido === null ? activos.find((s) => s.predeterminado) : activos.find((s) => s.id === pedido);
  if (!elegido) return vacio("servicio_invalido", null);
  const servicio: ServicioOfrecido = { id: elegido.id, name: elegido.nombre, durationMinutes: elegido.duracionMinutos };
  if (!elegido.agendablePorAgente) return vacio("servicio_solo_personal", servicio);

  const agendaId = leerId(p.agendaId);

  // Un día fuera de lo agendable ni se calcula.
  if (!dentro) return vacio(null, servicio);

  const cualquiera = /^(true|1)$/i.test(p.cualquierProfesional?.trim() ?? "");
  const { huecos, preferido, motivoVacio } = await huecosProfesional(p.organizationId, {
    servicioId: servicio.id,
    profesionalId: agendaId,
    contactId: p.contactId,
    conversationId: p.conversationId,
    cualquierProfesional: cualquiera,
    now,
    settings,
    ...(date ? { fromISO: date, toISO: date } : {}),
  });
  if (motivoVacio) return vacio(motivoVacio, servicio);

  // `huecos` son `AvailableSlot` con campos de más: `armarHuecos` los reparte
  // igual que hoy y los conserva. Aquí se vuelve a la hora del motor por su
  // inicio (una hora tiene un solo profesional).
  const { slots, query } = armarHuecos({
    todos: huecos,
    timezone: settings.timezone,
    now,
    maxDaysAhead: settings.maxDaysAhead,
    limit: p.limit,
    perDay: p.perDay,
    days: p.days,
    date,
    candidatosDelDia,
  });
  const porInicio = new Map(huecos.map((h) => [h.startUtc, h]));
  const ofrecidas = slots.flatMap((s) => {
    const hueco = porInicio.get(s.startUtc);
    return hueco ? [{ slot: s, hueco }] : [];
  });
  const lugares = await leerLugares(
    p.organizationId,
    ofrecidas.map((o) => o.hueco.sede)
  );

  // Reemplazo completo, igual que hoy; una consulta por día sin horas no
  // borra lo ya ofrecido. Cada hora recuerda con quién, para qué y dónde:
  // es lo que usa la reserva (el cerebro no elige al profesional).
  if (!date || slots.length > 0) {
    await replaceOffers(
      p.organizationId,
      p.conversationId,
      ofrecidas.map(({ slot, hueco }) => ({
        startUtc: slot.startUtc,
        label: slot.label,
        profesionalId: hueco.profesional.id,
        servicioId: servicio.id,
        sedeId: hueco.sede.id,
      }))
    );
  }

  return Response.json({
    slots: ofrecidas.map(({ slot, hueco }) => ({
      startUtc: slot.startUtc,
      endUtc: slot.endUtc,
      label: slot.label,
      dayIso: slot.dayIso,
      dayLabel: slot.dayLabel,
      time: slot.time,
      agenda: { id: hueco.profesional.id, name: hueco.profesional.nombre },
      lugar: lugares.get(hueco.sede.id) ?? { name: hueco.sede.nombre, address: null, mapsUrl: null },
    })),
    diasConAgenda: daysWithAgenda(ofrecidas.map((o) => o.slot)),
    query: {
      ...query,
      servicio,
      agendaPreferida: preferido ? { id: preferido.id, name: preferido.nombre, motivo: preferido.motivo } : null,
      motivoVacio: null,
    },
  });
}

type Lugar = { name: string; address: string | null; mapsUrl: string | null };

/**
 * Nombre, dirección y enlace de Maps de las sedes de las horas ofrecidas, en
 * UNA consulta (y ninguna si no hay horas). Un fallo aquí no tumba la oferta:
 * la hora sale con el nombre que ya dio el motor y sin dirección.
 */
async function leerLugares(
  organizationId: string,
  sedes: { id: string; nombre: string }[]
): Promise<Map<string, Lugar>> {
  const lugares = new Map<string, Lugar>();
  const ids = [...new Set(sedes.map((s) => s.id))];
  if (ids.length === 0) return lugares;
  try {
    const filas = await getDb()
      .select({
        id: schema.sede.id,
        nombre: schema.sede.nombre,
        direccion: schema.sede.direccion,
        mapsUrl: schema.sede.mapsUrl,
      })
      .from(schema.sede)
      .where(scoped(schema.sede.organizationId, organizationId, inArray(schema.sede.id, ids)));
    for (const f of filas) {
      lugares.set(f.id, { name: f.nombre, address: f.direccion ?? null, mapsUrl: f.mapsUrl ?? null });
    }
  } catch (err) {
    console.warn(
      `[agenda] no pude leer la dirección de las sedes para las horas del cerebro: ${err instanceof Error ? err.name : typeof err}`
    );
  }
  return lugares;
}
