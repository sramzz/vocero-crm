/**
 * 078 — Disponibilidad por fecha en el servidor (plan §§ 6 y 8): leer las
 * fechas sueltas, las series y las ausencias de un profesional, y guardarlas.
 */
import { asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { esSoloProfesional } from "@/lib/auth/roles";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { AusenciaDto, FestivoDto, FranjaFechaDto, SerieFechaDto } from "@/lib/disponibilidad-fechas";
import { addDaysISO, dayIsoInTz, WEEKDAYS, zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import {
  perfilDelActor,
  permisoSobreHorario,
  puedeConfigurarCatalogo,
  puedeEditarHorario,
  sedesConCapacidad,
} from "@/server/agenda/profesionales/acceso";
import { leerFestivos } from "@/server/agenda/profesionales/festivos";
import { leerFranjas } from "@/server/agenda/profesionales/franjas";
import { buscarProfesional, sedesDe } from "@/server/agenda/profesionales/horario-http";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { listarSalas } from "@/server/agenda/profesionales/salas";
import { solicitudesDeFechasDe, solicitudPendienteDe } from "@/server/agenda/profesionales/solicitudes";
import { sedesActivas } from "@/server/agenda/sede";
import { getSettings, type WeeklyHours } from "@/server/agenda/settings";

const MS_POR_MINUTO = 60_000;

// ── leer ────────────────────────────────────────────────────────────────────

/** Las fechas sueltas de la organización: de un profesional, y de un rango de días (los dos incluidos). */
export async function leerFechas(
  organizationId: string,
  filtro: { profesionalId?: string; desde?: string; hasta?: string } = {}
): Promise<FranjaFechaDto[]> {
  const { franjaFecha } = schema;
  return getDb()
    .select({
      id: franjaFecha.id, profesionalId: franjaFecha.profesionalId, sedeId: franjaFecha.sedeId,
      fecha: franjaFecha.fecha, inicio: franjaFecha.inicio, fin: franjaFecha.fin,
      salaId: franjaFecha.salaId, serieId: franjaFecha.serieId,
    })
    .from(franjaFecha)
    .where(scoped(franjaFecha.organizationId, organizationId,
      filtro.profesionalId ? eq(franjaFecha.profesionalId, filtro.profesionalId) : undefined,
      filtro.desde ? gte(franjaFecha.fecha, filtro.desde) : undefined,
      filtro.hasta ? lte(franjaFecha.fecha, filtro.hasta) : undefined))
    .orderBy(asc(franjaFecha.fecha), asc(franjaFecha.inicio), asc(franjaFecha.id));
}

/**
 * Las sedes de un profesional: las de su horario semanal y las de sus fechas
 * por venir. Es lo que se pasa a `puedeEditarHorario`: con solo las semanales,
 * un supervisor de otra sede podía editar a quien solo tiene fechas (plan § 8).
 */
export async function sedesDelProfesional(
  organizationId: string,
  profesionalId: string,
  hoy: string
): Promise<string[]> {
  const [franjas, fechas] = await Promise.all([
    leerFranjas(organizationId, profesionalId),
    leerFechas(organizationId, { profesionalId, desde: hoy }),
  ]);
  return [...new Set([...sedesDe(franjas), ...fechas.map((f) => f.sedeId)])];
}

/** Instante de las 00:00 de un día en la zona de la agenda. */
const medianoche = (dia: string, timezone: string): Date =>
  zonedWallClockToUtc(dia, "00:00", timezone) ?? new Date(`${dia}T00:00:00Z`);

/** Los bloqueos activos de un profesional que se solapan con `[desde, hasta)`. */
async function leerAusencias(
  organizationId: string,
  profesionalId: string,
  desde: Date,
  hasta: Date
): Promise<AusenciaDto[]> {
  const { booking } = schema;
  const filas = await getDb()
    .select({
      id: booking.id, scheduledAt: booking.scheduledAt, durationMinutes: booking.durationMinutes,
      notes: booking.notes, serieFechaId: booking.serieFechaId,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "block"), eq(booking.status, "agendada"),
      sql`${booking.scheduledAt} < ${hasta.toISOString()}::timestamp`,
      sql`${booking.scheduledAt} + make_interval(mins => ${booking.durationMinutes}) > ${desde.toISOString()}::timestamp`))
    .orderBy(asc(booking.scheduledAt), asc(booking.id));
  return filas.map((f) => ({
    id: f.id,
    desdeUtc: f.scheduledAt.toISOString(),
    hastaUtc: new Date(f.scheduledAt.getTime() + f.durationMinutes * MS_POR_MINUTO).toISOString(),
    motivo: f.notes,
    serieId: f.serieFechaId,
  }));
}

async function leerSeries(organizationId: string, ids: string[]): Promise<SerieFechaDto[]> {
  if (ids.length === 0) return [];
  const { serieFecha } = schema;
  return getDb()
    .select({
      id: serieFecha.id, clase: serieFecha.clase, repite: serieFecha.repite, dias: serieFecha.dias,
      desde: serieFecha.desde, hasta: serieFecha.hasta, omitirFestivos: serieFecha.omitirFestivos,
    })
    .from(serieFecha)
    .where(scoped(serieFecha.organizationId, organizationId, inArray(serieFecha.id, ids)))
    .orderBy(asc(serieFecha.desde), asc(serieFecha.id));
}

/** Cuántas citas (agendadas o realizadas, no de prueba) tiene cada día, en la zona de la agenda. */
async function contarCitasPorDia(
  organizationId: string,
  profesionalId: string,
  desde: Date,
  hasta: Date,
  timezone: string
): Promise<Record<string, number>> {
  const { booking } = schema;
  const filas = await getDb()
    .select({ scheduledAt: booking.scheduledAt })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "session"),
      inArray(booking.status, ["agendada", "realizada"]), eq(booking.isTest, false),
      sql`${booking.scheduledAt} >= ${desde.toISOString()}::timestamp`,
      sql`${booking.scheduledAt} < ${hasta.toISOString()}::timestamp`));
  const porDia: Record<string, number> = {};
  for (const f of filas) {
    const dia = dayIsoInTz(f.scheduledAt, timezone);
    porDia[dia] = (porDia[dia] ?? 0) + 1;
  }
  return porDia;
}

