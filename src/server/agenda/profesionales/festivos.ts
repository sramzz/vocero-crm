/**
 * 078 — Los festivos del negocio (plan § 6). Avisan en el calendario y sirven
 * para «Omitir festivos» al repetir: no cierran la agenda.
 */
import { asc } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import type { FestivoDto } from "@/lib/disponibilidad-fechas";

/** La lista del negocio, ordenada por fecha. */
export async function leerFestivos(organizationId: string): Promise<FestivoDto[]> {
  const { festivo } = schema;
  return getDb()
    .select({ fecha: festivo.fecha, nombre: festivo.nombre })
    .from(festivo)
    .where(scoped(festivo.organizationId, organizationId))
    .orderBy(asc(festivo.fecha));
}

/** Reemplaza la lista entera. Quien llama ya comprobó las fechas y que no se repiten. */
export async function reemplazarFestivos(organizationId: string, lista: FestivoDto[]): Promise<FestivoDto[]> {
  const { festivo } = schema;
  await getDb().transaction(async (tx) => {
    await tx.delete(festivo).where(scoped(festivo.organizationId, organizationId));
    if (lista.length === 0) return;
    await tx.insert(festivo).values(lista.map((f) => ({
      id: newId("festivo"), organizationId, fecha: f.fecha, nombre: f.nombre,
    })));
  });
  return leerFestivos(organizationId);
}
