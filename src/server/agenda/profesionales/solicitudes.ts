/**
 * 075 — Solicitudes de cambio de horario (plan § 8).
 *
 * `citasAfectadas` y `resumenDePropuesta` son PURAS. `proponerCambio` y
 * `simularCambio` leen y escriben; `aprobarSolicitud`, `rechazarSolicitud` y
 * `retirarSolicitud` (T53) resuelven una solicitud abierta.
 */
import { and, asc, eq, gt, inArray, lt, sql, type SQL } from "drizzle-orm";
import {
  DIAS,
  ETIQUETA_DIA,
  type AfectadaDto,
  type FranjaDto,
  type PropuestaCambio,
  type SolicitudDto,
} from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { diaCorto, enumerar, type FranjaFechaDto } from "@/lib/disponibilidad-fechas";
import { addDaysISO, dayIsoInTz, labelInTz, timeInTz, weekdayKeyOf } from "@/lib/time/slots";
import { perfilDelActor, puedeEditarHorario, sedesConCapacidad } from "@/server/agenda/profesionales/acceso";
import { esViolacionDeLlave, esViolacionUnica } from "@/server/agenda/profesionales/errores";
import { aplicarOperacion, leerFechas } from "@/server/agenda/profesionales/fechas";
import { cruceConFechas, leerFranjas, reemplazarFranjas, validarFranjas } from "@/server/agenda/profesionales/franjas";
import { avisarPendientes, crearPendiente } from "@/server/agenda/profesionales/pendientes";
import { BookingError, createBlock } from "@/server/agenda/service";
import { esInstanteValido } from "@/server/agenda/profesionales/validacion";
import { getSettings } from "@/server/agenda/settings";

export type CitaParaRevisar = {
  id: string;
  scheduledAt: Date;
  durationMinutes: number;
  sedeId: string | null;
  servicioId: string | null;
  contactoNombre: string;
};

/** ¿Esta franja contiene la cita entera? Hora de pared del negocio. */
function franjaContiene(
  franja: FranjaDto,
  cita: CitaParaRevisar,
  dia: FranjaDto["dia"],
  desde: string,
  hasta: string
): boolean {
  if (franja.dia !== dia) return false;
  // Una cita sin sede no se descarta por la sede de la franja.
  if (cita.sedeId !== null && franja.sedeId !== cita.sedeId) return false;
  if (franja.inicio > desde || franja.fin < hasta) return false;
  if (franja.servicioIds === null) return true;
  return cita.servicioId !== null && franja.servicioIds.includes(cita.servicioId);
}

/** Dónde cae una cita en el reloj del negocio, o null si pasa de un día a otro. */
function enHoraDePared(cita: CitaParaRevisar, timezone: string) {
  const fin = new Date(cita.scheduledAt.getTime() + cita.durationMinutes * 60_000);
  const fecha = dayIsoInTz(cita.scheduledAt, timezone);
  if (dayIsoInTz(fin, timezone) !== fecha) return null;
  const dia = weekdayKeyOf(fecha, timezone);
  if (dia === null) return null;
  return {
    fecha,
    dia,
    desde: timeInTz(cita.scheduledAt.toISOString(), timezone),
    hasta: timeInTz(fin.toISOString(), timezone),
  };
}

/** 078 — ¿Esta fecha suelta contiene la cita entera? Una fecha admite todos los servicios del doctor. */
function fechaContiene(
  franja: Pick<FranjaFechaDto, "fecha" | "inicio" | "fin" | "sedeId">,
  cita: CitaParaRevisar,
  donde: { fecha: string; desde: string; hasta: string }
): boolean {
  if (franja.fecha !== donde.fecha) return false;
  if (cita.sedeId !== null && franja.sedeId !== cita.sedeId) return false;
  return franja.inicio <= donde.desde && franja.fin >= donde.hasta;
}

function seCruzaConAusencia(cita: CitaParaRevisar, ausencia: { desdeUtc: string; hastaUtc: string }): boolean {
  const inicio = cita.scheduledAt.getTime();
  const fin = inicio + cita.durationMinutes * 60_000;
  return inicio < Date.parse(ausencia.hastaUtc) && Date.parse(ausencia.desdeUtc) < fin;
}

/**
 * Las citas que la propuesta deja sin horario.
 *
 * - `horario`: queda afectada si NINGUNA franja propuesta la contiene entera
 *   (mismo día de la semana en la zona del negocio, misma sede,
 *   `inicio ≤ hora de la cita` y `fin ≥ hora de fin`, y el servicio de la cita
 *   admitido por la franja). Una cita que cruza la medianoche local queda
 *   afectada siempre: una franja no pasa de un día a otro. Una cita dentro de
 *   una de sus `fechas` sueltas (078 Y5) no depende del horario semanal.
 * - `ausencia`: queda afectada si se cruza con `[desdeUtc, hastaUtc)`.
 * - `fechas` (078 Y2): queda afectada si cruza una de sus ausencias, o si la
 *   contenía una fecha que el cambio quita y después no la contiene nada: ni el
 *   horario semanal vigente ni las fechas que quedan. La que ya estaba fuera de
 *   todo horario antes del cambio no se cuenta.
 */
export function citasAfectadas<C extends CitaParaRevisar>(input: {
  citas: C[];
  propuesta: PropuestaCambio;
  timezone: string;
  /** 078 — Fechas sueltas vigentes del profesional. */
  fechas?: FranjaFechaDto[];
  /** 078 — Solo con `fechas` como propuesta: su horario semanal vigente. */
  semanales?: FranjaDto[];
}): C[] {
  const { citas, propuesta, timezone } = input;
  const vigentes = input.fechas ?? [];

  if (propuesta.tipo === "ausencia") return citas.filter((cita) => seCruzaConAusencia(cita, propuesta));

  if (propuesta.tipo === "fechas") {
    const { quitar, poner, ausencias } = propuesta.operacion;
    const quitadas = new Set(quitar);
    const dias = new Set(propuesta.dias);
    const antes = vigentes.filter((f) => quitadas.has(f.id));
    const despues = [...vigentes.filter((f) => !quitadas.has(f.id)), ...poner];
    const semanales = input.semanales ?? [];
    return citas.filter((cita) => {
      if (ausencias.some((a) => seCruzaConAusencia(cita, a))) return true;
      const donde = enHoraDePared(cita, timezone);
      if (donde === null || !dias.has(donde.fecha)) return false;
      if (!antes.some((f) => fechaContiene(f, cita, donde))) return false;
      return !despues.some((f) => fechaContiene(f, cita, donde))
        && !semanales.some((f) => franjaContiene(f, cita, donde.dia, donde.desde, donde.hasta));
    });
  }

  return citas.filter((cita) => {
    const donde = enHoraDePared(cita, timezone);
    if (donde === null) return true;
    return !propuesta.franjas.some((franja) => franjaContiene(franja, cita, donde.dia, donde.desde, donde.hasta))
      && !vigentes.some((f) => fechaContiene(f, cita, donde));
  });
}

