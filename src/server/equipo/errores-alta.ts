import { APIError } from "better-auth/api";

/**
 * Qué le pasó a un alta de cuenta que falló dentro de Better Auth. Pura, para
 * probarla sin Postgres. `null`: no es un error de Better Auth y el llamador lo
 * relanza (una base caída no es «datos inválidos»).
 *
 * El límite de altas (10 cada 10 minutos, `TOO_MANY_REQUESTS`) es su propio
 * resultado: decir «No se pudo crear la cuenta» hace pensar que los datos están
 * mal cuando basta con esperar.
 */
export function resultadoDeErrorDeAlta(
  err: unknown
): "cuenta_duplicada" | "demasiadas_cuentas" | "cuenta_invalida" | null {
  if (!(err instanceof APIError)) return null;
  if (err.statusCode === 429 || err.status === "TOO_MANY_REQUESTS") return "demasiadas_cuentas";
  if (err.body?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return "cuenta_duplicada";
  return "cuenta_invalida";
}
