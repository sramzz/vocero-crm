import { count, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

/** Etapas sembradas del pipeline (US2). */
const SEED_STAGES: { name: string; kind: "open" | "won" | "lost" }[] = [
  { name: "Nuevo", kind: "open" },
  { name: "En conversación", kind: "open" },
  { name: "Interesado", kind: "open" },
  { name: "Cliente", kind: "won" },
  { name: "Perdido", kind: "lost" },
];

/**
 * Primer registro de la instancia: crea la organización, deja al usuario como
 * propietario y siembra pipeline + perfil del agente.
 *
 * Solo actúa si NO existe ninguna organización (las cuentas de equipo las crea
 * el propietario y reciben su membresía explícita). Un advisory lock evita que
 * dos registros simultáneos en instancia vacía creen dos organizaciones.
 */
export async function onUserCreated(userId: string, userName: string) {
  const db = getDb();
  await db.transaction(async (tx) => {
    // Lock transaccional de "primer arranque" (clave arbitraria fija):
    // dos registros simultáneos en instancia vacía → solo uno crea la org.
    await tx.execute(sql`select pg_advisory_xact_lock(874201)`);
    const [orgs] = await tx
      .select({ n: count() })
      .from(schema.organization);
    if ((orgs?.n ?? 0) > 0) return;

    const orgId = newId("organization");
    await tx.insert(schema.organization).values({
      id: orgId,
      name: userName ? `Negocio de ${userName}` : "Mi negocio",
      slug: "principal",
    });
    await tx.insert(schema.member).values({
      id: newId("member"),
      organizationId: orgId,
      userId,
      role: "owner",
    });
    await tx.insert(schema.sede).values({
      id: newId("sede"),
      organizationId: orgId,
      nombre: "Sede principal",
      predeterminada: true,
    });
    await tx.insert(schema.pipelineStage).values(
      SEED_STAGES.map((s, i) => ({
        id: newId("stage"),
        organizationId: orgId,
        name: s.name,
        position: i,
        kind: s.kind,
      }))
    );
    await tx.insert(schema.agentProfile).values({
      id: newId("agentProfile"),
      organizationId: orgId,
    });
  });
}

export async function resolveMembership(userId: string, bloquear = false) {
  const db = getDb();
  const consulta = db
    .select({
      memberId: schema.member.id,
      organizationId: schema.member.organizationId,
      role: schema.member.role,
      activo: schema.member.activo,
      accesoRevocadoAt: schema.member.accesoRevocadoAt,
      retiradoAt: schema.member.retiradoAt,
    })
    .from(schema.member)
    .where(eq(schema.member.userId, userId))
    .limit(1);
  const rows = await (bloquear ? consulta.for("share") : consulta);
  return rows[0] ?? null;
}

export function accesoDeSesion(
  membresia: Pick<typeof schema.member.$inferSelect, "activo" | "accesoRevocadoAt"> &
    Partial<Pick<typeof schema.member.$inferSelect, "retiradoAt">>,
  creadaAt: Date
) {
  // 069: la baja definitiva corta el acceso a la organización para siempre.
  return membresia.activo && !membresia.retiradoAt && (!membresia.accesoRevocadoAt || creadaAt > membresia.accesoRevocadoAt);
}