/** Lo que la vista dibuja de un profesional (contrato § 2.2). */
export type DisponibilidadDto = {
  profesional: { id: string; nombre: string };
  puedo: "directo" | "propio";
  timezone: string;
  hoy: string;
  maxDaysAhead: number;
  weeklyHours: WeeklyHours;
  sedes: { id: string; nombre: string }[];
  salas: { id: string; nombre: string; sedeId: string }[];
  semanal: FranjaDto[];
  fechas: FranjaFechaDto[];
  series: SerieFechaDto[];
  ausencias: AusenciaDto[];
  solicitudes: { id: string; tipo: "horario" | "ausencia" | "fechas"; dias: string[] }[];
  citasPorDia: Record<string, number>;
  festivos: FestivoDto[];
  editarSemanal: string;
};

/** Todo lo que la vista dibuja de UN profesional entre `from` y `to` (los dos incluidos). */
export async function leerDisponibilidad(
  actor: SessionContext,
  consulta: { profesionalId: string; from: string; to: string },
  ahora: Date = new Date()
): Promise<DisponibilidadDto | "no_encontrado" | "sin_permiso"> {
  const { organizationId } = actor;
  const { profesionalId, from, to } = consulta;
  const profesional = await buscarProfesional(organizationId, profesionalId);
  if (!profesional) return "no_encontrado";

  const settings = await getSettings(organizationId);
  const { timezone } = settings;
  const hoy = dayIsoInTz(ahora, timezone);
  const puedo = await puedeEditarHorario(actor, profesionalId, await sedesDelProfesional(organizationId, profesionalId, hoy));
  if (puedo === "no") return "sin_permiso";

  const desde = medianoche(from, timezone);
  const hasta = medianoche(addDaysISO(to, 1), timezone);
  const [semanal, fechas, ausencias, pendiente, deFechas, citasPorDia, festivos, sedes, salas, configura] = await Promise.all([
    leerFranjas(organizationId, profesionalId),
    leerFechas(organizationId, { profesionalId, desde: from, hasta: to }),
    leerAusencias(organizationId, profesionalId, desde, hasta),
    solicitudPendienteDe(organizationId, profesionalId, ahora),
    solicitudesDeFechasDe(organizationId, profesionalId),
    contarCitasPorDia(organizationId, profesionalId, desde, hasta, timezone),
    leerFestivos(organizationId),
    sedesActivas(organizationId),
    listarSalas(organizationId, { incluirInactivas: false }),
    // La cuenta del doctor carga lo suyo en cualquier sede activa; quien configura, en las de su ámbito.
    puedo === "propio" ? Promise.resolve("todas" as const) : sedesConCapacidad(actor, "agenda.configurar"),
  ]);
  const seriesIds = [...new Set([...fechas.map((f) => f.serieId), ...ausencias.map((a) => a.serieId)]
    .filter((id): id is string => id !== null))];
  const susSedes = sedes.filter((s) => configura === "todas" || configura.includes(s.id));
  const idsDeSede = new Set(susSedes.map((s) => s.id));

  return {
    profesional,
    puedo,
    timezone,
    hoy,
    maxDaysAhead: settings.maxDaysAhead,
    weeklyHours: settings.weeklyHours,
    sedes: susSedes.map((s) => ({ id: s.id, nombre: s.nombre })),
    salas: salas.filter((s) => idsDeSede.has(s.sedeId)).map((s) => ({ id: s.id, nombre: s.nombre, sedeId: s.sedeId })),
    semanal,
    fechas,
    series: await leerSeries(organizationId, seriesIds),
    ausencias,
    solicitudes: [
      ...(pendiente && pendiente.tipo !== "fechas" ? [{ id: pendiente.id, tipo: pendiente.tipo, dias: [] }] : []),
      ...deFechas.map((s) => ({ id: s.id, tipo: "fechas" as const, dias: s.dias })),
    ],
    citasPorDia,
    festivos: festivos.filter((f) => f.fecha >= from && f.fecha <= to),
    editarSemanal: puedo === "directo" ? `/settings/profesionales/${profesionalId}` : "/bookings/disponibilidad/semana",
  };
}

