/**
 * 075 — Especialidades: lo que un profesional sabe hacer (contrato § 2.1).
 * Ninguna función lanza por una regla de negocio: devuelven el DTO o un código.
 */
import { and, eq } from "drizzle-orm";
import type { EspecialidadDto } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { esViolacionDeLlave, esViolacionUnica } from "@/server/agenda/profesionales/errores";

export type ErrorEspecialidad = "duplicada" | "en_uso" | "no_encontrada";

const columnas = (e: typeof schema.especialidad) => ({ id: e.id, nombre: e.nombre });

export async function listarEspecialidades(organizationId: string): Promise<EspecialidadDto[]> {
  const { especialidad } = schema;
  return getDb()
    .select(columnas(especialidad))
    .from(especialidad)
    .where(scoped(especialidad.organizationId, organizationId))
    .orderBy(especialidad.nombre, especialidad.id);
}

export async function crearEspecialidad(
  organizationId: string,
  nombre: string
): Promise<EspecialidadDto | "duplicada"> {
  const { especialidad } = schema;
  try {
    const [fila] = await getDb()
      .insert(especialidad)
      .values({ id: newId("especialidad"), organizationId, nombre })
      .returning(columnas(especialidad));
    return { id: fila!.id, nombre: fila!.nombre };
  } catch (err) {
    if (esViolacionUnica(err)) return "duplicada";
    throw err;
  }
}

export async function renombrarEspecialidad(
  organizationId: string,
  id: string,
  nombre: string
): Promise<EspecialidadDto | "duplicada" | "no_encontrada"> {
  const { especialidad } = schema;
  try {
    const [fila] = await getDb()
      .update(especialidad)
      .set({ nombre })
      .where(scoped(especialidad.organizationId, organizationId, eq(especialidad.id, id)))
      .returning(columnas(especialidad));
    return fila ? { id: fila.id, nombre: fila.nombre } : "no_encontrada";
  } catch (err) {
    if (esViolacionUnica(err)) return "duplicada";
    throw err;
  }
}

export async function borrarEspecialidad(
  organizationId: string,
  id: string
): Promise<"ok" | "en_uso" | "no_encontrada"> {
  const { especialidad, profesionalEspecialidad, servicio } = schema;
  const db = getDb();
  const [existe] = await db
    .select({ id: especialidad.id })
    .from(especialidad)
    .where(scoped(especialidad.organizationId, organizationId, eq(especialidad.id, id)))
    .limit(1);
  if (!existe) return "no_encontrada";

  const [conProfesional] = await db
    .select({ id: profesionalEspecialidad.profesionalId })
    .from(profesionalEspecialidad)
    .where(scoped(profesionalEspecialidad.organizationId, organizationId,
      eq(profesionalEspecialidad.especialidadId, id)))
    .limit(1);
  if (conProfesional) return "en_uso";

  const [conServicio] = await db
    .select({ id: servicio.id })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, eq(servicio.especialidadId, id)))
    .limit(1);
  if (conServicio) return "en_uso";

  try {
    await db
      .delete(especialidad)
      .where(scoped(especialidad.organizationId, organizationId, eq(especialidad.id, id)));
    return "ok";
  } catch (err) {
    // Un servicio la tomó entre la lectura y el borrado.
    if (esViolacionDeLlave(err)) return "en_uso";
    throw err;
  }
}

/**
 * 079 — Guarda quién se ofrece primero en una especialidad (contrato § 2.3): el
 * orden de `lista` numera desde 1 y `peso`, si viene, se guarda. La lista tiene
 * que ser la de los profesionales ACTIVOS que la tienen; los inactivos
 * conservan lo suyo. Los errores son los códigos del catálogo.
 */
export async function guardarOrdenDeEspecialidad(
  organizationId: string,
  especialidadId: string,
  lista: { profesionalId: string; peso?: number }[]
): Promise<
  | { ok: true; profesionales: { profesionalId: string; orden: number; peso: number }[] }
  | { ok: false; error: "not_found" | "lista_desactualizada" }
> {
  const { especialidad, profesional, profesionalEspecialidad } = schema;
  return getDb().transaction(async (tx) => {
    const [existe] = await tx
      .select({ id: especialidad.id })
      .from(especialidad)
      .where(scoped(especialidad.organizationId, organizationId, eq(especialidad.id, especialidadId)))
      .limit(1);
    if (!existe) return { ok: false, error: "not_found" };

    const enlaces = await tx
      .select({ profesionalId: profesionalEspecialidad.profesionalId, peso: profesionalEspecialidad.peso, activo: profesional.activo })
      .from(profesionalEspecialidad)
      .innerJoin(profesional, and(
        eq(profesional.organizationId, profesionalEspecialidad.organizationId),
        eq(profesional.id, profesionalEspecialidad.profesionalId)))
      .where(scoped(profesionalEspecialidad.organizationId, organizationId,
        eq(profesionalEspecialidad.especialidadId, especialidadId)));
    const pesoDe = new Map(enlaces.filter((e) => e.activo).map((e) => [e.profesionalId, e.peso]));
    if (lista.length !== pesoDe.size || !lista.every((x) => pesoDe.has(x.profesionalId))) {
      return { ok: false, error: "lista_desactualizada" };
    }

    const profesionales = lista.map((x, i) => ({
      profesionalId: x.profesionalId, orden: i + 1, peso: x.peso ?? pesoDe.get(x.profesionalId)!,
    }));
    for (const [i, { profesionalId, peso }] of lista.entries()) {
      await tx.update(profesionalEspecialidad)
        .set({ orden: i + 1, ...(peso === undefined ? {} : { peso }) })
        .where(scoped(profesionalEspecialidad.organizationId, organizationId,
          eq(profesionalEspecialidad.especialidadId, especialidadId),
          eq(profesionalEspecialidad.profesionalId, profesionalId)));
    }
    return { ok: true, profesionales };
  });
}
