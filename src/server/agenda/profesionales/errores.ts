/** 075 — Lo que comparten los servidores del catálogo. */

/** 23505 = unique_violation de Postgres; Drizzle lo envuelve en `cause`. */
export function esViolacionUnica(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  if ((err as { code?: unknown }).code === "23505") return true;
  const cause = (err as { cause?: unknown }).cause;
  return typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === "23505";
}

/** 23503 = foreign_key_violation: algo todavía apunta a la fila. */
export function esViolacionDeLlave(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  if ((err as { code?: unknown }).code === "23503") return true;
  const cause = (err as { cause?: unknown }).cause;
  return typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === "23503";
}
