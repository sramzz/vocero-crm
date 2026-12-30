/**
 * 075 — Profesionales: quien atiende (contrato § 2.2, plan § 6 «Baja»).
 *
 * Las reglas de negocio no lanzan: devuelven un resultado con su código. El
 * horario (franjas) no vive aquí: llega con la T21.
 */
import { and, asc, count, desc, eq, gt, gte, inArray } from "drizzle-orm";
import type { z } from "zod";
import { LIMITES_075, type ProfesionalDto } from "@/lib/agenda-profesionales";
import { tieneCapacidad } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz } from "@/lib/time/slots";
import {
  esViolacionUnica,
  restriccionViolada,
  type CodigoCatalogo,
} from "@/server/agenda/profesionales/errores";
import { avisarPendientes } from "@/server/agenda/profesionales/pendientes";
import { cerrarSolicitudAbierta } from "@/server/agenda/profesionales/solicitudes";
import type {
  profesionalCrearSchema,
  profesionalEditarSchema,
} from "@/server/agenda/profesionales/validacion";
import { getSettings } from "@/server/agenda/settings";

export type DatosProfesionalNuevo = z.infer<typeof profesionalCrearSchema>;
export type CambiosProfesional = z.infer<typeof profesionalEditarSchema>;

export type ResultadoProfesional =
  | { ok: true; profesional: ProfesionalDto }
  | { ok: false; error: Exclude<CodigoCatalogo, "con_citas"> }
  | { ok: false; error: "con_citas"; citas: number };

type Db = Pick<ReturnType<typeof getDb>, "select" | "selectDistinct">;
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

const falla = (error: Exclude<CodigoCatalogo, "con_citas">): ResultadoProfesional => ({ ok: false, error });

