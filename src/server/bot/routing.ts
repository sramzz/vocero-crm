import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { herramientasEfectivas } from "@/lib/agent-roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { registrarHandoff, toHandoffReason } from "@/server/bot/handoff";
import { horarioDeAtencionHumana } from "@/server/bot/horario-handoff";
import { exigirSedesActivas } from "@/server/equipo/bloqueo";
import { getWhatsappRoutingConfig, resolverDestinoWhatsapp } from "@/server/equipo/ruteo-whatsapp";
import { publish, type SseEvent } from "@/server/events/bus";
import { abrirTramoEnSede, avisarTraslado } from "@/server/inbox/ruteo";
import { conConversacionBloqueada, tramoVigente, type Tramo } from "@/server/inbox/tramos";
import { repartirHiloBloqueado } from "@/server/trabajo/reparto";
import { ponerEnCola } from "@/server/trabajo/estado";
import { horarioDeSede, horarioDeRecepcion } from "@/server/equipo/horarios";

const id = z.string().trim().min(1).max(200);
const operacion = { conversationId: id, operationId: id };
export const operacionRuteoSchema = z.discriminatedUnion("action", [
  z.object({ ...operacion, action: z.literal("route"), response: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ ...operacion, action: z.literal("handoff"), reason: z.string().trim().max(500).optional(),
    preferPrevious: z.boolean().optional() }).strict(),
]);

export async function contextoDeRuteo(organizationId: string, tramo: Tramo | null) {
  if (!tramo) return null;
  const ahora = new Date();
  if (tramo.sedeId) {
    const { whatsappRouting } = schema;
    const [horario, [config]] = await Promise.all([
      horarioDeSede(organizationId, tramo.sedeId),
      getDb().select({ mode: whatsappRouting.mode }).from(whatsappRouting)
        .where(scoped(whatsappRouting.organizationId, organizationId)).limit(1),
    ]);
    return {
      state: "routed", tramoId: tramo.id, sedeId: tramo.sedeId,
      mode: config?.mode ?? "dedicated",
      ...horarioDeAtencionHumana(ahora, horario),
    };
  }
  if (!tramo.phoneNumberId) return null;
  const [config, horario] = await Promise.all([
    getWhatsappRoutingConfig({ organizationId, phoneNumberId: tramo.phoneNumberId }),
    horarioDeRecepcion(organizationId, tramo.phoneNumberId),
  ]);
  return {
    state: "reception",
    mode: "shared",
    tramoId: tramo.id,
    question: config?.mode === "shared" ? config.pregunta : null,
    ...horarioDeAtencionHumana(ahora, horario),
    options: config?.mode === "shared"
      ? config.respuestas.map(({ respuesta, sedeId, sede }) => ({ response: respuesta, sedeId, sede }))
      : [],
  };
}

export async function operarRuteo(organizationId: string, datos: z.infer<typeof operacionRuteoSchema>) {
  const { conversationId, operationId, action } = datos;
  const huella = createHash("sha256").update(JSON.stringify(datos)).digest("hex");
  const eventos: SseEvent[] = [];
  const resultado = await conConversacionBloqueada(organizationId, conversationId, async (tx, conversacion) => {
    const { operacionRuteo, agentProfile } = schema;
    const clave = scoped(operacionRuteo.organizationId, organizationId, eq(operacionRuteo.operationId, operationId));
    const [previa] = await tx.select().from(operacionRuteo).where(clave);
    if (previa) return previa.huella === huella
      ? { estado: "ok", cuerpo: previa.resultado, avisar: false } as const
      : { estado: "operacion_reutilizada" } as const;

    const [perfil] = await tx.select({ tools: agentProfile.tools }).from(agentProfile)
      .where(scoped(agentProfile.organizationId, organizationId));
    const herramientas = herramientasEfectivas(perfil?.tools);
    if (!herramientas.includes(action === "route" ? "enrutar" : "repartir")) {
      return { estado: "herramienta_apagada" } as const;
    }
    if (conversacion.isTest) return { estado: "sandbox_violation" } as const;
    const tramo = await tramoVigente(organizationId, conversationId, tx);
    if (!tramo) return { estado: "not_found" } as const;
    if (action === "route" && !tramo.phoneNumberId) return { estado: "destino_decidido" } as const;
    if (action === "route" && (!conversacion.aiEnabled || conversacion.handoffAt)) {
      return { estado: "ai_paused" } as const;
    }

    // Dos conversaciones pueden llegar con el mismo operationId a la vez.
    // La reserva se confirma en la misma transacción que el cambio de tramo.
    const [reserva] = await tx.insert(operacionRuteo).values({
      organizationId, conversationId, operationId, huella,
    }).onConflictDoNothing().returning();
    if (!reserva) return { estado: "operacion_reutilizada" } as const;

    let avisar = false;
    let cuerpo: unknown;
    if (datos.action === "route" && tramo.phoneNumberId) {
      const config = await getWhatsappRoutingConfig({ organizationId, phoneNumberId: tramo.phoneNumberId }, tx);
      const destino = resolverDestinoWhatsapp(config, datos.response);
      // 069 S05b: una regla hacia una sede ya retirada no adscribe al contacto; sigue en recepción.
      if (destino?.kind === "routed" && await exigirSedesActivas(tx, organizationId, [destino.sedeId])) {
        const nuevo = await abrirTramoEnSede(tx, tramo, {
          contactId: conversacion.contactId, sedeId: destino.sedeId, actorUserId: null, nota: null,
        });
        cuerpo = { state: "routed", sedeId: destino.sedeId, tramoId: nuevo.id };
        avisar = true;
      } else {
        cuerpo = { state: "reception", tramoId: tramo.id };
      }
    } else if (datos.action === "handoff") {
      const { nuevo } = await registrarHandoff(tx, conversacion, toHandoffReason(datos.reason), eventos);
      await ponerEnCola(tx, { organizationId, conversationId }, new Date());
      const trabajo = await repartirHiloBloqueado(tx, conversacion, { preferPrevious: datos.preferPrevious });
      cuerpo = trabajo?.memberId
        ? { state: "assigned", memberId: trabajo.memberId, tramoId: tramo.id }
        : { state: "queued", tramoId: tramo.id };
      avisar = nuevo;
    }

    await tx.update(operacionRuteo).set({ resultado: cuerpo }).where(clave);
    return { estado: "ok", cuerpo, avisar } as const;
  });
  if (!resultado) return { estado: "not_found" } as const;
  for (const evento of eventos) publish(organizationId, evento);
  if (resultado.estado === "ok" && resultado.avisar) {
    if (action === "route") avisarTraslado(organizationId, conversationId);
    else publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
  }
  return resultado;
}
