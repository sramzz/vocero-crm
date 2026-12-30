/**
 * 079 — «Quién atiende qué», leído de la base: las especialidades de un
 * profesional, los servicios que tiene excluidos y, con ellos, los que
 * atiende. La regla vive en `atiendeServicio` (`@/lib/agenda-profesionales`).
 */
import { asc, eq } from "drizzle-orm";
import { atiendeServicio } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

type Atencion = { especialidadIds: string[]; serviciosExcluidos: string[] };

/** ¿Existe en la organización, y está activo? `null` si no existe. */
async function estadoDe(organizationId: string, profesionalId: string): Promise<{ activo: boolean } | null> {
  const { profesional } = schema;
  const [fila] = await getDb()
    .select({ activo: profesional.activo })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, profesionalId)))
    .limit(1);
  return fila ?? null;
}

async function especialidadesYExclusiones(organizationId: string, profesionalId: string): Promise<Atencion> {
  const { profesionalEspecialidad, profesionalServicioExcluido } = schema;
  const db = getDb();
  const [enlaces, excluidos] = await Promise.all([
    db.select({ especialidadId: profesionalEspecialidad.especialidadId })
      .from(profesionalEspecialidad)
      .where(scoped(profesionalEspecialidad.organizationId, organizationId,
        eq(profesionalEspecialidad.profesionalId, profesionalId))),
    db.select({ servicioId: profesionalServicioExcluido.servicioId })
      .from(profesionalServicioExcluido)
      .where(scoped(profesionalServicioExcluido.organizationId, organizationId,
        eq(profesionalServicioExcluido.profesionalId, profesionalId))),
  ]);
  return {
    especialidadIds: enlaces.map((e) => e.especialidadId),
    serviciosExcluidos: excluidos.map((e) => e.servicioId),
  };
}

/** Las especialidades y exclusiones de un profesional; `null` si no existe o está inactivo (con él no se reserva). */
export async function leerAtencion(organizationId: string, profesionalId: string): Promise<Atencion | null> {
  const quien = await estadoDe(organizationId, profesionalId);
  return quien?.activo ? especialidadesYExclusiones(organizationId, profesionalId) : null;
}

/**
 * Ids de los servicios ACTIVOS que ese profesional atiende, por orden y nombre;
 * `[]` si no existe. No mira si el profesional está activo: el horario de uno
 * desactivado se puede abrir y guardar, y con una lista vacía perdería sus
 * «Solo algunos».
 */
export async function serviciosAtendidosPor(organizationId: string, profesionalId: string): Promise<string[]> {
  if (!(await estadoDe(organizationId, profesionalId))) return [];
  const { servicio } = schema;
  const [atencion, servicios] = await Promise.all([
    especialidadesYExclusiones(organizationId, profesionalId),
    getDb()
      .select({ id: servicio.id, especialidadId: servicio.especialidadId })
      .from(servicio)
      .where(scoped(servicio.organizationId, organizationId, eq(servicio.activo, true)))
      .orderBy(asc(servicio.orden), asc(servicio.nombre), asc(servicio.id)),
  ]);
  return servicios.filter((s) => atiendeServicio(atencion, s)).map((s) => s.id);
}