/** Los profesionales con sus especialidades, lo que no atienden, sus sedes, su cuenta y la solicitud abierta. */
async function cargar(
  db: Db,
  organizationId: string,
  filtro: { incluirInactivos: boolean; id?: string }
): Promise<ProfesionalDto[]> {
  const { profesional, profesionalEspecialidad, profesionalServicioExcluido, especialidad, franjaProfesional, franjaFecha, sede, member, user, solicitudCambio } = schema;
  const filas = await db
    .select({
      id: profesional.id,
      nombre: profesional.nombre,
      orden: profesional.orden,
      activo: profesional.activo,
      memberId: profesional.memberId,
    })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId,
      filtro.id ? eq(profesional.id, filtro.id) : undefined,
      filtro.incluirInactivos ? undefined : eq(profesional.activo, true)))
    // Los inactivos al final; luego por orden y nombre.
    .orderBy(desc(profesional.activo), asc(profesional.orden), asc(profesional.nombre), asc(profesional.id));
  if (filas.length === 0) return [];

  const ids = filas.map((f) => f.id);
  const memberIds = filas.map((f) => f.memberId).filter((m): m is string => m !== null);
  const { timezone } = await getSettings(organizationId);
  const [especialidades, franjas, fechas, cuentas, solicitudes, excluidos] = await Promise.all([
    db.select({
      profesionalId: profesionalEspecialidad.profesionalId, id: especialidad.id, nombre: especialidad.nombre,
      orden: profesionalEspecialidad.orden, peso: profesionalEspecialidad.peso,
    })
      .from(profesionalEspecialidad)
      .innerJoin(especialidad, and(
        eq(especialidad.organizationId, profesionalEspecialidad.organizationId),
        eq(especialidad.id, profesionalEspecialidad.especialidadId)))
      .where(scoped(profesionalEspecialidad.organizationId, organizationId,
        inArray(profesionalEspecialidad.profesionalId, ids)))
      .orderBy(asc(especialidad.nombre)),
    db.select({ profesionalId: franjaProfesional.profesionalId, id: sede.id, nombre: sede.nombre })
      .from(franjaProfesional)
      .innerJoin(sede, and(
        eq(sede.organizationId, franjaProfesional.organizationId),
        eq(sede.id, franjaProfesional.sedeId)))
      .where(scoped(franjaProfesional.organizationId, organizationId,
        inArray(franjaProfesional.profesionalId, ids)))
      .orderBy(asc(sede.nombre)),
    // 078 — Quien solo viene por fechas también atiende en su sede.
    db.selectDistinct({ profesionalId: franjaFecha.profesionalId, id: sede.id, nombre: sede.nombre })
      .from(franjaFecha)
      .innerJoin(sede, and(
        eq(sede.organizationId, franjaFecha.organizationId),
        eq(sede.id, franjaFecha.sedeId)))
      .where(scoped(franjaFecha.organizationId, organizationId,
        inArray(franjaFecha.profesionalId, ids), gte(franjaFecha.fecha, dayIsoInTz(new Date(), timezone))))
      .orderBy(asc(sede.nombre)),
    memberIds.length === 0
      ? Promise.resolve([] as { memberId: string; nombre: string }[])
      : db.select({ memberId: member.id, nombre: user.name })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(scoped(member.organizationId, organizationId, inArray(member.id, memberIds))),
    db.select({ profesionalId: solicitudCambio.profesionalId })
      .from(solicitudCambio)
      .where(scoped(solicitudCambio.organizationId, organizationId,
        eq(solicitudCambio.estado, "pendiente"), inArray(solicitudCambio.profesionalId, ids))),
    // 079 — Lo que cada uno NO atiende.
    db.select({ profesionalId: profesionalServicioExcluido.profesionalId, servicioId: profesionalServicioExcluido.servicioId })
      .from(profesionalServicioExcluido)
      .where(scoped(profesionalServicioExcluido.organizationId, organizationId,
        inArray(profesionalServicioExcluido.profesionalId, ids)))
      .orderBy(asc(profesionalServicioExcluido.servicioId)),
  ]);

  return filas.map((f) => {
    const sedes = new Map<string, string>();
    for (const fr of [...franjas, ...fechas]) if (fr.profesionalId === f.id) sedes.set(fr.id, fr.nombre);
    const cuenta = f.memberId ? cuentas.find((c) => c.memberId === f.memberId) : undefined;
    return {
      id: f.id,
      nombre: f.nombre,
      orden: f.orden,
      activo: f.activo,
      especialidades: especialidades
        .filter((e) => e.profesionalId === f.id)
        .map((e) => ({ id: e.id, nombre: e.nombre, orden: e.orden, peso: e.peso })),
      serviciosExcluidos: excluidos.filter((x) => x.profesionalId === f.id).map((x) => x.servicioId),
      sedes: [...sedes].map(([id, nombre]) => ({ id, nombre })),
      cuenta: cuenta ? { memberId: cuenta.memberId, nombre: cuenta.nombre } : null,
      solicitudPendiente: solicitudes.some((s) => s.profesionalId === f.id),
    };
  });
}

/** Por `orden` y luego nombre; con `incluirInactivos`, los inactivos al final. */
export function listarProfesionales(
  organizationId: string,
  opciones: { incluirInactivos: boolean }
): Promise<ProfesionalDto[]> {
  return cargar(getDb(), organizationId, opciones);
}

/** La cuenta debe ser de la organización, de rol `profesional` y estar activa. */
async function cuentaValida(db: Db, organizationId: string, memberId: string): Promise<boolean> {
  const { member } = schema;
  const [cuenta] = await db
    .select({ role: member.role, activo: member.activo, retiradoAt: member.retiradoAt })
    .from(member)
    .where(scoped(member.organizationId, organizationId, eq(member.id, memberId)))
    .limit(1);
  return !!cuenta && cuenta.role === "profesional" && cuenta.activo && !cuenta.retiradoAt;
}

async function especialidadesValidas(db: Db, organizationId: string, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  const { especialidad } = schema;
  const filas = await db
    .select({ id: especialidad.id })
    .from(especialidad)
    .where(scoped(especialidad.organizationId, organizationId, inArray(especialidad.id, ids)));
  return new Set(filas.map((f) => f.id)).size === ids.length;
}

/** 079 — ¿Todos esos servicios son de la organización? (Activos o no.) */
async function serviciosValidos(db: Db, organizationId: string, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  const { servicio } = schema;
  const filas = await db
    .select({ id: servicio.id })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, inArray(servicio.id, ids)));
  const existen = new Set(filas.map((f) => f.id));
  return ids.every((id) => existen.has(id));
}

