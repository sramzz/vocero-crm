/**
 * 077 — Lo puro del canal en tiempo real (`/api/events`): el latido, cuándo se
 * da por muda una conexión y la sonda del 401. Sin imports a propósito: lo usan
 * el servidor y el navegador.
 */

/** Cada cuánto late el servidor. */
export const LATIDO_MS = 25_000;
/** Sin ninguna señal en este tiempo, la conexión está muda: dos latidos y 20 s de margen. */
export const SILENCIO_MAX_MS = 70_000;
/** Cada cuánto mira la página si la conexión sigue dando señales. */
export const REVISAR_CADA_MS = 10_000;

/**
 * El latido, en un solo bloque: el comentario de siempre (mantiene vivo el
 * flujo detrás de Caddy/Traefik) y un evento, que es lo que el navegador sí le
 * entrega a la página.
 */
export const TRAMA_LATIDO = ": ping\nevent: ping\ndata: {}\n\n";

/** ¿Lleva demasiado sin dar señales? */
export function canalMudo(ultimaSenal: number, ahora: number, limite = SILENCIO_MAX_MS): boolean {
  return ahora - ultimaSenal >= limite;
}

/**
 * El estado HTTP de `/api/events`, o `null` si no hubo respuesta. `EventSource`
 * no dice por qué se cerró; esto sí. Cierra la conexión nada más leerlo.
 */
export async function estadoDelCanal(pedir: typeof fetch = fetch): Promise<number | null> {
  const control = new AbortController();
  try {
    const res = await pedir("/api/events", { signal: control.signal, cache: "no-store" });
    return res.status;
  } catch {
    return null;
  } finally {
    control.abort();
  }
}
