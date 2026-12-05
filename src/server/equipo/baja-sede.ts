import { and, count, eq, exists, gt, inArray, isNull, ne, not, sql } from "drizzle-orm";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { autorizarCambioEquipo } from "@/server/equipo/acceso";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import { publish } from "@/server/events/bus";

type Ejecutor = ReturnType<typeof getDb> | TransaccionEquipo;

/** Muestra acotada de contactos para resolverlos desde la vista previa. */
const MUESTRA_CONTACTOS = 25;

export type BloqueoSede = "configuracion" | "personal" | "contactos" | "trabajo" | "citas";

export type DependenciasSede = {
  sede: { id: string; nombre: string; predeterminada: boolean; retiradaAt: string | null };
  conteos: {
    numeroDedicado: number;
    reglasTerritoriales: number;
    personalActivo: number;
    contactos: number;
    contactosSinHilo: number;
    trabajoPendiente: number;
    citasPendientes: number;
  };
  numerosDedicados: { phoneNumberId: string; displayPhoneNumber: string | null }[];
  reglas: { phoneNumberId: string; respuesta: string }[];
  personal: { memberId: string; nombre: string; role: string }[];
  contactos: { id: string; nombre: string; archivado: boolean; conversationId: string | null }[];
  bloqueos: BloqueoSede[];
  esUltimaActiva: boolean;
  sustitutas: { id: string; nombre: string }[];
};

/** Qué categorías impiden el retiro: toda dependencia actual (>0). Lo meramente histórico no cuenta. */
export function calcularBloqueos(conteos: DependenciasSede["conteos"]): BloqueoSede[] {
  const bloqueos: BloqueoSede[] = [];
  if (conteos.numeroDedicado + conteos.reglasTerritoriales > 0) bloqueos.push("configuracion");
  if (conteos.personalActivo > 0) bloqueos.push("personal");
  if (conteos.contactos > 0) bloqueos.push("contactos");
  if (conteos.trabajoPendiente > 0) bloqueos.push("trabajo");
  if (conteos.citasPendientes > 0) bloqueos.push("citas");
  return bloqueos;
}

/**
 * Dependencias ACTUALES de una sede: lo que obligaría a resolver algo antes de
 * retirarla. Las referencias solo históricas no cuentan: un tramo cerrado, el
 * contacto que ya cambió de sede, una membresía de alguien desactivado o
 * retirado, una cita pasada o cancelada.
 */
