/**
 * 078 — Disponibilidad por fecha en el servidor (plan §§ 6 y 8): leer las
 * fechas sueltas, las series y las ausencias de un profesional, y guardarlas.
 *
 * `armarGuardado` es PURA: con lo leído en `leerContextoDeGuardado` decide qué
 * días entran, cuáles se omiten y por qué, y la operación que se aplica.
 */
import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { AfectadaDto, FranjaDto } from "@/lib/agenda-profesionales";
import { esSoloProfesional } from "@/lib/auth/roles";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  diaCorto,
  enumerar,
  estadoDeSala,
  evaluarDia,
  expandirSerie,
  fraseDeSerie,
  LIMITES_078,
  MOTIVO_CITA,
  notaDelAgente,
  validarRangos,
  type AusenciaDto,
  type DiaEvaluado,
  type FestivoDto,
  type FranjaFechaDto,
  type OperacionFechas,
  type Rango,
  type SerieFechaDto,
  type TramoDeDia,
} from "@/lib/disponibilidad-fechas";
import { rutaDeLaSemana } from "@/lib/calendario-disponibilidad";
import {
  addDaysISO,
  dayIsoInTz,
  esDiaDelCalendario,
  MAX_DIAS_VENTANA,
  timeInTz,
  WEEKDAYS,
  zonedWallClockToUtc,
  type WeekdayKey,
} from "@/lib/time/slots";
import {
  perfilDelActor,
  permisoSobreHorario,
  puedeConfigurarCatalogo,
  puedeEditarHorario,
  sedesConCapacidad,
} from "@/server/agenda/profesionales/acceso";
import { esViolacionDeLlave } from "@/server/agenda/profesionales/errores";
import { leerFestivos } from "@/server/agenda/profesionales/festivos";
import { leerFranjas } from "@/server/agenda/profesionales/franjas";
import { buscarProfesional, sedesDe } from "@/server/agenda/profesionales/horario-http";
import { avisarPendientes, crearPendiente } from "@/server/agenda/profesionales/pendientes";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { listarSalas } from "@/server/agenda/profesionales/salas";
import {
  aAfectadaDto,
  citasAfectadas,
  citasFuturas,
  nombresDeSedes,
  resumenDePropuesta,
  sedesTocadas,
  solicitudesDeFechasDe,
  solicitudPendienteDe,
  type CitaDetallada,
} from "@/server/agenda/profesionales/solicitudes";
import { tomarTurnoDeAgenda } from "@/server/agenda/profesionales/turno";
import { sedesActivas } from "@/server/agenda/sede";
import { BookingError, cancelBooking, createBlock } from "@/server/agenda/service";
import { getSettings, type WeeklyHours } from "@/server/agenda/settings";

const MS_POR_MINUTO = 60_000;

// ── leer ────────────────────────────────────────────────────────────────────

const columnasDeFecha = () => {
  const { franjaFecha } = schema;
  return {
    id: franjaFecha.id, profesionalId: franjaFecha.profesionalId, sedeId: franjaFecha.sedeId,
    fecha: franjaFecha.fecha, inicio: franjaFecha.inicio, fin: franjaFecha.fin,
    salaId: franjaFecha.salaId, serieId: franjaFecha.serieId,
  };
};

