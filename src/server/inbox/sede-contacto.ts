import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { autorizarCambioEquipo } from "@/server/equipo/acceso";

export type ResultadoSedeContacto =
  | { estado: "ok"; sedeId: string; movido: boolean }
  | { estado: "sin_permiso" | "contacto_inexistente" | "sede_inexistente" | "sede_retirada" }
  | { estado: "tiene_hilo"; conversationId: string };

/**
 * 069 S03a — Cambia la sede de un contacto importado que todavía no tiene hilo
 * (solo propietario). Conserva el id del contacto y no crea conversación. Un
 * contacto con hilo se traslada por el flujo existente (con nota y corte de
 * historial), no por aquí. Orden de bloqueo: organización → contacto → fila de
 * la sede (candado compartido, mismo que usan los demás escritores de vínculos).
 */
export async function cambiarSedeContactoSinHilo(
  actor: SessionContext,
  contactId: string,
  sedeId: string
): Promise<ResultadoSedeContacto> {
  const { organizationId } = actor;
  const { contact, conversation, sede } = schema;
  return getDb().transaction(async (tx): Promise<ResultadoSedeContacto> => {
    if (!(await autorizarCambioEquipo(tx, actor, "tramo.trasladar"))) return { estado: "sin_permiso" };
    const [cliente] = await tx.select({ sedeId: contact.sedeId }).from(contact)
      .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId))).for("update");
    if (!cliente) return { estado: "contacto_inexistente" };
    const [hilo] = await tx.select({ id: conversation.id }).from(conversation)
      .where(scoped(conversation.organizationId, organizationId,
        eq(conversation.contactId, contactId), eq(conversation.isTest, false)));
    if (hilo) return { estado: "tiene_hilo", conversationId: hilo.id };

    const [destino] = await tx.select({ id: sede.id, retiradaAt: sede.retiradaAt }).from(sede)
      .where(scoped(sede.organizationId, organizationId, eq(sede.id, sedeId))).for("share");
    if (!destino) return { estado: "sede_inexistente" };
    if (destino.retiradaAt) return { estado: "sede_retirada" };
    if (cliente.sedeId === destino.id) return { estado: "ok", sedeId: destino.id, movido: false };
    await tx.update(contact).set({ sedeId: destino.id, updatedAt: new Date() })
      .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId)));
    return { estado: "ok", sedeId: destino.id, movido: true };
  });
}
