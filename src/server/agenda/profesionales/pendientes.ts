/**
 * 075 — Pendientes de la agenda: lo que el personal tiene por resolver
 * (plan § 8 «pendientes.ts»).
 *
 * Quién ve qué se decide aquí, no en la consulta: se leen los pendientes
 * abiertos de la organización y se filtran por las sedes del actor.
 * `citasSinProfesional` y `citasDeInactivos` (T54b) son dos números de citas por
 * revisar: se cuentan aparte y se suman en `contarPendientes`.
 *
 * Avisar al paciente (T54a): un aviso sale COMO MÁXIMO UNA VEZ por cita, tipo y
 * horario. Lo garantiza el registro de envíos de la 070 (`reclamarEnvio`, clave
 * única, ADR-003): aquí solo se ofrece cuando la clave está libre, y se vuelve
 * a mirar antes de mandar. Una cita de prueba no manda nada ni gasta la clave.
 */
import { and, asc, count, eq, gt, inArray, isNull } from "drizzle-orm";
import {
  MOTIVO_AVISO_YA_INTENTADO,
  MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO,
  type DetallePendiente,
  type PendienteDto,
  type TipoAvisoCambio,
} from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { sedesConCapacidad } from "@/server/agenda/profesionales/acceso";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { publish } from "@/server/events/bus";
import { listarSedes } from "@/server/equipo/acceso";
import { conversacionVisible } from "@/server/inbox/acceso-tramos";
import { avisarCambioDeCita, disponibilidadDeAvisos } from "@/server/recordatorios/avisos";
import { envioDeLaClave } from "@/server/recordatorios/envio";

type Tipo = PendienteDto["tipo"];
type Alcance = "todas" | string[];

/** Las sedes que el actor lee (avisos) y las que opera (solicitudes). */
async function alcancesDe(actor: SessionContext): Promise<{ lee: Alcance; opera: Alcance }> {
  const lee: Alcance = actor.politica["sedes.leer"] === "organizacion"
    ? "todas"
    : (await listarSedes(actor)).map((sede) => sede.id);
  const opera = await sedesConCapacidad(actor, "agenda.operar");
  return { lee, opera };
}

const incluye = (alcance: Alcance, sedeId: string | null) =>
  alcance === "todas" || (sedeId !== null && alcance.includes(sedeId));

/**
 * Tabla «Quién ve qué» (plan § 8). Una solicitud de cambio, quien opera la
 * agenda en esa sede; un aviso o un cambio aplicado, quien lee esa sede. Un
 * pendiente sin sede solo lo ve quien alcanza toda la organización.
 */
function puedeVer(tipo: Tipo, sedeId: string | null, alcances: { lee: Alcance; opera: Alcance }): boolean {
  return incluye(tipo === "solicitud_cambio" ? alcances.opera : alcances.lee, sedeId);
}

/** Los pendientes abiertos que el actor ve, el más viejo primero. */
async function abiertosVisibles(actor: SessionContext) {
  const alcances = await alcancesDe(actor);
  if (alcances.lee !== "todas" && alcances.lee.length === 0 && alcances.opera !== "todas" && alcances.opera.length === 0) {
    return [];
  }
  const { pendienteAgenda, sede, profesional } = schema;
  const filas = await getDb()
    .select({
      id: pendienteAgenda.id,
      tipo: pendienteAgenda.tipo,
      sedeId: pendienteAgenda.sedeId,
      sedeNombre: sede.nombre,
      profesionalId: pendienteAgenda.profesionalId,
      profesionalNombre: profesional.nombre,
      bookingId: pendienteAgenda.bookingId,
      solicitudId: pendienteAgenda.solicitudId,
      detalle: pendienteAgenda.detalle,
      createdAt: pendienteAgenda.createdAt,
    })
    .from(pendienteAgenda)
    .leftJoin(sede, and(
      eq(sede.organizationId, pendienteAgenda.organizationId),
      eq(sede.id, pendienteAgenda.sedeId)))
    .leftJoin(profesional, and(
      eq(profesional.organizationId, pendienteAgenda.organizationId),
      eq(profesional.id, pendienteAgenda.profesionalId)))
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId, eq(pendienteAgenda.estado, "abierto")))
    .orderBy(asc(pendienteAgenda.createdAt), asc(pendienteAgenda.id));
  return filas.filter((f) => puedeVer(f.tipo, f.sedeId, alcances));
}

