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
