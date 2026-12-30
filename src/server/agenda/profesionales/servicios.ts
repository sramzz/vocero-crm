/**
 * 075 — Servicios: lo que se agenda, con su duración y lo que exige de quien
 * atiende y de la sala (contrato § 2.6). Las reglas de negocio no lanzan:
 * devuelven un resultado con su código.
 */
import { and, asc, count, eq, inArray, ne } from "drizzle-orm";
import type { z } from "zod";
import {
  atiendeServicio,
  LIMITES_075,
  salaAdmiteServicio,
  type SalaDto,
  type ServicioDto,
} from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { esViolacionUnica, restriccionViolada, type CodigoCatalogo } from "@/server/agenda/profesionales/errores";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import type {
  servicioCrearConCopiaSchema,
  servicioEditarSchema,
} from "@/server/agenda/profesionales/validacion";

export type DatosServicioNuevo = z.infer<typeof servicioCrearConCopiaSchema>;
export type CambiosServicio = z.infer<typeof servicioEditarSchema>;

export type CodigoServicio = Extract<
  CodigoCatalogo,
  | "duplicado" | "especialidad_invalida" | "limite" | "not_found" | "es_predeterminado"
  | "sala_invalida" | "servicio_invalido" | "oculto_predeterminado" | "oculto_al_agente"
>;

export type ResultadoServicio =
  | { ok: true; servicio: ServicioDto }
  | { ok: false; error: CodigoServicio };

type Db = Pick<ReturnType<typeof getDb>, "select">;

const falla = (error: CodigoServicio): ResultadoServicio => ({ ok: false, error });

/**
 * Los avisos de la pantalla (075 § 2.6, 079 § 2.1), calculados sin base sobre
 * los servicios que se le pasan (también los inactivos, si vienen):
 * - `sinProfesional`: los que ningún profesional activo atiende, por
 *   especialidad o porque todos los tienen excluidos (`atiendeServicio`).
 * - `sinSala`: de los que restringen la sala (equipamiento o lista), los que
 *   ninguna sala activa admite. Uno sin restricción no sale nunca.
 * - `sinEspecialidad`: los que no tienen especialidad.
 */
export function avisosDeServicios(entrada: {
  servicios: ServicioDto[];
  profesionales: { activo: boolean; especialidades: { id: string }[]; serviciosExcluidos?: string[] }[];
  salas: SalaDto[];
}): { sinProfesional: string[]; sinSala: string[]; sinEspecialidad: string[] } {
  const activos = entrada.profesionales.filter((p) => p.activo).map((p) => ({
    especialidadIds: p.especialidades.map((e) => e.id),
    serviciosExcluidos: p.serviciosExcluidos,
  }));
  const salasActivas = entrada.salas.filter((s) => s.activa);
  const ids = (servicios: ServicioDto[]) => servicios.map((s) => s.id);
  return {
    sinProfesional: ids(entrada.servicios.filter(
      (s) => !activos.some((p) => atiendeServicio(p, { id: s.id, especialidadId: s.especialidad?.id ?? null }))
    )),
    sinSala: ids(entrada.servicios.filter(
      (s) => (s.equipamientoRequerido !== null || s.salaIds !== null)
        && !salasActivas.some((sala) => salaAdmiteServicio(sala, s))
    )),
    sinEspecialidad: ids(entrada.servicios.filter((s) => s.especialidad === null)),
  };
}

type FilaServicio = {
  id: string;
  nombre: string;
  descripcion: string | null;
  duracionMinutos: number;
  especialidadId: string | null;
  especialidadNombre: string | null;
  equipamientoRequerido: string | null;
  agendablePorAgente: boolean;
  predeterminado: boolean;
  activo: boolean;
  orden: number;
  precioCentavos: number | null;
  sesiones: number | null;
  salaIds: string[] | null;
  ocultoAlAgente: boolean;
};

const columnas = () => {
  const { servicio, especialidad } = schema;
  return {
    id: servicio.id,
    nombre: servicio.nombre,
    descripcion: servicio.descripcion,
    duracionMinutos: servicio.duracionMinutos,
    especialidadId: servicio.especialidadId,
    especialidadNombre: especialidad.nombre,
    equipamientoRequerido: servicio.equipamientoRequerido,
    agendablePorAgente: servicio.agendablePorAgente,
    predeterminado: servicio.predeterminado,
    activo: servicio.activo,
    orden: servicio.orden,
    precioCentavos: servicio.precioCentavos,
    sesiones: servicio.sesiones,
    salaIds: servicio.salaIds,
    ocultoAlAgente: servicio.ocultoAlAgente,
  };
};

