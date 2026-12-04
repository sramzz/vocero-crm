import { and, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export type TransaccionEquipo = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Serializa cambios de propiedad, ámbitos y número conectado por organización. */
export async function bloquearEquipo(tx: TransaccionEquipo, organizationId: string) {
  await tx.select({ id: schema.organization.id })
    .from(schema.organization)
    .where(scoped(schema.organization.id, organizationId))
    .for("no key update");
}

/**
 * 069 (S05): precondición transaccional de todo escritor que enlace algo a una
 * sede (membresía, regla de número, contacto, tramo). Toma el candado COMPARTIDO
 * de la fila de cada sede, en orden de id, y comprueba que siga activa. La baja
 * de sede toma el mismo candado en modo exclusivo (tras el de organización), así
 * que de un retiro y un enlace concurrentes gana uno solo: o el enlace se
 * confirma antes y el retiro lo ve como dependencia (409), o el retiro se
 * confirma antes y el enlace ve la sede retirada. El candado se suelta al
 * terminar la transacción del escritor.
 */
export async function exigirSedesActivas(
  tx: TransaccionEquipo,
  organizationId: string,
  sedeIds: string[]
): Promise<boolean> {
  const unicas = [...new Set(sedeIds)];
  if (!unicas.length) return true;
  const { sede } = schema;
  const activas = await tx.select({ id: sede.id }).from(sede)
    .where(and(scoped(sede.organizationId, organizationId, inArray(sede.id, unicas)), isNull(sede.retiradaAt)))
    .orderBy(sede.id)
    .for("share");
  return activas.length === unicas.length;
}
