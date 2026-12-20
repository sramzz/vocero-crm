import { eq, exists, isNull } from "drizzle-orm";
import { filtroDeAmbito, politicaDelRol, type Capacidad } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";

export async function autorizarCambioEquipo(
  tx: TransaccionEquipo,
  actor: SessionContext,
  capacidad: Capacidad
) {
  await bloquearEquipo(tx, actor.organizationId);
  const [membresia] = await tx.select({ role: schema.member.role })
    .from(schema.member)
    .where(scoped(schema.member.organizationId, actor.organizationId,
      eq(schema.member.id, actor.memberId), eq(schema.member.activo, true),
      isNull(schema.member.retiradoAt)));
  return politicaDelRol(membresia?.role)?.[capacidad] === "organizacion";
}

/**
 * Sedes que el actor puede leer. Por defecto solo las ACTIVAS (selectores,
 * reparto, altas); la lectura histórica (informes) pide `incluirRetiradas` y
 * conserva el mismo ámbito de lectura: no se concede acceso adicional.
 */
export async function listarSedes(actor: SessionContext, opciones: { incluirRetiradas?: boolean } = {}) {
  const filtro = filtroDeAmbito(actor.politica, "sedes.leer", "sedes");
  if (filtro === "ninguno") return [];

  const db = getDb();
  const { sede, miembroSede } = schema;
  const vinculada = db.select({ sedeId: miembroSede.sedeId })
    .from(miembroSede)
    .where(scoped(miembroSede.organizationId, actor.organizationId,
      eq(miembroSede.memberId, actor.memberId), eq(miembroSede.sedeId, sede.id)));
  return db.select({
    id: sede.id, nombre: sede.nombre, predeterminada: sede.predeterminada,
    // 075 — dónde es, para decírselo al cliente.
    direccion: sede.direccion, mapsUrl: sede.mapsUrl,
  })
    .from(sede)
    .where(scoped(sede.organizationId, actor.organizationId,
      opciones.incluirRetiradas ? undefined : isNull(sede.retiradaAt),
      filtro === "vinculos" ? exists(vinculada) : undefined))
    .orderBy(sede.nombre, sede.id);
}

export async function listarNumerosRecepcion(actor: SessionContext) {
  const filtro = filtroDeAmbito(actor.politica, "recepcion.leer", "numeros");
  if (filtro === "ninguno") return [];

  const db = getDb();
  const { metaCredentials, miembroRecepcion } = schema;
  const autorizado = db.select({ phoneNumberId: miembroRecepcion.phoneNumberId })
    .from(miembroRecepcion)
    .where(scoped(miembroRecepcion.organizationId, actor.organizationId,
      eq(miembroRecepcion.memberId, actor.memberId),
      eq(miembroRecepcion.phoneNumberId, metaCredentials.phoneNumberId)));
  return db.select({
    phoneNumberId: metaCredentials.phoneNumberId,
    displayPhoneNumber: metaCredentials.displayPhoneNumber,
  }).from(metaCredentials)
    .where(scoped(metaCredentials.organizationId, actor.organizationId,
      filtro === "vinculos" ? exists(autorizado) : undefined));
}