export async function dependenciasDeSede(
  db: Ejecutor,
  organizationId: string,
  sedeId: string,
  ahora = new Date()
): Promise<DependenciasSede | null> {
  const {
    sede, whatsappRouting, whatsappRoutingRule, metaCredentials, member, user, miembroSede,
    contact, conversation, tramoConversacion, trabajoConversacion, booking,
  } = schema;
  const [fila] = await db.select({
    id: sede.id, nombre: sede.nombre, predeterminada: sede.predeterminada, retiradaAt: sede.retiradaAt,
  }).from(sede).where(scoped(sede.organizationId, organizationId, eq(sede.id, sedeId)));
  if (!fila) return null;

  const hiloReal = exists(db.select({ id: conversation.id }).from(conversation)
    .where(scoped(conversation.organizationId, organizationId,
      eq(conversation.contactId, contact.id), eq(conversation.isTest, false))));
  const delaSede = scoped(contact.organizationId, organizationId, eq(contact.sedeId, sedeId));

  const [dedicados, reglas, personal, [contactos], [sinHilo], muestra, [trabajo], [citas], activas] = await Promise.all([
    db.select({ phoneNumberId: whatsappRouting.phoneNumberId, display: metaCredentials.displayPhoneNumber })
      .from(whatsappRouting)
      .leftJoin(metaCredentials, and(eq(metaCredentials.organizationId, whatsappRouting.organizationId),
        eq(metaCredentials.phoneNumberId, whatsappRouting.phoneNumberId)))
      .where(scoped(whatsappRouting.organizationId, organizationId,
        eq(whatsappRouting.mode, "dedicated"), eq(whatsappRouting.sedeId, sedeId))),
    db.select({ phoneNumberId: whatsappRoutingRule.phoneNumberId, respuesta: whatsappRoutingRule.response })
      .from(whatsappRoutingRule)
      .where(scoped(whatsappRoutingRule.organizationId, organizationId, eq(whatsappRoutingRule.sedeId, sedeId)))
      .orderBy(whatsappRoutingRule.normalizedResponse),
    db.select({ memberId: member.id, nombre: user.name, role: member.role }).from(miembroSede)
      .innerJoin(member, and(eq(member.organizationId, miembroSede.organizationId), eq(member.id, miembroSede.memberId)))
      .innerJoin(user, eq(user.id, member.userId))
      .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.sedeId, sedeId),
        eq(member.activo, true), isNull(member.retiradoAt)))
      .orderBy(user.name, member.id),
    db.select({ total: count() }).from(contact).where(delaSede),
    db.select({ total: count() }).from(contact).where(and(delaSede, not(hiloReal))),
    db.select({ id: contact.id, nombre: contact.name, archivado: contact.archivedAt })
      .from(contact).where(delaSede).orderBy(contact.name, contact.id).limit(MUESTRA_CONTACTOS),
    db.select({ total: count() }).from(trabajoConversacion)
      .innerJoin(tramoConversacion, and(
        eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
        eq(tramoConversacion.conversationId, trabajoConversacion.conversationId),
        isNull(tramoConversacion.cerradoAt)))
      .where(scoped(trabajoConversacion.organizationId, organizationId,
        ne(trabajoConversacion.estado, "finalizado"), eq(tramoConversacion.sedeId, sedeId))),
    // 070: manda la sede de la cita; las que no la tienen, la de su contacto.
    db.select({ total: count() }).from(booking)
      .innerJoin(contact, eq(contact.id, booking.contactId))
      .where(scoped(booking.organizationId, organizationId,
        eq(sql`coalesce(${booking.sedeId}, ${contact.sedeId})`, sedeId),
        eq(booking.kind, "session"), eq(booking.status, "agendada"), gt(booking.scheduledAt, ahora))),
    db.select({ id: sede.id, nombre: sede.nombre }).from(sede)
      .where(scoped(sede.organizationId, organizationId, isNull(sede.retiradaAt)))
      .orderBy(sede.nombre, sede.id),
  ]);

  const conversaciones = muestra.length ? new Map((await db.select({
    contactId: conversation.contactId, id: conversation.id,
  }).from(conversation).where(scoped(conversation.organizationId, organizationId,
    inArray(conversation.contactId, muestra.map((c) => c.id)), eq(conversation.isTest, false))))
    .map((c) => [c.contactId, c.id])) : new Map<string, string>();

  const conteos = {
    numeroDedicado: dedicados.length,
    reglasTerritoriales: reglas.length,
    personalActivo: personal.length,
    contactos: contactos?.total ?? 0,
    contactosSinHilo: sinHilo?.total ?? 0,
    trabajoPendiente: trabajo?.total ?? 0,
    citasPendientes: citas?.total ?? 0,
  };
  const bloqueos = calcularBloqueos(conteos);
  return {
    sede: { ...fila, retiradaAt: fila.retiradaAt?.toISOString() ?? null },
    conteos,
    numerosDedicados: dedicados.map((d) => ({ phoneNumberId: d.phoneNumberId, displayPhoneNumber: d.display })),
    reglas,
    personal,
    contactos: muestra.map((c) => ({
      id: c.id, nombre: c.nombre, archivado: Boolean(c.archivado), conversationId: conversaciones.get(c.id) ?? null,
    })),
    bloqueos,
    esUltimaActiva: !fila.retiradaAt && activas.length <= 1,
    sustitutas: activas.filter((s) => s.id !== sedeId),
  };
}

