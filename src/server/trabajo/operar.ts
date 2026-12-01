import { count, eq } from "drizzle-orm";
import { z } from "zod";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo } from "@/server/equipo/bloqueo";
import { publish } from "@/server/events/bus";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { conConversacionBloqueada, tramoVigente } from "@/server/inbox/tramos";
import { leerTrabajo, registrarCambioTrabajo } from "@/server/trabajo/estado";

const version = z.number().int().nonnegative().max(2147483647);
const destino = { version, memberId: z.string().trim().min(1).max(200) };
export const cambioTrabajoSchema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("asumir"), version }).strict(),
  z.object({ accion: z.literal("asignar"), ...destino }).strict(),
  z.object({ accion: z.literal("ceder"), ...destino }).strict(),
  z.object({ accion: z.literal("espera"), version }).strict(),
  z.object({ accion: z.literal("atencion"), version }).strict(),
]);

export async function operarTrabajo(actor: SessionContext, conversationId: string,
  datos: z.infer<typeof cambioTrabajoSchema>) {
  const { organizationId, politica, memberId } = actor;
  const { accion, version } = datos;
  const clave = { organizationId, conversationId };
  const res = await conConversacionBloqueada(organizationId, conversationId, async (tx, conv) => {
    if (conv.isTest) return { estado: "not_found" } as const;
    await bloquearEquipo(tx, organizationId);
    const tramo = await tramoVigente(organizationId, conversationId, tx);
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
      const { miembroSede, miembroRecepcion, member, trabajoConversacion } = schema;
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
      const [carga] = await tx.select({ total: count() }).from(trabajoConversacion)
        .where(scoped(trabajoConversacion.organizationId, organizationId,
          eq(trabajoConversacion.memberId, responsable), eq(trabajoConversacion.estado, "atencion")));
      if ((carga?.total ?? 0) >= 5) return { estado: "sin_cupo" } as const;
    }

    const ahora = new Date();
    if (conv.aiEnabled && !conv.handoffAt) {
      await tx.update(schema.conversation)
        .set({ aiEnabled: false, handoffAt: ahora, handoffReason: "modelo", updatedAt: ahora })
        .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)));
    }
    const siguiente = await registrarCambioTrabajo(tx, clave, {
      estado: accion === "espera" || (accion === "ceder" && trabajo?.estado === "espera") ? "espera" : "atencion",
      memberId: responsable, tipo: accion, actorUserId: actor.userId,
      enColaAt: trabajo?.enColaAt ?? ahora, esperaHumanaAt: trabajo?.esperaHumanaAt,
    });
    return { estado: "ok", trabajo: siguiente } as const;
  });
  if (res?.estado === "ok") {
    publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
  }
  return res ?? { estado: "not_found" } as const;
}