/** Avisa a las pantallas abiertas que la lista cambió (sin datos: cada una pide su cuenta). */
export function avisarPendientes(organizationId: string): void {
  publish(organizationId, { type: "agenda.pendientes", data: {} });
}

/**
 * Crea un pendiente abierto y avisa a las pantallas. Con `tx` (dentro de una
 * transacción de quien llama) no avisa: quien llama publica con
 * `avisarPendientes` DESPUÉS de confirmar la transacción.
 */
export async function crearPendiente(input: {
  organizationId: string;
  tipo: Tipo;
  sedeId: string | null;
  profesionalId?: string | null;
  bookingId?: string | null;
  solicitudId?: string | null;
  detalle: DetallePendiente;
  tx?: Pick<ReturnType<typeof getDb>, "insert">;
}): Promise<string> {
  const id = newId("pendienteAgenda");
  await (input.tx ?? getDb()).insert(schema.pendienteAgenda).values({
    id,
    organizationId: input.organizationId,
    tipo: input.tipo,
    sedeId: input.sedeId,
    profesionalId: input.profesionalId ?? null,
    bookingId: input.bookingId ?? null,
    solicitudId: input.solicitudId ?? null,
    detalle: input.detalle,
  });
  if (!input.tx) avisarPendientes(input.organizationId);
  return id;
}

/** Tope de avisos cuya disponibilidad se evalúa en cada lectura: pasado, no se ofrece. */
export const MAXIMO_AVISOS_A_EVALUAR = 100;

const MOTIVO_SIN_EVALUAR = "Hay muchos avisos por revisar: resuelve los primeros para ver si a este se le puede avisar";
const MOTIVO_NO_SE_PUDO_DECIDIR = "No se pudo comprobar si se le puede avisar por WhatsApp";

type CitaDelAviso = { scheduledAt: Date; isTest: boolean; status: string };

/** Lo que `pendientes.ts` necesita de cada cita: su horario actual, si es de prueba y cómo está. */
async function citasDelAviso(organizationId: string, bookingIds: string[]): Promise<Map<string, CitaDelAviso>> {
  const citas = new Map<string, CitaDelAviso>();
  if (bookingIds.length === 0) return citas;
  const { booking } = schema;
  const filas = await getDb()
    .select({ id: booking.id, scheduledAt: booking.scheduledAt, isTest: booking.isTest, status: booking.status })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId, inArray(booking.id, bookingIds)));
  for (const f of filas) if (f.id) citas.set(f.id, { scheduledAt: f.scheduledAt, isTest: f.isTest, status: f.status });
  return citas;
}

/**
 * `null` si a esa cita se le puede avisar de ese cambio ahora; si no, por qué
 * (un texto para mostrar). NO reclama nada: mirar no gasta el único intento.
 */
async function impedimentoDeAviso(
  organizationId: string,
  bookingId: string,
  aviso: TipoAvisoCambio,
  cita: CitaDelAviso | undefined
): Promise<string | null> {
  if (!cita) return "La cita ya no existe";
  // El sandbox del Laboratorio: ni se ofrece ni se manda.
  if (cita.isTest) return "Es una cita de prueba: no se avisa por WhatsApp";
  // El aviso se escribió para cómo quedó la cita; si cambió otra vez, ya no vale.
  if (cita.status !== (aviso === "cancelacion" ? "cancelada" : "agendada")) {
    return "La cita cambió desde que se creó este pendiente";
  }
  const plantilla = (await disponibilidadDeAvisos(organizationId, bookingId))[aviso];
  // `cambio_profesional` solo existe con el modo por profesional encendido.
  if (!plantilla) return "Este aviso no está disponible con la configuración actual";
  if (!plantilla.disponible) return plantilla.motivo ?? "La plantilla del aviso no está lista";
  // Un envío por (cita, tipo, horario): si ya hubo un intento, no se vuelve a ofrecer.
  const previo = await envioDeLaClave(organizationId, { bookingId, tipo: aviso, minutosAntes: 0, horario: cita.scheduledAt });
  if (previo) {
    // El único envío de la clave ya salió, pero era de un cambio de profesional ANTERIOR a la misma hora: no se
    // afirma que «ya hubo un intento para este cambio».
    return aviso === "cambio_profesional" && previo.estado === "enviado" ? MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO : MOTIVO_AVISO_YA_INTENTADO;
  }
  return null;
}

