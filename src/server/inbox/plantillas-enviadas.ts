import { desc, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { inicioDePlantillas, resumirPlantillas, type PlantillaEnviada } from "@/lib/plantillas-enviadas";

/** Sobran para quedarse con las 3 que cuentan aunque alguna haya fallado. */
const LECTURA = 20;

/**
 * 081 — Las plantillas que el negocio envió hace poco en esa conversación. El
 * cerebro no recibe el historial del CRM: sin esto no sabría a qué responde
 * quien contesta «sí, por favor», ni qué se le ofreció a quien lo pregunta unos
 * mensajes después. La regla, en `resumirPlantillas`.
 */
export async function plantillasEnviadas(
  organizationId: string,
  conversationId: string,
  ahora: Date = new Date()
): Promise<PlantillaEnviada[]> {
  const { message } = schema;
  const plantillas = await getDb()
    .select({
      createdAt: message.createdAt,
      text: message.text,
      origin: message.origin,
      status: message.status,
    })
    .from(message)
    .where(
      scoped(
        message.organizationId,
        organizationId,
        eq(message.conversationId, conversationId),
        eq(message.direction, "out"),
        eq(message.origin, "template"),
        gt(message.createdAt, inicioDePlantillas(ahora))
      )
    )
    .orderBy(desc(message.createdAt))
    .limit(LECTURA);
  return resumirPlantillas(plantillas, ahora);
}