// ── el resumen en una frase ─────────────────────────────────────────────────

export type NombresParaResumen = { sede: Record<string, string> };

const enPalabras = (dia: FranjaDto["dia"]) => ETIQUETA_DIA[dia].toLowerCase();
const nombreDeSede = (nombres: NombresParaResumen, sedeId: string) => nombres.sede[sedeId] ?? "otra sede";

const mismoHorario = (a: FranjaDto, b: FranjaDto) =>
  a.dia === b.dia && a.inicio === b.inicio && a.fin === b.fin && a.sedeId === b.sedeId;

function mismosServicios(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");
}

const porDiaYHora = (a: FranjaDto, b: FranjaDto) =>
  DIAS.indexOf(a.dia) - DIAS.indexOf(b.dia) || a.inicio.localeCompare(b.inicio) || a.sedeId.localeCompare(b.sedeId);

function fechaEnPalabras(fecha: Date, timezone: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: timezone, weekday: "long", day: "numeric", month: "long" })
    .format(fecha)
    .replace(",", "");
}

/** Cuántos días se nombran uno por uno en una frase. */
const DIAS_NOMBRADOS = 5;

/** «el 3 mar», «3 días (del 3 al 5 mar)», «2 días (3 mar, 10 mar)». */
function diasEnPalabras(dias: string[]): string {
  const primero = dias[0]!;
  const ultimo = dias[dias.length - 1]!;
  if (dias.length === 1) return `el ${diaCorto(primero)}`;
  if (dias.length > 2 && ultimo === addDaysISO(primero, dias.length - 1)) {
    const mismoMes = primero.slice(0, 7) === ultimo.slice(0, 7);
    return `${dias.length} días (del ${mismoMes ? Number(primero.slice(8)) : diaCorto(primero)} al ${diaCorto(ultimo)})`;
  }
  const nombrados = dias.slice(0, DIAS_NOMBRADOS).map(diaCorto).join(", ");
  const resto = dias.length - DIAS_NOMBRADOS;
  return `${dias.length} días (${resto > 0 ? `${nombrados} y ${resto} más` : nombrados})`;
}

/**
 * 078 — «Quita 2 días (3 mar, 10 mar).», «Cambia el 3 mar a 09:00–11:00.»,
 * «No atiende 3 días (del 3 al 5 mar).». Sale solo de la propuesta: una
 * solicitud ya resuelta se sigue leyendo aunque sus fechas ya no existan.
 */
function resumenDeFechas({ operacion, dias }: Extract<PropuestaCambio, { tipo: "fechas" }>, timezone: string): string {
  const { quitar, poner, quitarAusencias, ausencias } = operacion;
  const unicos = (lista: string[]) => [...new Set(lista)].sort();
  const horas = (rangos: string[]) => enumerar([...new Set(rangos)].sort());
  const puestos = unicos(poner.map((f) => f.fecha));
  const horasPuestas = horas(poner.map((f) => `${f.inicio}–${f.fin}`));
  const ausentes = unicos(ausencias.map((a) => dayIsoInTz(new Date(a.desdeUtc), timezone)));
  const horasAusentes = horas(ausencias.map((a) => {
    const desde = timeInTz(a.desdeUtc, timezone);
    const hasta = timeInTz(a.hastaUtc, timezone);
    return `${desde}–${hasta === "00:00" ? "24:00" : hasta}`;
  }));
  // Los días tocados que no reciben nada: se quitan (o pasan a otro día).
  const soltados = dias.filter((d) => !puestos.includes(d) && !ausentes.includes(d));

  const frases: string[] = [];
  if (soltados.length > 0) {
    const soloAusencias = quitar.length === 0 && quitarAusencias.length > 0;
    frases.push(`Quita ${soloAusencias ? "«No atiende»: " : ""}${diasEnPalabras(soltados)}`);
  }
  if (puestos.length > 0) {
    const cambia = quitar.length + quitarAusencias.length > 0 && soltados.length === 0;
    frases.push(cambia
      ? `Cambia ${diasEnPalabras(puestos)} a ${horasPuestas}`
      : `Atiende ${diasEnPalabras(puestos)} de ${horasPuestas}`);
  }
  if (ausentes.length > 0) {
    frases.push(`No atiende ${diasEnPalabras(ausentes)}${horasAusentes === "00:00–24:00" ? "" : ` de ${horasAusentes}`}`);
  }
  return frases.length > 0 ? frases.map((f) => `${f}.`).join(" ") : "Sin cambios en las fechas.";
}

/**
 * Una frase de lo que cambia, para las solicitudes y los pendientes.
 *
 * - `ausencia`: «No atiende el lunes 21 de diciembre de 14:00 a 17:30.» (si
 *   abarca varios días: «No atiende del … a las … al … a las ….»; una ausencia
 *   que acaba a medianoche dice «24:00»).
 * - `horario`: lo que deja, lo que añade y lo que solo cambia de servicios,
 *   por día de la semana: «Deja el lunes de 14:00 a 18:00 en Poblado. Añade el
 *   sábado de 08:00 a 10:00 en Poblado.»
 */
