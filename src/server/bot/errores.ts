import { esCaracterNoValido, respuestaCaracterNoValido } from "@/lib/api";

/**
 * Envuelve un handler de `/api/bot/*`. Un `\u0000` en un id o un texto que
 * Postgres rechaza (22021) es un 422 `invalid_body` con un texto fijo y sin
 * registrar el valor; cualquier otro error se relanza tal cual, como antes.
 * Va por FUERA de `requireBotKey`: sin la llave sigue siendo 401.
 */
export function conErroresDelCerebro<Args extends unknown[]>(
  handler: (req: Request, ...args: Args) => Promise<Response>
): (req: Request, ...args: Args) => Promise<Response> {
  return async (req, ...args) => {
    try {
      return await handler(req, ...args);
    } catch (err) {
      if (esCaracterNoValido(err)) return respuestaCaracterNoValido();
      throw err;
    }
  };
}