/** Las fechas sueltas de la organización: de un profesional, y de un rango de días (los dos incluidos). */
export async function leerFechas(
  organizationId: string,
  filtro: { profesionalId?: string; desde?: string; hasta?: string } = {}
): Promise<FranjaFechaDto[]> {
  const { franjaFecha } = schema;
  return getDb()
    .select(columnasDeFecha())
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

const aAusenciaDto = (f: {
  id: string; scheduledAt: Date; durationMinutes: number; notes: string | null; serieFechaId: string | null;
}): AusenciaDto => ({
  id: f.id,
  desdeUtc: f.scheduledAt.toISOString(),
  hastaUtc: new Date(f.scheduledAt.getTime() + f.durationMinutes * MS_POR_MINUTO).toISOString(),
  motivo: f.notes,
  serieId: f.serieFechaId,
});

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
  return filas.map(aAusenciaDto);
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
  profesional: { id: string; nombre: string; activo: boolean };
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
    editarSemanal: rutaDeLaSemana(profesionalId),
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

// ── preparar un guardado ────────────────────────────────────────────────────

/** Lo que se pide guardar (contrato § 2.3), ya con la forma que da Zod. */
export type GuardadoFechas = {
  profesionalId: string;
  clase: "atiende" | "no_atiende";
  /** Exactamente uno de `dias` y `repetir`. */
  dias: string[] | null;
  repetir: { dias: WeekdayKey[]; desde: string; hasta: string; omitirFestivos: boolean } | null;
  rangos: Rango[];
  /** Solo `no_atiende`. */
  todoElDia: boolean;
  motivo: string | null;
  /** Solo `atiende`. */
  sedeId: string | null;
  salaId: string | null;
  reemplaza:
    | { alcance: "dia"; ids: string[]; ausenciaIds: string[] }
    | { alcance: "serie"; serieId: string }
    | null;
};

export type RechazoFechas = {
  estado: "rechazado";
  codigo: "sin_permiso" | "no_encontrado" | "datos_invalidos" | "sin_dias_validos" | "ya_hay_solicitud";
  mensaje: string;
  dias?: DiaEvaluado[];
};
const rechazar = (codigo: RechazoFechas["codigo"], mensaje: string, dias?: DiaEvaluado[]): RechazoFechas =>
  ({ estado: "rechazado", codigo, mensaje, ...(dias ? { dias } : {}) });

const SIN_PERMISO = "No tienes permiso para cambiar este horario";

/** Lo que ocupa un consultorio y no es del profesional que se carga. */
type OcupacionDeSala = TramoDeDia & {
  salaId: string;
  motivo: string;
  /** Una cita puede moverse; un bloqueo o una reserva dejan el consultorio fuera esas horas. */
  esCita: boolean;
};

/** Todo lo que `armarGuardado` necesita de la base. */
export type ContextoDeGuardado = {
  profesionalId: string;
  timezone: string;
  weeklyHours: WeeklyHours;
  sedesActivas: string[];
  /** Los consultorios activos. */
  salas: { id: string; nombre: string; sedeId: string }[];
  /** El horario semanal del profesional. */
  semanales: FranjaDto[];
  /** Sus fechas sueltas, desde hoy. */
  fechas: FranjaFechaDto[];
  /** Sus ausencias que no han terminado. */
  ausencias: AusenciaDto[];
  /** La serie que se reemplaza, si es de él. */
  serie: SerieFechaDto | null;
  festivos: FestivoDto[];
  /** Los días que ya están en una solicitud de fechas pendiente (Y4). */
  diasEnPendientes: string[];
  ocupaciones: OcupacionDeSala[];
};

/** Parte `[desde, hasta)` en tramos de un día, en hora de pared; el fin a medianoche es «24:00». */
export function enTramosDeDia(desde: Date, hasta: Date, timezone: string): TramoDeDia[] {
  const tramos: TramoDeDia[] = [];
  if (hasta <= desde) return tramos;
  const primero = dayIsoInTz(desde, timezone);
  const ultimo = dayIsoInTz(new Date(hasta.getTime() - 1), timezone);
  for (let dia = primero; dia <= ultimo; dia = addDaysISO(dia, 1)) {
    tramos.push({
      fecha: dia,
      inicio: dia === primero ? timeInTz(desde.toISOString(), timezone) : "00:00",
      fin: dia === ultimo && dayIsoInTz(hasta, timezone) === dia ? timeInTz(hasta.toISOString(), timezone) : "24:00",
    });
  }
  return tramos;
}

/** Los días que pide un guardado, en orden y sin repetir; los festivos que la serie se salta van aparte. */
function diasPedidos(
  entrada: Pick<GuardadoFechas, "dias" | "repetir">,
  festivos: FestivoDto[]
): { fechas: string[]; festivosOmitidos: string[] } {
  if (entrada.repetir) return expandirSerie(entrada.repetir, new Set(festivos.map((f) => f.fecha)));
  return { fechas: [...new Set(entrada.dias ?? [])].sort(), festivosOmitidos: [] };
}

/** Las reglas que el esquema no expresa (contrato § 2.3), o `null`. */
function problemaDeForma(ctx: ContextoDeGuardado, entrada: GuardadoFechas): string | null {
  const { dias, repetir, clase, sedeId, salaId } = entrada;
  if ((dias === null) === (repetir === null)) return "Elige los días o una repetición, no las dos cosas.";
  const inexistente = [...(dias ?? []), ...(repetir ? [repetir.desde, repetir.hasta] : [])].find((d) => !esDiaDelCalendario(d));
  if (inexistente) return `La fecha ${inexistente} no existe.`;
  if (repetir) {
    if (repetir.dias.length === 0) return "Elige al menos un día de la semana.";
    if (repetir.hasta < repetir.desde) return "La fecha final debe ser igual o posterior a la inicial.";
    if (repetir.hasta >= addDaysISO(repetir.desde, MAX_DIAS_VENTANA)) return "La repetición es demasiado larga: elige una fecha final más cercana.";
  }

  if (clase === "atiende") {
    if (entrada.todoElDia) return "«Todo el día» solo vale para «No atiende».";
    if (sedeId === null) return "Elige la sede.";
    if (!ctx.sedesActivas.includes(sedeId)) return "La sede no existe o ya fue eliminada.";
    if (salaId !== null && !ctx.salas.some((s) => s.id === salaId && s.sedeId === sedeId)) {
      return "Ese consultorio no existe, está desactivado o es de otra sede.";
    }
  } else if (sedeId !== null || salaId !== null) {
    return "Una ausencia no lleva sede ni consultorio.";
  }
  if (entrada.todoElDia) return null;
  return validarRangos(entrada.rangos);
}

type Reemplazo = NonNullable<GuardadoFechas["reemplaza"]>;
type Elegido = { fechas: FranjaFechaDto[]; ausencias: AusenciaDto[] };

const diaDeAusencia = (a: AusenciaDto, timezone: string) => dayIsoInTz(new Date(a.desdeUtc), timezone);

/**
 * Las fechas y ausencias a las que se refiere «solo este día» o «toda la
 * serie» (que son sus días por venir), o `null` si alguna no es de este
 * profesional o ya no existe.
 */
function loElegido(ctx: ContextoDeGuardado, reemplaza: Reemplazo, hoy: string): Elegido | null {
  if (reemplaza.alcance === "dia") {
    const fechas = ctx.fechas.filter((f) => reemplaza.ids.includes(f.id));
    const ausencias = ctx.ausencias.filter((a) => reemplaza.ausenciaIds.includes(a.id));
    const estanTodas = fechas.length === new Set(reemplaza.ids).size
      && ausencias.length === new Set(reemplaza.ausenciaIds).size;
    return estanTodas ? { fechas, ausencias } : null;
  }
  if (ctx.serie === null) return null;
  return {
    fechas: ctx.fechas.filter((f) => f.serieId === reemplaza.serieId && f.fecha > hoy),
    ausencias: ctx.ausencias.filter((a) => a.serieId === reemplaza.serieId && diaDeAusencia(a, ctx.timezone) > hoy),
  };
}

/** De lo elegido, los días que ya tienen un cambio en Pendientes (Y4). */
function diasEnPendientesDe(ctx: ContextoDeGuardado, elegido: Elegido): string[] {
  const dias = [...elegido.fechas.map((f) => f.fecha), ...elegido.ausencias.map((a) => diaDeAusencia(a, ctx.timezone))];
  return [...new Set(dias)].filter((dia) => ctx.diasEnPendientes.includes(dia)).sort();
}

const yaEnPendientes = (dias: string[]) =>
  `Ya hay un cambio en Pendientes para ${enumerar(dias.slice(0, 5).map((d) => `el ${diaCorto(d)}`))}.`;

/** Lo que el guardado reemplaza: sale de «lo vigente» antes de evaluar. */
function loQueReemplaza(ctx: ContextoDeGuardado, entrada: GuardadoFechas, hoy: string): Elegido | RechazoFechas {
  const { reemplaza } = entrada;
  if (reemplaza === null) return { fechas: [], ausencias: [] };
  const elegido = loElegido(ctx, reemplaza, hoy);
  if (reemplaza.alcance === "dia") {
    if (elegido === null) return rechazar("datos_invalidos", "Lo que quieres cambiar ya no existe. Actualiza la vista.");
    // Mover un día que está en Pendientes a otro lo soltaría por detrás de su solicitud (Y4).
    if (diasEnPendientesDe(ctx, elegido).length > 0) return rechazar("ya_hay_solicitud", "Ese día tiene un cambio en Pendientes.");
    return elegido;
  }
  if (elegido === null || ctx.serie?.clase !== entrada.clase) {
    return rechazar("datos_invalidos", "La serie que quieres cambiar ya no existe. Actualiza la vista.");
  }
  // En «toda la serie», un día con un cambio en Pendientes se queda como está.
  const enPendientes = new Set(diasEnPendientesDe(ctx, elegido));
  return {
    fechas: elegido.fechas.filter((f) => !enPendientes.has(f.fecha)),
    ausencias: elegido.ausencias.filter((a) => !enPendientes.has(diaDeAusencia(a, ctx.timezone))),
  };
}

/** ¿Los tramos cubren el rango de punta a punta? */
function cubre(tramos: Rango[], rango: Rango): boolean {
  let hasta = rango.inicio;
  for (const t of [...tramos].sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    if (t.inicio > hasta) break;
    if (t.fin > hasta) hasta = t.fin;
  }
  return hasta >= rango.fin;
}

export type EstadoDeSala = { id: string; nombre: string; libres: number; de: number; ocupados: string[]; motivos: string[] };

export type GuardadoArmado = {
  estado: "armado";
  /** Todos los días pedidos, también los omitidos, en orden (AO7). */
  dias: DiaEvaluado[];
  salas: EstadoDeSala[];
  operacion: OperacionFechas;
  /** Los días que la operación toca: el candado de Y4 y el resumen de la solicitud. */
  diasTocados: string[];
};

/**
 * PURA — los pasos 3 a 8 de plan § 6: la forma, los días, lo que reemplaza,
 * qué día entra y cuál no, el consultorio de cada uno y la operación.
 */
export function armarGuardado(
  ctx: ContextoDeGuardado,
  entrada: GuardadoFechas,
  ahora: Date
): GuardadoArmado | RechazoFechas {
  const { timezone } = ctx;
  const hoy = dayIsoInTz(ahora, timezone);
  const { clase, sedeId, salaId, rangos, todoElDia, repetir, reemplaza } = entrada;

  const problema = problemaDeForma(ctx, entrada);
  if (problema) return rechazar("datos_invalidos", problema);

  const { fechas: pedidas, festivosOmitidos } = diasPedidos(entrada, ctx.festivos);
  if (pedidas.length + festivosOmitidos.length === 0) {
    return rechazar("datos_invalidos", "Ningún día cumple esa repetición.");
  }
  if (pedidas.length > LIMITES_078.diasPorGuardado) {
    return rechazar("datos_invalidos", `Se guardan como mucho ${LIMITES_078.diasPorGuardado} días a la vez.`);
  }

  const quitado = loQueReemplaza(ctx, entrada, hoy);
  if ("estado" in quitado) return quitado;
  const quitar = new Set(quitado.fechas.map((f) => f.id));
  const quitarAusencias = new Set(quitado.ausencias.map((a) => a.id));

  // Qué pasa con cada día.
  const fechasQueQuedan = ctx.fechas.filter((f) => !quitar.has(f.id));
  const ausenciasQueQuedan = ctx.ausencias
    .filter((a) => !quitarAusencias.has(a.id))
    .flatMap((a) => enTramosDeDia(new Date(a.desdeUtc), new Date(a.hastaUtc), timezone).map((t) => ({ ...t, motivo: a.motivo })));
  const evaluados: DiaEvaluado[] = pedidas.map((fecha) => ({
    ...evaluarDia({
      fecha, clase, rangos, todoElDia, hoy,
      horarioNegocio: ctx.weeklyHours,
      semanales: ctx.semanales,
      fechas: fechasQueQuedan,
      ausencias: ausenciasQueQuedan,
      diasEnPendientes: new Set(ctx.diasEnPendientes),
    }),
    sala: null,
  }));

  // El consultorio de cada día.
  const salas: EstadoDeSala[] = [];
  if (clase === "atiende") {
    const deLaSede = ctx.salas.filter((s) => s.sedeId === sedeId);
    const validos = evaluados.filter((d) => d.estado === "ok");
    const estados = deLaSede.map((s) => ({
      ...s,
      ...estadoDeSala({ salaId: s.id, dias: validos.map((d) => ({ fecha: d.fecha, rangos })), ocupaciones: ctx.ocupaciones }),
    }));
    salas.push(...estados.map(({ id, nombre, libres, de, ocupados, motivos }) => ({ id, nombre, libres, de, ocupados, motivos })));
    const ocupadosDelFijo = new Set(estados.find((s) => s.id === salaId)?.ocupados ?? []);
    for (const dia of validos) {
      if (salaId !== null && !ocupadosDelFijo.has(dia.fecha)) {
        dia.sala = "fija";
        continue;
      }
      // Con «cualquiera libre», el día no sirve si todos los consultorios están reservados para
      // otros o fuera de servicio durante TODAS sus horas. Una cita no cuenta: puede moverse.
      const fuera = (id: string) => ctx.ocupaciones.filter((o) => o.salaId === id && o.fecha === dia.fecha && !o.esCita);
      if (deLaSede.every((s) => rangos.every((r) => cubre(fuera(s.id), r)))) {
        Object.assign(dia, { estado: "omitido", motivo: "sin_consultorio", detalle: "no hay consultorio libre" });
      } else {
        dia.sala = "cualquiera";
      }
    }
  }

  const dias = [
    ...evaluados,
    ...festivosOmitidos.map((fecha): DiaEvaluado => ({ fecha, estado: "omitido", motivo: "festivo", detalle: "es festivo", sala: null })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const validos = dias.filter((d) => d.estado === "ok");

  // La serie: la que se reemplaza conserva su id con la regla nueva; si no, una
  // para una repetición o un grupo de días. «Solo este día» sale de su serie.
  const reemplazaSerie = reemplaza?.alcance === "serie";
  const series: SerieFechaDto[] = [];
  if (validos.length > 0 && (reemplazaSerie || repetir || validos.length > 1)) {
    series.push({
      id: reemplazaSerie ? reemplaza.serieId : newId("serieFecha"),
      clase,
      repite: repetir !== null,
      dias: repetir ? WEEKDAYS.filter((d) => repetir.dias.includes(d)) : [],
      desde: repetir ? repetir.desde : validos[0]!.fecha,
      hasta: repetir ? repetir.hasta : validos[validos.length - 1]!.fecha,
      omitirFestivos: repetir ? repetir.omitirFestivos : false,
    });
  }
  const serieId = series[0]?.id ?? null;
  const motivo = entrada.motivo?.trim() || null;
  const instante = (fecha: string, hora: string) =>
    (zonedWallClockToUtc(fecha, hora, timezone) ?? new Date(`${fecha}T${hora}:00Z`)).toISOString();

  const operacion: OperacionFechas = {
    quitar: [...quitar],
    quitarAusencias: [...quitarAusencias],
    poner: clase !== "atiende" ? [] : validos.flatMap((d) => rangos.map((r) => ({
      sedeId: sedeId!, fecha: d.fecha, inicio: r.inicio, fin: r.fin,
      salaId: d.sala === "fija" ? salaId : null, serieId,
    }))),
    ausencias: clase !== "no_atiende" ? [] : validos.flatMap((d) => (todoElDia
      ? [{ desdeUtc: instante(d.fecha, "00:00"), hastaUtc: instante(addDaysISO(d.fecha, 1), "00:00"), motivo, serieId }]
      : rangos.map((r) => ({ desdeUtc: instante(d.fecha, r.inicio), hastaUtc: instante(d.fecha, r.fin), motivo, serieId })))),
    series,
  };
  return { estado: "armado", dias, salas, operacion, diasTocados: diasDeLaOperacion(ctx, operacion) };
}

/** Los días que una operación quita o pone, en orden. */
function diasDeLaOperacion(
  ctx: Pick<ContextoDeGuardado, "fechas" | "ausencias" | "timezone">,
  operacion: OperacionFechas
): string[] {
  const deAusencia = (a: { desdeUtc: string; hastaUtc: string }) =>
    enTramosDeDia(new Date(a.desdeUtc), new Date(a.hastaUtc), ctx.timezone).map((t) => t.fecha);
  return [...new Set([
    ...ctx.fechas.filter((f) => operacion.quitar.includes(f.id)).map((f) => f.fecha),
    ...operacion.poner.map((f) => f.fecha),
    ...ctx.ausencias.filter((a) => operacion.quitarAusencias.includes(a.id)).flatMap(deAusencia),
    ...operacion.ausencias.flatMap(deAusencia),
  ])].sort();
}

/**
 * Lo que ocupa los consultorios de una sede entre dos días y no es del
 * profesional: citas activas de otros con su limpieza, bloqueos del consultorio
 * y las reservas de otros profesionales activos.
 */
async function leerOcupaciones(
  organizationId: string,
  profesionalId: string,
  salaIds: string[],
  desde: string,
  hasta: string,
  timezone: string
): Promise<OcupacionDeSala[]> {
  if (salaIds.length === 0) return [];
  const { booking, franjaFecha, profesional } = schema;
  const db = getDb();
  const desdeUtc = medianoche(desde, timezone).toISOString();
  const hastaUtc = medianoche(addDaysISO(hasta, 1), timezone).toISOString();
  const [citas, reservas] = await Promise.all([
    db.select({
      kind: booking.kind, salaId: booking.salaId, scheduledAt: booking.scheduledAt,
      durationMinutes: booking.durationMinutes, limpiezaMinutos: booking.limpiezaMinutos, notes: booking.notes,
    })
      .from(booking)
      .where(scoped(booking.organizationId, organizationId,
        inArray(booking.salaId, salaIds), inArray(booking.status, ["agendada", "realizada"]), eq(booking.isTest, false),
        or(isNull(booking.profesionalId), ne(booking.profesionalId, profesionalId)),
        sql`${booking.scheduledAt} < ${hastaUtc}::timestamp`,
        sql`${booking.scheduledAt} + make_interval(mins => ${booking.durationMinutes} + ${booking.limpiezaMinutos}) > ${desdeUtc}::timestamp`)),
    db.select({
      salaId: franjaFecha.salaId, fecha: franjaFecha.fecha, inicio: franjaFecha.inicio, fin: franjaFecha.fin,
      nombre: profesional.nombre,
    })
      .from(franjaFecha)
      .innerJoin(profesional, and(
        eq(profesional.organizationId, franjaFecha.organizationId), eq(profesional.id, franjaFecha.profesionalId)))
      .where(scoped(franjaFecha.organizationId, organizationId,
        inArray(franjaFecha.salaId, salaIds), ne(franjaFecha.profesionalId, profesionalId), eq(profesional.activo, true),
        gte(franjaFecha.fecha, desde), lte(franjaFecha.fecha, hasta))),
  ]);
  return [
    ...citas.flatMap((c) => {
      const esCita = c.kind === "session";
      const fin = new Date(c.scheduledAt.getTime() + (c.durationMinutes + c.limpiezaMinutos) * MS_POR_MINUTO);
      const motivo = esCita ? MOTIVO_CITA : c.notes ? `bloqueado: ${c.notes}` : "bloqueado";
      return enTramosDeDia(c.scheduledAt, fin, timezone).map((t) => ({ ...t, salaId: c.salaId!, motivo, esCita }));
    }),
    ...reservas.map((f) => ({
      fecha: f.fecha, inicio: f.inicio, fin: f.fin, salaId: f.salaId!, motivo: `reservado para ${f.nombre}`, esCita: false,
    })),
  ];
}

/** Las lecturas de un guardado. `hoy` es el de la zona de la agenda. */
async function leerContextoDeGuardado(
  organizationId: string,
  entrada: Pick<GuardadoFechas, "profesionalId" | "clase" | "dias" | "repetir" | "sedeId" | "reemplaza">,
  settings: { timezone: string; weeklyHours: WeeklyHours },
  hoy: string
): Promise<ContextoDeGuardado> {
  const { profesionalId, reemplaza } = entrada;
  const { timezone } = settings;
  const { serieFecha } = schema;
  const serieId = reemplaza?.alcance === "serie" ? reemplaza.serieId : null;
  const [sedes, salas, semanales, fechas, ausencias, series, festivos, solicitudes] = await Promise.all([
    sedesActivas(organizationId),
    listarSalas(organizationId, { incluirInactivas: false }),
    leerFranjas(organizationId, profesionalId),
    leerFechas(organizationId, { profesionalId, desde: hoy }),
    leerAusencias(organizationId, profesionalId, medianoche(hoy, timezone), medianoche(addDaysISO(hoy, LIMITES_078.diasHaciaAdelante + 366), timezone)),
    serieId === null ? Promise.resolve([]) : getDb()
      .select({
        id: serieFecha.id, clase: serieFecha.clase, repite: serieFecha.repite, dias: serieFecha.dias,
        desde: serieFecha.desde, hasta: serieFecha.hasta, omitirFestivos: serieFecha.omitirFestivos,
      })
      .from(serieFecha)
      .where(scoped(serieFecha.organizationId, organizationId,
        eq(serieFecha.id, serieId), eq(serieFecha.profesionalId, profesionalId)))
      .limit(1),
    leerFestivos(organizationId),
    solicitudesDeFechasDe(organizationId, profesionalId),
  ]);

  // El consultorio solo importa al cargar horas, y solo en los días que se pueden cargar.
  const pedidas = diasPedidos(entrada, festivos).fechas
    .filter((d) => esDiaDelCalendario(d) && d > hoy && d <= addDaysISO(hoy, LIMITES_078.diasHaciaAdelante));
  const deLaSede = salas.filter((s) => s.sedeId === entrada.sedeId).map((s) => s.id);
  const ocupaciones = entrada.clase === "atiende" && pedidas.length > 0
    ? await leerOcupaciones(organizationId, profesionalId, deLaSede, pedidas[0]!, pedidas[pedidas.length - 1]!, timezone)
    : [];

  return {
    profesionalId,
    timezone,
    weeklyHours: settings.weeklyHours,
    sedesActivas: sedes.map((s) => s.id),
    salas: salas.map((s) => ({ id: s.id, nombre: s.nombre, sedeId: s.sedeId })),
    semanales,
    fechas,
    ausencias,
    serie: series[0] ?? null,
    festivos,
    diasEnPendientes: [...new Set(solicitudes.flatMap((s) => s.dias))],
    ocupaciones,
  };
}

type CambioAbierto = {
  profesionalNombre: string;
  permiso: "directo" | "propio";
  ctx: ContextoDeGuardado;
  hoy: string;
  maxDaysAhead: number;
};
type GuardadoPreparado = GuardadoArmado & CambioAbierto & { afectadas: CitaDetallada[] };

/** Lo que guardar y quitar comparten antes de armar nada: quién, si puede, y lo vigente. */
async function abrirCambio(
  actor: SessionContext,
  entrada: Parameters<typeof leerContextoDeGuardado>[1],
  ahora: Date
): Promise<CambioAbierto | RechazoFechas> {
  const { organizationId } = actor;
  const { profesionalId, sedeId } = entrada;
  const profesional = await buscarProfesional(organizationId, profesionalId);
  if (!profesional) return rechazar("sin_permiso", SIN_PERMISO);
  const settings = await getSettings(organizationId);
  const hoy = dayIsoInTz(ahora, settings.timezone);
  const suyas = await sedesDelProfesional(organizationId, profesionalId, hoy);
  const permiso = await puedeEditarHorario(actor, profesionalId, [...new Set([...suyas, ...(sedeId ? [sedeId] : [])])]);
  if (permiso === "no") return rechazar("sin_permiso", SIN_PERMISO);
  const ctx = await leerContextoDeGuardado(organizationId, entrada, settings, hoy);
  return { profesionalNombre: profesional.nombre, permiso, ctx, hoy, maxDaysAhead: settings.maxDaysAhead };
}

/** Los nueve pasos de plan § 6: quién, si puede, qué entra, qué se aplica y a qué citas toca. */
async function prepararGuardado(
  actor: SessionContext,
  entrada: GuardadoFechas,
  ahora: Date
): Promise<GuardadoPreparado | RechazoFechas> {
  const abierto = await abrirCambio(actor, entrada, ahora);
  if ("estado" in abierto) return abierto;
  const armado = armarGuardado(abierto.ctx, entrada, ahora);
  if (armado.estado === "rechazado") return armado;
  const afectadas = await citasQueQuedanFuera(actor.organizationId, abierto.ctx, armado, ahora);
  return { ...armado, ...abierto, afectadas };
}

/** Las citas por venir que la operación deja sin horario. */
async function citasQueQuedanFuera(
  organizationId: string,
  ctx: ContextoDeGuardado,
  { operacion, diasTocados }: Pick<GuardadoArmado, "operacion" | "diasTocados">,
  ahora: Date
): Promise<CitaDetallada[]> {
  return citasAfectadas({
    citas: await citasFuturas(organizationId, ctx.profesionalId, ahora),
    propuesta: { tipo: "fechas", operacion, dias: diasTocados },
    timezone: ctx.timezone,
    fechas: ctx.fechas,
    semanales: ctx.semanales,
  });
}

export type SimulacionFechas = {
  estado: "simulado";
  dias: DiaEvaluado[];
  guardables: number;
  salas: EstadoDeSala[];
  afectadas: AfectadaDto[];
  frase: string | null;
  nota: string;
};

/** `?simular=1`: qué pasaría con cada día, sin escribir nada. */
export async function simularFechas(
  actor: SessionContext,
  entrada: GuardadoFechas,
  ahora: Date = new Date()
): Promise<SimulacionFechas | RechazoFechas> {
  const previo = await prepararGuardado(actor, entrada, ahora);
  if (previo.estado === "rechazado") return previo;
  const validos = previo.dias.filter((d) => d.estado === "ok").map((d) => d.fecha);
  return {
    estado: "simulado",
    dias: previo.dias,
    guardables: validos.length,
    salas: previo.salas,
    afectadas: previo.afectadas.map((c) => aAfectadaDto(c, previo.ctx.timezone)),
    frase: entrada.repetir ? fraseDeSerie(entrada.repetir, 0) : null,
    nota: notaDelAgente({ fechas: validos, hoy: previo.hoy, maxDaysAhead: previo.maxDaysAhead, clase: entrada.clase }),
  };
}

// ── aplicar ─────────────────────────────────────────────────────────────────

/** Lo que de verdad entró. `omitidos`: los días que otro guardado o una cita ganó en el último momento. */
export type Aplicado = {
  creadas: FranjaFechaDto[];
  quitadas: FranjaFechaDto[];
  ausenciasCreadas: AusenciaDto[];
  ausenciasQuitadas: AusenciaDto[];
  omitidos: { fecha: string; motivo: "cruza_fecha" | "no_atiende"; detalle: string }[];
};

/**
 * Aplica una operación ya armada (plan § 6). Las fechas van en UNA transacción;
 * las ausencias, después y una por una: `createBlock` y `cancelBooking` usan su
 * propia conexión. No lanza por un día que ya no cabe —lo devuelve en
 * `omitidos` y sigue con los demás (AO7)—; sí por una sede o un consultorio que
 * ya no existe, antes de haber escrito nada.
 *
 * `alGuardarFechas` corre al confirmar la transacción: quien tiene el turno de
 * la agenda lo suelta ahí, porque las ausencias no lo necesitan (una que choca
 * con una cita la rechaza la base).
 */
export async function aplicarOperacion(
  organizationId: string,
  profesionalId: string,
  operacion: OperacionFechas,
  autorUserId: string | null,
  alGuardarFechas?: () => void
): Promise<Aplicado> {
  const { franjaFecha, serieFecha } = schema;
  const { timezone } = await getSettings(organizationId);
  const vigentes = operacion.quitarAusencias.length === 0
    ? [] : await ausenciasPorId(organizationId, profesionalId, operacion.quitarAusencias);

  const { creadas, quitadas } = await getDb().transaction(async (tx) => {
    const quitadas = operacion.quitar.length === 0 ? [] : await tx
      .delete(franjaFecha)
      .where(scoped(franjaFecha.organizationId, organizationId,
        eq(franjaFecha.profesionalId, profesionalId), inArray(franjaFecha.id, operacion.quitar)))
      .returning(columnasDeFecha());
    for (const serie of operacion.series) {
      const { id, ...regla } = serie;
      // Una serie que se cambia entera conserva su id y toma la regla nueva.
      await tx
        .insert(serieFecha)
        .values({ id, organizationId, profesionalId, ...regla, autorUserId })
        .onConflictDoUpdate({
          target: serieFecha.id,
          set: regla,
          setWhere: scoped(serieFecha.organizationId, organizationId, eq(serieFecha.profesionalId, profesionalId)),
        });
    }
    const creadas = operacion.poner.length === 0 ? [] : await tx
      .insert(franjaFecha)
      .values(operacion.poner.map((f) => ({ id: newId("franjaFecha"), organizationId, profesionalId, ...f, autorUserId })))
      // El mismo doctor, día y hora de inicio ya guardados: es el doble envío, no un error.
      .onConflictDoNothing()
      .returning(columnasDeFecha());
    return { creadas, quitadas };
  });
  alGuardarFechas?.();

  const omitidos: Aplicado["omitidos"] = operacion.poner
    .filter((p) => !creadas.some((c) => c.fecha === p.fecha && c.inicio === p.inicio))
    .map((p) => ({ fecha: p.fecha, motivo: "cruza_fecha", detalle: `ya tiene ${p.inicio}–${p.fin}` }));

  for (const a of vigentes) await cancelBooking({ organizationId, bookingId: a.id });
  const ausenciasCreadas: AusenciaDto[] = [];
  for (const a of operacion.ausencias) {
    try {
      const bloqueo = await createBlock({
        organizationId, profesionalId, serieFechaId: a.serieId, startUtc: a.desdeUtc, notes: a.motivo,
        durationMinutes: Math.ceil((Date.parse(a.hastaUtc) - Date.parse(a.desdeUtc)) / MS_POR_MINUTO),
      });
      ausenciasCreadas.push({ id: bloqueo.id, ...a });
    } catch (err) {
      if (!(err instanceof BookingError) || err.code !== "slot_taken") throw err;
      omitidos.push({
        fecha: dayIsoInTz(new Date(a.desdeUtc), timezone), motivo: "no_atiende",
        detalle: "tiene una cita o una ausencia en esas horas",
      });
    }
  }
  return { creadas, quitadas, ausenciasCreadas, ausenciasQuitadas: vigentes, omitidos };
}

/** De esos ids, los bloqueos activos de ese profesional. */
async function ausenciasPorId(organizationId: string, profesionalId: string, ids: string[]): Promise<AusenciaDto[]> {
  const { booking } = schema;
  const filas = await getDb()
    .select({
      id: booking.id, scheduledAt: booking.scheduledAt, durationMinutes: booking.durationMinutes,
      notes: booking.notes, serieFechaId: booking.serieFechaId,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "block"), eq(booking.status, "agendada"),
      inArray(booking.id, ids)))
    .orderBy(asc(booking.scheduledAt), asc(booking.id));
  return filas.map(aAusenciaDto);
}

export type ResultadoFechas =
  | {
      estado: "aplicado";
      creadas: FranjaFechaDto[];
      quitadas: FranjaFechaDto[];
      ausenciasCreadas: AusenciaDto[];
      ausenciasQuitadas: AusenciaDto[];
      dias: DiaEvaluado[];
      serieId: string | null;
    }
  | { estado: "pendiente"; solicitudId: string; afectadas: number; dias: DiaEvaluado[] }
  | RechazoFechas;

type CambioListo = {
  profesionalNombre: string;
  permiso: "directo" | "propio";
  ctx: Pick<ContextoDeGuardado, "profesionalId" | "timezone" | "fechas" | "semanales">;
  operacion: OperacionFechas;
  diasTocados: string[];
  afectadas: CitaDetallada[];
};

/**
 * Lo que sigue a un cambio ya armado, al guardar y al quitar: con citas que
 * quedarían fuera es una solicitud y un pendiente por sede con citas, y nada
 * cambia (Y2); sin ellas se aplica, y si lo hizo el propio doctor queda aviso
 * en cada sede que toca (Y1).
 */
async function aplicarOProponer(
  actor: SessionContext,
  cambio: CambioListo,
  soltarTurno: () => void
): Promise<{ estado: "pendiente"; solicitudId: string; afectadas: number } | ({ estado: "aplicado" } & Aplicado) | RechazoFechas> {
  const { organizationId, userId } = actor;
  const { ctx, operacion, afectadas } = cambio;
  const { profesionalId } = ctx;
  const propuesta = { tipo: "fechas" as const, operacion, dias: cambio.diasTocados };
  const resumen = `${cambio.profesionalNombre}: ${
    resumenDePropuesta(ctx.semanales, propuesta, await nombresDeSedes(organizationId), ctx.timezone)}`;

  if (afectadas.length > 0) {
    const solicitudId = newId("solicitudCambio");
    const porSede = new Map<string | null, number>();
    for (const cita of afectadas) porSede.set(cita.sedeId, (porSede.get(cita.sedeId) ?? 0) + 1);
    await getDb().transaction(async (tx) => {
      await tx.insert(schema.solicitudCambio).values({
        id: solicitudId, organizationId, profesionalId, tipo: "fechas", propuesta, autorUserId: userId,
      });
      for (const [sedeId, cuantas] of porSede) {
        await crearPendiente({
          organizationId, tipo: "solicitud_cambio", sedeId, profesionalId, solicitudId, tx,
          detalle: { tipo: "solicitud_cambio", resumen, afectadas: cuantas },
        });
      }
    });
    avisarPendientes(organizationId);
    return { estado: "pendiente", solicitudId, afectadas: afectadas.length };
  }

  let aplicado: Aplicado;
  try {
    aplicado = await aplicarOperacion(organizationId, profesionalId, operacion, userId, soltarTurno);
  } catch (err) {
    if (esViolacionDeLlave(err)) return rechazar("datos_invalidos", "La sede o el consultorio ya no existe. Actualiza la vista.");
    throw err;
  }
  const cuantos = aplicado.creadas.length + aplicado.quitadas.length + aplicado.ausenciasCreadas.length + aplicado.ausenciasQuitadas.length;
  if (cambio.permiso === "propio" && cuantos > 0) {
    for (const sedeId of sedesTocadas(ctx.semanales, propuesta, ctx.fechas)) {
      await crearPendiente({
        organizationId, tipo: "cambio_aplicado", sedeId, profesionalId,
        detalle: { tipo: "cambio_aplicado", resumen },
      });
    }
  }
  return { estado: "aplicado", ...aplicado };
}

/** Los días que no entraron, en una frase: el motivo del primero. */
function primerMotivo(dias: DiaEvaluado[]): string {
  const omitido = dias.find((d) => d.estado === "omitido");
  return omitido?.detalle ? `Ningún día se puede guardar: ${omitido.detalle}.` : "Ningún día se puede guardar.";
}

/**
 * Guarda lo pedido (plan § 6). Todo —volver a mirar qué se puede y escribir las
 * fechas— va dentro del turno de la agenda: la reserva de un consultorio no la
 * protege la base (RG2).
 *
 * Si ningún día entra no se escribe NADA, tampoco lo que se iba a reemplazar:
 * cambiar un día a unas horas que no caben no lo borra.
 */
export async function guardarFechas(
  actor: SessionContext,
  entrada: GuardadoFechas,
  ahora: Date = new Date()
): Promise<ResultadoFechas> {
  const soltarTurno = await tomarTurnoDeAgenda(actor.organizationId);
  try {
    const previo = await prepararGuardado(actor, entrada, ahora);
    if (previo.estado === "rechazado") return previo;
    const { dias } = previo;
    if (!dias.some((d) => d.estado === "ok")) {
      if (dias.every((d) => d.motivo === "en_pendientes")) {
        return rechazar("ya_hay_solicitud", yaEnPendientes(dias.map((d) => d.fecha)), dias);
      }
      return rechazar("sin_dias_validos", primerMotivo(dias), dias);
    }

    const resultado = await aplicarOProponer(actor, previo, soltarTurno);
    if (resultado.estado === "rechazado") return resultado;
    if (resultado.estado === "pendiente") return { ...resultado, dias };

    const { omitidos, ...cuerpo } = resultado;
    // Lo que perdió en el último momento también se dice (AO7).
    const alFinal = dias.map((d): DiaEvaluado => {
      const perdido = omitidos.find((o) => o.fecha === d.fecha);
      return perdido ? { ...d, estado: "omitido", motivo: perdido.motivo, detalle: perdido.detalle, sala: null } : d;
    });
    if (cuerpo.creadas.length + cuerpo.ausenciasCreadas.length + cuerpo.quitadas.length + cuerpo.ausenciasQuitadas.length === 0) {
      return rechazar("sin_dias_validos", primerMotivo(alFinal), alFinal);
    }
    return { ...cuerpo, dias: alFinal, serieId: previo.operacion.series[0]?.id ?? null };
  } finally {
    soltarTurno();
  }
}

// ── quitar ──────────────────────────────────────────────────────────────────

/** Lo que se pide quitar (contrato § 2.4). */
export type QuitadoFechas = {
  profesionalId: string;
  alcance: "dia" | "serie";
  ids: string[];
  ausenciaIds: string[];
  serieId: string | null;
};

type QuitadoPreparado = CambioListo & { ctx: ContextoDeGuardado; cuantos: number };

async function prepararQuitado(
  actor: SessionContext,
  entrada: QuitadoFechas,
  ahora: Date
): Promise<QuitadoPreparado | RechazoFechas> {
  const { profesionalId, alcance, ids, ausenciaIds, serieId } = entrada;
  let reemplaza: Reemplazo;
  if (alcance === "dia") {
    if (ids.length + ausenciaIds.length === 0) return rechazar("datos_invalidos", "Elige qué quieres quitar.");
    reemplaza = { alcance, ids, ausenciaIds };
  } else {
    if (serieId === null) return rechazar("datos_invalidos", "Falta la serie que quieres quitar.");
    reemplaza = { alcance, serieId };
  }
  const abierto = await abrirCambio(actor, { profesionalId, clase: "no_atiende", dias: null, repetir: null, sedeId: null, reemplaza }, ahora);
  if ("estado" in abierto) return abierto;
  const { ctx } = abierto;

  const elegido = loElegido(ctx, reemplaza, abierto.hoy);
  if (elegido === null) return rechazar("no_encontrado", "Eso ya no existe. Actualiza la vista.");
  const enPendientes = diasEnPendientesDe(ctx, elegido);
  if (enPendientes.length > 0) return rechazar("ya_hay_solicitud", yaEnPendientes(enPendientes));

  const operacion: OperacionFechas = {
    quitar: elegido.fechas.map((f) => f.id),
    quitarAusencias: elegido.ausencias.map((a) => a.id),
    poner: [], ausencias: [], series: [],
  };
  const diasTocados = diasDeLaOperacion(ctx, operacion);
  const afectadas = await citasQueQuedanFuera(actor.organizationId, ctx, { operacion, diasTocados }, ahora);
  return {
    profesionalNombre: abierto.profesionalNombre, permiso: abierto.permiso, ctx, operacion, diasTocados, afectadas,
    cuantos: elegido.fechas.length + elegido.ausencias.length,
  };
}

/** `?simular=1`: cuánto se quitaría y qué citas quedarían por fuera, sin escribir nada. */
export async function simularQuitar(
  actor: SessionContext,
  entrada: QuitadoFechas,
  ahora: Date = new Date()
): Promise<{ estado: "simulado"; afectadas: AfectadaDto[]; cuantos: number } | RechazoFechas> {
  const previo = await prepararQuitado(actor, entrada, ahora);
  if ("estado" in previo) return previo;
  return { estado: "simulado", afectadas: previo.afectadas.map((c) => aAfectadaDto(c, previo.ctx.timezone)), cuantos: previo.cuantos };
}

/**
 * Quita un día o los días por venir de una serie. La fila de la serie no se
 * borra: los días pasados la siguen usando. Quitar una ausencia nunca deja citas
 * fuera —no puede haber una encima—, así que siempre aplica (U3).
 */
export async function quitarFechas(
  actor: SessionContext,
  entrada: QuitadoFechas,
  ahora: Date = new Date()
): Promise<ResultadoFechas> {
  const soltarTurno = await tomarTurnoDeAgenda(actor.organizationId);
  try {
    const previo = await prepararQuitado(actor, entrada, ahora);
    if ("estado" in previo) return previo;
    const resultado = await aplicarOProponer(actor, previo, soltarTurno);
    if (resultado.estado === "rechazado") return resultado;
    if (resultado.estado === "pendiente") return { ...resultado, dias: [] };
    const { omitidos: _omitidos, ...cuerpo } = resultado;
    return { ...cuerpo, dias: [], serieId: null };
  } finally {
    soltarTurno();
  }
}
