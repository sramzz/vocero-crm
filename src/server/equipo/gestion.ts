import { APIError } from "better-auth/api";
import { and, count, eq, exists, inArray, isNull } from "drizzle-orm";
import type { z } from "zod";
import { crearUsuarioEquipo } from "@/lib/auth";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { autorizarCambioEquipo, listarNumerosRecepcion, listarSedes } from "@/server/equipo/acceso";
import { exigirSedesActivas, type TransaccionEquipo } from "@/server/equipo/bloqueo";
import type { ambitoEquipoSchema, crearCuentaSchema, editarRecepcionSchema, editarSedeSchema } from "@/server/equipo/validacion";
import { esViolacionUnica } from "@/server/agenda/profesionales/errores";
import { publish } from "@/server/events/bus";
import { obtenerPresencia } from "@/server/equipo/presencia";

type DatosAmbito = z.infer<typeof ambitoEquipoSchema>;
type DatosCuenta = z.infer<typeof crearCuentaSchema>;
type DatosRecepcion = z.infer<typeof editarRecepcionSchema>;
type DatosSede = z.infer<typeof editarSedeSchema>;

export async function listarEquipo(actor: SessionContext) {
  const db = getDb();
  const { member, user, miembroSede, miembroRecepcion } = schema;
  const { organizationId, politica } = actor;
  if (politica["tramo.leer"] !== "organizacion") {
    const sedes = await listarSedes(actor);
    const colegas = db.select({ memberId: miembroSede.memberId }).from(miembroSede)
      .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.memberId, member.id),
        inArray(miembroSede.sedeId, sedes.map((sede) => sede.id))));
    const filas = await db.select({ id: member.id, name: user.name, role: member.role }).from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(scoped(member.organizationId, organizationId, eq(member.activo, true), isNull(member.retiradoAt), exists(colegas))).orderBy(user.name);
    return { members: await Promise.all(filas.map(async (fila) => ({
      ...fila, presencia: (await obtenerPresencia({ organizationId, memberId: fila.id })).estado,
    }))) };
  }
  const miembros = db.select({
    id: member.id,
    name: user.name,
    email: user.email,
    role: member.role,
    activo: member.activo,
    createdAt: member.createdAt,
  }).from(member)
    .innerJoin(user, eq(member.userId, user.id))
    // 069: el retirado definitivo ya no figura en el directorio; el inactivo sí (reactivable).
    .where(scoped(member.organizationId, organizationId, isNull(member.retiradoAt)))
    .orderBy(user.name, member.id)
    .then((filas) => filas.map((fila) => ({ ...fila, createdAt: fila.createdAt.toISOString() })));

  if (politica["equipo.editar"] !== "organizacion") {
    return { members: await miembros };
  }

  const [members, sedes, recepcion, numeros] = await Promise.all([
    miembros,
    // Vínculos con sedes retiradas son historia: no se ofrecen ni se reenvían al editar.
    db.select({ memberId: miembroSede.memberId, sedeId: miembroSede.sedeId })
      .from(miembroSede)
      .innerJoin(schema.sede, and(eq(schema.sede.organizationId, miembroSede.organizationId),
        eq(schema.sede.id, miembroSede.sedeId)))
      .where(scoped(miembroSede.organizationId, organizationId, isNull(schema.sede.retiradaAt))),
    db.select({ memberId: miembroRecepcion.memberId })
      .from(miembroRecepcion).where(scoped(miembroRecepcion.organizationId, organizationId)),
    listarNumerosRecepcion(actor),
  ]);
  const sedesPorMiembro = new Map<string, string[]>();
  for (const { memberId, sedeId } of sedes) {
    const vinculadas = sedesPorMiembro.get(memberId);
    if (vinculadas) vinculadas.push(sedeId);
    else sedesPorMiembro.set(memberId, [sedeId]);
  }
  const miembrosConRecepcion = new Set(recepcion.map((fila) => fila.memberId));
  return {
    members: members.map((miembro) => ({
      ...miembro,
      sedeIds: sedesPorMiembro.get(miembro.id) ?? [],
      tieneRecepcion: miembrosConRecepcion.has(miembro.id),
    })),
    numeros,
  };
}

export async function crearSede(actor: SessionContext, nombre: string) {
  return getDb().transaction(async (tx) => {
    if (!(await autorizarCambioEquipo(tx, actor, "sedes.crear"))) return "sin_permiso";
    const [sede] = await tx.insert(schema.sede)
      .values({ id: newId("sede"), organizationId: actor.organizationId, nombre })
      .onConflictDoNothing()
      .returning();
    return sede ? "ok" : "sede_duplicada";
  });
}

/**
 * 075 — Nombre, dirección y enlace de Maps de una sede activa. Mismo permiso
 * que crearla (`sedes.crear`); un nombre repetido responde `sede_duplicada`,
 * el mismo código que crear.
 */
export async function editarSede(actor: SessionContext, sedeId: string, cambios: DatosSede) {
  try {
    return await getDb().transaction(async (tx) => {
      if (!(await autorizarCambioEquipo(tx, actor, "sedes.crear"))) return "sin_permiso" as const;
      const { sede } = schema;
      const [fila] = await tx.update(sede).set(cambios)
        .where(scoped(sede.organizationId, actor.organizationId, eq(sede.id, sedeId), isNull(sede.retiradaAt)))
        .returning({ id: sede.id, nombre: sede.nombre, direccion: sede.direccion, mapsUrl: sede.mapsUrl });
      return fila ? { sede: fila } : ("sede_inexistente" as const);
    });
  } catch (err) {
    if (esViolacionUnica(err)) return "sede_duplicada" as const;
    throw err;
  }
}