/**
 * 079 — Deja al profesional con esas especialidades SIN tocar las que sigue
 * teniendo: conservan su lugar y su peso. Se borran las que sobran y las nuevas
 * entran al final de su especialidad, con peso 1.
 */
async function guardarEspecialidades(
  tx: Tx,
  organizationId: string,
  profesionalId: string,
  especialidadIds: string[]
): Promise<void> {
  const { profesionalEspecialidad } = schema;
  const enlaces = await tx
    .select({
      profesionalId: profesionalEspecialidad.profesionalId,
      especialidadId: profesionalEspecialidad.especialidadId,
      orden: profesionalEspecialidad.orden,
    })
    .from(profesionalEspecialidad)
    .where(scoped(profesionalEspecialidad.organizationId, organizationId));
  const actuales = enlaces.filter((e) => e.profesionalId === profesionalId).map((e) => e.especialidadId);
  const sobran = actuales.filter((id) => !especialidadIds.includes(id));
  const nuevas = especialidadIds.filter((id) => !actuales.includes(id));
  if (sobran.length > 0) {
    await tx.delete(profesionalEspecialidad)
      .where(scoped(profesionalEspecialidad.organizationId, organizationId,
        eq(profesionalEspecialidad.profesionalId, profesionalId),
        inArray(profesionalEspecialidad.especialidadId, sobran)));
  }
  if (nuevas.length > 0) {
    await tx.insert(profesionalEspecialidad).values(nuevas.map((especialidadId) => ({
      organizationId,
      profesionalId,
      especialidadId,
      orden: 1 + Math.max(0, ...enlaces.filter((e) => e.especialidadId === especialidadId).map((e) => e.orden)),
      peso: 1,
    })));
  }
}

async function activosEnLimite(db: Db, organizationId: string): Promise<boolean> {
  const { profesional } = schema;
  const [fila] = await db
    .select({ n: count() })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.activo, true)));
  return (fila?.n ?? 0) >= LIMITES_075.porCatalogo;
}

/** Citas reales, agendadas y por venir de este profesional. */
async function citasPorVenir(db: Db, organizationId: string, profesionalId: string): Promise<number> {
  const { booking } = schema;
  const [fila] = await db
    .select({ n: count() })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "session"),
      eq(booking.status, "agendada"), eq(booking.isTest, false),
      gt(booking.scheduledAt, new Date())));
  return fila?.n ?? 0;
}

/** Traduce el 23505 del índice que saltó. */
function falloDeUnicidad(err: unknown): ResultadoProfesional | null {
  if (!esViolacionUnica(err)) return null;
  return falla(restriccionViolada(err) === "profesional_org_member_uq" ? "cuenta_en_uso" : "duplicado");
}

export async function crearProfesional(
  actor: SessionContext,
  datos: DatosProfesionalNuevo
): Promise<ResultadoProfesional> {
  const { organizationId } = actor;
  const { profesional, profesionalServicioExcluido } = schema;
  const memberId = datos.memberId ?? null;
  const excluidos = datos.serviciosExcluidos ?? [];
  if (memberId !== null && !tieneCapacidad(actor.role, "equipo.editar")) return falla("forbidden");
  try {
    return await getDb().transaction(async (tx) => {
      if (await activosEnLimite(tx, organizationId)) return falla("limite");
      if (memberId !== null && !(await cuentaValida(tx, organizationId, memberId))) return falla("cuenta_invalida");
      if (!(await especialidadesValidas(tx, organizationId, datos.especialidadIds))) return falla("especialidad_invalida");
      if (!(await serviciosValidos(tx, organizationId, excluidos))) return falla("servicio_invalido");

      const id = newId("profesional");
      await tx.insert(profesional).values({
        id, organizationId, nombre: datos.nombre, orden: datos.orden ?? 0, memberId,
      });
      if (datos.especialidadIds.length > 0) await guardarEspecialidades(tx, organizationId, id, datos.especialidadIds);
      if (excluidos.length > 0) {
        await tx.insert(profesionalServicioExcluido).values(
          excluidos.map((servicioId) => ({ organizationId, profesionalId: id, servicioId }))
        );
      }
      const [dto] = await cargar(tx, organizationId, { incluirInactivos: true, id });
      return { ok: true, profesional: dto! } satisfies ResultadoProfesional;
    });
  } catch (err) {
    const fallo = falloDeUnicidad(err);
    if (fallo) return fallo;
    throw err;
  }
}