export function resumenDePropuesta(
  vigentes: FranjaDto[],
  propuesta: PropuestaCambio,
  nombres: NombresParaResumen,
  timezone: string
): string {
  if (propuesta.tipo === "ausencia") {
    const desde = new Date(propuesta.desdeUtc);
    const hasta = new Date(propuesta.hastaUtc);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime())) return "No atiende en esas fechas.";
    const mismoDia = dayIsoInTz(desde, timezone) === dayIsoInTz(new Date(hasta.getTime() - 1), timezone);
    const horaDesde = timeInTz(desde.toISOString(), timezone);
    const horaHasta = timeInTz(hasta.toISOString(), timezone);
    if (mismoDia) {
      return `No atiende el ${fechaEnPalabras(desde, timezone)} de ${horaDesde} a ${horaHasta === "00:00" ? "24:00" : horaHasta}.`;
    }
    return `No atiende del ${fechaEnPalabras(desde, timezone)} a las ${horaDesde} ` +
      `al ${fechaEnPalabras(hasta, timezone)} a las ${horaHasta}.`;
  }
  if (propuesta.tipo === "fechas") return resumenDeFechas(propuesta, timezone);

  const iguales = (a: FranjaDto, b: FranjaDto) => mismoHorario(a, b) && mismosServicios(a.servicioIds, b.servicioIds);
  let deja = vigentes.filter((v) => !propuesta.franjas.some((p) => iguales(v, p))).sort(porDiaYHora);
  let anade = propuesta.franjas.filter((p) => !vigentes.some((v) => iguales(v, p))).sort(porDiaYHora);
  // El mismo horario con otros servicios no es «deja y añade» lo mismo: es otra cosa.
  const cambian = deja.filter((d) => anade.some((a) => mismoHorario(d, a)));
  deja = deja.filter((d) => !cambian.includes(d));
  anade = anade.filter((a) => !cambian.some((c) => mismoHorario(c, a)));

  const tramo = (f: FranjaDto) => `el ${enPalabras(f.dia)} de ${f.inicio} a ${f.fin} en ${nombreDeSede(nombres, f.sedeId)}`;
  const frases = [
    ...deja.map((f) => `Deja ${tramo(f)}.`),
    ...anade.map((f) => `Añade ${tramo(f)}.`),
    ...cambian.map((f) => `Cambia lo que atiende ${tramo(f)}.`),
  ];
  return frases.length > 0 ? frases.join(" ") : "Sin cambios en el horario.";
}

/** El resumen de lo que toca UNA sede (o todo, si no hay sede, es una ausencia o son fechas). */
function resumenDeSede(
  vigentes: FranjaDto[],
  propuesta: PropuestaCambio,
  nombres: NombresParaResumen,
  timezone: string,
  sedeId: string | null
): string {
  if (propuesta.tipo !== "horario" || sedeId === null) return resumenDePropuesta(vigentes, propuesta, nombres, timezone);
  return resumenDePropuesta(
    vigentes.filter((f) => f.sedeId === sedeId),
    { tipo: "horario", franjas: propuesta.franjas.filter((f) => f.sedeId === sedeId) },
    nombres,
    timezone
  );
}

/**
 * Las sedes cuyo horario cambia (o, en una ausencia, donde atiende; `null` si en
 * ninguna). `fechas`: sus fechas sueltas por venir (078); en una propuesta de
 * fechas son las que se ponen y las que se quitan.
 */
export function sedesTocadas(
  vigentes: FranjaDto[],
  propuesta: PropuestaCambio,
  fechas: FranjaFechaDto[] = []
): (string | null)[] {
  if (propuesta.tipo !== "horario") {
    const donde = [...vigentes, ...fechas].map((f) => f.sedeId);
    let ids = donde;
    if (propuesta.tipo === "fechas") {
      const { quitar, poner, ausencias, quitarAusencias } = propuesta.operacion;
      ids = [
        ...poner.map((f) => f.sedeId),
        ...fechas.filter((f) => quitar.includes(f.id)).map((f) => f.sedeId),
        ...(ausencias.length + quitarAusencias.length > 0 ? donde : []),
      ];
    }
    const sedes = [...new Set(ids)].sort();
    return sedes.length > 0 ? sedes : [null];
  }
  const huella = (franjas: FranjaDto[], sedeId: string) =>
    franjas.filter((f) => f.sedeId === sedeId).sort(porDiaYHora)
      .map((f) => `${f.dia}|${f.inicio}|${f.fin}|${f.servicioIds === null ? "*" : [...f.servicioIds].sort().join(",")}`)
      .join(";");
  const sedes = [...new Set([...vigentes, ...propuesta.franjas].map((f) => f.sedeId))].sort();
  return sedes.filter((sedeId) => huella(vigentes, sedeId) !== huella(propuesta.franjas, sedeId));
}

// ── proponer un cambio ──────────────────────────────────────────────────────

export type ResultadoPropuesta =
  | { estado: "aplicado" }
  | { estado: "pendiente"; solicitudId: string; afectadas: number }
  | {
      estado: "rechazado";
      codigo: "franjas_invalidas" | "ya_hay_solicitud" | "sin_permiso" | "rango_invalido";
      mensaje: string;
    };

type Rechazo = Extract<ResultadoPropuesta, { estado: "rechazado" }>;
const rechazar = (codigo: Rechazo["codigo"], mensaje: string): Rechazo => ({ estado: "rechazado", codigo, mensaje });

const DIA_MS = 86_400_000;
const MAXIMO_AUSENCIA_MS = 31 * DIA_MS;

/** null si la ausencia es válida; si no, por qué no (`rango_invalido`). */
function problemaDeAusencia(propuesta: Extract<PropuestaCambio, { tipo: "ausencia" }>, ahora: Date): string | null {
  const desde = Date.parse(propuesta.desdeUtc);
  const hasta = Date.parse(propuesta.hastaUtc);
  if (Number.isNaN(desde) || Number.isNaN(hasta)) return "Las fechas de la ausencia no son válidas.";
  // Un año que Postgres no guarda (≥ 10000) o que no es de esta década: la ruta ya lo filtra; aquí, por si llega de otro lado.
  if (!esInstanteValido(new Date(desde).toISOString()) || !esInstanteValido(new Date(hasta).toISOString())) {
    return "Las fechas de la ausencia no son válidas.";
  }
  if (hasta <= desde) return "La hora de fin debe ser posterior a la de inicio.";
  if (hasta - desde > MAXIMO_AUSENCIA_MS) return "Una ausencia dura como máximo 31 días.";
  if (hasta <= ahora.getTime()) return "Esa ausencia ya pasó.";
  return null;
}

