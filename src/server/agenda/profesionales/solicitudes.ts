/**
 * 075 — Solicitudes de cambio de horario (plan § 8).
 *
 * `citasAfectadas` y `resumenDePropuesta` son PURAS. `proponerCambio` y
 * `simularCambio` leen y escriben; aprobar, rechazar y retirar llegan con la
 * T53.
 */
import { and, asc, eq, gt, inArray, lt, sql } from "drizzle-orm";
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
import { dayIsoInTz, labelInTz, timeInTz, weekdayKeyOf } from "@/lib/time/slots";
import { puedeEditarHorario } from "@/server/agenda/profesionales/acceso";
import { esViolacionDeLlave, esViolacionUnica } from "@/server/agenda/profesionales/errores";
import { leerFranjas, reemplazarFranjas, validarFranjas } from "@/server/agenda/profesionales/franjas";
import { avisarPendientes, crearPendiente } from "@/server/agenda/profesionales/pendientes";
import { BookingError, createBlock } from "@/server/agenda/service";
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

/**
 * Las citas que la propuesta deja sin horario.
 *
 * - `horario`: queda afectada si NINGUNA franja propuesta la contiene entera
 *   (mismo día de la semana en la zona del negocio, misma sede,
 *   `inicio ≤ hora de la cita` y `fin ≥ hora de fin`, y el servicio de la cita
 *   admitido por la franja). Una cita que cruza la medianoche local queda
 *   afectada siempre: una franja no pasa de un día a otro.
 * - `ausencia`: queda afectada si se cruza con `[desdeUtc, hastaUtc)`.
 */
