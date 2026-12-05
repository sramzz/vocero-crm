import { asc, desc, eq, gt, ne } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { horarioDeRecepcion, horarioDeSede, minutosDeServicio, HORARIO_PREDETERMINADO } from "@/server/equipo/horarios";
import { obtenerPresencia } from "@/server/equipo/presencia";
import { getConversation } from "@/server/inbox/queries";
import { leerTrabajo } from "@/server/trabajo/estado";

export async function esperasDelHilo(actor: SessionContext, conversationId: string, ahora = new Date()) {
  const { organizationId } = actor;
  const hilo = await getConversation(actor, conversationId, true);
  if (!hilo || hilo.conversation.isTest) return null;
  const db = getDb();
  const { message, tramoConversacion } = schema;
  const mensajes = scoped(message.organizationId, organizationId, eq(message.conversationId, conversationId));
  // 070: un recordatorio o aviso automático no le contesta a nadie; no corta ninguna espera.
  const salida = (humana: boolean) => db.select({ fecha: message.createdAt }).from(message)
    .where(scoped(message.organizationId, organizationId, mensajes, eq(message.direction, "out"),
      ne(message.status, "failed"), ne(message.origin, "automatico"),
      humana ? eq(message.aiGenerated, false) : undefined))
    .orderBy(desc(message.createdAt)).limit(1);
  const primeraEntrada = (despues?: Date) => db.select({ fecha: message.createdAt }).from(message)
    .where(scoped(message.organizationId, organizationId, mensajes, eq(message.direction, "in"),
      despues ? gt(message.createdAt, despues) : undefined))
    .orderBy(asc(message.createdAt)).limit(1);
  const [[ultimaSalida], [ultimaHumana], trabajo, tramos] = await Promise.all([
    salida(false), salida(true), leerTrabajo(organizationId, conversationId),
    db.select().from(tramoConversacion).where(scoped(tramoConversacion.organizationId,
      organizationId, eq(tramoConversacion.conversationId, conversationId))).orderBy(tramoConversacion.abiertoAt),
  ]);
  const enAtencion = trabajo && trabajo.estado !== "finalizado";
  const [entradasCliente, entradasHumano, horarios, presencia] = await Promise.all([
    primeraEntrada(ultimaSalida?.fecha),
    enAtencion && ultimaHumana ? primeraEntrada(ultimaHumana.fecha) : [],
    Promise.all(tramos.map((tramo) => tramo.sedeId
      ? horarioDeSede(organizationId, tramo.sedeId)
      : tramo.phoneNumberId ? horarioDeRecepcion(organizationId, tramo.phoneNumberId) : HORARIO_PREDETERMINADO)),
    trabajo?.memberId && actor.politica["trabajo.asignar"]
      ? obtenerPresencia({ organizationId, memberId: trabajo.memberId, ahora }) : null,
  ]);
  const comienzoCliente = entradasCliente[0]?.fecha ?? null;
  let comienzoHumano: Date | null = null;
  if (enAtencion) {
    const inicio = trabajo.esperaHumanaAt ?? trabajo.enColaAt;
    const saldada = ultimaHumana && ultimaHumana.fecha >= inicio;
    comienzoHumano = saldada ? entradasHumano[0]?.fecha ?? null : inicio;
  }
  function reloj(desde: Date | null) {
    if (!desde) return null;
    const minutos = tramos.reduce((total, tramo, indice) => {
      const horario = horarios[indice] ?? HORARIO_PREDETERMINADO;
      const inicio = desde > tramo.abiertoAt ? desde : tramo.abiertoAt;
      const fin = tramo.cerradoAt && tramo.cerradoAt < ahora ? tramo.cerradoAt : ahora;
      return fin > inicio ? total + minutosDeServicio({ desde: inicio, hasta: fin, horario }) : total;
    }, 0);
    const umbral = (horarios.at(-1) ?? HORARIO_PREDETERMINADO).umbralMinutos;
    return { desde: desde.toISOString(), minutos, vencida: minutos > umbral };
  }
  return {
    cliente: reloj(comienzoCliente),
    humana: reloj(comienzoHumano),
    responsablePorConfirmar: presencia?.estado === "por_confirmar",
  };
}
