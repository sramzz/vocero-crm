import { barrerReparto } from "@/server/trabajo/worker";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo } from "@/server/equipo/bloqueo";
import { miembrosEnLinea, obtenerPresencia } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { getConversation } from "@/server/inbox/queries";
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
]);

export async function operarTrabajo(actor: SessionContext, conversationId: string,
  datos: z.infer<typeof cambioTrabajoSchema>) {
  const { organizationId, politica, memberId } = actor;
  const { accion, version } = datos;
  const clave = { organizationId, conversationId };
  const res = await conConversacionBloqueada(organizationId, conversationId, async (tx, conv) => {
    if (conv.isTest) return { estado: "not_found" } as const;
    await bloquearEquipo(tx, organizationId);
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
      const { miembroSede, miembroRecepcion, member, trabajoConversacion, sede, tramoConversacion } = schema;
      const [membresia] = await tx.select({ role: member.role }).from(member)
        .where(scoped(member.organizationId, organizationId, eq(member.id, responsable)));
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
      const [politicaSede] = tramo.sedeId ? await tx.select({ cupo: sede.cupo }).from(sede)
        .where(scoped(sede.organizationId, organizationId, eq(sede.id, tramo.sedeId))) : [];
      const [carga] = await tx.select({ total: count() }).from(trabajoConversacion)
        .innerJoin(tramoConversacion, and(
          eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
          eq(tramoConversacion.conversationId, trabajoConversacion.conversationId),
          isNull(tramoConversacion.cerradoAt),
        ))
        .where(scoped(trabajoConversacion.organizationId, organizationId,
          eq(trabajoConversacion.memberId, responsable), eq(trabajoConversacion.estado, "atencion"),
          tramo.sedeId ? eq(tramoConversacion.sedeId, tramo.sedeId)
            : tramo.phoneNumberId ? eq(tramoConversacion.phoneNumberId, tramo.phoneNumberId) : undefined));
      if ((carga?.total ?? 0) >= (politicaSede?.cupo ?? 5) && trabajo?.memberId !== responsable) {
        return { estado: "sin_cupo" } as const;
      }
    }

    const ahora = new Date();
    await tx.update(schema.conversation).set({
      updatedAt: ahora,
      ...(conv.aiEnabled && !conv.handoffAt ? {
        aiEnabled: false, handoffAt: ahora, handoffReason: "modelo",
      } : {}),
    }).where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)));
    const siguiente = await registrarCambioTrabajo(tx, clave, {
      estado: accion === "finalizar" ? "finalizado"
        : accion === "espera" || (accion === "ceder" && trabajo?.estado === "espera") ? "espera" : "atencion",
      memberId: accion === "finalizar" ? null : responsable, tipo: accion, actorUserId: actor.userId,
      motivo: accion === "asignar" && datos.porDemora ? "Reasignada por demora" : null,
      enColaAt: trabajo?.enColaAt ?? ahora, esperaHumanaAt: trabajo?.esperaHumanaAt,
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
  if (!await getConversation(actor, conversationId, true)) return null;
  const [tramo, trabajo] = await Promise.all([
    tramoVigente(organizationId, conversationId),
    leerTrabajo(organizationId, conversationId),
  ]);
  if (!tramo || (!actor.politica["trabajo.asignar"] && trabajo?.memberId !== memberId)) return [];
  const { member, user, miembroRecepcion } = schema;
  const db = getDb();
  let disponibles: string[];
  if (tramo.sedeId) {
    disponibles = (await miembrosEnLinea({ organizationId, sedeId: tramo.sedeId })).map((m) => m.memberId);
  } else if (tramo.phoneNumberId) {
    const autorizados = await db.select({ memberId: miembroRecepcion.memberId }).from(miembroRecepcion)
      .where(scoped(miembroRecepcion.organizationId, organizationId,
        eq(miembroRecepcion.phoneNumberId, tramo.phoneNumberId)));
    const estados = await Promise.all(autorizados.map(async (m) => ({
      memberId: m.memberId, ...await obtenerPresencia({ organizationId, memberId: m.memberId }),
    })));
    disponibles = estados.filter((m) => m.estado === "online").map((m) => m.memberId);
  } else {
    return [];
  }
  return db.select({ id: member.id, nombre: user.name }).from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(scoped(member.organizationId, organizationId, inArray(member.id, disponibles.filter((id) => id !== memberId))))
    .orderBy(user.name);
}