export function citasAfectadas<C extends CitaParaRevisar>(input: {
  citas: C[];
  propuesta: PropuestaCambio;
  timezone: string;
}): C[] {
  const { citas, propuesta, timezone } = input;

  if (propuesta.tipo === "ausencia") {
    const desde = Date.parse(propuesta.desdeUtc);
    const hasta = Date.parse(propuesta.hastaUtc);
    return citas.filter((cita) => {
      const inicio = cita.scheduledAt.getTime();
      const fin = inicio + cita.durationMinutes * 60_000;
      return inicio < hasta && desde < fin;
    });
  }

  return citas.filter((cita) => {
    const fin = new Date(cita.scheduledAt.getTime() + cita.durationMinutes * 60_000);
    const dia = dayIsoInTz(cita.scheduledAt, timezone);
    if (dayIsoInTz(fin, timezone) !== dia) return true;
    const diaSemana = weekdayKeyOf(dia, timezone);
    if (diaSemana === null) return true;
    const desde = timeInTz(cita.scheduledAt.toISOString(), timezone);
    const hasta = timeInTz(fin.toISOString(), timezone);
    return !propuesta.franjas.some((franja) => franjaContiene(franja, cita, diaSemana, desde, hasta));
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

/** El resumen de lo que toca UNA sede (o todo, si no hay sede o es una ausencia). */
function resumenDeSede(
  vigentes: FranjaDto[],
  propuesta: PropuestaCambio,
  nombres: NombresParaResumen,
  timezone: string,
  sedeId: string | null
): string {
  if (propuesta.tipo === "ausencia" || sedeId === null) return resumenDePropuesta(vigentes, propuesta, nombres, timezone);
  return resumenDePropuesta(
    vigentes.filter((f) => f.sedeId === sedeId),
    { tipo: "horario", franjas: propuesta.franjas.filter((f) => f.sedeId === sedeId) },
    nombres,
    timezone
  );
}

/** Las sedes cuyo horario cambia (o, en una ausencia, donde atiende; `null` si en ninguna). */
function sedesTocadas(vigentes: FranjaDto[], propuesta: PropuestaCambio): (string | null)[] {
  if (propuesta.tipo === "ausencia") {
    const sedes = [...new Set(vigentes.map((f) => f.sedeId))].sort();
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
  if (hasta <= desde) return "La hora de fin debe ser posterior a la de inicio.";
  if (hasta - desde > MAXIMO_AUSENCIA_MS) return "Una ausencia dura como máximo 31 días.";
  if (hasta <= ahora.getTime()) return "Esa ausencia ya pasó.";
  return null;
}

type CitaDetallada = CitaParaRevisar & { servicioNombre: string | null };

/** Las citas futuras, agendadas y reales de ese profesional. */
async function citasFuturas(organizationId: string, profesionalId: string, ahora: Date): Promise<CitaDetallada[]> {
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

async function nombresDeSedes(organizationId: string): Promise<NombresParaResumen> {
  const { sede } = schema;
  const filas = await getDb().select({ id: sede.id, nombre: sede.nombre }).from(sede)
    .where(scoped(sede.organizationId, organizationId));
  return { sede: Object.fromEntries(filas.map((f) => [f.id, f.nombre])) };
}

const aAfectadaDto = (cita: CitaDetallada, timezone: string): AfectadaDto => {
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
  timezone: string;
  nombres: NombresParaResumen;
  afectadas: CitaDetallada[];
};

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

  // 1. Permiso, con las sedes de lo vigente y de lo propuesto.
  const vigentes = await leerFranjas(actor.organizationId, profesionalId);
  const sedeIds = [...new Set([
    ...vigentes.map((f) => f.sedeId),
    ...(propuesta.tipo === "horario" ? propuesta.franjas.map((f) => f.sedeId) : []),
  ])];
  const permiso = await puedeEditarHorario(actor, profesionalId, sedeIds);
  if (permiso === "no") return sinPermiso;

  // 2. Validación.
  if (propuesta.tipo === "horario") {
    const problema = validarFranjas(propuesta.franjas);
    if (problema) return { rechazo: rechazar("franjas_invalidas", problema) };
  } else {
    const problema = problemaDeAusencia(propuesta, ahora);
    if (problema) return { rechazo: rechazar("rango_invalido", problema) };
  }

  // 3. Una sola solicitud abierta por profesional.
  if (comprobarSolicitud) {
    const [abierta] = await db.select({ id: solicitudCambio.id }).from(solicitudCambio)
      .where(scoped(solicitudCambio.organizationId, actor.organizationId,
        eq(solicitudCambio.profesionalId, profesionalId), eq(solicitudCambio.estado, "pendiente"))).limit(1);
    if (abierta) return { rechazo: rechazar("ya_hay_solicitud", "Ya hay una solicitud de cambio pendiente de este profesional") };
  }

  // 4. Las citas que el cambio deja sin horario.
  const [{ timezone }, citas, nombres] = await Promise.all([
    getSettings(actor.organizationId),
    citasFuturas(actor.organizationId, profesionalId, ahora),
    nombresDeSedes(actor.organizationId),
  ]);
  const afectadas = citasAfectadas({ citas, propuesta, timezone });
  return { rechazo: null, profesionalNombre: prof.nombre, permiso, vigentes, timezone, nombres, afectadas };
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
  const { profesionalNombre, permiso, vigentes, timezone, nombres, afectadas } = previo;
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
  const tocadas = permiso === "propio" ? sedesTocadas(vigentes, propuesta) : [];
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

// ── leer la solicitud abierta ───────────────────────────────────────────────

/**
 * La solicitud pendiente de un profesional, o `null`. Provisional: los permisos
 * (`puedoAprobar`, `puedoRetirar`) valen `false` hasta la T53.
 */
export async function solicitudPendienteDe(
  organizationId: string,
  profesionalId: string,
  ahora: Date = new Date()
): Promise<SolicitudDto | null> {
  const { solicitudCambio, profesional, user } = schema;
  const [fila] = await getDb()
    .select({
      id: solicitudCambio.id,
      tipo: solicitudCambio.tipo,
      estado: solicitudCambio.estado,
      propuesta: solicitudCambio.propuesta,
      createdAt: solicitudCambio.createdAt,
      profesionalNombre: profesional.nombre,
      autorNombre: user.name,
    })
    .from(solicitudCambio)
    .innerJoin(profesional, and(
      eq(profesional.organizationId, solicitudCambio.organizationId),
      eq(profesional.id, solicitudCambio.profesionalId)))
    .leftJoin(user, eq(user.id, solicitudCambio.autorUserId))
    .where(scoped(solicitudCambio.organizationId, organizationId,
      eq(solicitudCambio.profesionalId, profesionalId), eq(solicitudCambio.estado, "pendiente")))
    .limit(1);
  if (!fila) return null;

  const propuesta = fila.propuesta as PropuestaCambio;
  const [{ timezone }, vigentes, citas, nombres] = await Promise.all([
    getSettings(organizationId),
    leerFranjas(organizationId, profesionalId),
    citasFuturas(organizationId, profesionalId, ahora),
    nombresDeSedes(organizationId),
  ]);
  return {
    id: fila.id,
    profesional: { id: profesionalId, nombre: fila.profesionalNombre },
    tipo: fila.tipo,
    estado: fila.estado,
    propuesta,
    resumen: resumenDePropuesta(vigentes, propuesta, nombres, timezone),
    autorNombre: fila.autorNombre ?? null,
    createdAt: fila.createdAt.toISOString(),
    afectadas: citasAfectadas({ citas, propuesta, timezone }).map((c) => aAfectadaDto(c, timezone)),
    puedoAprobar: false,
    puedoRetirar: false,
  };
}
