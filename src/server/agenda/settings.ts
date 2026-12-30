import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { requisitosDelModo } from "@/server/agenda/profesionales/modo";
import type { ReglaProfesional } from "@/lib/agenda-profesionales";
import {
  DEFAULT_CONNECTOR,
  isConnectorId,
  type ConnectorId,
} from "@/lib/agenda-connectors";
import {
  isValidInterval,
  isValidTimeZone,
  WEEKDAYS,
  type Interval,
  type WeekdayKey,
} from "@/lib/time/slots";

/**
 * 015 — La configuración de la agenda del negocio (una por organización):
 * lectura con defaults y upsert normalizado.
 */

export type WeeklyHours = Partial<Record<WeekdayKey, Interval[]>>;

export const DEFAULT_TIMEZONE = "America/Mexico_City";

/** L-V 09:00-18:00 — se ajusta en Ajustes → Agenda. */
export const DEFAULT_WEEKLY_HOURS: WeeklyHours = {
  mon: [{ start: "09:00", end: "18:00" }],
  tue: [{ start: "09:00", end: "18:00" }],
  wed: [{ start: "09:00", end: "18:00" }],
  thu: [{ start: "09:00", end: "18:00" }],
  fri: [{ start: "09:00", end: "18:00" }],
};

export type CalendarSettings = {
  weeklyHours: WeeklyHours;
  slotMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
  timezone: string;
  /** Cómo se entrega la reunión. */
  connector: ConnectorId;
  /** Sala fija del conector `enlace-fijo`; null ⇒ citas sin link. */
  meetingLink: string | null;
  /**
   * 069 — con el conector Google, si las citas nuevas llevan Meet cuando quien
   * agenda no lo decide. Solo el propietario lo cambia (se exige en la ruta).
   */
  googleMeetPorDefecto: boolean;
  /**
   * 075 — el motor agenda por profesional + sala + servicio. Solo corre con la
   * bandera `PROFESIONALES` encendida (`modoProfesional`); se enciende con
   * `requisitosDelModo` vacío.
   */
  agendarPorProfesional: boolean;
  /** 075 — a quién se ofrece una hora cuando varios profesionales pueden. */
  reglaProfesional: ReglaProfesional;
  /** 075 — los avisos de cambio al paciente salen sin preguntar. */
  avisosAutomaticos: boolean;
};

/** Lo que ve una instancia recién encendida: útil sin configurar nada. */
export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  weeklyHours: DEFAULT_WEEKLY_HOURS,
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 2,
  maxDaysAhead: 7,
  timezone: DEFAULT_TIMEZONE,
  connector: DEFAULT_CONNECTOR,
  meetingLink: null,
  googleMeetPorDefecto: true,
  agendarPorProfesional: false,
  reglaProfesional: "orden",
  avisosAutomaticos: false,
};

export const LIMITS = {
  // 075: el paso baja de 10 a 5 minutos (regla M4: «5 a 240 min»).
  slotMinutes: { min: 5, max: 240 },
  bufferMinutes: { min: 0, max: 120 },
  minNoticeHours: { min: 0, max: 72 },
  // 078 (H1): el tope sube de 60 a 120 días.
  maxDaysAhead: { min: 1, max: 120 },
} as const;

export async function getSettings(
  organizationId: string
): Promise<CalendarSettings> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);

  const row = rows[0];
  // Sin fila: la instancia recién encendida ya es usable.
  if (!row) return DEFAULT_CALENDAR_SETTINGS;

  return {
    weeklyHours: normalizeWeeklyHours(row.weeklyHours as WeeklyHours),
    slotMinutes: row.slotMinutes,
    bufferMinutes: row.bufferMinutes,
    minNoticeHours: row.minNoticeHours,
    maxDaysAhead: row.maxDaysAhead,
    timezone: row.timezone,
    // Un conector que ya no existe en el código (p. ej. venías de un fork) no
    // puede dejar la agenda inservible: se degrada al soberano.
    connector: isConnectorId(row.connector) ? row.connector : DEFAULT_CONNECTOR,
    meetingLink: row.meetingLink,
    googleMeetPorDefecto: row.googleMeetPorDefecto,
    agendarPorProfesional: row.agendarPorProfesional,
    // Una regla que ya no existe en el código no puede dejar el motor sin
    // criterio: se degrada a la de siempre.
    reglaProfesional: esReglaProfesional(row.reglaProfesional) ? row.reglaProfesional : "orden",
    avisosAutomaticos: row.avisosAutomaticos,
  };
}

function esReglaProfesional(valor: unknown): valor is ReglaProfesional {
  return valor === "orden" || valor === "menos_citas" || valor === "azar" || valor === "reparto";
}

export class CalendarSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarSettingsError";
  }
}

/**
 * Lo que llega de fuera, antes de normalizar: el horario y el conector vienen
 * sueltos porque su validación vive AQUÍ. Si el tipo estricto se exigiera en la
 * ruta, cada llamador tendría que hacer un cast — y un cast es justamente la
 * comprobación que no ocurre.
 */
