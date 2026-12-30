/**
 * 075 — Quién puede qué en el módulo de profesionales (plan § 7).
 *
 * Las capacidades `agenda.configurar` y `agenda.operar` tienen alcance de
 * organización (propietario) o de sedes (supervisor); `agenda.agendar` (080), de
 * organización (propietario) o de sedes (supervisor y operador). Aquí se traducen
 * a lo que pregunta cada pantalla y cada ruta. Del entorno solo se lee la bandera,
 * y solo en `sedesDondeAgenda`.
 */
import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { listarSedes } from "@/server/equipo/acceso";

type CapacidadDeAgenda = "agenda.configurar" | "agenda.operar" | "agenda.agendar";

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
 * La regla de `puedeEditarHorario` sobre lo ya leído: para una lista de
 * profesionales, que la aplica a cada uno con UNA sola lectura del alcance y
 * del perfil (078, el panel de «Disponibilidad»).
 */
export function permisoSobreHorario(
  configura: "todas" | string[],
  perfilId: string | null,
  profesionalId: string,
  sedeIds: string[]
): "directo" | "propio" | "no" {
  if (configura === "todas" || (configura.length > 0 && sedeIds.every((id) => configura.includes(id)))) {
    return "directo";
  }
  return perfilId === profesionalId ? "propio" : "no";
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
  // El perfil solo se lee si hace falta.
  if (permisoSobreHorario(sedes, null, profesionalId, sedeIds) === "directo") return "directo";
  return permisoSobreHorario(sedes, (await perfilDelActor(actor))?.id ?? null, profesionalId, sedeIds);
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

/** 080 — Sedes donde el actor agenda desde Citas. Con la bandera apagada, ninguna. */
export async function sedesDondeAgenda(actor: SessionContext): Promise<"todas" | string[]> {
  return profesionalesEnabled() ? sedesConCapacidad(actor, "agenda.agendar") : [];
}

/** 080 — ¿Agenda el actor en esta sede? */
export async function puedeAgendarEnSede(actor: SessionContext, sedeId: string): Promise<boolean> {
  return puedeGestionarCitaEn(await sedesDondeAgenda(actor), sedeId);
}