const conEspecialidad = () =>
  and(
    eq(schema.especialidad.organizationId, schema.servicio.organizationId),
    eq(schema.especialidad.id, schema.servicio.especialidadId)
  );

function aDto(f: FilaServicio): ServicioDto {
  return {
    id: f.id,
    nombre: f.nombre,
    descripcion: f.descripcion,
    duracionMinutos: f.duracionMinutos,
    especialidad: f.especialidadId
      ? { id: f.especialidadId, nombre: f.especialidadNombre ?? "" }
      : null,
    equipamientoRequerido: f.equipamientoRequerido,
    agendablePorAgente: f.agendablePorAgente,
    predeterminado: f.predeterminado,
    activo: f.activo,
    orden: f.orden,
    precioCentavos: f.precioCentavos,
    sesiones: f.sesiones,
    salaIds: f.salaIds,
    ocultoAlAgente: f.ocultoAlAgente,
  };
}

/** Por `orden` y nombre. Sin `incluirInactivos`, solo los activos. */
export async function listarServicios(
  organizationId: string,
  opciones: { incluirInactivos: boolean }
): Promise<ServicioDto[]> {
  const { servicio, especialidad } = schema;
  const filas = await getDb()
    .select(columnas())
    .from(servicio)
    .leftJoin(especialidad, conEspecialidad())
    .where(scoped(servicio.organizationId, organizationId,
      opciones.incluirInactivos ? undefined : eq(servicio.activo, true)))
    .orderBy(asc(servicio.orden), asc(servicio.nombre), asc(servicio.id));
  return filas.map(aDto);
}

/** El que se agenda cuando no está claro qué necesita la persona: el activo marcado, o null. */
export async function servicioPredeterminado(organizationId: string): Promise<ServicioDto | null> {
  const { servicio, especialidad } = schema;
  const [fila] = await getDb()
    .select(columnas())
    .from(servicio)
    .leftJoin(especialidad, conEspecialidad())
    .where(scoped(servicio.organizationId, organizationId,
      eq(servicio.predeterminado, true), eq(servicio.activo, true)))
    .limit(1);
  return fila ? aDto(fila) : null;
}

async function especialidadExiste(db: Db, organizationId: string, id: string): Promise<boolean> {
  const { especialidad } = schema;
  const [fila] = await db
    .select({ id: especialidad.id })
    .from(especialidad)
    .where(scoped(especialidad.organizationId, organizationId, eq(especialidad.id, id)))
    .limit(1);
  return !!fila;
}

/** 079 — ¿Todas esas salas son de la organización y están activas? */
async function salasActivas(db: Db, organizationId: string, ids: string[]): Promise<boolean> {
  const { sala } = schema;
  const filas = await db
    .select({ id: sala.id })
    .from(sala)
    .where(scoped(sala.organizationId, organizationId, inArray(sala.id, ids), eq(sala.activa, true)));
  const existen = new Set(filas.map((f) => f.id));
  return ids.every((id) => existen.has(id));
}

/** 079 — Una lista vacía es «en cualquiera», como no tener lista. */
const listaDeSalas = (ids: string[] | null | undefined): string[] | null => (ids?.length ? ids : null);

/**
 * 079 § 2.1 — Lo que un servicio oculto al agente no puede ser, con el estado
 * en que quedaría: ni el de por defecto, ni uno que el agente agende. Ocultarlo
 * en la misma petición manda sobre `agendablePorAgente`: queda en `false`.
 */
function falloDeOculto(
  queda: { ocultoAlAgente: boolean; predeterminado: boolean },
  pedido: { ocultoAlAgente?: boolean; agendablePorAgente?: boolean }
): "oculto_predeterminado" | "oculto_al_agente" | null {
  if (!queda.ocultoAlAgente) return null;
  if (queda.predeterminado) return "oculto_predeterminado";
  return pedido.agendablePorAgente === true && pedido.ocultoAlAgente !== true ? "oculto_al_agente" : null;
}