/** Un renglón del panel izquierdo de la vista (contrato § 2.1). */
export type ProfesionalDeDisponibilidad = {
  id: string;
  nombre: string;
  especialidades: string;
  diasSemana: WeekdayKey[];
  fechasFuturas: number;
  puedo: "directo" | "propio";
};

/** Los profesionales activos cuyo horario puede editar el actor. */
export async function listarParaDisponibilidad(
  actor: SessionContext,
  ahora: Date = new Date()
): Promise<ProfesionalDeDisponibilidad[] | "sin_permiso"> {
  const { organizationId } = actor;
  // La cuenta de un doctor sin perfil vinculado entra y recibe la lista vacía.
  if (!puedeConfigurarCatalogo(actor) && !esSoloProfesional(actor.role)) return "sin_permiso";
  const perfil = await perfilDelActor(actor);

  const { timezone } = await getSettings(organizationId);
  const hoy = dayIsoInTz(ahora, timezone);
  const { franjaProfesional } = schema;
  const [profesionales, franjas, fechas, configura] = await Promise.all([
    listarProfesionales(organizationId, { incluirInactivos: false }),
    getDb()
      .select({ profesionalId: franjaProfesional.profesionalId, sedeId: franjaProfesional.sedeId, dia: franjaProfesional.dia })
      .from(franjaProfesional)
      .where(scoped(franjaProfesional.organizationId, organizationId)),
    leerFechas(organizationId, { desde: hoy }),
    sedesConCapacidad(actor, "agenda.configurar"),
  ]);

  return profesionales.flatMap((p) => {
    const semanales = franjas.filter((f) => f.profesionalId === p.id);
    const sueltas = fechas.filter((f) => f.profesionalId === p.id);
    const puedo = permisoSobreHorario(configura, perfil?.id ?? null, p.id, [...semanales, ...sueltas].map((f) => f.sedeId));
    if (puedo === "no") return [];
    return [{
      id: p.id,
      nombre: p.nombre,
      especialidades: p.especialidades.map((e) => e.nombre).join(", "),
      diasSemana: WEEKDAYS.filter((dia) => semanales.some((f) => f.dia === dia)),
      fechasFuturas: new Set(sueltas.filter((f) => f.fecha > hoy).map((f) => f.fecha)).size,
      puedo,
    }];
  });
}
