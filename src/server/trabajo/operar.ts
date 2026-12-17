import { barrerReparto } from "@/server/trabajo/worker";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";
import { miembrosEnLinea, obtenerPresencia } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { asegurarTramo, conConversacionBloqueada, tramoVigente } from "@/server/inbox/tramos";
import { leerTrabajo, registrarCambioTrabajo } from "@/server/trabajo/estado";
import { registrarCreditoManual } from "@/server/trabajo/reparto";

const version = z.number().int().nonnegative().max(2147483647);
const destino = { version, memberId: z.string().trim().min(1).max(200) };
export const cambioTrabajoSchema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("asumir"), version }).strict(),
  z.object({ accion: z.literal("asignar"), ...destino, porDemora: z.boolean().optional() }).strict(),
  z.object({ accion: z.literal("ceder"), ...destino }).strict(),
  z.object({ accion: z.literal("espera"), version }).strict(),
  z.object({ accion: z.literal("atencion"), version }).strict(),
  z.object({ accion: z.literal("finalizar"), version }).strict(),
  z.object({ accion: z.literal("devolver_ia"), version }).strict(),
]);

async function cargaDeAtencion(db: ReturnType<typeof getDb> | TransaccionEquipo, organizationId: string,
  tramo: Pick<NonNullable<Awaited<ReturnType<typeof tramoVigente>>>, "sedeId" | "phoneNumberId">,
  responsables: string[]) {
  const { sede, trabajoConversacion, tramoConversacion } = schema;
  const [regla, cargas] = await Promise.all([
    tramo.sedeId ? db.select({ cupo: sede.cupo }).from(sede)
      .where(scoped(sede.organizationId, organizationId, eq(sede.id, tramo.sedeId))) : [],
    db.select({ memberId: trabajoConversacion.memberId, total: count() }).from(trabajoConversacion)
      .innerJoin(tramoConversacion, and(
        eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
        eq(tramoConversacion.conversationId, trabajoConversacion.conversationId),
        isNull(tramoConversacion.cerradoAt),
      ))
      .where(scoped(trabajoConversacion.organizationId, organizationId,
        inArray(trabajoConversacion.memberId, responsables), eq(trabajoConversacion.estado, "atencion"),
        tramo.sedeId ? eq(tramoConversacion.sedeId, tramo.sedeId)
          : tramo.phoneNumberId ? eq(tramoConversacion.phoneNumberId, tramo.phoneNumberId) : undefined))
      .groupBy(trabajoConversacion.memberId),
  ]);
  return { cupo: regla[0]?.cupo ?? 5, cargas: new Map(cargas.map((fila) => [fila.memberId, fila.total])) };
}

export async function operarTrabajo(actor: SessionContext, conversationId: string,
  datos: z.infer<typeof cambioTrabajoSchema>) {
  const { organizationId, politica, memberId } = actor;
  const { accion, version } = datos;
  const clave = { organizationId, conversationId };
  const res = await conConversacionBloqueada(organizationId, conversationId, async (tx, conv) => {
    if (conv.isTest) return { estado: "not_found" } as const;
    await bloquearEquipo(tx, organizationId);
    const { member } = schema;
    const [integrante] = await tx.select({ id: member.id }).from(member)
      .where(scoped(member.organizationId, organizationId, eq(member.id, memberId),
        eq(member.role, actor.role), eq(member.activo, true), isNull(member.retiradoAt)));
    if (!integrante) return { estado: "forbidden" } as const;
    const tramo = await asegurarTramo(tx, conv);
    if (!tramo) return { estado: "not_found" } as const;
    const [visible] = await tx.select({ id: schema.tramoConversacion.id }).from(schema.tramoConversacion)
      .where(scoped(schema.tramoConversacion.organizationId, organizationId,
        eq(schema.tramoConversacion.id, tramo.id), tramoVisible(actor, tramo.id, true)));
    if (!visible) return { estado: "not_found" } as const;
    const trabajo = await leerTrabajo(organizationId, conversationId, tx);
    if ((trabajo?.version ?? 0) !== version) return { estado: "version_obsoleta" } as const;
    const puedeAsignar = Boolean(politica["trabajo.asignar"]) ||
      (accion === "asumir" && !!tramo.phoneNumberId && Boolean(politica["recepcion.enrutar"]));
    const propio = trabajo?.memberId === memberId;
    if (accion === "asignar" || accion === "asumir") {
      if (!puedeAsignar) return { estado: "forbidden" } as const;
    } else if (!propio) {
      return { estado: "forbidden" } as const;
    }
    if (accion === "ceder" && !tramo.sedeId) return { estado: "destino_invalido" } as const;

    const responsable = "memberId" in datos ? datos.memberId : memberId;
    if (responsable !== memberId) {
      const { miembroSede, miembroRecepcion } = schema;
      const [membresia] = await tx.select({ role: member.role }).from(member)
        .where(scoped(member.organizationId, organizationId, eq(member.id, responsable), eq(member.activo, true),
          isNull(member.retiradoAt)));
      if (!membresia || !["member", "supervisor"].includes(membresia.role)) {
        return { estado: "destino_invalido" } as const;
      }
      const [vinculo] = tramo.sedeId
        ? await tx.select({ id: miembroSede.sedeId }).from(miembroSede)
          .where(scoped(miembroSede.organizationId, organizationId,
            eq(miembroSede.memberId, responsable), eq(miembroSede.sedeId, tramo.sedeId)))
        : tramo.phoneNumberId
          ? await tx.select({ id: miembroRecepcion.phoneNumberId }).from(miembroRecepcion)
            .where(scoped(miembroRecepcion.organizationId, organizationId,
              eq(miembroRecepcion.memberId, responsable), eq(miembroRecepcion.phoneNumberId, tramo.phoneNumberId)))
          : [];
      if (!vinculo) return { estado: "destino_invalido" } as const;
      const enLinea = await obtenerPresencia({ organizationId, memberId: responsable }, tx);
      if (enLinea.estado !== "online") return { estado: "fuera_de_linea" } as const;
      const { cupo, cargas } = await cargaDeAtencion(tx, organizationId, tramo, [responsable]);
      if ((cargas.get(responsable) ?? 0) >= cupo && trabajo?.memberId !== responsable) {
        return { estado: "sin_cupo" } as const;
      }
    }

    const ahora = new Date();
    // «Finalizar» suelta la conversación con la IA en pausa; «Devolver a la IA»,
    // con ella contestando: es la misma reactivación del panel del contacto.
    const devuelve = accion === "devolver_ia";
    const suelta = devuelve || accion === "finalizar";
    await tx.update(schema.conversation).set({
      updatedAt: ahora,
      ...(devuelve ? { aiEnabled: true, handoffAt: null, handoffReason: null }
        : conv.aiEnabled && !conv.handoffAt ? {
          aiEnabled: false, handoffAt: ahora, handoffReason: "modelo",
        } : {}),
    }).where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)));
    const siguiente = await registrarCambioTrabajo(tx, clave, {
      estado: suelta ? "finalizado"
        : accion === "espera" || (accion === "ceder" && trabajo?.estado === "espera") ? "espera" : "atencion",
      memberId: suelta ? null : responsable, tipo: accion, actorUserId: actor.userId,
      motivo: accion === "asignar" && datos.porDemora ? "Reasignada por demora" : null,
      enColaAt: trabajo?.enColaAt ?? ahora, esperaHumanaAt: devuelve ? null : trabajo?.esperaHumanaAt,
    });
    if (tramo.sedeId && (accion === "asumir" || accion === "asignar")) {
      await registrarCreditoManual(tx, {
        organizationId, contactId: conv.contactId, sedeId: tramo.sedeId, memberId: responsable, ahora,
      });
    }
    return { estado: "ok", trabajo: siguiente } as const;
  });
  if (res?.estado === "ok") {
    publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
  }
  void barrerReparto();
  return res ?? { estado: "not_found" } as const;
}