/** Lo que rechazó la base y el catálogo sabe explicar; null ⇒ es otro error. */
function falloDeLaBase(err: unknown): CodigoServicio | null {
  if (esViolacionUnica(err)) return "duplicado";
  return restriccionViolada(err) === "servicio_oculto_ck" ? "oculto_predeterminado" : null;
}

async function activosEnLimite(db: Db, organizationId: string): Promise<boolean> {
  const { servicio } = schema;
  const [fila] = await db
    .select({ n: count() })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, eq(servicio.activo, true)));
  return (fila?.n ?? 0) >= LIMITES_075.porCatalogo;
}

/**
 * ¿El negocio agenda por profesional? Todavía no existe
 * `settings.agendarPorProfesional` (llega en la T26): se lee la columna directo.
 */
async function modoPorProfesionalEncendido(db: Db, organizationId: string): Promise<boolean> {
  if (!profesionalesEnabled()) return false;
  const { calendarSettings } = schema;
  const [fila] = await db
    .select({ agendarPorProfesional: calendarSettings.agendarPorProfesional })
    .from(calendarSettings)
    .where(scoped(calendarSettings.organizationId, organizationId))
    .limit(1);
  return fila?.agendarPorProfesional === true;
}

const textoONulo = (valor: string | null | undefined): string | null => {
  const recortado = valor?.trim();
  return recortado ? recortado : null;
};

export async function crearServicio(
  organizationId: string,
  datos: DatosServicioNuevo
): Promise<ResultadoServicio> {
  const { servicio, profesionalServicioExcluido } = schema;
  try {
    return await getDb().transaction(async (tx) => {
      if (datos.especialidadId && !(await especialidadExiste(tx, organizationId, datos.especialidadId))) {
        return falla("especialidad_invalida");
      }
      const ocultoAlAgente = datos.ocultoAlAgente ?? false;
      const fallo = falloDeOculto({ ocultoAlAgente, predeterminado: datos.predeterminado ?? false }, datos);
      if (fallo) return falla(fallo);
      const salaIds = listaDeSalas(datos.salaIds);
      if (salaIds && !(await salasActivas(tx, organizationId, salaIds))) return falla("sala_invalida");
      if (datos.copiarExclusionesDe) {
        const [original] = await tx.select({ id: servicio.id }).from(servicio)
          .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, datos.copiarExclusionesDe))).limit(1);
        if (!original) return falla("servicio_invalido");
      }
      if (await activosEnLimite(tx, organizationId)) return falla("limite");
      if (datos.predeterminado) {
        await tx.update(servicio).set({ predeterminado: false })
          .where(scoped(servicio.organizationId, organizationId, eq(servicio.predeterminado, true)));
      }
      const [fila] = await tx.insert(servicio).values({
        id: newId("servicio"),
        organizationId,
        nombre: datos.nombre,
        descripcion: textoONulo(datos.descripcion),
        duracionMinutos: datos.duracionMinutos,
        especialidadId: datos.especialidadId ?? null,
        equipamientoRequerido: textoONulo(datos.equipamientoRequerido),
        agendablePorAgente: ocultoAlAgente ? false : (datos.agendablePorAgente ?? true),
        predeterminado: datos.predeterminado ?? false,
        orden: datos.orden ?? 0,
        precioCentavos: datos.precioCentavos ?? null,
        sesiones: datos.sesiones ?? null,
        salaIds,
        ocultoAlAgente,
      }).returning();
      // Al duplicar, la copia nace sin los mismos profesionales que el original.
      if (datos.copiarExclusionesDe) {
        const excluidos = await tx.select({ profesionalId: profesionalServicioExcluido.profesionalId })
          .from(profesionalServicioExcluido)
          .where(scoped(profesionalServicioExcluido.organizationId, organizationId,
            eq(profesionalServicioExcluido.servicioId, datos.copiarExclusionesDe)));
        if (excluidos.length) {
          await tx.insert(profesionalServicioExcluido).values(
            excluidos.map((x) => ({ organizationId, profesionalId: x.profesionalId, servicioId: fila!.id }))
          );
        }
      }
      const [conNombre] = datos.especialidadId
        ? await tx.select({ nombre: schema.especialidad.nombre }).from(schema.especialidad)
          .where(scoped(schema.especialidad.organizationId, organizationId,
            eq(schema.especialidad.id, datos.especialidadId))).limit(1)
        : [];
      return {
        ok: true,
        servicio: aDto({ ...fila!, especialidadNombre: conNombre?.nombre ?? null }),
      } satisfies ResultadoServicio;
    });
  } catch (err) {
    const codigo = falloDeLaBase(err);
    if (codigo) return falla(codigo);
    throw err;
  }
}

