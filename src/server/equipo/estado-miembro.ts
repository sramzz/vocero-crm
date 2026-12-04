import { and, count, eq, inArray, isNull } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { autorizarCambioEquipo } from "@/server/equipo/acceso";
import { cerrarPresencia } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";
import { registrarCambioTrabajo } from "@/server/trabajo/estado";
import { cartera } from "@/server/trabajo/fin-turno";
import { barrerReparto } from "@/server/trabajo/worker";

export async function cambiarEstadoMiembro(actor: SessionContext, memberId: string, activo: boolean) {
  const { organizationId } = actor;
  const clave = { organizationId, memberId };
  const { member, conversation, session } = schema;

  for (;;) {
    const resultado = await getDb().transaction(async (tx) => {
      const inicial = activo ? [] : await cartera(clave, tx);
      const ids = inicial.map((fila) => fila.conversationId);
      if (ids.length) {
        await tx.select({ id: conversation.id }).from(conversation)
          .where(scoped(conversation.organizationId, organizationId, inArray(conversation.id, ids)))
          .orderBy(conversation.id).for("update");
      }

      if (!await autorizarCambioEquipo(tx, actor, "equipo.editar")) return { estado: "sin_permiso" } as const;
      const objetivo = scoped(member.organizationId, organizationId, eq(member.id, memberId));
      const [miembro] = await tx.select({
        userId: member.userId, role: member.role, activo: member.activo, retiradoAt: member.retiradoAt,
      }).from(member).where(objetivo).for("update");
      if (!miembro) return { estado: "miembro_inexistente" } as const;
      // 069 M03a: la baja definitiva no se revierte ni se repite desde esta ruta.
      if (miembro.retiradoAt) return { estado: "miembro_retirado" } as const;
      if (miembro.activo === activo) return { estado: "ok" } as const;

      if (activo) {
        // 069: quien opera una sede necesita al menos una sede ACTIVA a la que volver.
        if (["member", "supervisor"].includes(miembro.role)) {
          const { miembroSede, sede } = schema;
          const [vigentes] = await tx.select({ total: count() }).from(miembroSede)
            .innerJoin(sede, and(eq(sede.organizationId, miembroSede.organizationId), eq(sede.id, miembroSede.sedeId)))
            .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.memberId, memberId),
              isNull(sede.retiradaAt)));
          if (!vigentes?.total) return { estado: "sin_sede_activa" } as const;
        }
        await tx.update(member).set({ activo: true }).where(objetivo);
        return { estado: "ok", hilos: [] } as const;
      }
      if (miembro.role === "owner") {
        const [propietarios] = await tx.select({ total: count() }).from(member)
          .where(scoped(member.organizationId, organizationId, eq(member.role, "owner"), eq(member.activo, true)));
        if ((propietarios?.total ?? 0) <= 1) return { estado: "ultimo_propietario" } as const;
      }

      const actual = await cartera(clave, tx);
      const bloqueados = new Set(ids);
      // El reparto puede haber sumado un hilo entre la primera lectura y el bloqueo de equipo.
      if (actual.some((fila) => !bloqueados.has(fila.conversationId))) return { estado: "reintentar" } as const;
      await tx.update(member).set({ activo: false, accesoRevocadoAt: new Date() }).where(objetivo);
      // Better Auth administra la sesión global del usuario, sin organization_id obligatorio.
      await tx.delete(session).where(eq(session.userId, miembro.userId));
      await cerrarPresencia(tx, organizationId, memberId);

      for (const fila of actual) {
        await registrarCambioTrabajo(tx, { organizationId, conversationId: fila.conversationId }, {
          estado: fila.estado === "espera" ? "espera" : "cola",
          memberId: null, tipo: "miembro_desactivado", actorUserId: actor.userId,
          enColaAt: fila.enColaAt, esperaHumanaAt: fila.esperaHumanaAt,
        });
      }
      return { estado: "ok", hilos: actual.map((fila) => fila.conversationId) } as const;
    });
    if (resultado.estado === "reintentar") continue;
    if (resultado.estado === "ok" && resultado.hilos) {
      publish(organizationId, { type: "access.changed", memberId, data: {} });
      for (const id of resultado.hilos) {
        publish(organizationId, { type: "conversation.updated", data: { conversation: { id } } });
      }
      if (!activo) void barrerReparto();
    }
    return resultado.estado;
  }
}