export async function candidatosDeTrabajo(actor: SessionContext, conversationId: string) {
  const { organizationId, memberId } = actor;
  const [tramo, trabajo] = await Promise.all([
    tramoVigente(organizationId, conversationId),
    leerTrabajo(organizationId, conversationId),
  ]);
  if (!tramo) return null;
  const db = getDb();
  const { tramoConversacion } = schema;
  const [visible] = await db.select({ id: tramoConversacion.id }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, organizationId,
      eq(tramoConversacion.id, tramo.id), tramoVisible(actor, tramo.id, true)));
  if (!visible) return null;
  const omitidos = { sinTurno: 0, sinCupo: 0 };
  if (!actor.politica["trabajo.asignar"] && trabajo?.memberId !== memberId) {
    return { candidatos: [], omitidos };
  }

  const { member, user, miembroSede, miembroRecepcion } = schema;
  const vinculados = tramo.sedeId
    ? await db.select({ id: miembroSede.memberId }).from(miembroSede)
      .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.sedeId, tramo.sedeId)))
    : tramo.phoneNumberId
      ? await db.select({ id: miembroRecepcion.memberId }).from(miembroRecepcion)
        .where(scoped(miembroRecepcion.organizationId, organizationId,
          eq(miembroRecepcion.phoneNumberId, tramo.phoneNumberId)))
      : [];
  const ids = vinculados.filter(({ id }) => id !== memberId).map(({ id }) => id);
  if (!ids.length) return { candidatos: [], omitidos };
  const equipo = await db.select({ id: member.id, nombre: user.name }).from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(scoped(member.organizationId, organizationId, inArray(member.id, ids),
      inArray(member.role, ["member", "supervisor"]), eq(member.activo, true), isNull(member.retiradoAt)))
    .orderBy(user.name);
  const [enLinea, { cupo, cargas }] = await Promise.all([
    tramo.sedeId
      ? miembrosEnLinea({ organizationId, sedeId: tramo.sedeId }).then((filas) => filas.map((fila) => fila.memberId))
      : Promise.all(equipo.map(async ({ id }) => ({
        id, ...await obtenerPresencia({ organizationId, memberId: id }),
      }))).then((filas) => filas.filter((fila) => fila.estado === "online").map((fila) => fila.id)),
    cargaDeAtencion(db, organizationId, tramo, ids),
  ]);
  const disponibles = new Set(enLinea);
  const candidatos = equipo.filter(({ id }) => {
    if (!disponibles.has(id)) {
      omitidos.sinTurno++;
      return false;
    }
    if ((cargas.get(id) ?? 0) >= cupo && trabajo?.memberId !== id) {
      omitidos.sinCupo++;
      return false;
    }
    return true;
  });
  return { candidatos, omitidos };
}