export type CitaDetallada = CitaParaRevisar & { servicioNombre: string | null };

/** Las citas futuras, agendadas y reales de ese profesional. */
export async function citasFuturas(organizationId: string, profesionalId: string, ahora: Date): Promise<CitaDetallada[]> {
  const { booking, contact, servicio } = schema;
  const filas = await getDb()
    .select({
      id: booking.id,
      scheduledAt: booking.scheduledAt,
      durationMinutes: booking.durationMinutes,
      sedeId: booking.sedeId,
      servicioId: booking.servicioId,
      contactoNombre: contact.name,
      servicioNombre: servicio.nombre,
    })
    .from(booking)
    .leftJoin(contact, and(eq(contact.organizationId, booking.organizationId), eq(contact.id, booking.contactId)))
    .leftJoin(servicio, and(eq(servicio.organizationId, booking.organizationId), eq(servicio.id, booking.servicioId)))
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "session"),
      eq(booking.status, "agendada"), eq(booking.isTest, false), gt(booking.scheduledAt, ahora)))
    .orderBy(asc(booking.scheduledAt), asc(booking.id));
  return filas.map((f) => ({ ...f, contactoNombre: f.contactoNombre ?? "Sin nombre" }));
}

/** ¿Tiene el profesional una cita agendada o realizada que se cruce con ese rango? */
async function hayCitaEnElRango(
  organizationId: string,
  profesionalId: string,
  desdeUtc: string,
  hastaUtc: string
): Promise<boolean> {
  const { booking } = schema;
  const desde = new Date(desdeUtc);
  const hasta = new Date(hastaUtc);
  const filas = await getDb()
    .select({ id: booking.id, scheduledAt: booking.scheduledAt, durationMinutes: booking.durationMinutes })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "session"),
      inArray(booking.status, ["agendada", "realizada"]), eq(booking.isTest, false),
      lt(booking.scheduledAt, hasta),
      sql`${booking.scheduledAt} + make_interval(mins => ${booking.durationMinutes}) > ${desde.toISOString()}::timestamptz`))
    .limit(1);
  return filas.length > 0;
}

export async function nombresDeSedes(organizationId: string): Promise<NombresParaResumen> {
  const { sede } = schema;
  const filas = await getDb().select({ id: sede.id, nombre: sede.nombre }).from(sede)
    .where(scoped(sede.organizationId, organizationId));
  return { sede: Object.fromEntries(filas.map((f) => [f.id, f.nombre])) };
}

export const aAfectadaDto = (cita: CitaDetallada, timezone: string): AfectadaDto => {
  const startUtc = cita.scheduledAt.toISOString();
  return {
    bookingId: cita.id, label: labelInTz(startUtc, timezone), startUtc,
    contactoNombre: cita.contactoNombre, servicioNombre: cita.servicioNombre, sedeId: cita.sedeId,
  };
};

type Preparado = {
  profesionalNombre: string;
  permiso: "directo" | "propio";
  vigentes: FranjaDto[];
  /** Sus fechas sueltas, desde hoy. */
  fechas: FranjaFechaDto[];
  timezone: string;
  nombres: NombresParaResumen;
  afectadas: CitaDetallada[];
};

/** Los tipos de los que solo puede haber una solicitud abierta por profesional. */
const TIPOS_UNICOS = ["horario", "ausencia"] as const;

/** Los pasos 1 a 4 de `proponerCambio` (el 3 solo si `comprobarSolicitud`). */
async function prepararCambio(
  actor: SessionContext,
  profesionalId: string,
  propuesta: PropuestaCambio,
  ahora: Date,
  comprobarSolicitud: boolean
): Promise<{ rechazo: Rechazo } | ({ rechazo: null } & Preparado)> {
  const { profesional, solicitudCambio } = schema;
  const db = getDb();
  const sinPermiso = { rechazo: rechazar("sin_permiso", "No tienes permiso para cambiar este horario") };

  const [prof] = await db.select({ id: profesional.id, nombre: profesional.nombre }).from(profesional)
    .where(scoped(profesional.organizationId, actor.organizationId, eq(profesional.id, profesionalId))).limit(1);
  if (!prof) return sinPermiso;

  // 1. Permiso, con las sedes de lo vigente (el horario semanal y las fechas sueltas) y de lo propuesto.
  const { timezone } = await getSettings(actor.organizationId);
  const [vigentes, fechas] = await Promise.all([
    leerFranjas(actor.organizationId, profesionalId),
    leerFechas(actor.organizationId, { profesionalId, desde: dayIsoInTz(ahora, timezone) }),
  ]);
  const sedeIds = [...new Set([
    ...vigentes.map((f) => f.sedeId),
    ...fechas.map((f) => f.sedeId),
    ...(propuesta.tipo === "horario" ? propuesta.franjas.map((f) => f.sedeId) : []),
  ])];
  const permiso = await puedeEditarHorario(actor, profesionalId, sedeIds);
  if (permiso === "no") return sinPermiso;

  // 2. Validación.
  if (propuesta.tipo === "horario") {
    const problema = validarFranjas(propuesta.franjas) ?? cruceConFechas(propuesta.franjas, fechas, timezone);
    if (problema) return { rechazo: rechazar("franjas_invalidas", problema) };
  } else if (propuesta.tipo === "ausencia") {
    const problema = problemaDeAusencia(propuesta, ahora);
    if (problema) return { rechazo: rechazar("rango_invalido", problema) };
  }

  // 3. Una sola solicitud abierta de horario o de ausencia por profesional; las de fechas no cuentan (078 Y4).
  if (comprobarSolicitud) {
    const [abierta] = await db.select({ id: solicitudCambio.id }).from(solicitudCambio)
      .where(scoped(solicitudCambio.organizationId, actor.organizationId,
        eq(solicitudCambio.profesionalId, profesionalId), eq(solicitudCambio.estado, "pendiente"),
        inArray(solicitudCambio.tipo, [...TIPOS_UNICOS]))).limit(1);
    if (abierta) return { rechazo: rechazar("ya_hay_solicitud", "Ya hay una solicitud de cambio pendiente de este profesional") };
  }

  // 4. Las citas que el cambio deja sin horario.
  const [citas, nombres] = await Promise.all([
    citasFuturas(actor.organizationId, profesionalId, ahora),
    nombresDeSedes(actor.organizationId),
  ]);
  const afectadas = citasAfectadas({ citas, propuesta, timezone, fechas });
  return { rechazo: null, profesionalNombre: prof.nombre, permiso, vigentes, fechas, timezone, nombres, afectadas };
}

