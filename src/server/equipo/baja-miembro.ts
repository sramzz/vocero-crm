import { eq, ne } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { autorizarCambioEquipo } from "@/server/equipo/acceso";
import { cerrarPresencia } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";

export type ResultadoBajaMiembro =
  | "ok"
  | "sin_permiso"
  | "miembro_inexistente"
  | "miembro_activo"
  | "titularidad_vigente";

/**
 * 069 M02 — Baja definitiva de una persona ya desactivada. Se limita a su
 * membresía en esta organización: la fila y el `user_id` se conservan (mensajes,
 * notas, cierres y créditos siguen atribuidos), no se purgan datos personales
 * ni se libera la identidad de autenticación.
 *
 * Mismo bloqueo de equipo que la desactivación y la reactivación, así que dos
 * pestañas (o un DELETE contra una reactivación) tienen un único ganador. Una
 * persona ya retirada responde éxito (idempotente).
 */
export async function retirarMiembro(actor: SessionContext, memberId: string): Promise<ResultadoBajaMiembro> {
  const { organizationId } = actor;
  const { member, session, trabajoConversacion } = schema;
  const resultado = await getDb().transaction(async (tx): Promise<ResultadoBajaMiembro | "retirado"> => {
    if (!(await autorizarCambioEquipo(tx, actor, "equipo.retirar"))) return "sin_permiso";
    const objetivo = scoped(member.organizationId, organizationId, eq(member.id, memberId));
    const [miembro] = await tx.select({
      userId: member.userId, activo: member.activo, retiradoAt: member.retiradoAt,
    }).from(member).where(objetivo).for("update");
    if (!miembro) return "miembro_inexistente";
    if (miembro.retiradoAt) return "ok";
    if (miembro.activo) return "miembro_activo";

    const [titular] = await tx.select({ id: trabajoConversacion.conversationId }).from(trabajoConversacion)
      .where(scoped(trabajoConversacion.organizationId, organizationId,
        eq(trabajoConversacion.memberId, memberId), ne(trabajoConversacion.estado, "finalizado")))
      .limit(1);
    if (titular) return "titularidad_vigente";

    // 075 — un profesional vinculado a esta cuenta se queda sin cuenta (`memberId` nulo): sin
    // perfiles vinculados no cambia ninguna fila, así que no mira la bandera.
    await tx.update(schema.profesional).set({ memberId: null })
      .where(scoped(schema.profesional.organizationId, organizationId, eq(schema.profesional.memberId, memberId)));
    await tx.update(member).set({ retiradoAt: new Date(), activo: false })
      .where(objetivo);
    // La desactivación ya cerró sesiones y presencia; se repite por si quedó algo.
    await tx.delete(session).where(eq(session.userId, miembro.userId));
    await cerrarPresencia(tx, organizationId, memberId);
    return "retirado";
  });
  if (resultado === "retirado") {
    publish(organizationId, { type: "access.changed", memberId, data: {} });
    return "ok";
  }
  return resultado;
}