export type CalendarSettingsInput = Partial<
  Omit<CalendarSettings, "weeklyHours" | "connector">
> & {
  weeklyHours?: unknown;
  connector?: string;
};

export async function upsertSettings(
  organizationId: string,
  input: CalendarSettingsInput
): Promise<CalendarSettings> {
  const current = await getSettings(organizationId);

  const timezone = input.timezone ?? current.timezone;
  // Una zona desconocida rompería el motor entero: se rechaza al guardar.
  if (!isValidTimeZone(timezone)) {
    throw new CalendarSettingsError(`Zona horaria desconocida: ${timezone}`);
  }

  const connector = input.connector ?? current.connector;
  if (!isConnectorId(connector)) {
    throw new CalendarSettingsError(`Conector desconocido: ${connector}`);
  }

  const reglaProfesional = input.reglaProfesional ?? current.reglaProfesional;
  if (!esReglaProfesional(reglaProfesional)) {
    throw new CalendarSettingsError(`Regla desconocida: ${String(reglaProfesional)}`);
  }

  // 075: el interruptor «Agendar por doctor».
  // - Con la bandera apagada no se enciende (pedirlo no es un error: la
  //   pantalla ni lo muestra), pero tampoco se borra uno que ya estaba
  //   encendido al guardar otros ajustes.
  // - Pasar de apagado a encendido exige los requisitos del modo. Apagarlo, o
  //   seguir encendido, nunca los exige.
  const pedido = input.agendarPorProfesional ?? current.agendarPorProfesional;
  const agendarPorProfesional = profesionalesEnabled() ? pedido : pedido && current.agendarPorProfesional;
  if (agendarPorProfesional && !current.agendarPorProfesional) {
    const faltan = await requisitosDelModo(organizationId);
    if (faltan.length > 0) throw new CalendarSettingsError(faltan.join(" "));
  }

  const next: CalendarSettings = {
    weeklyHours: normalizeWeeklyHours(
      input.weeklyHours !== undefined ? input.weeklyHours : current.weeklyHours
    ),
    slotMinutes: clampInt(
      input.slotMinutes ?? current.slotMinutes,
      LIMITS.slotMinutes.min,
      LIMITS.slotMinutes.max
    ),
    bufferMinutes: clampInt(
      input.bufferMinutes ?? current.bufferMinutes,
      LIMITS.bufferMinutes.min,
      LIMITS.bufferMinutes.max
    ),
    minNoticeHours: clampInt(
      input.minNoticeHours ?? current.minNoticeHours,
      LIMITS.minNoticeHours.min,
      LIMITS.minNoticeHours.max
    ),
    maxDaysAhead: clampInt(
      input.maxDaysAhead ?? current.maxDaysAhead,
      LIMITS.maxDaysAhead.min,
      LIMITS.maxDaysAhead.max
    ),
    timezone,
    connector,
    meetingLink: normalizeLink(
      input.meetingLink !== undefined ? input.meetingLink : current.meetingLink
    ),
    googleMeetPorDefecto:
      input.googleMeetPorDefecto ?? current.googleMeetPorDefecto,
    agendarPorProfesional,
    reglaProfesional,
    avisosAutomaticos: input.avisosAutomaticos ?? current.avisosAutomaticos,
  };

  const db = getDb();
  const values = {
    weeklyHours: next.weeklyHours,
    slotMinutes: next.slotMinutes,
    bufferMinutes: next.bufferMinutes,
    minNoticeHours: next.minNoticeHours,
    maxDaysAhead: next.maxDaysAhead,
    timezone: next.timezone,
    connector: next.connector,
    meetingLink: next.meetingLink,
    googleMeetPorDefecto: next.googleMeetPorDefecto,
    agendarPorProfesional: next.agendarPorProfesional,
    reglaProfesional: next.reglaProfesional,
    avisosAutomaticos: next.avisosAutomaticos,
  };
  await db
    .insert(schema.calendarSettings)
    .values({
      id: newId("calendarSettings"),
      organizationId,
      ...values,
    })
    .onConflictDoUpdate({
      target: schema.calendarSettings.organizationId,
      set: { ...values, updatedAt: new Date() },
    });

  return next;
}

/**
 * Descarta intervalos inválidos y días vacíos (día cerrado) y ordena por hora
 * de inicio. Se prefiere limpiar a rechazar: un día mal escrito no debe tumbar
 * el guardado completo del horario.
 */
export function normalizeWeeklyHours(input: unknown): WeeklyHours {
  const out: WeeklyHours = {};
  if (typeof input !== "object" || input === null) return out;
  const source = input as Record<string, unknown>;
  for (const day of WEEKDAYS) {
    const intervals = source[day];
    if (!Array.isArray(intervals)) continue;
    const valid = intervals
      .filter(isValidInterval)
      .sort((a, b) => a.start.localeCompare(b.start));
    if (valid.length > 0) out[day] = valid;
  }
  return out;
}

/** Cadena vacía o espacios ⇒ null (el campo es opcional de verdad). */
function normalizeLink(link: string | null | undefined): string | null {
  const trimmed = (link ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}
