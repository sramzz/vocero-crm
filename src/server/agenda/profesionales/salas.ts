/**
 * 075 — Salas: dónde se atiende (contrato § 2.5). Pertenecen a una sede. Las
 * reglas de negocio no lanzan: devuelven un resultado con su código.
 */
import { and, asc, count, eq, gt } from "drizzle-orm";
import type { z } from "zod";
import { LIMITES_075, type SalaDto } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { esViolacionUnica, type CodigoCatalogo } from "@/server/agenda/profesionales/errores";
import {
  normalizarEquipamiento,
  type salaCrearSchema,
  type salaEditarSchema,
} from "@/server/agenda/profesionales/validacion";

export type DatosSalaNueva = z.infer<typeof salaCrearSchema>;
export type CambiosSala = z.infer<typeof salaEditarSchema>;

export type ResultadoSala =
  | { ok: true; sala: SalaDto }
  | { ok: false; error: Exclude<CodigoCatalogo, "con_citas"> }
  | { ok: false; error: "con_citas"; citas: number };

type Db = Pick<ReturnType<typeof getDb>, "select">;

const falla = (error: Exclude<CodigoCatalogo, "con_citas">): ResultadoSala => ({ ok: false, error });

const columnas = () => {
  const { sala, sede } = schema;
  return {
    id: sala.id,
    sedeId: sala.sedeId,
    sedeNombre: sede.nombre,
    nombre: sala.nombre,
    orden: sala.orden,
    equipamiento: sala.equipamiento,
    limpiezaMinutos: sala.limpiezaMinutos,
    activa: sala.activa,
  };
};

/** La sede de la sala, dentro de la misma organización. */
const enSede = () =>
  and(eq(schema.sede.organizationId, schema.sala.organizationId), eq(schema.sede.id, schema.sala.sedeId));

function aDto(f: SalaDto): SalaDto {
  return {
    id: f.id,
    sedeId: f.sedeId,
    sedeNombre: f.sedeNombre,
    nombre: f.nombre,
    orden: f.orden,
    equipamiento: f.equipamiento,
    limpiezaMinutos: f.limpiezaMinutos,
    activa: f.activa,
  };
}

/** Por sede, `orden` y nombre. Sin `incluirInactivas`, solo las activas. */
export async function listarSalas(
  organizationId: string,
  opciones: { incluirInactivas: boolean }
): Promise<SalaDto[]> {
  const { sala, sede } = schema;
  const filas = await getDb()
    .select(columnas())
    .from(sala)
    .innerJoin(sede, enSede())
    .where(scoped(sala.organizationId, organizationId,
      opciones.incluirInactivas ? undefined : eq(sala.activa, true)))
    .orderBy(asc(sede.nombre), asc(sala.orden), asc(sala.nombre), asc(sala.id));
  return filas.map(aDto);
}

/** Una sala de la organización, o null. */
export async function obtenerSala(organizationId: string, id: string): Promise<SalaDto | null> {
  const { sala, sede } = schema;
  const [fila] = await getDb()
    .select(columnas())
    .from(sala)
    .innerJoin(sede, enSede())
    .where(scoped(sala.organizationId, organizationId, eq(sala.id, id)))
    .limit(1);
  return fila ? aDto(fila) : null;
}

async function activasEnLimite(db: Db, organizationId: string): Promise<boolean> {
  const { sala } = schema;
  const [fila] = await db
    .select({ n: count() })
    .from(sala)
    .where(scoped(sala.organizationId, organizationId, eq(sala.activa, true)));
  return (fila?.n ?? 0) >= LIMITES_075.porCatalogo;
}

/** Citas reales, agendadas y por venir en esta sala. */
async function citasPorVenir(db: Db, organizationId: string, salaId: string): Promise<number> {
  const { booking } = schema;
  const [fila] = await db
    .select({ n: count() })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.salaId, salaId), eq(booking.kind, "session"),
      eq(booking.status, "agendada"), eq(booking.isTest, false),
      gt(booking.scheduledAt, new Date())));
  return fila?.n ?? 0;
}

export async function crearSala(organizationId: string, datos: DatosSalaNueva): Promise<ResultadoSala> {
  const { sala, sede } = schema;
  try {
    return await getDb().transaction(async (tx) => {
      // La sede existe, es de la organización y no está retirada.
      const [laSede] = await tx
        .select({ id: sede.id, nombre: sede.nombre, retiradaAt: sede.retiradaAt })
        .from(sede)
        .where(scoped(sede.organizationId, organizationId, eq(sede.id, datos.sedeId)))
        .limit(1);
      if (!laSede || laSede.retiradaAt) return falla("sede_invalida");
      if (await activasEnLimite(tx, organizationId)) return falla("limite");

      const [fila] = await tx.insert(sala).values({
        id: newId("sala"),
        organizationId,
        sedeId: datos.sedeId,
        nombre: datos.nombre,
        orden: datos.orden ?? 0,
        equipamiento: normalizarEquipamiento(datos.equipamiento ?? []),
        limpiezaMinutos: datos.limpiezaMinutos ?? null,
      }).returning();
      return { ok: true, sala: aDto({ ...fila!, sedeNombre: laSede.nombre }) } satisfies ResultadoSala;
    });
  } catch (err) {
    if (esViolacionUnica(err)) return falla("duplicada");
    throw err;
  }
}

/** Desactivar es `editarSala` con `activa: false`. */
export async function editarSala(
  organizationId: string,
  id: string,
  cambios: CambiosSala
): Promise<ResultadoSala> {
  const { sala } = schema;
  try {
    return await getDb().transaction(async (tx) => {
      const [actual] = await tx
        .select(columnas())
        .from(sala)
        .innerJoin(schema.sede, enSede())
        .where(scoped(sala.organizationId, organizationId, eq(sala.id, id)))
        .limit(1);
      if (!actual) return falla("not_found");

      const desactiva = cambios.activa === false && actual.activa;
      const activa = cambios.activa === true && !actual.activa;
      if (activa && (await activasEnLimite(tx, organizationId))) return falla("limite");
      if (desactiva && !cambios.confirmarConCitas) {
        const citas = await citasPorVenir(tx, organizationId, id);
        if (citas > 0) return { ok: false, error: "con_citas", citas };
      }

      const cambiosFila: Partial<typeof sala.$inferInsert> = { updatedAt: new Date() };
      if (cambios.nombre !== undefined) cambiosFila.nombre = cambios.nombre;
      if (cambios.orden !== undefined) cambiosFila.orden = cambios.orden;
      if (cambios.equipamiento !== undefined) cambiosFila.equipamiento = normalizarEquipamiento(cambios.equipamiento);
      if (cambios.limpiezaMinutos !== undefined) cambiosFila.limpiezaMinutos = cambios.limpiezaMinutos;
      if (cambios.activa !== undefined) cambiosFila.activa = cambios.activa;
      const [fila] = await tx.update(sala).set(cambiosFila)
        .where(scoped(sala.organizationId, organizationId, eq(sala.id, id)))
        .returning();
      return { ok: true, sala: aDto({ ...(fila ?? actual), sedeNombre: actual.sedeNombre }) } satisfies ResultadoSala;
    });
  } catch (err) {
    if (esViolacionUnica(err)) return falla("duplicada");
    throw err;
  }
}
