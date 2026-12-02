import { requireSession, UnauthorizedError } from "@/lib/auth/session";
import { subscribe } from "@/server/events/bus";
import { actorActual, eventoVisible } from "@/server/events/visibilidad";

/**
 * Canal SSE de la bandeja (contrato sse.md).
 * Headers exactos + heartbeat ~25s para sobrevivir detrás de Caddy/Traefik.
 * El servidor no garantiza replay: el cliente hace catch-up con `since=`.
 */
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;
const encoder = new TextEncoder();

export async function GET(req: Request) {
  let session;
  try {
    session = await requireSession();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return new Response("No autenticado", { status: 401 });
    }
    throw err;
  }
  const { organizationId } = session;

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup?.();
        }
      };

      send(`: conectado\n\n`);

      let cerrada = false;
      let pendientes = Promise.resolve();
      const unsubscribe = subscribe(organizationId, (event) => {
        pendientes = pendientes.then(async () => {
          if (cerrada) return;
          const actor = await actorActual(session);
          if (!actor) {
            send("event: access.changed\ndata: {}\n\n");
            cleanup?.();
            return;
          }
          const visible = await eventoVisible(actor, event);
          if (!visible || cerrada) return;
          send(
            `event: ${visible.type}\n` +
              `id: ${Date.now()}\n` +
              `data: ${JSON.stringify(visible.data)}\n\n`
          );
        }).catch(() => cleanup?.());
      });

      const heartbeat = setInterval(() => {
        void actorActual(session).then((actor) => {
          if (cerrada) return;
          if (actor) send(`: ping\n\n`);
          else {
            send("event: access.changed\ndata: {}\n\n");
            cleanup?.();
          }
        }).catch(() => cleanup?.());
      }, HEARTBEAT_MS);

      cleanup = () => {
        cerrada = true;
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // ya cerrado
        }
      };

      req.signal.addEventListener("abort", () => cleanup?.());
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
