import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";
import { horarioDeSede, estaEnHorario } from "@/server/equipo/horarios";
import { miembrosEnLinea } from "@/server/equipo/presencia";
import { publish } from "@/server/events/bus";
import { conConversacionBloqueada, tramoVigente } from "@/server/inbox/tramos";
import { acreditarPrimeraAsignacion, creditoAnterior, episodioAbierto } from "@/server/trabajo/episodios";
import { leerTrabajo, registrarCambioTrabajo } from "@/server/trabajo/estado";

const UNIDAD = 1_000_000;
export type Candidato = {
  memberId: string;
  turnoIniciadoAt: Date | null;
  saldoMicro: number;
  ultimaAsignacionAt: Date | null;
  carga: number;
};

export function escogerResponsable(candidatos: Candidato[], cupo: number, individual: boolean, preferido?: string | null) {
  const disponibles = candidatos.filter((c) => c.carga < cupo);
  const continuidad = disponibles.find((c) => c.memberId === preferido);
  if (continuidad) return continuidad;
  return disponibles.sort((a, b) =>
    (individual ? b.saldoMicro - a.saldoMicro : a.carga - b.carga)
    || (a.ultimaAsignacionAt?.getTime() ?? 0) - (b.ultimaAsignacionAt?.getTime() ?? 0)
    || a.memberId.localeCompare(b.memberId))[0] ?? null;
}

export function saldoTrasOportunidad(saldo: number, indice: number, participantes: number, elegido: boolean) {
  const cuota = Math.floor(UNIDAD / participantes);
  const resto = UNIDAD - cuota * participantes;
  return saldo + cuota + (indice < resto ? 1 : 0) - (elegido ? UNIDAD : 0);
}

async function candidatosDeSede(tx: TransaccionEquipo, organizationId: string, sedeId: string, ahora: Date) {
  const { prioridadMiembroSede, trabajoConversacion, tramoConversacion, member } = schema;
  const activos = await miembrosEnLinea({ organizationId, sedeId, ahora }, tx);
  if (!activos.length) return [];
  const ids = activos.map((a) => a.memberId);
  const habilitados = await tx.select({ id: member.id }).from(member)
    .where(scoped(member.organizationId, organizationId, inArray(member.id, ids),
      inArray(member.role, ["member", "supervisor"])));
  const roles = new Set(habilitados.map((m) => m.id));
  const [prioridades, cargas] = await Promise.all([
    tx.select().from(prioridadMiembroSede)
      .where(scoped(prioridadMiembroSede.organizationId, organizationId,
        eq(prioridadMiembroSede.sedeId, sedeId), inArray(prioridadMiembroSede.memberId, ids))),
    tx.select({ memberId: trabajoConversacion.memberId, cantidad: count() }).from(trabajoConversacion)
      .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
        eq(tramoConversacion.conversationId, trabajoConversacion.conversationId), isNull(tramoConversacion.cerradoAt)))
      .where(scoped(trabajoConversacion.organizationId, organizationId, eq(tramoConversacion.sedeId, sedeId),
        eq(trabajoConversacion.estado, "atencion"), inArray(trabajoConversacion.memberId, ids)))
      .groupBy(trabajoConversacion.memberId),
  ]);
  const previas = new Map(prioridades.map((p) => [p.memberId, p]));
  const cargasPorPersona = new Map(cargas.map((c) => [c.memberId, c.cantidad]));
  const mismas = activos.filter((a) => roles.has(a.memberId)).map((a) => {
    const previa = previas.get(a.memberId);
    return {
      ...a,
      previa: previa?.turnoIniciadoAt?.getTime() === a.turnoIniciadoAt?.getTime() ? previa : undefined,
      carga: cargasPorPersona.get(a.memberId) ?? 0,
    };
  });
  const conSaldo = mismas.flatMap((a) => a.previa ? [a.previa.saldoMicro] : []);
  const saldoInicial = conSaldo.length ? Math.round(conSaldo.reduce((suma, n) => suma + n, 0) / conSaldo.length) : 0;
  return mismas.map(({ previa, ...a }): Candidato => ({
    ...a, saldoMicro: previa?.saldoMicro ?? saldoInicial,
    ultimaAsignacionAt: previas.get(a.memberId)?.ultimaAsignacionAt ?? null,
  })).sort((a, b) => a.memberId.localeCompare(b.memberId));
}

async function actualizarPrioridades(tx: TransaccionEquipo, datos: {
  organizationId: string; sedeId: string; elegido: string; candidatos: Candidato[];
  oportunidadNueva: boolean; ahora: Date;
}) {
  const { organizationId, sedeId, elegido, candidatos, oportunidadNueva, ahora } = datos;
  const { prioridadMiembroSede: prioridad } = schema;
  if (!candidatos.length) return;
  for (const [indice, candidato] of candidatos.entries()) {
    const { memberId, turnoIniciadoAt } = candidato;
    const saldoMicro = oportunidadNueva
      ? saldoTrasOportunidad(candidato.saldoMicro, indice, candidatos.length, memberId === elegido)
      : candidato.saldoMicro;
    const ultimaAsignacionAt = memberId === elegido ? ahora : candidato.ultimaAsignacionAt;
    await tx.insert(prioridad).values({ organizationId, sedeId, memberId, turnoIniciadoAt, saldoMicro, ultimaAsignacionAt })
      .onConflictDoUpdate({
        target: [prioridad.organizationId, prioridad.sedeId, prioridad.memberId],
        set: { turnoIniciadoAt, saldoMicro, ultimaAsignacionAt },
      });
  }
}

