import { eq, gte, inArray, isNull, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";

export const GRACIA_PRESENCIA_MS = 5 * 60_000;

export type EstadoTurno = "online" | "offline" | "por_confirmar";

export function estadoTurno(input: {
  disponible: boolean;
  senales: Date[];
  ahora: Date;
}): EstadoTurno {
  if (!input.disponible) return "offline";
  const limite = input.ahora.getTime() - GRACIA_PRESENCIA_MS;
  return input.senales.some((senal) => senal.getTime() >= limite)
    ? "online"
    : "por_confirmar";
}

async function senalesRecientes(
  organizationId: string,
  memberId: string,
  ahora: Date,
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()
) {
  return db.select({ lastSignalAt: schema.turnoSesion.lastSignalAt })
    .from(schema.turnoSesion)
    .where(scoped(schema.turnoSesion.organizationId, organizationId,
      eq(schema.turnoSesion.memberId, memberId),
      gte(schema.turnoSesion.lastSignalAt,
        new Date(ahora.getTime() - GRACIA_PRESENCIA_MS))));
}

export async function obtenerPresencia(input: {
  organizationId: string;
  memberId: string;
  ahora?: Date;
}, db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()) {
  const { organizationId, memberId, ahora = new Date() } = input;
  const { turnoEquipo, member } = schema;
  const [turno] = await db.select({
    disponible: turnoEquipo.disponible,
    turnoIniciadoAt: turnoEquipo.turnoIniciadoAt,
  }).from(turnoEquipo).innerJoin(member,
    scoped(member.organizationId, organizationId, eq(member.id, turnoEquipo.memberId), eq(member.activo, true), isNull(member.retiradoAt)))
    .where(scoped(turnoEquipo.organizationId, organizationId, eq(turnoEquipo.memberId, memberId)));
  if (!turno) return { estado: "offline" as const, turnoIniciadoAt: null };

  const senales = await senalesRecientes(organizationId, memberId, ahora, db);
  return {
    estado: estadoTurno({
      disponible: turno.disponible,
      senales: senales.map(({ lastSignalAt }) => lastSignalAt),
      ahora,
    }),
    turnoIniciadoAt: turno.turnoIniciadoAt?.toISOString() ?? null,
  };
}

export async function cambiarPresencia(input: {
  organizationId: string;
  memberId: string;
  sessionId: string;
  accion: "conectar" | "senal" | "desconectar";
  ahora?: Date;
}): Promise<"ok" | "turno_por_confirmar"> {
  const { organizationId, memberId, sessionId, accion, ahora = new Date() } = input;
  const db = getDb();
  return db.transaction(async (tx) => {
    await bloquearEquipo(tx, organizationId);
    const { turnoEquipo, turnoSesion, member } = schema;
    const [integrante] = await tx.select({ id: member.id }).from(member)
      .where(scoped(member.organizationId, organizationId, eq(member.id, memberId), eq(member.activo, true),
        isNull(member.retiradoAt)));
    if (!integrante) return "turno_por_confirmar";

    if (accion === "desconectar") {
      const { trabajoConversacion } = schema;
      const [aCargo] = await tx.select({ id: trabajoConversacion.conversationId }).from(trabajoConversacion)
        .where(scoped(trabajoConversacion.organizationId, organizationId,
          eq(trabajoConversacion.memberId, memberId))).limit(1);
      if (aCargo) return "turno_por_confirmar";
      await cerrarPresencia(tx, organizationId, memberId);
      return "ok";
    }

    if (accion === "conectar") {
      const [turno] = await tx.select().from(turnoEquipo)
        .where(scoped(turnoEquipo.organizationId, organizationId,
          eq(turnoEquipo.memberId, memberId))).for("update");
      const senales = await senalesRecientes(organizationId, memberId, ahora, tx);
      const inicio = turno?.disponible && senales.length ? turno.turnoIniciadoAt ?? ahora : ahora;
      await tx.insert(turnoEquipo).values({
        organizationId,
        memberId,
        disponible: true,
        turnoIniciadoAt: inicio,
      }).onConflictDoUpdate({
        target: [turnoEquipo.organizationId, turnoEquipo.memberId],
        set: {
          disponible: true,
          turnoIniciadoAt: inicio,
        },
      });
    } else {
      const recientes = await tx.select({ id: turnoSesion.sessionId }).from(turnoSesion)
        .where(scoped(turnoSesion.organizationId, organizationId,
          eq(turnoSesion.memberId, memberId),
          gte(turnoSesion.lastSignalAt,
            new Date(ahora.getTime() - GRACIA_PRESENCIA_MS))));
      const [turno] = await tx.select({ disponible: turnoEquipo.disponible })
        .from(turnoEquipo)
        .where(scoped(turnoEquipo.organizationId, organizationId,
          eq(turnoEquipo.memberId, memberId))).for("update");
      if (!turno?.disponible || !recientes.length) return "turno_por_confirmar";
    }

    await tx.delete(turnoSesion).where(scoped(turnoSesion.organizationId, organizationId,
      eq(turnoSesion.memberId, memberId),
      lt(turnoSesion.lastSignalAt, new Date(ahora.getTime() - GRACIA_PRESENCIA_MS))));
    await tx.insert(turnoSesion).values({
      organizationId,
      memberId,
      sessionId,
      lastSignalAt: ahora,
    }).onConflictDoUpdate({
      target: [turnoSesion.organizationId, turnoSesion.memberId, turnoSesion.sessionId],
      set: { lastSignalAt: ahora },
    });
    return "ok";
  });
}

export async function cerrarPresencia(tx: TransaccionEquipo, organizationId: string, memberId: string) {
  const { turnoEquipo, turnoSesion } = schema;
  await tx.update(turnoEquipo).set({ disponible: false, turnoIniciadoAt: null })
    .where(scoped(turnoEquipo.organizationId, organizationId, eq(turnoEquipo.memberId, memberId)));
  await tx.delete(turnoSesion)
    .where(scoped(turnoSesion.organizationId, organizationId, eq(turnoSesion.memberId, memberId)));
}

export async function miembrosEnLinea(input: {
  organizationId: string;
  sedeId: string;
  ahora?: Date;
}, db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()) {
  const { organizationId, sedeId, ahora = new Date() } = input;
  const { miembroSede, turnoEquipo, turnoSesion, member } = schema;
  const integrantes = await db.select({ memberId: miembroSede.memberId })
    .from(miembroSede)
    .innerJoin(member, scoped(member.organizationId, organizationId,
      eq(member.id, miembroSede.memberId), eq(member.activo, true), isNull(member.retiradoAt)))
    .where(scoped(miembroSede.organizationId, organizationId,
      eq(miembroSede.sedeId, sedeId)));
  const memberIds = integrantes.map(({ memberId }) => memberId);
  if (!memberIds.length) return [];

  const turnos = await db.select({
    memberId: turnoEquipo.memberId,
    disponible: turnoEquipo.disponible,
    turnoIniciadoAt: turnoEquipo.turnoIniciadoAt,
  }).from(turnoEquipo)
    .where(scoped(turnoEquipo.organizationId, organizationId,
      inArray(turnoEquipo.memberId, memberIds)));
  const senales = await db.select({
    memberId: turnoSesion.memberId,
    lastSignalAt: turnoSesion.lastSignalAt,
  }).from(turnoSesion)
    .where(scoped(turnoSesion.organizationId, organizationId,
      inArray(turnoSesion.memberId, memberIds),
      gte(turnoSesion.lastSignalAt, new Date(ahora.getTime() - GRACIA_PRESENCIA_MS))));
  const porMiembro = new Map<string, Date[]>();
  for (const senal of senales) {
    const actuales = porMiembro.get(senal.memberId);
    if (actuales) actuales.push(senal.lastSignalAt);
    else porMiembro.set(senal.memberId, [senal.lastSignalAt]);
  }
  return turnos.flatMap((turno) => estadoTurno({
    disponible: turno.disponible,
    senales: porMiembro.get(turno.memberId) ?? [],
    ahora,
  }) === "online" ? [{
    memberId: turno.memberId,
    turnoIniciadoAt: turno.turnoIniciadoAt,
  }] : []);
}
