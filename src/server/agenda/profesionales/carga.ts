/**
 * 075 — Cargar la entrada del motor (plan § 5 «Carga y fachada»).
 *
 * `repartirOcupacion` es PURA: decide a quién ocupa cada fila de `booking`.
 * `repartirFechas` (078) también: qué ofrece y qué reserva cada fecha suelta.
 * `armarProfesionalesMotor` (079), otra: el lugar y el peso de cada profesional
 * para el servicio que se consulta, y lo que no atiende.
 * `cargarAgenda` (080) es la lectura de la base del motor: trae el catálogo,
 * las franjas, las solicitudes abiertas y las citas, siempre con `scoped()`, sin
 * escribir nada. `cargarEntrada` le suma lo que depende del tipo de cita y arma
 * la `EntradaMotor`.
 */
import { asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { type FranjaDto, type PropuestaCambio } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { OperacionFechas } from "@/lib/disponibilidad-fechas";
import { dayIsoInTz, normalizarVentana, weekdayKeyOf, zonedWallClockToUtc } from "@/lib/time/slots";
import { franjasOfrecibles } from "@/server/agenda/profesionales/franjas";
import type {
  EntradaMotor,
  FranjaMotor,
  IntervaloUtc,
  ProfesionalMotor,
  ReservaSala,
  SalaMotor,
} from "@/server/agenda/profesionales/motor";
import type { CalendarSettings } from "@/server/agenda/settings";

const MS_POR_MINUTO = 60_000;
const MS_POR_DIA = 86_400_000;
/** Los extremos que Postgres acepta en un `timestamp` escrito en ISO (años 0001–9999). */
const MIN_INSTANTE_MS = Date.parse("0001-01-01T00:00:00Z");
const MAX_INSTANTE_MS = Date.parse("9999-12-31T23:59:59Z");

/** Lo que `repartirOcupacion` necesita de cada fila de `booking`. */
export type FilaOcupacion = {
  id: string;
  kind: "session" | "block";
  scheduledAt: Date;
  durationMinutes: number;
  limpiezaMinutos: number;
  profesionalId: string | null;
  salaId: string | null;
};

export type Ocupacion = Pick<
  EntradaMotor,
  "ocupadoProfesional" | "ocupadoSala" | "cierres" | "citasPorDia"
>;

function intervalo(inicioMs: number, minutos: number): IntervaloUtc {
  return { startUtc: new Date(inicioMs).toISOString(), endUtc: new Date(inicioMs + minutos * MS_POR_MINUTO).toISOString() };
}

function agregar(mapa: Record<string, IntervaloUtc[]>, clave: string, valor: IntervaloUtc): void {
  (mapa[clave] ??= []).push(valor);
}

/**
 * A quién ocupa cada fila (plan § 5, «Reparto de cada fila»):
 *
 * | La fila tiene | Va a |
 * |---|---|
 * | `profesionalId` | `ocupadoProfesional`: `[inicio, inicio + duración)` |
 * | `salaId` | `ocupadoSala`: `[inicio, inicio + duración + limpieza)` |
 * | `kind = 'block'`, ni uno ni otro | `cierres`: `[inicio, inicio + duración)` |
 * | `kind = 'session'`, ni uno ni otro (cita de antes de la 075) | nada: no retiene doctor ni consultorio |
 * | `kind = 'session'` y `profesionalId` | además suma 1 en `citasPorDia` |
 *
 * Una ausencia es un bloqueo con profesional: lo ocupa pero no cuenta como
 * cita. Solo un BLOQUEO general cierra la hora a todos: una cita anterior a la
 * feature aparece «sin doctor» en Pendientes y, como dice la spec, no retiene
 * a nadie (R6). El día de `citasPorDia` es el LOCAL del negocio.
 */
export function repartirOcupacion(filas: FilaOcupacion[], timezone: string): Ocupacion {
  const ocupadoProfesional: Record<string, IntervaloUtc[]> = {};
  const ocupadoSala: Record<string, IntervaloUtc[]> = {};
  const cierres: IntervaloUtc[] = [];
  const citasPorDia: Record<string, Record<string, number>> = {};

  for (const fila of filas) {
    const inicioMs = fila.scheduledAt.getTime();
    if (fila.profesionalId !== null) {
      agregar(ocupadoProfesional, fila.profesionalId, intervalo(inicioMs, fila.durationMinutes));
      if (fila.kind === "session") {
        const dia = dayIsoInTz(fila.scheduledAt, timezone);
        const delProfesional = (citasPorDia[fila.profesionalId] ??= {});
        delProfesional[dia] = (delProfesional[dia] ?? 0) + 1;
      }
    }
    if (fila.salaId !== null) {
      agregar(ocupadoSala, fila.salaId, intervalo(inicioMs, fila.durationMinutes + fila.limpiezaMinutos));
    }
    if (fila.profesionalId === null && fila.salaId === null && fila.kind === "block") {
      cierres.push(intervalo(inicioMs, fila.durationMinutes));
    }
  }
  return { ocupadoProfesional, ocupadoSala, cierres, citasPorDia };
}

/** Lo que `repartirFechas` necesita de cada fila de `franja_fecha`. */
export type FilaFecha = {
  id: string; profesionalId: string; sedeId: string;
  fecha: string; inicio: string; fin: string; salaId: string | null;
};

/**
 * 078 — Qué hace cada fecha suelta en el motor:
 *
 * - **ofrece** sus horas, salvo que una solicitud pendiente la quite (Y2);
 * - **reserva** su consultorio fijo para el doctor, la quite o no una
 *   solicitud: hasta que se apruebe, el consultorio sigue siendo suyo.
 *
 * Un consultorio inactivo, de una sede retirada o de otra sede se lee como
 * «cualquiera libre»: ni se exige ni se reserva (K6). Las de un doctor
 * inactivo o de una sede retirada no cuentan.
 */
export function repartirFechas(filas: FilaFecha[], ctx: {
  timezone: string;
  profesionalesActivos: ReadonlySet<string>;
  sedesActivas: ReadonlySet<string>;
  /** salaId → sedeId, solo las activas de sedes activas. */
  salasActivas: ReadonlyMap<string, string>;
  /** ids de `franja_fecha` que una solicitud de fechas pendiente quita. */
  enSolicitud: ReadonlySet<string>;
}): { franjas: FranjaMotor[]; reservasSala: Record<string, ReservaSala[]> } {
  const franjas: FranjaMotor[] = [];
  const reservasSala: Record<string, ReservaSala[]> = {};
  for (const f of filas) {
    if (!ctx.profesionalesActivos.has(f.profesionalId) || !ctx.sedesActivas.has(f.sedeId)) continue;
    const salaId = f.salaId !== null && ctx.salasActivas.get(f.salaId) === f.sedeId ? f.salaId : null;

    const dia = weekdayKeyOf(f.fecha, ctx.timezone);
    if (dia !== null && !ctx.enSolicitud.has(f.id)) {
      franjas.push({
        profesionalId: f.profesionalId, sedeId: f.sedeId, dia, inicio: f.inicio, fin: f.fin,
        servicioIds: null, fecha: f.fecha, salaId,
      });
    }

    if (salaId === null) continue;
    const desde = zonedWallClockToUtc(f.fecha, f.inicio, ctx.timezone);
    const hasta = zonedWallClockToUtc(f.fecha, f.fin, ctx.timezone);
    if (desde === null || hasta === null) continue;
    (reservasSala[salaId] ??= []).push({
      startUtc: desde.toISOString(), endUtc: hasta.toISOString(), profesionalId: f.profesionalId,
    });
  }
  return { franjas, reservasSala };
}

export type EntradaCargada = {
  entrada: Omit<EntradaMotor, "preferidoId" | "motivoPreferido" | "soloPreferido" | "sedePreferidaId" | "duracionMinutos">;
  nombres: { profesional: Record<string, string>; sede: Record<string, string>; sala: Record<string, string> };
};

/** Los estados de una cita que todavía ocupan agenda. */
const ESTADOS_QUE_OCUPAN = ["agendada", "realizada"] as const;

/**
 * Lo que una solicitud abierta cambia de lo que se ofrece: un horario
 * propuesto recorta las franjas (S3), una ausencia propuesta ocupa al
 * profesional, y una de fechas (078) deja de ofrecer las que quita y ocupa
 * con sus ausencias. Una propuesta que no se entiende no cambia nada.
 */
export function leerPropuesta(valor: unknown): PropuestaCambio | null {
  if (typeof valor !== "object" || valor === null) return null;
  const p = valor as Record<string, unknown>;
  if (p.tipo === "horario" && Array.isArray(p.franjas)) {
    return { tipo: "horario", franjas: p.franjas as FranjaDto[] };
  }
  if (p.tipo === "ausencia" && typeof p.desdeUtc === "string" && typeof p.hastaUtc === "string") {
    return { tipo: "ausencia", desdeUtc: p.desdeUtc, hastaUtc: p.hastaUtc, motivo: typeof p.motivo === "string" ? p.motivo : null };
  }
  if (p.tipo === "fechas" && typeof p.operacion === "object" && p.operacion !== null) {
    const o = p.operacion as Partial<OperacionFechas>;
    if (!Array.isArray(o.quitar) || !Array.isArray(o.ausencias)) return null;
    return {
      tipo: "fechas",
      operacion: {
        quitar: o.quitar,
        poner: Array.isArray(o.poner) ? o.poner : [],
        quitarAusencias: Array.isArray(o.quitarAusencias) ? o.quitarAusencias : [],
        ausencias: o.ausencias,
        series: Array.isArray(o.series) ? o.series : [],
      },
      dias: Array.isArray(p.dias) ? (p.dias as string[]) : [],
    };
  }
  return null;
}

/**
 * 079 — Los profesionales como los lee el motor para UN servicio. Su lugar y su
 * peso son los de la especialidad del servicio; si el servicio no tiene (o el
 * profesional no la tiene, y entonces no es apto), su orden general y peso 1.
 * Salen en el orden en que llegan.
 */
export function armarProfesionalesMotor(input: {
  /** Activos. */
  profesionales: { id: string; nombre: string; orden: number }[];
  enlaces: { profesionalId: string; especialidadId: string; orden: number; peso: number }[];
  excluidos: { profesionalId: string; servicioId: string }[];
  /** La especialidad del servicio de la entrada, o null. */
  especialidadId: string | null;
}): ProfesionalMotor[] {
  return input.profesionales.map((p) => {
    const suyos = input.enlaces.filter((e) => e.profesionalId === p.id);
    const enlace = suyos.find((e) => e.especialidadId === input.especialidadId);
    return {
      id: p.id,
      nombre: p.nombre,
      orden: enlace?.orden ?? p.orden,
      especialidadIds: suyos.map((e) => e.especialidadId),
      serviciosExcluidos: input.excluidos.filter((x) => x.profesionalId === p.id).map((x) => x.servicioId),
      peso: enlace?.peso ?? 1,
    };
  });
}

/** 080 — Lo del motor que sale igual para cualquier tipo de cita. */
export type AgendaCargada = {
  agenda: Omit<EntradaCargada["entrada"], "servicio" | "profesionales">;
  /** Los activos, en el orden general. */
  profesionales: { id: string; nombre: string; orden: number }[];
  nombres: EntradaCargada["nombres"];
};

type OpcionesDeCarga = {
  fromISO: string; toISO: string;
  now: Date; settings: CalendarSettings;
  excludeBookingId?: string;
};

/**
 * Todo lo que el motor necesita de una ventana de días (los dos extremos
 * incluidos, en la zona del negocio), salvo lo que depende del tipo de cita.
 *
 * Las citas se leen por SOLAPAMIENTO con `[fromISO − 1 día, toISO + 2 días)`
 * en UTC y no por fecha de inicio: una ausencia es una sola fila que puede
 * durar hasta 31 días y empezar antes de la ventana.
 *
 * Los filtros de «activo», «no es de prueba» y «ocupa agenda» se aplican en la
 * consulta y se repiten aquí: lo que el motor no debe ver nunca llega a él.
 */
export async function cargarAgenda(organizationId: string, opts: OpcionesDeCarga): Promise<AgendaCargada> {
  const { settings } = opts;
  const db = getDb();
  const { profesional, franjaProfesional, franjaFecha, solicitudCambio, sala, sede, booking } = schema;

  // 075 R5: la misma ventana que usa la fachada (un día imposible cuenta como
  // ausente, una ventana desmedida se recorta) y, además, instantes que
  // Postgres acepta aunque la ventana toque el primero o el último día.
  const { fromISO, toISO } = normalizarVentana({
    fromISO: opts.fromISO, toISO: opts.toISO, hoyISO: dayIsoInTz(opts.now, settings.timezone), maxDaysAhead: settings.maxDaysAhead,
  });
  const desde = new Date(Math.max(Date.parse(`${fromISO}T00:00:00Z`) - MS_POR_DIA, MIN_INSTANTE_MS));
  const hasta = new Date(Math.min(Date.parse(`${toISO}T00:00:00Z`) + 2 * MS_POR_DIA, MAX_INSTANTE_MS));

  const [profesionales, franjas, solicitudes, salas, sedes, citas, fechas] = await Promise.all([
    db.select({ id: profesional.id, nombre: profesional.nombre, orden: profesional.orden, activo: profesional.activo })
      .from(profesional)
      .where(scoped(profesional.organizationId, organizationId, eq(profesional.activo, true)))
      .orderBy(asc(profesional.orden), asc(profesional.id)),
    db.select({
      profesionalId: franjaProfesional.profesionalId, sedeId: franjaProfesional.sedeId, dia: franjaProfesional.dia,
      inicio: franjaProfesional.inicio, fin: franjaProfesional.fin, servicioIds: franjaProfesional.servicioIds,
    })
      .from(franjaProfesional)
      .where(scoped(franjaProfesional.organizationId, organizationId))
      .orderBy(asc(franjaProfesional.inicio), asc(franjaProfesional.id)),
    db.select({
      profesionalId: solicitudCambio.profesionalId, tipo: solicitudCambio.tipo,
      estado: solicitudCambio.estado, propuesta: solicitudCambio.propuesta,
    })
      .from(solicitudCambio)
      .where(scoped(solicitudCambio.organizationId, organizationId, eq(solicitudCambio.estado, "pendiente"))),
    db.select({
      id: sala.id, nombre: sala.nombre, sedeId: sala.sedeId, orden: sala.orden, equipamiento: sala.equipamiento,
      limpiezaMinutos: sala.limpiezaMinutos, activa: sala.activa,
    })
      .from(sala)
      .where(scoped(sala.organizationId, organizationId, eq(sala.activa, true)))
      .orderBy(asc(sala.orden), asc(sala.id)),
    db.select({ id: sede.id, nombre: sede.nombre, retiradaAt: sede.retiradaAt })
      .from(sede)
      .where(scoped(sede.organizationId, organizationId)),
    db.select({
      id: booking.id, kind: booking.kind, status: booking.status, isTest: booking.isTest,
      scheduledAt: booking.scheduledAt, durationMinutes: booking.durationMinutes,
      limpiezaMinutos: booking.limpiezaMinutos, profesionalId: booking.profesionalId, salaId: booking.salaId,
    })
      .from(booking)
      .where(scoped(
        booking.organizationId,
        organizationId,
        inArray(booking.status, [...ESTADOS_QUE_OCUPAN]),
        eq(booking.isTest, false),
        opts.excludeBookingId ? ne(booking.id, opts.excludeBookingId) : undefined,
        // Se solapa con la ventana: empieza antes de que acabe y termina,
        // con su limpieza, después de que empiece.
        sql`${booking.scheduledAt} < ${hasta.toISOString()}::timestamp`,
        sql`${booking.scheduledAt} + make_interval(mins => ${booking.durationMinutes} + ${booking.limpiezaMinutos}) > ${desde.toISOString()}::timestamp`
      ))
      .orderBy(asc(booking.scheduledAt)),
    // 078 — Las fechas sueltas de la ventana («YYYY-MM-DD» se compara como texto).
    db.select({
      id: franjaFecha.id, profesionalId: franjaFecha.profesionalId, sedeId: franjaFecha.sedeId,
      fecha: franjaFecha.fecha, inicio: franjaFecha.inicio, fin: franjaFecha.fin, salaId: franjaFecha.salaId,
    })
      .from(franjaFecha)
      .where(scoped(franjaFecha.organizationId, organizationId, gte(franjaFecha.fecha, fromISO), lte(franjaFecha.fecha, toISO)))
      .orderBy(asc(franjaFecha.fecha), asc(franjaFecha.inicio), asc(franjaFecha.id)),
  ]);

  // Catálogo activo.
  const sedesActivas = new Map(sedes.filter((s) => s.retiradaAt === null).map((s) => [s.id, s.nombre]));
  const porOrden = <T extends { orden: number; id: string }>(a: T, b: T) =>
    a.orden - b.orden || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const activos = profesionales.filter((p) => p.activo).sort(porOrden);
  const idsActivos = new Set(activos.map((p) => p.id));
  const salasMotor: SalaMotor[] = salas
    .filter((s) => s.activa && sedesActivas.has(s.sedeId))
    .sort(porOrden)
    .map((s) => ({
      id: s.id, sedeId: s.sedeId, orden: s.orden, equipamiento: s.equipamiento,
      // La limpieza de la sala, o la del negocio si no tiene la suya.
      limpiezaMinutos: s.limpiezaMinutos ?? settings.bufferMinutes,
    }));

  // Franjas vigentes, recortadas por la solicitud abierta de cada profesional.
  const ocupacionDeSolicitudes: Record<string, IntervaloUtc[]> = {};
  const propuestas = new Map<string, FranjaDto[]>();
  const enSolicitud = new Set<string>();
  for (const s of solicitudes) {
    if (s.estado !== "pendiente" || !idsActivos.has(s.profesionalId)) continue;
    const propuesta = leerPropuesta(s.propuesta);
    if (propuesta?.tipo === "horario") propuestas.set(s.profesionalId, propuesta.franjas);
    if (propuesta?.tipo === "ausencia") {
      agregar(ocupacionDeSolicitudes, s.profesionalId, { startUtc: propuesta.desdeUtc, endUtc: propuesta.hastaUtc });
    }
    if (propuesta?.tipo === "fechas") {
      for (const id of propuesta.operacion.quitar) enSolicitud.add(id);
      for (const a of propuesta.operacion.ausencias) {
        agregar(ocupacionDeSolicitudes, s.profesionalId, { startUtc: a.desdeUtc, endUtc: a.hastaUtc });
      }
    }
  }
  const franjasMotor: FranjaMotor[] = [];
  for (const p of activos) {
    const vigentes: FranjaDto[] = franjas
      .filter((f) => f.profesionalId === p.id && sedesActivas.has(f.sedeId))
      .map((f) => ({ dia: f.dia, inicio: f.inicio, fin: f.fin, sedeId: f.sedeId, servicioIds: f.servicioIds }));
    for (const f of franjasOfrecibles(vigentes, propuestas.get(p.id) ?? null)) {
      franjasMotor.push({ profesionalId: p.id, sedeId: f.sedeId, dia: f.dia, inicio: f.inicio, fin: f.fin, servicioIds: f.servicioIds });
    }
  }

  const deFechas = repartirFechas(fechas, {
    timezone: settings.timezone,
    profesionalesActivos: idsActivos,
    sedesActivas: new Set(sedesActivas.keys()),
    salasActivas: new Map(salasMotor.map((s) => [s.id, s.sedeId])),
    enSolicitud,
  });
  franjasMotor.push(...deFechas.franjas);

  // Ocupación: solo citas que ocupan agenda, que no son de prueba y que no son la que se mueve.
  const filas: FilaOcupacion[] = citas
    .filter((c) => (ESTADOS_QUE_OCUPAN as readonly string[]).includes(c.status) && !c.isTest && c.id !== opts.excludeBookingId)
    .map((c) => ({
      id: c.id, kind: c.kind, scheduledAt: c.scheduledAt, durationMinutes: c.durationMinutes,
      limpiezaMinutos: c.limpiezaMinutos, profesionalId: c.profesionalId, salaId: c.salaId,
    }));
  const ocupacion = repartirOcupacion(filas, settings.timezone);
  for (const [profesionalId, intervalos] of Object.entries(ocupacionDeSolicitudes)) {
    for (const i of intervalos) agregar(ocupacion.ocupadoProfesional, profesionalId, i);
  }

  return {
    agenda: {
      franjas: franjasMotor,
      salas: salasMotor,
      ...ocupacion,
      reservasSala: deFechas.reservasSala,
      horarioNegocio: settings.weeklyHours,
      timezone: settings.timezone,
      pasoMinutos: settings.slotMinutes,
      desdeISO: fromISO,
      hastaISO: toISO,
      minInicioMs: opts.now.getTime() + settings.minNoticeHours * 3_600_000,
      regla: settings.reglaProfesional,
    },
    profesionales: activos.map((p) => ({ id: p.id, nombre: p.nombre, orden: p.orden })),
    nombres: {
      profesional: Object.fromEntries(activos.map((p) => [p.id, p.nombre])),
      sede: Object.fromEntries(sedesActivas),
      sala: Object.fromEntries(salas.map((s) => [s.id, s.nombre])),
    },
  };
}

/**
 * Lee todo lo que el motor necesita para un servicio y una ventana de días:
 * `cargarAgenda` más el servicio, el lugar y el peso de cada profesional para
 * él y quién no lo atiende. `null` ⇒ el servicio no existe o está inactivo.
 */
export async function cargarEntrada(
  organizationId: string,
  opts: OpcionesDeCarga & { servicioId: string }
): Promise<EntradaCargada | null> {
  const db = getDb();
  const { servicio, profesionalEspecialidad, profesionalServicioExcluido } = schema;
  const [servicios, especialidades, excluidos, cargada] = await Promise.all([
    db.select({
      id: servicio.id, duracionMinutos: servicio.duracionMinutos,
      especialidadId: servicio.especialidadId, equipamientoRequerido: servicio.equipamientoRequerido,
      salaIds: servicio.salaIds, activo: servicio.activo,
    })
      .from(servicio)
      .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, opts.servicioId)))
      .limit(1),
    db.select({
      profesionalId: profesionalEspecialidad.profesionalId, especialidadId: profesionalEspecialidad.especialidadId,
      orden: profesionalEspecialidad.orden, peso: profesionalEspecialidad.peso,
    })
      .from(profesionalEspecialidad)
      .where(scoped(profesionalEspecialidad.organizationId, organizationId)),
    // 079 — Quién NO atiende este servicio.
    db.select({ profesionalId: profesionalServicioExcluido.profesionalId, servicioId: profesionalServicioExcluido.servicioId })
      .from(profesionalServicioExcluido)
      .where(scoped(profesionalServicioExcluido.organizationId, organizationId,
        eq(profesionalServicioExcluido.servicioId, opts.servicioId))),
    cargarAgenda(organizationId, opts),
  ]);

  const elServicio = servicios[0];
  if (!elServicio || !elServicio.activo) return null;

  return {
    entrada: {
      servicio: {
        id: elServicio.id, duracionMinutos: elServicio.duracionMinutos,
        especialidadId: elServicio.especialidadId, equipamientoRequerido: elServicio.equipamientoRequerido,
        salaIds: elServicio.salaIds,
      },
      profesionales: armarProfesionalesMotor({
        profesionales: cargada.profesionales, enlaces: especialidades, excluidos, especialidadId: elServicio.especialidadId,
      }),
      ...cargada.agenda,
    },
    nombres: cargada.nombres,
  };
}
