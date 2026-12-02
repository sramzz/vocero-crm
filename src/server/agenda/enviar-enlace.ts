import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { BookingError } from "@/server/agenda/service";
import { publish } from "@/server/events/bus";
import { dbDelHilo, escribirEnHilo } from "@/server/inbox/escritura-hilo";
import { sendText } from "@/server/inbox/send";

export async function enviarEnlaceDeCita(actor: SessionContext, bookingId: string) {
  const { organizationId } = actor;
  const { booking, message } = schema;
  const clave = scoped(booking.organizationId, organizationId, eq(booking.id, bookingId));
  const [fila] = await getDb().select({ conversationId: booking.conversationId })
    .from(booking).where(clave);
  if (!fila) throw new BookingError("not_found", "Cita no encontrada");
  const { conversationId } = fila;
  if (!conversationId) throw new BookingError("invalid", "La cita no tiene una conversación para enviar el enlace");

  const resultado = await escribirEnHilo({ organizationId, conversationId, actor }, async () => {
    const db = dbDelHilo();
    const [cita] = await db.select().from(booking).where(clave).for("update");
    if (!cita || cita.conversationId !== conversationId) throw new BookingError("not_found", "Cita no encontrada");
    if (cita.status !== "agendada" || cita.isTest || !cita.linkNeedsDelivery || !cita.meetingLink) {
      throw new BookingError("invalid", "La cita no tiene un enlace pendiente de envío");
    }
    if (cita.linkMessageId) {
      const [previo] = await db.select({ status: message.status }).from(message)
        .where(scoped(message.organizationId, organizationId, eq(message.id, cita.linkMessageId),
          eq(message.conversationId, conversationId)));
      if (previo && previo.status !== "failed") return { messageId: cita.linkMessageId };
    }

    const enviado = await sendText({
      organizationId,
      conversationId,
      text: `Aquí está el enlace para tu cita: ${cita.meetingLink}`,
    });
    await db.update(booking).set({ linkMessageId: enviado.messageId, updatedAt: new Date() }).where(clave);
    return enviado;
  });
  publish(organizationId, { type: "booking.updated", data: { bookingId } });
  return resultado;
}