/** Vista previa para el propietario: no bloquea ni escribe. */
export async function vistaPreviaBajaSede(actor: SessionContext, sedeId: string) {
  const db = getDb();
  const { member } = schema;
  const [membresia] = await db.select({ role: member.role }).from(member)
    .where(scoped(member.organizationId, actor.organizationId, eq(member.id, actor.memberId),
      eq(member.activo, true), isNull(member.retiradoAt)));
  if (politicaDelRol(membresia?.role)?.["sedes.retirar"] !== "organizacion") return "sin_permiso" as const;
  return (await dependenciasDeSede(db, actor.organizationId, sedeId)) ?? "sede_inexistente" as const;
}

export type ResultadoRetiroSede =
  | { estado: "ok"; retiradaAt: Date; yaRetirada: boolean }
  | { estado: "sin_permiso" | "sede_inexistente" | "ultima_sede" | "sustituta_requerida" | "sustituta_invalida" }
  | { estado: "dependencias"; dependencias: DependenciasSede };

/**
 * Baja de una sede (069 S04). Orden de bloqueo: organización (el mismo de
 * equipo y ruteo, con relectura del rol del actor) → fila de la sede → fila de
 * la sustituta. Los escritores de vínculos hacia una sede toman el candado
 * compartido de su fila (`exigirSedesActivas`), de modo que un retiro y una
 * asignación simultáneos tienen un único ganador.
 */
export async function retirarSede(
  actor: SessionContext,
  sedeId: string,
  datos: { sustitutaId?: string } = {}
): Promise<ResultadoRetiroSede> {
  const { organizationId } = actor;
  const resultado = await getDb().transaction(async (tx): Promise<ResultadoRetiroSede> => {
    if (!(await autorizarCambioEquipo(tx, actor, "sedes.retirar"))) return { estado: "sin_permiso" };
    const { sede } = schema;
    const [objetivo] = await tx.select().from(sede)
      .where(scoped(sede.organizationId, organizationId, eq(sede.id, sedeId))).for("update");
    if (!objetivo) return { estado: "sede_inexistente" };
    if (objetivo.retiradaAt) return { estado: "ok", retiradaAt: objetivo.retiradaAt, yaRetirada: true };

    const activas = await tx.select({ id: sede.id }).from(sede)
      .where(scoped(sede.organizationId, organizationId, isNull(sede.retiradaAt)));
    if (activas.length <= 1) return { estado: "ultima_sede" };

    let sustituta: { id: string } | undefined;
    if (objetivo.predeterminada) {
      if (!datos.sustitutaId) return { estado: "sustituta_requerida" };
      if (datos.sustitutaId === sedeId) return { estado: "sustituta_invalida" };
      [sustituta] = await tx.select({ id: sede.id }).from(sede)
        .where(scoped(sede.organizationId, organizationId, eq(sede.id, datos.sustitutaId), isNull(sede.retiradaAt)))
        .for("update");
      if (!sustituta) return { estado: "sustituta_invalida" };
    }

    const dependencias = await dependenciasDeSede(tx, organizationId, sedeId);
    if (dependencias?.bloqueos.length) return { estado: "dependencias", dependencias };

    const retiradaAt = new Date();
    // Una sola predeterminada ACTIVA: la retirada la suelta y la sustituta la toma
    // en la misma transacción (índice parcial `sede_org_predeterminada_uq`).
    await tx.update(sede).set({ retiradaAt, predeterminada: false })
      .where(scoped(sede.organizationId, organizationId, eq(sede.id, sedeId)));
    if (sustituta) {
      await tx.update(sede).set({ predeterminada: true })
        .where(scoped(sede.organizationId, organizationId, eq(sede.id, sustituta.id)));
    }
    return { estado: "ok", retiradaAt, yaRetirada: false };
  });
  if (resultado.estado === "ok" && !resultado.yaRetirada) await invalidarEquipo(organizationId);
  return resultado;
}

/** Tras el commit: las pantallas con selectores de sede vuelven a leer. */
async function invalidarEquipo(organizationId: string) {
  const { member } = schema;
  const miembros = await getDb().select({ id: member.id }).from(member)
    .where(scoped(member.organizationId, organizationId, eq(member.activo, true), isNull(member.retiradoAt)));
  for (const { id } of miembros) publish(organizationId, { type: "access.changed", memberId: id, data: {} });
}
