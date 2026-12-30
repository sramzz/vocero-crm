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

/** Nombre de la restricción única o de llave que saltó, si el driver lo da. */
export function restriccionViolada(err: unknown): string | null {
  for (const e of [err, (err as { cause?: unknown } | null)?.cause]) {
    if (typeof e !== "object" || e === null) continue;
    const nombre = (e as { constraint_name?: unknown; constraint?: unknown });
    const dado = nombre.constraint_name ?? nombre.constraint;
    if (typeof dado === "string") return dado;
  }
  return null;
}

/** Códigos de error del catálogo (contrato § 2) y su respuesta HTTP. */
const ERRORES_CATALOGO = {
  duplicado: [409, "Ese nombre ya está en uso"],
  duplicada: [409, "Ese nombre ya está en uso"],
  sede_invalida: [422, "La sede no existe o ya fue eliminada"],
  especialidad_invalida: [422, "Una de las especialidades no existe"],
  sala_invalida: [422, "Uno de los consultorios no existe o está desactivado"],
  servicio_invalido: [422, "Uno de los tipos de cita no existe"],
  lista_desactualizada: [409, "La lista cambió: vuelve a cargarla"],
  cuenta_invalida: [422, "La cuenta no existe, no tiene el rol de profesional o está desactivada"],
  cuenta_en_uso: [409, "Esa cuenta ya está vinculada a otro perfil de la agenda"],
  forbidden: [403, "Solo el propietario puede vincular cuentas"],
  limite: [409, "Se alcanzó el máximo de 60 activos"],
  con_citas: [409, "Tiene citas por venir"],
  es_predeterminado: [409, "Es el que se agenda por defecto: marca otro antes de quitárselo"],
  oculto_predeterminado: [409, "El que se agenda por defecto no puede estar oculto al agente"],
  oculto_al_agente: [409, "Está oculto al agente: muéstralo antes"],
  not_found: [404, "No encontrado"],
} as const;

export type CodigoCatalogo = keyof typeof ERRORES_CATALOGO;

/** La respuesta de error del catálogo; `extra` se suma al cuerpo (`citas`). */
export function respuestaDeError(codigo: CodigoCatalogo, extra: Record<string, unknown> = {}): Response {
  const [status, message] = ERRORES_CATALOGO[codigo];
  return Response.json({ error: { code: codigo, message }, ...extra }, { status });
}