/**
 * Lo mismo que `proponerCambio` hasta contar las citas afectadas, sin escribir
 * nada (`?simular=1`). No mira si ya hay una solicitud: eso lo avisa quien guarda.
 */
export async function simularCambio(
  actor: SessionContext,
  profesionalId: string,
  propuesta: PropuestaCambio,
  ahora: Date = new Date()
): Promise<{ estado: "simulado"; afectadas: AfectadaDto[] } | Rechazo> {
  const previo = await prepararCambio(actor, profesionalId, propuesta, ahora, false);
  if (previo.rechazo) return previo.rechazo;
  return { estado: "simulado", afectadas: previo.afectadas.map((c) => aAfectadaDto(c, previo.timezone)) };
}

/**
 * Propone un cambio de horario o una ausencia (plan § 8). Sin citas afectadas
 * se aplica al instante; con ellas queda como solicitud pendiente y NO toca el
 * horario ni crea el bloqueo.
 */
export async function proponerCambio(
  actor: SessionContext,
  profesionalId: string,
  propuesta: PropuestaCambio,
  ahora: Date = new Date()
): Promise<ResultadoPropuesta> {
  const previo = await prepararCambio(actor, profesionalId, propuesta, ahora, true);
  if (previo.rechazo) return previo.rechazo;
  const { profesionalNombre, permiso, vigentes, fechas, timezone, nombres, afectadas } = previo;
  const organizationId = actor.organizationId;
  const db = getDb();
  const frase = (sedeId: string | null) =>
    `${profesionalNombre}: ${resumenDeSede(vigentes, propuesta, nombres, timezone, sedeId)}`;

  // 6. Con citas afectadas: solicitud pendiente y un aviso por sede con citas.
  if (afectadas.length > 0) {
    const solicitudId = newId("solicitudCambio");
    const porSede = new Map<string | null, number>();
    for (const cita of afectadas) porSede.set(cita.sedeId, (porSede.get(cita.sedeId) ?? 0) + 1);
    try {
      await db.transaction(async (tx) => {
        await tx.insert(schema.solicitudCambio).values({
          id: solicitudId, organizationId, profesionalId, tipo: propuesta.tipo, propuesta,
          autorUserId: actor.userId,
        });
        for (const [sedeId, cuantas] of porSede) {
          await crearPendiente({
            organizationId, tipo: "solicitud_cambio", sedeId, profesionalId, solicitudId, tx,
            detalle: { tipo: "solicitud_cambio", resumen: frase(sedeId), afectadas: cuantas },
          });
        }
      });
    } catch (err) {
      if (esViolacionUnica(err)) {
        return rechazar("ya_hay_solicitud", "Ya hay una solicitud de cambio pendiente de este profesional");
      }
      throw err;
    }
    avisarPendientes(organizationId);
    return { estado: "pendiente", solicitudId, afectadas: afectadas.length };
  }

  // 5. Sin afectadas: se aplica. Quien cambia lo suyo deja aviso en cada sede tocada.
  const tocadas = permiso === "propio" ? sedesTocadas(vigentes, propuesta, fechas) : [];
  const avisoDe = (sedeId: string | null, tx?: Parameters<typeof crearPendiente>[0]["tx"]) =>
    crearPendiente({
      organizationId, tipo: "cambio_aplicado", sedeId, profesionalId, tx,
      detalle: { tipo: "cambio_aplicado", resumen: frase(sedeId) },
    });

  if (propuesta.tipo === "horario") {
    try {
      await db.transaction(async (tx) => {
        await reemplazarFranjas(tx, organizationId, profesionalId, propuesta.franjas);
        for (const sedeId of tocadas) await avisoDe(sedeId, tx);
      });
    } catch (err) {
      if (esViolacionDeLlave(err)) {
        return rechazar("franjas_invalidas", "Una de las sedes del horario no existe o ya fue eliminada");
      }
      throw err;
    }
    if (tocadas.length > 0) avisarPendientes(organizationId);
    return { estado: "aplicado" };
  }

  if (propuesta.tipo !== "ausencia") throw new Error("las propuestas de fechas se guardan por fechas.ts");

  // `createBlock` usa su propia conexión: va al final y no dentro de una transacción.
  try {
    await createBlock({
      organizationId,
      startUtc: propuesta.desdeUtc,
      durationMinutes: Math.ceil((Date.parse(propuesta.hastaUtc) - Date.parse(propuesta.desdeUtc)) / 60_000),
      notes: propuesta.motivo,
      profesionalId,
    });
  } catch (err) {
    if (err instanceof BookingError && err.code === "slot_taken") {
      // Una ausencia puede empezar en el pasado: puede chocar con una cita que ya
      // empezó o ya se realizó, que `citasFuturas` no cuenta. Que el mensaje lo diga.
      const hayCita = await hayCitaEnElRango(organizationId, profesionalId, propuesta.desdeUtc, propuesta.hastaUtc);
      return rechazar("rango_invalido", hayCita ? "Tiene una cita en esas horas." : "Ya tiene una ausencia en esas horas");
    }
    throw err;
  }
  for (const sedeId of tocadas) await avisoDe(sedeId);
  return { estado: "aplicado" };
}

// ── leer una solicitud, con lo que el actor puede hacer con ella ────────────