/** Desactivar es `editarProfesional` con `activo: false`. */
export async function editarProfesional(
  actor: SessionContext,
  id: string,
  cambios: CambiosProfesional
): Promise<ResultadoProfesional> {
  const { organizationId } = actor;
  const { profesional, profesionalServicioExcluido, contact } = schema;
  // Se publica DESPUÉS de confirmar la transacción: antes, una pantalla podría leer el estado viejo.
  let solicitudRetirada = false;
  try {
    const resultado: ResultadoProfesional = await getDb().transaction(async (tx) => {
      const [actual] = await tx
        .select({ activo: profesional.activo, memberId: profesional.memberId })
        .from(profesional)
        .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, id)))
        .limit(1);
      if (!actual) return falla("not_found");

      const cambiaCuenta = cambios.memberId !== undefined && cambios.memberId !== actual.memberId;
      if (cambiaCuenta) {
        if (!tieneCapacidad(actor.role, "equipo.editar")) return falla("forbidden");
        if (cambios.memberId && !(await cuentaValida(tx, organizationId, cambios.memberId))) {
          return falla("cuenta_invalida");
        }
      }
      if (cambios.especialidadIds && !(await especialidadesValidas(tx, organizationId, cambios.especialidadIds))) {
        return falla("especialidad_invalida");
      }
      if (cambios.serviciosExcluidos && !(await serviciosValidos(tx, organizationId, cambios.serviciosExcluidos))) {
        return falla("servicio_invalido");
      }

      const desactiva = cambios.activo === false && actual.activo;
      const activa = cambios.activo === true && !actual.activo;
      if (activa && (await activosEnLimite(tx, organizationId))) return falla("limite");
      if (desactiva && !cambios.confirmarConCitas) {
        const citas = await citasPorVenir(tx, organizationId, id);
        if (citas > 0) return { ok: false, error: "con_citas", citas };
      }

      const cambiosFila: Partial<typeof profesional.$inferInsert> = { updatedAt: new Date() };
      if (cambios.nombre !== undefined) cambiosFila.nombre = cambios.nombre;
      if (cambios.orden !== undefined) cambiosFila.orden = cambios.orden;
      if (cambios.activo !== undefined) cambiosFila.activo = cambios.activo;
      if (cambiaCuenta) cambiosFila.memberId = cambios.memberId ?? null;
      await tx.update(profesional).set(cambiosFila)
        .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, id)));

      if (cambios.especialidadIds) await guardarEspecialidades(tx, organizationId, id, cambios.especialidadIds);
      if (cambios.serviciosExcluidos) {
        await tx.delete(profesionalServicioExcluido)
          .where(scoped(profesionalServicioExcluido.organizationId, organizationId,
            eq(profesionalServicioExcluido.profesionalId, id)));
        if (cambios.serviciosExcluidos.length > 0) {
          await tx.insert(profesionalServicioExcluido).values(
            cambios.serviciosExcluidos.map((servicioId) => ({ organizationId, profesionalId: id, servicioId }))
          );
        }
      }
      // Quien ya no atiende deja de ser el «habitual» de nadie. Las citas no se tocan.
      if (desactiva) {
        await tx.update(contact).set({ profesionalHabitualId: null })
          .where(scoped(contact.organizationId, organizationId, eq(contact.profesionalHabitualId, id)));
        // Su solicitud de cambio abierta ya no tiene a quién ir: queda retirada y su pendiente resuelto.
        solicitudRetirada = await cerrarSolicitudAbierta(tx, { organizationId, profesionalId: id, userId: actor.userId });
      }
      const [dto] = await cargar(tx, organizationId, { incluirInactivos: true, id });
      return { ok: true, profesional: dto! } satisfies ResultadoProfesional;
    });
    if (solicitudRetirada) avisarPendientes(organizationId);
    return resultado;
  } catch (err) {
    const fallo = falloDeUnicidad(err);
    if (fallo) return fallo;
    throw err;
  }
}
