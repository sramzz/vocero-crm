import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { repartirColaSede } from "@/server/trabajo/reparto";

const globalReparto = globalThis as typeof globalThis & {
  __voceroReparto?: { timer: ReturnType<typeof setInterval>; ocupado: boolean };
};

export async function barrerReparto() {
  const ciclo = globalReparto.__voceroReparto;
  if (!ciclo || ciclo.ocupado) return;
  ciclo.ocupado = true;
  try {
    const { trabajoConversacion, tramoConversacion } = schema;
    const pendientes = await getDb().selectDistinct({
      organizationId: trabajoConversacion.organizationId,
      sedeId: tramoConversacion.sedeId,
    }).from(trabajoConversacion).innerJoin(tramoConversacion,
      and(eq(tramoConversacion.organizationId, trabajoConversacion.organizationId),
        eq(tramoConversacion.conversationId, trabajoConversacion.conversationId), isNull(tramoConversacion.cerradoAt)))
      .where(and(eq(trabajoConversacion.estado, "cola"), isNotNull(tramoConversacion.sedeId)));
    for (const { organizationId, sedeId } of pendientes) {
      if (sedeId) await repartirColaSede(organizationId, sedeId);
    }
  } catch (error) {
    const mensaje = error instanceof Error ? error.name : "error desconocido";
    console.error("[reparto] Falló el barrido, se reintentará", mensaje);
  } finally {
    ciclo.ocupado = false;
  }
}

export function iniciarReparto() {
  if (globalReparto.__voceroReparto) return;
  const timer = setInterval(() => void barrerReparto(), 30_000);
  timer.unref();
  globalReparto.__voceroReparto = { timer, ocupado: false };
  void barrerReparto();
}