export async function listarPendientes(
  actor: SessionContext
): Promise<{ pendientes: PendienteDto[]; citasSinProfesional: number; citasDeInactivos: number }> {
  const visibles = await abiertosVisibles(actor);

  // «Abrir chat»: la conversación de la cita, solo si el actor puede verla.
  const bookingIds = [...new Set(visibles.flatMap((f) => (f.bookingId ? [f.bookingId] : [])))];
  const conversacionDe = new Map<string, string>();
  if (bookingIds.length > 0) {
    const { booking, conversation } = schema;
    const filas = await getDb()
      .select({ bookingId: booking.id, conversationId: conversation.id })
      .from(booking)
      .innerJoin(conversation, and(
        eq(conversation.organizationId, booking.organizationId),
        eq(conversation.id, booking.conversationId)))
      .where(scoped(booking.organizationId, actor.organizationId,
        inArray(booking.id, bookingIds), conversacionVisible(actor, conversation.id)));
    for (const f of filas) conversacionDe.set(f.bookingId, f.conversationId);
  }

  // T54a: el aviso por plantilla, solo en los primeros avisos (una consulta por pendiente).
  const avisables = new Set(
    visibles.filter((f) => f.tipo === "avisar_cliente" && f.bookingId).slice(0, MAXIMO_AVISOS_A_EVALUAR).map((f) => f.id)
  );
  const citas = await citasDelAviso(actor.organizationId, bookingIds);
  // Por cada aviso: `null` si se ofrece; si no, por qué (el texto que la pantalla enseña).
  const motivoDe = new Map<string, string | null>();
  for (const f of visibles) {
    if (f.tipo !== "avisar_cliente") continue;
    const detalle = f.detalle as DetallePendiente;
    if (!avisables.has(f.id) || !f.bookingId || detalle.tipo !== "avisar_cliente") {
      motivoDe.set(f.id, !f.bookingId ? "La cita ya no existe" : MOTIVO_SIN_EVALUAR);
      continue;
    }
    try {
      motivoDe.set(f.id, await impedimentoDeAviso(actor.organizationId, f.bookingId, detalle.aviso, citas.get(f.bookingId)));
    } catch {
      // Ante la duda, no se ofrece: un fallo al decidirlo no tumba la lista.
      motivoDe.set(f.id, MOTIVO_NO_SE_PUDO_DECIDIR);
    }
  }

  const pendientes: PendienteDto[] = visibles.map((f) => ({
    id: f.id,
    tipo: f.tipo,
    sede: f.sedeId && f.sedeNombre ? { id: f.sedeId, nombre: f.sedeNombre } : null,
    profesional: f.profesionalId && f.profesionalNombre
      ? { id: f.profesionalId, nombre: f.profesionalNombre } : null,
    bookingId: f.bookingId,
    solicitudId: f.solicitudId,
    conversationId: f.bookingId ? conversacionDe.get(f.bookingId) ?? null : null,
    detalle: f.detalle as DetallePendiente,
    avisoDisponible: motivoDe.get(f.id) === null,
    // Solo los avisos llevan la llave: el motivo de por qué no se ofrece (null si se ofrece).
    ...(f.tipo === "avisar_cliente" ? { avisoMotivo: motivoDe.get(f.id) === undefined ? MOTIVO_SIN_EVALUAR : motivoDe.get(f.id) } : {}),
    createdAt: f.createdAt.toISOString(),
  }));
  const { citasSinProfesional, citasDeInactivos } = await citasPorRevisar(actor);
  return { pendientes, citasSinProfesional, citasDeInactivos };
}