/** Reutiliza el bloqueo conversación → organización al acreditar una excepción manual. */
export async function registrarCreditoManual(tx: TransaccionEquipo, datos: {
  organizationId: string; contactId: string; sedeId: string; memberId: string; ahora: Date;
}) {
  const episodio = await episodioAbierto(tx, datos);
  if (!episodio || episodio.creditoMemberId) return;
  if (!await acreditarPrimeraAsignacion(tx, episodio, datos.memberId, datos.ahora)) return;
  const [sede] = await tx.select({ modo: schema.sede.modoReparto }).from(schema.sede)
    .where(scoped(schema.sede.organizationId, datos.organizationId, eq(schema.sede.id, datos.sedeId)));
  if (sede?.modo !== "individual") return;
  const candidatos = await candidatosDeSede(tx, datos.organizationId, datos.sedeId, datos.ahora);
  await actualizarPrioridades(tx, {
    ...datos, elegido: datos.memberId, candidatos, oportunidadNueva: true,
  });
}

export async function repartirHiloBloqueado(tx: TransaccionEquipo, conversacion: typeof schema.conversation.$inferSelect,
  opciones: { ahora?: Date; preferPrevious?: boolean } = {}) {
  const { organizationId, id: conversationId, contactId } = conversacion;
  const ahora = opciones.ahora ?? new Date();
  if (conversacion.isTest) return null;
  await bloquearEquipo(tx, organizationId);
  const trabajo = await leerTrabajo(organizationId, conversationId, tx);
  if (!trabajo || trabajo.estado !== "cola") return trabajo;
  const tramo = await tramoVigente(organizationId, conversationId, tx);
  if (!tramo?.sedeId) return trabajo;
  const sedeId = tramo.sedeId;
  const { sede, trabajoConversacion, tramoConversacion } = schema;
  const [regla] = await tx.select({ cupo: sede.cupo, modo: sede.modoReparto }).from(sede)
    .where(scoped(sede.organizationId, organizationId, eq(sede.id, sedeId), isNull(sede.retiradaAt)));
  if (!regla) return trabajo;
  const episodio = await episodioAbierto(tx, { organizationId, contactId, sedeId, ahora });
  const nueva = Boolean(episodio && !episodio.creditoMemberId);
  const preferido = nueva && episodio
    ? episodio.preferidoMemberId ?? (opciones.preferPrevious ? await creditoAnterior(tx, organizationId, episodio.leadId) : null)
    : null;
  if (preferido && episodio && !episodio.preferidoMemberId) {
    const { episodioComercial } = schema;
    await tx.update(episodioComercial).set({ preferidoMemberId: preferido })
      .where(scoped(episodioComercial.organizationId, organizationId, eq(episodioComercial.id, episodio.id)));
  }
  if (!estaEnHorario(ahora, await horarioDeSede(organizationId, sedeId, tx))) return trabajo;
  const [primero] = await tx.select({ id: trabajoConversacion.conversationId }).from(trabajoConversacion)
    .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
      eq(tramoConversacion.conversationId, trabajoConversacion.conversationId), isNull(tramoConversacion.cerradoAt)))
    .where(scoped(trabajoConversacion.organizationId, organizationId, eq(trabajoConversacion.estado, "cola"),
      eq(tramoConversacion.sedeId, sedeId)))
    .orderBy(asc(trabajoConversacion.enColaAt), asc(trabajoConversacion.conversationId)).limit(1);
  if (primero?.id !== conversationId) return trabajo;
  const candidatos = await candidatosDeSede(tx, organizationId, sedeId, ahora);
  const candidato = escogerResponsable(candidatos, regla.cupo, regla.modo === "individual" && nueva, preferido);
  if (!candidato) return trabajo;
  const asignado = await registrarCambioTrabajo(tx, { organizationId, conversationId }, {
    estado: "atencion", memberId: candidato.memberId, tipo: "reparto",
    enColaAt: trabajo.enColaAt, esperaHumanaAt: trabajo.esperaHumanaAt,
  });
  const acreditada = episodio ? await acreditarPrimeraAsignacion(tx, episodio, candidato.memberId, ahora) : false;
  await actualizarPrioridades(tx, {
    organizationId, sedeId, elegido: candidato.memberId, candidatos, ahora,
    oportunidadNueva: acreditada && regla.modo === "individual",
  });
  return asignado;
}

export async function repartirColaSede(organizationId: string, sedeId: string, ahora = new Date()) {
  const { trabajoConversacion, tramoConversacion } = schema;
  const filas = await getDb().select({ id: trabajoConversacion.conversationId }).from(trabajoConversacion)
    .innerJoin(tramoConversacion, and(eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
      eq(tramoConversacion.conversationId, trabajoConversacion.conversationId), isNull(tramoConversacion.cerradoAt)))
    .where(scoped(trabajoConversacion.organizationId, organizationId, eq(trabajoConversacion.estado, "cola"),
      eq(tramoConversacion.sedeId, sedeId)))
    .orderBy(asc(trabajoConversacion.enColaAt), asc(trabajoConversacion.conversationId)).limit(50);
  for (const { id } of filas) {
    const reparto = await conConversacionBloqueada(organizationId, id,
      (tx, conv) => repartirHiloBloqueado(tx, conv, { ahora }));
    if (!reparto || reparto.estado === "cola") break;
    publish(organizationId, { type: "conversation.updated", data: { conversation: { id } } });
  }
}