/** 069 S05a: toda sede que se vincula existe en la organización y sigue ACTIVA (candado compartido de su fila). */
function sedesDeOrganizacion(tx: TransaccionEquipo, organizationId: string, sedeIds: string[]) {
  return exigirSedesActivas(tx, organizationId, sedeIds);
}

async function vincularSedes(
  tx: TransaccionEquipo,
  organizationId: string,
  memberId: string,
  sedeIds: string[]
) {
  if (sedeIds.length) {
    await tx.insert(schema.miembroSede).values(
      sedeIds.map((sedeId) => ({ organizationId, memberId, sedeId }))
    );
  }
}

export async function crearCuenta(actor: SessionContext, datos: DatosCuenta) {
  try {
    return await getDb().transaction(async (tx) => {
      if (!(await autorizarCambioEquipo(tx, actor, "equipo.crear"))) return "sin_permiso";
      const { organizationId } = actor;
      const { sede } = schema;
      const sedeIds = "sedeIds" in datos ? datos.sedeIds
        : (await tx.select({ id: sede.id }).from(sede)
          .where(scoped(sede.organizationId, organizationId, eq(sede.predeterminada, true), isNull(sede.retiradaAt))))
          .map((fila) => fila.id);
      if (("name" in datos && sedeIds.length !== 1) ||
          !(await sedesDeOrganizacion(tx, organizationId, sedeIds))) return "sede_inexistente";

      const nombre = "nombre" in datos ? datos.nombre : null;
      const apellido = "apellido" in datos ? datos.apellido : null;
      const userId = await crearUsuarioEquipo(tx, {
        name: "name" in datos ? datos.name : `${datos.nombre} ${datos.apellido}`,
        email: datos.email,
        password: datos.password,
      });
      if (!userId) return "cuenta_duplicada";
      const memberId = newId("member");
      await tx.insert(schema.member).values({
        id: memberId,
        organizationId,
        userId,
        role: "role" in datos ? datos.role : "member",
        nombre,
        apellido,
      });
      await vincularSedes(tx, organizationId, memberId, sedeIds);
      return "ok";
    });
  } catch (err) {
    if (!(err instanceof APIError)) throw err;
    if (err.body?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return "cuenta_duplicada";
    return "cuenta_invalida";
  }
}

export async function editarAmbito(actor: SessionContext, memberId: string, datos: DatosAmbito) {
  const resultado = await getDb().transaction(async (tx) => {
    if (!(await autorizarCambioEquipo(tx, actor, "equipo.editar"))) return "sin_permiso";
    const { organizationId } = actor;
    const { member, miembroSede, miembroRecepcion } = schema;
    const objetivo = scoped(member.organizationId, organizationId, eq(member.id, memberId));
    const [actual] = await tx.select({ role: member.role, activo: member.activo, retiradoAt: member.retiradoAt })
      .from(member).where(objetivo);
    if (!actual) return "miembro_inexistente";
    if (actual.retiradoAt) return "miembro_retirado";
    if (actual.activo && actual.role === "owner" && datos.role !== "owner") {
      const [propietarios] = await tx.select({ total: count() }).from(member)
        .where(scoped(member.organizationId, organizationId, eq(member.role, "owner"), eq(member.activo, true)));
      if ((propietarios?.total ?? 0) <= 1) return "ultimo_propietario";
    }
    if (!(await sedesDeOrganizacion(tx, organizationId, datos.sedeIds))) return "sede_inexistente";

    await tx.update(member).set({ role: datos.role }).where(objetivo);
    await tx.delete(miembroSede)
      .where(scoped(miembroSede.organizationId, organizationId, eq(miembroSede.memberId, memberId)));
    await vincularSedes(tx, organizationId, memberId, datos.sedeIds);
    if (politicaDelRol(datos.role)?.["recepcion.leer"] !== "numeros") {
      await tx.delete(miembroRecepcion).where(scoped(miembroRecepcion.organizationId,
        organizationId, eq(miembroRecepcion.memberId, memberId)));
    }
    return "ok";
  });
  if (resultado === "ok") {
    publish(actor.organizationId, { type: "access.changed", memberId, data: {} });
  }
  return resultado;
}

export async function editarRecepcion(actor: SessionContext, datos: DatosRecepcion) {
  const resultado = await getDb().transaction(async (tx) => {
    if (!(await autorizarCambioEquipo(tx, actor, "recepcion.editar"))) return "sin_permiso";
    const { organizationId } = actor;
    const { member, miembroRecepcion, metaCredentials } = schema;
    const { memberId, phoneNumberId, permitir } = datos;
    const [miembro] = await tx.select({ role: member.role, retiradoAt: member.retiradoAt }).from(member)
      .where(scoped(member.organizationId, organizationId, eq(member.id, memberId)));
    if (!miembro) return "miembro_inexistente";
    if (miembro.retiradoAt) return "miembro_retirado";
    const [numero] = await tx.select({ id: metaCredentials.id }).from(metaCredentials)
      .where(scoped(metaCredentials.organizationId, organizationId,
        eq(metaCredentials.phoneNumberId, phoneNumberId))).for("key share");
    if (!numero) return "numero_inexistente";
    if (politicaDelRol(miembro.role)?.["recepcion.leer"] !== "numeros") return "recepcion_invalida";

    if (permitir) {
      await tx.insert(miembroRecepcion).values({ organizationId, memberId, phoneNumberId })
        .onConflictDoNothing();
    } else {
      await tx.delete(miembroRecepcion).where(scoped(miembroRecepcion.organizationId,
        organizationId, eq(miembroRecepcion.memberId, memberId),
        eq(miembroRecepcion.phoneNumberId, phoneNumberId)));
    }
    return "ok";
  });
  if (resultado === "ok") {
    publish(actor.organizationId, { type: "access.changed", memberId: datos.memberId, data: {} });
  }
  return resultado;
}