/**
 * Citas futuras que alguien tiene que revisar (plan § 8): agendadas, reales
 * (`session`, no de prueba), en las sedes donde el actor opera la agenda.
 * - `citasSinProfesional`: sin `profesional_id`; solo con el modo por
 *   profesional encendido (apagado, una cita sin doctor es lo normal).
 * - `citasDeInactivos`: con `profesional_id` de un profesional dado de baja;
 *   con el modo encendido o apagado (la cita sigue ahí aunque se apague).
 * Quien no opera la agenda (operador, rol `profesional`) recibe 0 y 0.
 */
async function citasPorRevisar(actor: SessionContext): Promise<{ citasSinProfesional: number; citasDeInactivos: number }> {
  const ninguna = { citasSinProfesional: 0, citasDeInactivos: 0 };
  const sedes = await sedesConCapacidad(actor, "agenda.operar");
  if (sedes !== "todas" && sedes.length === 0) return ninguna;
  const { booking, profesional } = schema;
  const db = getDb();
  const deLaSede = sedes === "todas" ? undefined : inArray(booking.sedeId, sedes);
  const futuras = [
    eq(booking.kind, "session"), eq(booking.status, "agendada"), eq(booking.isTest, false),
    gt(booking.scheduledAt, new Date()), deLaSede,
  ];
  const numero = (filas: { n: unknown }[]) => Number(filas[0]?.n ?? 0);

  const sinProfesional = (await modoProfesional(actor.organizationId))
    ? numero(await db.select({ n: count() }).from(booking)
        .where(scoped(booking.organizationId, actor.organizationId, isNull(booking.profesionalId), ...futuras)))
    : 0;
  const deInactivos = numero(await db.select({ n: count() }).from(booking)
    .innerJoin(profesional, and(
      eq(profesional.organizationId, booking.organizationId),
      eq(profesional.id, booking.profesionalId),
      eq(profesional.activo, false)))
    .where(scoped(booking.organizationId, actor.organizationId, ...futuras)));
  return { citasSinProfesional: sinProfesional, citasDeInactivos: deInactivos };
}

/** Lo que el contador de la barra suma: pendientes abiertos + los dos números de citas por revisar. */
export async function contarPendientes(actor: SessionContext): Promise<number> {
  const { citasSinProfesional, citasDeInactivos } = await citasPorRevisar(actor);
  return (await abiertosVisibles(actor)).length + citasSinProfesional + citasDeInactivos;
}