type FilaSolicitud = {
  id: string;
  profesionalId: string;
  tipo: SolicitudDto["tipo"];
  estado: SolicitudDto["estado"];
  propuesta: unknown;
  createdAt: Date;
  profesionalNombre: string;
  autorNombre: string | null;
  autorUserId: string | null;
};

/** La solicitud (de cualquier estado) que cumple la condición, con el nombre del profesional y del autor. */
async function leerFila(organizationId: string, ...condiciones: (SQL | undefined)[]): Promise<FilaSolicitud | null> {
  const { solicitudCambio, profesional, user } = schema;
  const [fila] = await getDb()
    .select({
      id: solicitudCambio.id,
      profesionalId: solicitudCambio.profesionalId,
      tipo: solicitudCambio.tipo,
      estado: solicitudCambio.estado,
      propuesta: solicitudCambio.propuesta,
      createdAt: solicitudCambio.createdAt,
      profesionalNombre: profesional.nombre,
      autorNombre: user.name,
      autorUserId: solicitudCambio.autorUserId,
    })
    .from(solicitudCambio)
    .innerJoin(profesional, and(
      eq(profesional.organizationId, solicitudCambio.organizationId),
      eq(profesional.id, solicitudCambio.profesionalId)))
    .leftJoin(user, eq(user.id, solicitudCambio.autorUserId))
    .where(scoped(solicitudCambio.organizationId, organizationId, ...condiciones))
    .limit(1);
  return fila ?? null;
}

/** Las sedes de los pendientes que dejó esa solicitud (abiertos o ya resueltos). */
async function sedesDeLosPendientes(organizationId: string, solicitudId: string): Promise<(string | null)[]> {
  const { pendienteAgenda } = schema;
  const filas = await getDb()
    .select({ sedeId: pendienteAgenda.sedeId })
    .from(pendienteAgenda)
    .where(scoped(pendienteAgenda.organizationId, organizationId, eq(pendienteAgenda.solicitudId, solicitudId)));
  return filas.map((f) => f.sedeId);
}

type Leida = {
  fila: FilaSolicitud;
  dto: SolicitudDto;
  /** ¿El actor puede siquiera saber que existe? (autor, el propio doctor, o quien opera una sede que toca). */
  ve: boolean;
  /** ¿Tiene `agenda.operar` sobre alguna sede? Sin eso, no ver la solicitud es «sin permiso», no «no existe». */
  operaAlgo: boolean;
};

/**
 * Lee la solicitud y calcula, para ese actor:
 * - `puedoAprobar`: `agenda.operar` y TODAS las citas que siguen afectadas en
 *   sus sedes (y, si no queda ninguna, alguna sede que el cambio toque);
 * - `puedoRetirar`: es el autor, o `puedoAprobar`.
 * Una solicitud que ya no está pendiente no se puede aprobar ni retirar y no
 * tiene citas afectadas. Sin `actor` (lectura interna) los dos permisos valen `false`.
 */
async function armar(
  organizationId: string,
  fila: FilaSolicitud,
  profesionalId: string,
  ahora: Date,
  actor: SessionContext | null
): Promise<Leida> {
  const propuesta = fila.propuesta as PropuestaCambio;
  const pendiente = fila.estado === "pendiente";
  const { timezone } = await getSettings(organizationId);
  const [vigentes, fechas, citas, nombres] = await Promise.all([
    leerFranjas(organizationId, profesionalId),
    pendiente
      ? leerFechas(organizationId, { profesionalId, desde: dayIsoInTz(ahora, timezone) })
      : Promise.resolve([] as FranjaFechaDto[]),
    pendiente ? citasFuturas(organizationId, profesionalId, ahora) : Promise.resolve([] as CitaDetallada[]),
    nombresDeSedes(organizationId),
  ]);
  const afectadas = pendiente ? citasAfectadas({ citas, propuesta, timezone, fechas, semanales: vigentes }) : [];

  let puedoAprobar = false;
  let puedoRetirar = false;
  let ve = false;
  let operaAlgo = false;
  if (actor) {
    const opera = await sedesConCapacidad(actor, "agenda.operar");
    operaAlgo = opera === "todas" || opera.length > 0;
    const esAutor = fila.autorUserId !== null && fila.autorUserId === actor.userId;
    const esElDoctor = (await perfilDelActor(actor))?.id === profesionalId;
    // Las sedes a las que esta solicitud le importa a alguien.
    const tocadas = pendiente ? sedesTocadas(vigentes, propuesta, fechas) : [];
    const sedes = [
      ...afectadas.map((c) => c.sedeId),
      ...(await sedesDeLosPendientes(organizationId, fila.id)),
      ...tocadas,
    ];
    const operaAlguna = opera === "todas" || sedes.some((sedeId) => sedeId !== null && opera.includes(sedeId));
    ve = esAutor || esElDoctor || operaAlguna;
    if (pendiente && operaAlgo) {
      if (opera === "todas") puedoAprobar = true;
      else if (afectadas.length > 0) puedoAprobar = afectadas.every((c) => c.sedeId !== null && opera.includes(c.sedeId));
      else puedoAprobar = tocadas.some((sedeId) => sedeId !== null && opera.includes(sedeId));
    }
    puedoRetirar = pendiente && (esAutor || puedoAprobar);
  }
  const resumen = resumenDePropuesta(vigentes, propuesta, nombres, timezone);
  return {
    fila, ve, operaAlgo,
    dto: dtoDe(fila, profesionalId, propuesta, resumen, afectadas.map((c) => aAfectadaDto(c, timezone)), puedoAprobar, puedoRetirar),
  };
}

function dtoDe(
  fila: FilaSolicitud,
  profesionalId: string,
  propuesta: PropuestaCambio,
  resumen: string,
  afectadas: AfectadaDto[],
  puedoAprobar: boolean,
  puedoRetirar: boolean
): SolicitudDto {
  return {
    id: fila.id,
    profesional: { id: profesionalId, nombre: fila.profesionalNombre },
    tipo: fila.tipo,
    estado: fila.estado,
    propuesta,
    resumen,
    autorNombre: fila.autorNombre ?? null,
    createdAt: fila.createdAt.toISOString(),
    afectadas,
    puedoAprobar,
    puedoRetirar,
  };
}