/** Desactivar es `editarServicio` con `activo: false`. */
export async function editarServicio(
  organizationId: string,
  id: string,
  cambios: CambiosServicio
): Promise<ResultadoServicio> {
  const { servicio, especialidad } = schema;
  try {
    return await getDb().transaction(async (tx) => {
      const [actual] = await tx
        .select(columnas())
        .from(servicio)
        .leftJoin(especialidad, conEspecialidad())
        .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, id)))
        .limit(1);
      if (!actual) return falla("not_found");

      if (cambios.especialidadId && !(await especialidadExiste(tx, organizationId, cambios.especialidadId))) {
        return falla("especialidad_invalida");
      }
      const ocultoAlAgente = cambios.ocultoAlAgente ?? actual.ocultoAlAgente;
      const fallo = falloDeOculto(
        { ocultoAlAgente, predeterminado: cambios.predeterminado ?? actual.predeterminado }, cambios
      );
      if (fallo) return falla(fallo);
      const salaIds = listaDeSalas(cambios.salaIds);
      if (salaIds && !(await salasActivas(tx, organizationId, salaIds))) return falla("sala_invalida");
      const eraPredeterminado = actual.predeterminado && actual.activo;
      const quedaPredeterminado = (cambios.predeterminado ?? actual.predeterminado)
        && (cambios.activo ?? actual.activo);
      if (eraPredeterminado && !quedaPredeterminado
        && (await modoPorProfesionalEncendido(tx, organizationId))) {
        return falla("es_predeterminado");
      }
      if (cambios.activo === true && !actual.activo && (await activosEnLimite(tx, organizationId))) {
        return falla("limite");
      }
      // Nunca dos servicios activos con `predeterminado`: primero se desmarca el anterior.
      if (quedaPredeterminado && !eraPredeterminado) {
        await tx.update(servicio).set({ predeterminado: false })
          .where(scoped(servicio.organizationId, organizationId, eq(servicio.predeterminado, true), ne(servicio.id, id)));
      }

      const cambiosFila: Partial<typeof servicio.$inferInsert> = { updatedAt: new Date() };
      if (cambios.nombre !== undefined) cambiosFila.nombre = cambios.nombre;
      if (cambios.duracionMinutos !== undefined) cambiosFila.duracionMinutos = cambios.duracionMinutos;
      if (cambios.descripcion !== undefined) cambiosFila.descripcion = textoONulo(cambios.descripcion);
      if (cambios.especialidadId !== undefined) cambiosFila.especialidadId = cambios.especialidadId;
      if (cambios.equipamientoRequerido !== undefined) {
        cambiosFila.equipamientoRequerido = textoONulo(cambios.equipamientoRequerido);
      }
      if (cambios.agendablePorAgente !== undefined) cambiosFila.agendablePorAgente = cambios.agendablePorAgente;
      if (cambios.predeterminado !== undefined) cambiosFila.predeterminado = cambios.predeterminado;
      if (cambios.activo !== undefined) cambiosFila.activo = cambios.activo;
      if (cambios.orden !== undefined) cambiosFila.orden = cambios.orden;
      if (cambios.precioCentavos !== undefined) cambiosFila.precioCentavos = cambios.precioCentavos;
      if (cambios.sesiones !== undefined) cambiosFila.sesiones = cambios.sesiones;
      if (cambios.salaIds !== undefined) cambiosFila.salaIds = salaIds;
      if (cambios.ocultoAlAgente !== undefined) cambiosFila.ocultoAlAgente = ocultoAlAgente;
      // Lo que no se le nombra al agente, el agente no lo agenda.
      if (ocultoAlAgente) cambiosFila.agendablePorAgente = false;
      await tx.update(servicio).set(cambiosFila)
        .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, id)));

      const [nuevo] = await tx
        .select(columnas())
        .from(servicio)
        .leftJoin(especialidad, conEspecialidad())
        .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, id)))
        .limit(1);
      return { ok: true, servicio: aDto(nuevo ?? actual) } satisfies ResultadoServicio;
    });
  } catch (err) {
    const codigo = falloDeLaBase(err);
    if (codigo) return falla(codigo);
    throw err;
  }
}
