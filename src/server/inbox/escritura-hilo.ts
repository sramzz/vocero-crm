import { AsyncLocalStorage } from "node:async_hooks";
import { eq } from "drizzle-orm";
import { apiError } from "@/lib/api";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import { publish, type SseEvent } from "@/server/events/bus";
import { tramoVisible } from "@/server/inbox/acceso-tramos";
import { asegurarTramo, conConversacionBloqueada, type Tramo } from "@/server/inbox/tramos";
import { leerTrabajo } from "@/server/trabajo/estado";

type EscrituraHilo = {
  tx: TransaccionEquipo;
  tramo: Tramo | null;
  actor: SessionContext | null;
  eventos: SseEvent[];
};

const escritura = new AsyncLocalStorage<EscrituraHilo>();

export function conEscrituraActiva<T>(contexto: EscrituraHilo, ejecutar: () => Promise<T>) {
  return escritura.run(contexto, ejecutar);
}

export function escrituraActual() {
  return escritura.getStore();
}

export function dbDelHilo() {
  return escrituraActual()?.tx ?? getDb();
}

export function publicarEnHilo(organizationId: string, evento: SseEvent) {
  const actual = escrituraActual();
  if (actual) actual.eventos.push(evento);
  else publish(organizationId, evento);
}

export class EscrituraHiloError extends Error {
  constructor(readonly estado: 403 | 404 | 409, readonly codigo: string, mensaje: string) {
    super(mensaje);
  }
}

export function errorEscrituraHilo(err: unknown) {
  return err instanceof EscrituraHiloError ? apiError(err.estado, err.codigo, err.message) : null;
}

export async function escribirEnHilo<T>(input: {
  organizationId: string;
  conversationId: string;
  actor?: SessionContext;
  tramoId?: string;
  version?: string;
  bot?: boolean;
}, ejecutar: () => Promise<T>): Promise<T> {
  const { organizationId, conversationId } = input;
  const resultado = await conConversacionBloqueada(organizationId, conversationId, async (tx, conversacion) => {
    const actor = input.actor ?? null;
    const tramo = await asegurarTramo(tx, conversacion);
    if (tramo && actor?.politica["tramo.leer"] !== "organizacion" && actor) {
      const [visible] = await tx.select({ id: schema.tramoConversacion.id }).from(schema.tramoConversacion)
        .where(scoped(schema.tramoConversacion.organizationId, organizationId,
          eq(schema.tramoConversacion.id, tramo.id), tramoVisible(actor, tramo.id, true)));
      if (!visible) throw new EscrituraHiloError(404, "not_found", "Conversación no encontrada");
    }
    if (input.tramoId && input.tramoId !== tramo?.id) {
      throw new EscrituraHiloError(409, "tramo_cambiado", "La conversación cambió de sede. Vuelve a abrirla.");
    }
    if (input.bot && (!conversacion.aiEnabled || conversacion.handoffAt)) {
      throw new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación");
    }
    if (actor && tramo) {
      const trabajo = await leerTrabajo(organizationId, conversationId, tx);
      if (input.version !== undefined && input.version !== String(trabajo?.version ?? 0)) {
        throw new EscrituraHiloError(409, "version_obsoleta", "Cambió la atención. Vuelve a abrir el hilo.");
      }
      if (trabajo?.memberId !== actor.memberId) {
        throw new EscrituraHiloError(403, "forbidden", "Solo la persona responsable puede operar este hilo");
      }
    }

    const eventos: SseEvent[] = [];
    return conEscrituraActiva({ tx, tramo, actor, eventos }, async () => {
      try {
        return { ok: true, respuesta: await ejecutar(), eventos } as const;
      } catch (error) {
        // El envío de un adjunto puede persistir una burbuja fallida para que
        // siga visible en el hilo. Solo ese fallo se devuelve tras su commit.
        if (error instanceof Error && "messageId" in error && typeof error.messageId === "string") {
          return { ok: false, error, eventos } as const;
        }
        throw error;
      }
    });
  });
  if (!resultado) throw new EscrituraHiloError(404, "not_found", "Conversación no encontrada");
  for (const evento of resultado.eventos) publish(organizationId, evento);
  if (!resultado.ok) throw resultado.error;
  return resultado.respuesta;
}