/**
 * La solicitud pendiente de un profesional, de horario semanal o de ausencia, o
 * `null`: es la que deja su editor en solo lectura, y las de fechas no lo hacen
 * (078 Y4; esas las lee `solicitudesDeFechasDe`). Con `actor`, calcula
 * `puedoAprobar` y `puedoRetirar` de verdad; sin él (lectura interna) valen
 * `false`. No comprueba que el actor pueda verla: quien llama ya leyó el
 * horario de ese profesional.
 */
export async function solicitudPendienteDe(
  organizationId: string,
  profesionalId: string,
  ahora: Date = new Date(),
  actor?: SessionContext
): Promise<SolicitudDto | null> {
  const { solicitudCambio } = schema;
  const fila = await leerFila(organizationId,
    eq(solicitudCambio.profesionalId, profesionalId), eq(solicitudCambio.estado, "pendiente"),
    inArray(solicitudCambio.tipo, [...TIPOS_UNICOS]));
  if (!fila) return null;
  return (await armar(organizationId, fila, profesionalId, ahora, actor ?? null)).dto;
}

/**
 * 078 — Las solicitudes de fechas pendientes de un profesional, con sus días.
 * Puede haber varias, siempre que no compartan ninguno (Y4): un día que está en
 * una de ellas no admite otro cambio.
 */
export async function solicitudesDeFechasDe(
  organizationId: string,
  profesionalId: string
): Promise<{ id: string; dias: string[] }[]> {
  const { solicitudCambio } = schema;
  const filas = await getDb()
    .select({ id: solicitudCambio.id, propuesta: solicitudCambio.propuesta })
    .from(solicitudCambio)
    .where(scoped(solicitudCambio.organizationId, organizationId,
      eq(solicitudCambio.profesionalId, profesionalId), eq(solicitudCambio.tipo, "fechas"),
      eq(solicitudCambio.estado, "pendiente")))
    .orderBy(asc(solicitudCambio.createdAt), asc(solicitudCambio.id));
  return filas.map((f) => {
    const propuesta = f.propuesta as PropuestaCambio;
    return { id: f.id, dias: propuesta.tipo === "fechas" ? propuesta.dias : [] };
  });
}

/**
 * Una solicitud por su id (de cualquier estado), con lo que el actor puede
 * hacer con ella. `null` si no existe o si el actor no puede verla.
 */
export async function listarSolicitud(
  actor: SessionContext,
  solicitudId: string,
  ahora: Date = new Date()
): Promise<SolicitudDto | null> {
  const fila = await leerFila(actor.organizationId, eq(schema.solicitudCambio.id, solicitudId));
  if (!fila) return null;
  const leida = await armar(actor.organizationId, fila, fila.profesionalId, ahora, actor);
  return leida.ve ? leida.dto : null;
}

// ── resolver una solicitud ──────────────────────────────────────────────────

type Escribe = Pick<ReturnType<typeof getDb>, "update">;

/**
 * Reclama las solicitudes pendientes que cumplen `donde` (una por su id; todas
 * las de un profesional en su baja) y resuelve los pendientes que dejaron. Va dentro
 * de la transacción de quien llama. El `UPDATE … WHERE estado = 'pendiente'` es
 * lo que decide al ganador cuando dos personas resuelven a la vez: la segunda
 * espera el candado de la fila, vuelve a mirar y ya no la encuentra pendiente.
 * Devuelve los ids reclamados: ninguno si ya estaban resueltas.
 */
async function reclamarYCerrar(
  tx: Escribe,
  input: { organizationId: string; userId: string; estado: "aprobada" | "rechazada" | "retirada"; donde: SQL },
): Promise<string[]> {
  const { solicitudCambio, pendienteAgenda } = schema;
  const ahora = new Date();
  const reclamadas = await tx
    .update(solicitudCambio)
    .set({ estado: input.estado, resueltaPorUserId: input.userId, resueltaAt: ahora })
    .where(scoped(solicitudCambio.organizationId, input.organizationId, input.donde, eq(solicitudCambio.estado, "pendiente")))
    .returning({ id: solicitudCambio.id });
  const ids = reclamadas.map((r) => r.id);
  if (ids.length === 0) return ids;
  await tx
    .update(pendienteAgenda)
    .set({ estado: "resuelto", resueltoPorUserId: input.userId, resueltoAt: ahora })
    .where(scoped(pendienteAgenda.organizationId, input.organizationId,
      inArray(pendienteAgenda.solicitudId, ids), eq(pendienteAgenda.estado, "abierto")));
  return ids;
}

/**
 * Las solicitudes abiertas de un profesional —las de fechas pueden ser varias
 * (078 Y7)— pasan a `retirada` y sus pendientes se resuelven. DENTRO de la transacción que recibe (la baja de un profesional,
 * `retirarSolicitud`); quien llama publica `agenda.pendientes` después de
 * confirmar. Devuelve `true` si había alguna.
 */
export async function cerrarSolicitudAbierta(
  tx: Escribe,
  input: { organizationId: string; profesionalId: string; userId: string }
): Promise<boolean> {
  const ids = await reclamarYCerrar(tx, {
    organizationId: input.organizationId,
    userId: input.userId,
    estado: "retirada",
    donde: eq(schema.solicitudCambio.profesionalId, input.profesionalId),
  });
  return ids.length > 0;
}

type Cargada = { ok: true; leida: Leida } | { ok: false; resultado: "no_encontrada" | "sin_permiso" };

/** Lee la solicitud para resolverla: «no existe o no la ves» y «la ves pero no puedes» se dicen distinto. */
async function cargarParaResolver(actor: SessionContext, solicitudId: string, ahora: Date): Promise<Cargada> {
  const fila = await leerFila(actor.organizationId, eq(schema.solicitudCambio.id, solicitudId));
  if (!fila) return { ok: false, resultado: "no_encontrada" };
  const leida = await armar(actor.organizationId, fila, fila.profesionalId, ahora, actor);
  // Quien no la ve y tampoco opera la agenda en ninguna sede no tiene nada que hacer aquí (403);
  // quien opera la agenda pero en otras sedes no ve que exista (404).
  if (!leida.ve) return { ok: false, resultado: leida.operaAlgo ? "no_encontrada" : "sin_permiso" };
  return { ok: true, leida };
}

