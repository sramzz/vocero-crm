import { barrerReparto } from "@/server/trabajo/worker";
import { createHash } from "node:crypto";
import { asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";
import { miembrosEnLinea, obtenerPresencia } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";
import { registrarCambioTrabajo } from "@/server/trabajo/estado";

function huella(filas: { conversationId: string; version: number }[]) {
  return createHash("sha256").update(JSON.stringify(filas.map((f) => [f.conversationId, f.version]))).digest("hex");
}

function cartera(actor: SessionContext, db: TransaccionEquipo | ReturnType<typeof getDb> = getDb()) {
  const { trabajoConversacion, tramoConversacion } = schema;
  return db.select({
    conversationId: trabajoConversacion.conversationId,
    version: trabajoConversacion.version,
    estado: trabajoConversacion.estado,
    enColaAt: trabajoConversacion.enColaAt,
    esperaHumanaAt: trabajoConversacion.esperaHumanaAt,
    sedeId: tramoConversacion.sedeId,
  }).from(trabajoConversacion)
    .leftJoin(tramoConversacion, sql`${tramoConversacion.organizationId} = ${trabajoConversacion.organizationId}
      and ${tramoConversacion.conversationId} = ${trabajoConversacion.conversationId}
      and ${isNull(tramoConversacion.cerradoAt)}`)
    .where(scoped(trabajoConversacion.organizationId, actor.organizationId,
      eq(trabajoConversacion.memberId, actor.memberId)))
    .orderBy(asc(trabajoConversacion.conversationId));
}

export async function prepararFinTurno(actor: SessionContext) {
  const filas = await cartera(actor);
  const sedes = [...new Set(filas.map(({ sedeId }) => sedeId))];
  const candidatosPorSede = sedes.includes(null) ? [] : await Promise.all(
    sedes.flatMap((sedeId) => sedeId ? [miembrosEnLinea({ organizationId: actor.organizationId, sedeId })] : []),
  );
  const comunes = candidatosPorSede[0]?.filter(({ memberId }) => memberId !== actor.memberId
    && candidatosPorSede.every((lista) => lista.some((m) => m.memberId === memberId))) ?? [];
  const { member, user } = schema;
  const candidatos = comunes.length ? await getDb().select({ id: member.id, nombre: user.name }).from(member)
    .innerJoin(user, eq(user.id, member.userId))
    .where(scoped(member.organizationId, actor.organizationId, inArray(member.id, comunes.map((m) => m.memberId))))
    .orderBy(user.name) : [];
  return { total: filas.length, version: huella(filas), candidatos };
}

export async function finalizarTurno(actor: SessionContext, version: string, nuevoResponsable: string | null) {
  const { organizationId, memberId } = actor;
  const resultado = await getDb().transaction(async (tx) => {
    const { conversation, sede, miembroSede, trabajoConversacion, turnoEquipo, turnoSesion } = schema;
    const inicial = await cartera(actor, tx);
    if (inicial.length) {
      await tx.select({ id: conversation.id }).from(conversation)
        .where(scoped(conversation.organizationId, organizationId,
          inArray(conversation.id, inicial.map((fila) => fila.conversationId))))
        .orderBy(conversation.id).for("update");
    }
    await bloquearEquipo(tx, organizationId);
    const actual = await cartera(actor, tx);
    if (huella(actual) !== version) {
      const presencia = await obtenerPresencia({ organizationId, memberId }, tx);
      if (!actual.length && presencia.estado === "offline") return { estado: "ok", hilos: [] } as const;
      return { estado: "obsoleto" } as const;
    }

    if (nuevoResponsable) {
      const estado = await obtenerPresencia({ organizationId, memberId: nuevoResponsable }, tx);
      const sedes = [...new Set(actual.flatMap((f) => f.sedeId ? [f.sedeId] : []))];
      if (nuevoResponsable === memberId || estado.estado !== "online" ||
          actual.some((f) => !f.sedeId)) return { estado: "destino" } as const;
      const vinculos = await tx.select({ id: sede.id, cupo: sede.cupo }).from(miembroSede)
        .innerJoin(sede, eq(sede.id, miembroSede.sedeId))
        .where(scoped(miembroSede.organizationId, organizationId,
          eq(miembroSede.memberId, nuevoResponsable), inArray(miembroSede.sedeId, sedes)));
      if (sedes.length !== vinculos.length) return { estado: "destino" } as const;
      const activos = await tx.select({ sedeId: schema.tramoConversacion.sedeId }).from(trabajoConversacion)
        .innerJoin(schema.tramoConversacion, sql`${schema.tramoConversacion.organizationId} = ${trabajoConversacion.organizationId}
          and ${schema.tramoConversacion.conversationId} = ${trabajoConversacion.conversationId}
          and ${isNull(schema.tramoConversacion.cerradoAt)}`)
        .where(scoped(trabajoConversacion.organizationId, organizationId,
          eq(trabajoConversacion.memberId, nuevoResponsable), eq(trabajoConversacion.estado, "atencion")));
      for (const vinculo of vinculos) {
        const carga = activos.filter((fila) => fila.sedeId === vinculo.id).length
          + actual.filter((fila) => fila.sedeId === vinculo.id && fila.estado === "atencion").length;
        if (carga > vinculo.cupo) return { estado: "cupo" } as const;
      }
    }

    for (const fila of actual) {
      await registrarCambioTrabajo(tx, { organizationId, conversationId: fila.conversationId }, {
        estado: fila.estado === "espera" ? "espera" : nuevoResponsable ? "atencion" : "cola",
        memberId: nuevoResponsable, tipo: "fin_de_turno", actorUserId: actor.userId,
        enColaAt: fila.enColaAt, esperaHumanaAt: fila.esperaHumanaAt,
      });
    }
    await tx.update(turnoEquipo).set({ disponible: false, turnoIniciadoAt: null })
      .where(scoped(turnoEquipo.organizationId, organizationId, eq(turnoEquipo.memberId, memberId)));
    await tx.delete(turnoSesion)
      .where(scoped(turnoSesion.organizationId, organizationId, eq(turnoSesion.memberId, memberId)));
    return { estado: "ok", hilos: actual.map((fila) => fila.conversationId) } as const;
  });
  if (resultado.estado === "ok") {
    for (const id of resultado.hilos) {
      publish(organizationId, { type: "conversation.updated", data: { conversation: { id } } });
    }
  }
  void barrerReparto();
  return resultado;
}
