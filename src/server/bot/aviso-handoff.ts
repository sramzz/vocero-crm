import { desc, eq, gte, ne } from "drizzle-orm";
import { schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { horarioDeAtencionHumana, yaDiceLaApertura } from "@/server/bot/horario-handoff";
import { horarioDeRecepcion, horarioDeSede } from "@/server/equipo/horarios";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import type { SseEvent } from "@/server/events/bus";
import { conEscrituraActiva } from "@/server/inbox/escritura-hilo";
import { sendText, SendError } from "@/server/inbox/send";
import { tramoVigente } from "@/server/inbox/tramos";

export async function avisarFueraDeHorario(
  tx: TransaccionEquipo, conversacion: typeof schema.conversation.$inferSelect, ahora: Date,
): Promise<SseEvent[]> {
  const { organizationId, id: conversationId, lastInboundAt } = conversacion;
  const eventos: SseEvent[] = [];
  try {
    await tx.transaction(async (puntoDeRetorno) => {
      const tramo = await tramoVigente(organizationId, conversationId, puntoDeRetorno);
      const horario = tramo?.sedeId ? await horarioDeSede(organizationId, tramo.sedeId, puntoDeRetorno)
        : tramo?.phoneNumberId ? await horarioDeRecepcion(organizationId, tramo.phoneNumberId, puntoDeRetorno)
          : null;
      if (!horario || !lastInboundAt) return;
      const { nextOpeningLabel } = horarioDeAtencionHumana(ahora, horario);
      if (!nextOpeningLabel) return;

      const { message } = schema;
      const [despedida] = await puntoDeRetorno.select({ text: message.text }).from(message)
        .where(scoped(message.organizationId, organizationId, eq(message.conversationId, conversationId),
          eq(message.direction, "out"), eq(message.aiGenerated, true), ne(message.status, "failed"),
          gte(message.createdAt, lastInboundAt))).orderBy(desc(message.createdAt)).limit(1);
      if (despedida?.text && yaDiceLaApertura(despedida.text, nextOpeningLabel)) return;

      const text = `Gracias por la paciencia. El equipo ya tiene el mensaje y podrá retomar la conversación ${nextOpeningLabel}`
        + (nextOpeningLabel.endsWith(".") ? "" : ".");
      await conEscrituraActiva({ tx: puntoDeRetorno, tramo, actor: null, eventos }, () =>
        sendText({ organizationId, conversationId, text, aiGenerated: true }));
    });
    return eventos;
  } catch (error) {
    // El aviso es un intento. Si falla, la transacción principal aún deja el hilo en atención humana.
    console.warn("No se pudo enviar el aviso de horario del traspaso", error instanceof SendError ? error.code : "error_interno");
    return [];
  }
}
