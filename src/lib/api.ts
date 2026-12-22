import { z } from "zod";
import { requireSession, UnauthorizedError, type SessionContext } from "@/lib/auth/session";
import { esSoloProfesional } from "@/lib/auth/roles";

/** Respuesta de error estándar de la API interna (contrato api.md). */
export function apiError(
  status: number,
  code: string,
  message: string
): Response {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * 075 — La cuenta del doctor (rol `profesional`) solo toca su agenda. Las
 * rutas que no son de su agenda empiezan con
 * `const cerrada = noParaProfesional(session); if (cerrada) return cerrada;`:
 * su política es vacía, y una ruta que solo exige «alguna política» la
 * dejaría pasar. Va ANTES de leer cualquier dato; con otro rol devuelve
 * `null` y la ruta sigue como siempre.
 */
export function noParaProfesional(session: Pick<SessionContext, "role">): Response | null {
  return esSoloProfesional(session.role)
    ? apiError(403, "forbidden", "No disponible para esta cuenta")
    : null;
}

/** El texto de la respuesta cuando una petición trae un carácter que Postgres no guarda. */
export const MENSAJE_CARACTER_NO_VALIDO = "Hay un carácter no válido en lo que enviaste.";

/**
 * Los códigos de Postgres de un `\u0000` que Zod acepta y la base no:
 * 22021 (character_not_in_repertoire: dentro de un texto) y 22P05
 * (untranslatable_character: dentro de un jsonb, p. ej. el equipamiento de una
 * sala). Drizzle envuelve el error del driver en `cause`, así que se mira ahí
 * también.
 */
const CODIGOS_DE_CARACTER_NO_VALIDO = new Set(["22021", "22P05"]);

export function esCaracterNoValido(err: unknown): boolean {
  let actual: unknown = err;
  for (let nivel = 0; nivel < 4 && typeof actual === "object" && actual !== null; nivel++) {
    const codigo = (actual as { code?: unknown }).code;
    if (typeof codigo === "string" && CODIGOS_DE_CARACTER_NO_VALIDO.has(codigo)) return true;
    actual = (actual as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * La respuesta de un carácter no válido: 422 `invalid_body` con un texto fijo. No se
 * registra el error: el mensaje de Drizzle trae la consulta con los valores
 * que mandó quien llamó.
 */
export function respuestaCaracterNoValido(): Response {
  console.warn("[api] petición rechazada: trae un carácter que la base no guarda");
  return apiError(422, "invalid_body", MENSAJE_CARACTER_NO_VALIDO);
}

/**
 * Envuelve un route handler autenticado: resuelve la sesión (401 si no hay),
 * captura errores no controlados (500 sin stack) y deja pasar Response.
 */
export function withAuth<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    let session: SessionContext;
    try {
      session = await requireSession();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        return apiError(401, "unauthorized", "No autenticado");
      }
      throw err;
    }
    try {
      return await handler(session, ...args);
    } catch (err) {
      if (esCaracterNoValido(err)) return respuestaCaracterNoValido();
      console.error("[api] error no controlado:", err);
      return apiError(500, "internal", "Error interno");
    }
  };
}

/** Parsea el body JSON con un esquema Zod; inválido → Response 422. */
export async function parseBody<T>(
  req: Request,
  schema: z.ZodType<T>
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return {
      ok: false,
      response: apiError(422, "invalid_body", "El body debe ser JSON válido"),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    return {
      ok: false,
      response: apiError(422, "invalid_body", detail),
    };
  }
  return { ok: true, data: parsed.data };
}
