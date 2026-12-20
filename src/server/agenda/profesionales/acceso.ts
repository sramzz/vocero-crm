/**
 * 075 — Quién puede qué en el módulo de profesionales (plan § 7).
 *
 * Las capacidades `agenda.configurar` y `agenda.operar` tienen alcance de
 * organización (propietario) o de sedes (supervisor). Aquí se traducen a lo que
 * pregunta cada pantalla y cada ruta. Nada de esto lee el entorno.
 */
import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { listarSedes } from "@/server/equipo/acceso";

type CapacidadDeAgenda = "agenda.configurar" | "agenda.operar";

/** El perfil de profesional vinculado a esta cuenta, si lo hay. */
export async function perfilDelActor(
  actor: SessionContext
): Promise<{ id: string; nombre: string } | null> {
  const { profesional } = schema;
  const [fila] = await getDb()
    .select({ id: profesional.id, nombre: profesional.nombre })
    .from(profesional)
    .where(scoped(profesional.organizationId, actor.organizationId,
      eq(profesional.memberId, actor.memberId), eq(profesional.activo, true)))
    .limit(1);
  return fila ?? null;
}

/** Sedes sobre las que el actor tiene la capacidad: "todas", una lista o []. */
export async function sedesConCapacidad(
  actor: SessionContext,
  capacidad: CapacidadDeAgenda
): Promise<"todas" | string[]> {
  const alcance = actor.politica[capacidad];
  if (alcance === "organizacion") return "todas";
  if (alcance === "sedes") return (await listarSedes(actor)).map((sede) => sede.id);
  return [];
}

/** Catálogo general (profesionales, servicios, especialidades). */
export function puedeConfigurarCatalogo(actor: SessionContext): boolean {
  // No `tieneCapacidad`: solo es true con alcance "organizacion" y dejaría
  // fuera al supervisor.
  return actor.politica["agenda.configurar"] !== undefined;
}

/** Salas: además, la sede de la sala debe estar en su ámbito. */
export async function puedeConfigurarSede(actor: SessionContext, sedeId: string): Promise<boolean> {
  const sedes = await sedesConCapacidad(actor, "agenda.configurar");
  return sedes === "todas" || sedes.includes(sedeId);
}

/**
 * Horario de un profesional: quien configura (todas sus franjas, vigentes y
 * propuestas, en sedes de su ámbito) o el propio profesional.
 */
export async function puedeEditarHorario(
  actor: SessionContext,
  profesionalId: string,
  sedeIds: string[]
): Promise<"directo" | "propio" | "no"> {
  const sedes = await sedesConCapacidad(actor, "agenda.configurar");
  if (sedes === "todas" || (sedes.length > 0 && sedeIds.every((id) => sedes.includes(id)))) {
    return "directo";
  }
  return (await perfilDelActor(actor))?.id === profesionalId ? "propio" : "no";
}

/**
 * La regla de `puedeGestionarCita` sobre unas sedes ya leídas: para el listado,
 * que la aplica a cada cita con UNA sola lectura de `sedesConCapacidad`.
 * Una cita sin sede solo la gestiona «todas».
 */
export function puedeGestionarCitaEn(
  sedes: "todas" | string[],
  sedeId: string | null | undefined
): boolean {
  if (sedes === "todas") return true;
  return typeof sedeId === "string" && sedes.includes(sedeId);
}

/** Mover, reasignar o cancelar esta cita sin llevar el chat. */
export async function puedeGestionarCita(
  actor: SessionContext,
  cita: { sedeId: string | null }
): Promise<boolean> {
  return puedeGestionarCitaEn(await sedesConCapacidad(actor, "agenda.operar"), cita.sedeId);
}