export type ResultadoAprobar =
  | { resultado: "ok" | "no_encontrada" | "sin_permiso" | "ya_resuelta" }
  | { resultado: "citas_sin_resolver"; afectadas: number }
  /** La propuesta ya no se puede aplicar (una sede desapareció, el bloqueo no cabe): sigue pendiente. */
  | { resultado: "no_aplicable"; mensaje: string };

/** Lanzada dentro de la transacción de `aprobarSolicitud` para deshacerla entera. */
class NoAplicable extends Error {}

/**
 * Aprueba: recalcula las citas afectadas (si queda alguna → `citas_sin_resolver`)
 * y, en una transacción, reclama la solicitud, aplica la propuesta y resuelve
 * sus pendientes. El reclamo va PRIMERO: quien llega segundo no toca el horario.
 * Una ausencia crea su bloqueo con `createBlock` (su propia conexión) mientras
 * la transacción sigue abierta: si no cabe, nada queda aprobado. Una de fechas
 * (078 Y3) se aplica igual, con `aplicarOperacion`, que tampoco va en esta
 * transacción: por eso no falla por un día que ya no cabe —lo omite— y solo lo
 * hace antes de escribir, si una sede o un consultorio ya no existen. Aprobar no
 * vuelve a mirar si el consultorio fijo sigue libre.
 */
export async function aprobarSolicitud(
  actor: SessionContext,
  solicitudId: string,
  ahora: Date = new Date()
): Promise<ResultadoAprobar> {
  const cargada = await cargarParaResolver(actor, solicitudId, ahora);
  if (!cargada.ok) return { resultado: cargada.resultado };
  const { fila, dto } = cargada.leida;
  if (fila.estado !== "pendiente") return { resultado: "ya_resuelta" };
  if (!dto.puedoAprobar) return { resultado: "sin_permiso" };
  if (dto.afectadas.length > 0) return { resultado: "citas_sin_resolver", afectadas: dto.afectadas.length };

  const { organizationId } = actor;
  const propuesta = dto.propuesta;
  if (propuesta.tipo === "horario") {
    // Desde que se pidió pudieron cargarse fechas sueltas que ahora se cruzan (078 Y6).
    const { timezone } = await getSettings(organizationId);
    const fechas = await leerFechas(organizationId, { profesionalId: fila.profesionalId, desde: dayIsoInTz(ahora, timezone) });
    const cruce = cruceConFechas(propuesta.franjas, fechas, timezone);
    if (cruce) return { resultado: "no_aplicable", mensaje: cruce };
  }
  let reclamada: boolean;
  try {
    reclamada = await getDb().transaction(async (tx) => {
      const ids = await reclamarYCerrar(tx, {
        organizationId, userId: actor.userId, estado: "aprobada", donde: eq(schema.solicitudCambio.id, solicitudId),
      });
      if (ids.length === 0) return false;
      if (propuesta.tipo === "horario") {
        await reemplazarFranjas(tx, organizationId, fila.profesionalId, propuesta.franjas);
      } else if (propuesta.tipo === "fechas") {
        await aplicarOperacion(organizationId, fila.profesionalId, propuesta.operacion, fila.autorUserId);
      } else {
        try {
          await createBlock({
            organizationId,
            startUtc: propuesta.desdeUtc,
            durationMinutes: Math.ceil((Date.parse(propuesta.hastaUtc) - Date.parse(propuesta.desdeUtc)) / 60_000),
            notes: propuesta.motivo,
            profesionalId: fila.profesionalId,
          });
        } catch (err) {
          if (err instanceof BookingError) throw new NoAplicable("Ya tiene una cita o una ausencia en esas horas");
          throw err;
        }
      }
      return true;
    });
  } catch (err) {
    if (err instanceof NoAplicable) return { resultado: "no_aplicable", mensaje: err.message };
    if (esViolacionDeLlave(err)) {
      return {
        resultado: "no_aplicable",
        mensaje: propuesta.tipo === "fechas"
          ? "La sede o el consultorio de esas fechas ya no existe"
          : "Una de las sedes del horario no existe o ya fue eliminada",
      };
    }
    throw err;
  }
  if (!reclamada) return { resultado: "ya_resuelta" };
  avisarPendientes(organizationId);
  return { resultado: "ok" };
}

type ResultadoSimple = "ok" | "no_encontrada" | "sin_permiso" | "ya_resuelta";

async function cerrarComo(
  actor: SessionContext,
  solicitudId: string,
  estado: "rechazada" | "retirada",
  ahora: Date
): Promise<ResultadoSimple> {
  const cargada = await cargarParaResolver(actor, solicitudId, ahora);
  if (!cargada.ok) return cargada.resultado;
  const { fila, dto } = cargada.leida;
  if (fila.estado !== "pendiente") return "ya_resuelta";
  if (!(estado === "rechazada" ? dto.puedoAprobar : dto.puedoRetirar)) return "sin_permiso";
  const reclamadas = await getDb().transaction((tx) => reclamarYCerrar(tx, {
    organizationId: actor.organizationId, userId: actor.userId, estado, donde: eq(schema.solicitudCambio.id, solicitudId),
  }));
  if (reclamadas.length === 0) return "ya_resuelta";
  avisarPendientes(actor.organizationId);
  return "ok";
}

/** Rechaza: el horario queda como estaba y las citas ya movidas no se deshacen. Quien puede aprobarla. */
export const rechazarSolicitud = (actor: SessionContext, solicitudId: string, ahora: Date = new Date()) =>
  cerrarComo(actor, solicitudId, "rechazada", ahora);

/** Retira: su autor, o quien puede aprobarla. Tampoco toca citas ni horario. */
export const retirarSolicitud = (actor: SessionContext, solicitudId: string, ahora: Date = new Date()) =>
  cerrarComo(actor, solicitudId, "retirada", ahora);
