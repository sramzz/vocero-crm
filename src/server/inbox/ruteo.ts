import { barrerReparto } from "@/server/trabajo/worker";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import { publish } from "@/server/events/bus";
import { vaciarFicha } from "@/server/bot/ficha";
import { listarSedes } from "@/server/equipo/acceso";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { conConversacionBloqueada, tramoVigente, type Tramo } from "@/server/inbox/tramos";
import { leerTrabajo, registrarCambioTrabajo } from "@/server/trabajo/estado";

export async function abrirTramoEnSede(tx: TransaccionEquipo, tramo: Tramo, datos: {
  contactId: string;
  sedeId: string;
  actorUserId: string | null;
  nota: string | null;
}) {
  const { organizationId, conversationId } = tramo;
  const fecha = new Date();
  const [contacto] = await tx.select({ ficha: schema.contact.ficha, notas: schema.contact.notes })
    .from(schema.contact).where(scoped(schema.contact.organizationId,
      organizationId, eq(schema.contact.id, datos.contactId))).for("update");
  await tx.update(schema.tramoConversacion).set({
    cerradoAt: fecha,
    ficha: contacto?.ficha,
    notasContacto: contacto?.notas,
  })
    .where(scoped(schema.tramoConversacion.organizationId, organizationId, eq(schema.tramoConversacion.id, tramo.id)));
  const [nuevo] = await tx.insert(schema.tramoConversacion).values({
    id: newId("tramo"),
    organizationId,
    conversationId,
    sedeId: datos.sedeId,
    abiertoAt: fecha,
    notaTraspaso: datos.nota,
    actorUserId: datos.actorUserId,
  }).returning();
  await vaciarFicha(tx, organizationId, datos.contactId);
  await tx.update(schema.contact).set({ sedeId: datos.sedeId, notes: null, updatedAt: fecha })
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, datos.contactId)));
  await tx.update(schema.conversation).set({ updatedAt: fecha, unreadCount: 0 })
    .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)));
  const trabajo = await leerTrabajo(organizationId, conversationId, tx);
  if (trabajo && trabajo.estado !== "finalizado") {
    await registrarCambioTrabajo(tx, { organizationId, conversationId }, {
      estado: "cola", memberId: null, tipo: "traslado", actorUserId: datos.actorUserId,
      enColaAt: trabajo.enColaAt, esperaHumanaAt: trabajo.esperaHumanaAt,
    });
  }
  if (!nuevo) throw new Error("No se abrió el tramo de destino");
  return nuevo;
}

export async function moverConversacion(actor: SessionContext, conversationId: string, datos: {
  tramoId: string;
  sedeId: string;
  nota: string | null;
}) {
  const { organizationId, politica } = actor;
  const resultado = await conConversacionBloqueada(organizationId, conversationId, async (tx, conversacion) => {
    if (conversacion.isTest) return { estado: "no_encontrado" } as const;
    const tramo = await tramoVigente(organizationId, conversationId, tx);
    if (!tramo) return { estado: "no_encontrado" } as const;
    const [visible] = await tx.select({ id: schema.tramoConversacion.id }).from(schema.tramoConversacion)
      .where(scoped(schema.tramoConversacion.organizationId, organizationId,
        eq(schema.tramoConversacion.id, tramo.id), tramoVisible(actor, tramo.id, true)));
    if (!visible) return { estado: "no_encontrado" } as const;
    if (datos.tramoId !== tramo.id) return { estado: "conflicto" } as const;
    const recepcion = tramo.phoneNumberId !== null;
    const permiso = recepcion ? politica["recepcion.enrutar"] : politica["tramo.trasladar"];
    if (!permiso) return { estado: "sin_permiso" } as const;
    if (tramo.sedeId === datos.sedeId) return { estado: "ok", tramoId: tramo.id, movido: false } as const;
    if (!recepcion && !datos.nota) return { estado: "falta_nota" } as const;

    const { sede, miembroSede } = schema;
    // 069 S05b: una sede retirada no recibe traslados; el candado compartido de su fila
    // se conserva hasta el commit para que un retiro simultáneo vea este traslado.
    const [destino] = await tx.select({ id: sede.id }).from(sede)
      .where(and(scoped(sede.organizationId, organizationId, eq(sede.id, datos.sedeId)), isNull(sede.retiradaAt)))
      .for("share");
    if (!destino) return { estado: "no_encontrado" } as const;
    if (!recepcion && permiso === "sedes" && tramo.sedeId) {
      const sedes = await tx.select({ id: miembroSede.sedeId }).from(miembroSede)
        .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.memberId, actor.memberId),
          inArray(miembroSede.sedeId, [tramo.sedeId, destino.id])));
      if (sedes.length !== 2) return { estado: "sin_permiso" } as const;
    }
    const nuevo = await abrirTramoEnSede(tx, tramo, {
      contactId: conversacion.contactId, sedeId: destino.id, nota: datos.nota, actorUserId: actor.userId,
    });
    return { estado: "ok", tramoId: nuevo.id, movido: true } as const;
  });
  if (resultado?.estado === "ok" && resultado.movido) avisarTraslado(organizationId, conversationId);
  void barrerReparto();
  return resultado ?? { estado: "no_encontrado" } as const;
}

export function avisarTraslado(organizationId: string, conversationId: string) {
  publish(organizationId, { type: "conversation.scope", data: { conversationId } });
}

export async function destinosDeRuteo(actor: SessionContext, conversationId: string) {
  const db = getDb();
  const { tramoConversacion, sede } = schema;
  const candidato = await tramoVigente(actor.organizationId, conversationId);
  if (!candidato) return null;
  const [visible] = await db.select({ id: tramoConversacion.id }).from(tramoConversacion)
    .where(scoped(tramoConversacion.organizationId, actor.organizationId,
      eq(tramoConversacion.id, candidato.id), tramoVisible(actor, candidato.id, true)));
  if (!visible) return null;
  if (candidato.phoneNumberId) {
    if (!actor.politica["recepcion.enrutar"]) return [];
    return db.select({ id: sede.id, nombre: sede.nombre }).from(sede)
      .where(scoped(sede.organizationId, actor.organizationId, isNull(sede.retiradaAt))).orderBy(sede.nombre);
  }
  if (!actor.politica["tramo.trasladar"]) return [];
  return (await listarSedes(actor)).filter(({ id }) => id !== candidato.sedeId);
}