/** "no_resoluble": un `solicitud_cambio` no se cierra a mano (la ruta responde 422). */
export async function resolverPendiente(
  actor: SessionContext,
  id: string
): Promise<"ok" | "no_encontrado" | "no_resoluble"> {
  const { pendienteAgenda } = schema;
  const db = getDb();
  const [fila] = await db
    .select({ id: pendienteAgenda.id, tipo: pendienteAgenda.tipo, sedeId: pendienteAgenda.sedeId })
    .from(pendienteAgenda)
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .limit(1);
  if (!fila || !puedeVer(fila.tipo, fila.sedeId, await alcancesDe(actor))) return "no_encontrado";
  if (fila.tipo === "solicitud_cambio") return "no_resoluble";

  const [hecho] = await db
    .update(pendienteAgenda)
    .set({ estado: "resuelto", resueltoPorUserId: actor.userId, resueltoAt: new Date() })
    .where(scoped(pendienteAgenda.organizationId, actor.organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .returning({ id: pendienteAgenda.id });
  if (!hecho) return "no_encontrado";
  avisarPendientes(actor.organizationId);
  return "ok";
}

/** Lo que se le dice a quien aprieta «Enviar aviso» cuando el aviso no salió. */
const MOTIVOS_DE_AVISO: Record<string, string> = {
  cita_de_prueba: "Es una cita de prueba: no se avisa por WhatsApp",
  ya_avisado: "Ya se le avisó a este paciente de este cambio",
  aviso_ya_intentado: MOTIVO_AVISO_YA_INTENTADO,
  plantilla_no_lista: "La plantilla del aviso ya no está lista",
  cita_cambio: "La cita cambió desde que se creó este pendiente",
  sin_conversacion: "La cita no tiene conversación",
  sin_whatsapp: "El paciente no está en WhatsApp",
  sin_identidad: "No hay a quién mandarle el mensaje",
  not_connected: "WhatsApp no está conectado",
  reconnect_required: "Hay que volver a conectar WhatsApp",
  meta_error: "WhatsApp rechazó el mensaje",
  meta_unavailable: "WhatsApp no respondió a tiempo: no se sabe si el mensaje salió",
  error_desconocido: "No se pudo enviar el aviso",
};

const motivoLegible = (resultado: { estado: string; motivo?: string }, aviso: TipoAvisoCambio) =>
  aviso === "cambio_profesional" && resultado.motivo === "ya_avisado"
    ? MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO
    : (MOTIVOS_DE_AVISO[resultado.motivo ?? ""] ?? resultado.motivo ?? resultado.estado);

/**
 * «Enviar aviso por WhatsApp» desde un pendiente `avisar_cliente`: manda la
 * plantilla con `avisarCambioDeCita` (la misma pieza de 070, como máximo una
 * vez por cita, tipo y horario) y, si salió, resuelve el pendiente. Si no salió
 * —por lo que sea, también si Meta no contesta— el pendiente SIGUE abierto y
 * se dice por qué; nunca lanza por eso. `no_encontrado`: no existe, ya está
 * resuelto o el actor no lo ve; `no_avisable`: no es un `avisar_cliente`.
 */
export async function avisarDesdePendiente(
  actor: SessionContext,
  id: string
): Promise<{ estado: "enviado" | "no_enviado"; motivo: string | null } | "no_encontrado" | "no_avisable"> {
  const { pendienteAgenda } = schema;
  const { organizationId } = actor;
  const [fila] = await getDb()
    .select({
      id: pendienteAgenda.id,
      tipo: pendienteAgenda.tipo,
      sedeId: pendienteAgenda.sedeId,
      bookingId: pendienteAgenda.bookingId,
      detalle: pendienteAgenda.detalle,
    })
    .from(pendienteAgenda)
    .where(scoped(pendienteAgenda.organizationId, organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .limit(1);
  if (!fila || !puedeVer(fila.tipo, fila.sedeId, await alcancesDe(actor))) return "no_encontrado";
  if (fila.tipo !== "avisar_cliente") return "no_avisable";
  const detalle = fila.detalle as DetallePendiente;
  if (detalle.tipo !== "avisar_cliente" || !fila.bookingId) {
    return { estado: "no_enviado", motivo: "La cita ya no existe" };
  }

  const citas = await citasDelAviso(organizationId, [fila.bookingId]);
  const impedimento = await impedimentoDeAviso(organizationId, fila.bookingId, detalle.aviso, citas.get(fila.bookingId));
  if (impedimento) return { estado: "no_enviado", motivo: impedimento };

  const resultado = await avisarCambioDeCita({
    organizationId,
    bookingId: fila.bookingId,
    tipo: detalle.aviso,
    anteriorAt: detalle.anteriorUtc ? new Date(detalle.anteriorUtc) : null,
    actorUserId: actor.userId,
  });
  // Quien tenga la cita abierta ve el envío (o su fallo) sin recargar.
  if (resultado.envioId) publish(organizationId, { type: "booking.updated", data: { bookingId: fila.bookingId } });
  if (resultado.estado !== "enviado") return { estado: "no_enviado", motivo: motivoLegible(resultado, detalle.aviso) };

  // El mensaje ya salió: que otro cerrara el pendiente antes no cambia lo que se le dice a quien lo mandó.
  const [hecho] = await getDb()
    .update(pendienteAgenda)
    .set({ estado: "resuelto", resueltoPorUserId: actor.userId, resueltoAt: new Date() })
    .where(scoped(pendienteAgenda.organizationId, organizationId,
      eq(pendienteAgenda.id, id), eq(pendienteAgenda.estado, "abierto")))
    .returning({ id: pendienteAgenda.id });
  if (hecho) avisarPendientes(organizationId);
  return { estado: "enviado", motivo: null };
}
