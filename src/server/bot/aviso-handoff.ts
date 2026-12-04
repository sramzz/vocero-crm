import { estaEnHorario, horarioDeRecepcion, horarioDeSede, proximaApertura } from "@/server/equipo/horarios";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import type { SseEvent } from "@/server/events/bus";
import { conEscrituraActiva } from "@/server/inbox/escritura-hilo";
import { sendText, SendError } from "@/server/inbox/send";
import { tramoVigente } from "@/server/inbox/tramos";

export async function avisarFueraDeHorario(
  tx: TransaccionEquipo, organizationId: string, conversationId: string, ahora: Date,
): Promise<SseEvent[]> {
  const eventos: SseEvent[] = [];
  try {
    await tx.transaction(async (puntoDeRetorno) => {
      const tramo = await tramoVigente(organizationId, conversationId, puntoDeRetorno);
      const horario = tramo?.sedeId ? await horarioDeSede(organizationId, tramo.sedeId, puntoDeRetorno)
        : tramo?.phoneNumberId ? await horarioDeRecepcion(organizationId, tramo.phoneNumberId, puntoDeRetorno)
          : null;
      if (!horario || estaEnHorario(ahora, horario)) return;

      const apertura = proximaApertura(ahora, horario);
      let text = "El equipo está fuera de horario. Podrá retomar tu conversación cuando vuelva a abrir.";
      if (apertura) {
        const fecha = new Intl.DateTimeFormat("es-CO", {
          timeZone: horario.timezone, weekday: "long", day: "numeric", month: "long",
        }).format(apertura);
        const hora = new Intl.DateTimeFormat("es-CO", {
          timeZone: horario.timezone, hour: "numeric", minute: "2-digit", hour12: true,
        }).format(apertura);
        text = `El equipo está fuera de horario. Podrá retomar tu conversación el ${fecha} a partir de las ${hora}`;
      }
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
