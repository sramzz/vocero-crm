/**
 * 075 — Qué profesional, sala y sede tendrá una cita (plan § 6 «reserva.ts»).
 *
 * `resolverRecursos` es lo único que decide los recursos de una cita nueva o
 * movida: valida el servicio y el profesional pedido, busca el hueco exacto
 * con el motor y devuelve lo que la fila de `booking` debe guardar. No escribe
 * nada: la escritura (y el choque de la base, `23P01`) es de `service.ts`.
 */
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  buscarHueco,
  type HuecoProfesional,
} from "@/server/agenda/profesionales/disponibilidad";
import { profesionalesAptos } from "@/server/agenda/profesionales/motor";
import { servicioPredeterminado } from "@/server/agenda/profesionales/servicios";
import { BookingError } from "@/server/agenda/service";
import type { CalendarSettings } from "@/server/agenda/settings";

const MS_POR_MINUTO = 60_000;

export type RecursosDeCita = {
  servicioId: string;
  profesionalId: string;
  salaId: string;
  sedeId: string;
  duracionMinutos: number;
  limpiezaMinutos: number;
  hueco: HuecoProfesional;
};

type ServicioLeido = {
  id: string;
  duracionMinutos: number;
  especialidadId: string | null;
  equipamientoRequerido: string | null;
  agendablePorAgente: boolean;
  activo: boolean;
};

async function leerServicio(
  organizationId: string,
  servicioId: string | null | undefined
): Promise<ServicioLeido> {
  if (!servicioId) {
    const porDefecto = await servicioPredeterminado(organizationId);
    if (!porDefecto) throw new BookingError("invalid", "Falta definir el servicio por defecto.");
    return {
      id: porDefecto.id,
      duracionMinutos: porDefecto.duracionMinutos,
      especialidadId: porDefecto.especialidad?.id ?? null,
      equipamientoRequerido: porDefecto.equipamientoRequerido,
      agendablePorAgente: porDefecto.agendablePorAgente,
      activo: porDefecto.activo,
    };
  }
  const { servicio } = schema;
  const [fila] = await getDb()
    .select({
      id: servicio.id,
      duracionMinutos: servicio.duracionMinutos,
      especialidadId: servicio.especialidadId,
      equipamientoRequerido: servicio.equipamientoRequerido,
      agendablePorAgente: servicio.agendablePorAgente,
      activo: servicio.activo,
    })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, servicioId)))
    .limit(1);
  if (!fila) throw new BookingError("invalid", "Ese servicio no existe.");
  return fila;
}

/** ¿El profesional existe, está activo y hace ese servicio? */
async function profesionalHaceElServicio(
  organizationId: string,
  profesionalId: string,
  servicio: ServicioLeido
): Promise<boolean> {
  const { profesional, profesionalEspecialidad } = schema;
  const db = getDb();
  const [fila] = await db
    .select({ id: profesional.id, nombre: profesional.nombre, orden: profesional.orden, activo: profesional.activo })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, profesionalId)))
    .limit(1);
  if (!fila || !fila.activo) return false;
  const especialidades = await db
    .select({ especialidadId: profesionalEspecialidad.especialidadId })
    .from(profesionalEspecialidad)
    .where(scoped(profesionalEspecialidad.organizationId, organizationId, eq(profesionalEspecialidad.profesionalId, profesionalId)));
  return (
    profesionalesAptos(servicio, [
      { id: fila.id, nombre: fila.nombre, orden: fila.orden, especialidadIds: especialidades.map((e) => e.especialidadId) },
    ]).length > 0
  );
}

/**
 * Qué profesional, sala y sede tendrá la cita. Lanza `BookingError`:
 *  - `invalid` si falta el servicio, no existe o está inactivo;
 *  - `invalid` («Ese servicio lo agenda el personal.») si `porAgente` y el
 *    servicio no es agendable por el agente;
 *  - `invalid` («Ese profesional no hace ese servicio.») si viene
 *    `profesionalId` y no existe, está inactivo o no hace ese servicio
 *    (→ `422 invalid_body`, contrato § 3.2). Se decide ANTES de buscar hueco;
 *  - `slot_taken` si a esa hora ya no hay profesional o sala.
 *
 * Con `profesionalId` el hueco tiene que ser de ESE profesional (no se cambia
 * de doctor en silencio). Sin él, manda la regla M2 pero vale cualquier apto:
 * lo que se confirma es la hora que la persona eligió.
 */
export async function resolverRecursos(input: {
  organizationId: string;
  startUtc: string;
  servicioId: string | null | undefined;
  profesionalId: string | null | undefined;
  sedeId: string | null;
  contactId: string;
  conversationId?: string | null;
  porAgente: boolean;
  excludeBookingId?: string;
  duracionMinutos?: number;
  now?: Date;
  settings: CalendarSettings;
}): Promise<RecursosDeCita> {
  const servicio = await leerServicio(input.organizationId, input.servicioId);
  if (!servicio.activo) throw new BookingError("invalid", "Ese servicio no está disponible.");
  if (input.porAgente && !servicio.agendablePorAgente) {
    throw new BookingError("invalid", "Ese servicio lo agenda el personal.");
  }
  if (
    input.profesionalId &&
    !(await profesionalHaceElServicio(input.organizationId, input.profesionalId, servicio))
  ) {
    throw new BookingError("invalid", "Ese profesional no hace ese servicio.");
  }

  const hueco = await buscarHueco(input.organizationId, input.startUtc, {
    servicioId: servicio.id,
    profesionalId: input.profesionalId ?? null,
    contactId: input.contactId,
    conversationId: input.conversationId ?? null,
    sedeId: input.sedeId,
    cualquierProfesional: true,
    excludeBookingId: input.excludeBookingId,
    duracionMinutos: input.duracionMinutos,
    now: input.now,
    settings: input.settings,
  });
  if (!hueco) throw new BookingError("slot_taken", "Ese horario acaba de ocuparse.");

  // La limpieza de la sala asignada: la suya, o la del negocio si no tiene.
  const { sala } = schema;
  const [laSala] = await getDb()
    .select({ limpiezaMinutos: sala.limpiezaMinutos })
    .from(sala)
    .where(scoped(sala.organizationId, input.organizationId, eq(sala.id, hueco.salaId)))
    .limit(1);

  return {
    servicioId: servicio.id,
    profesionalId: hueco.profesional.id,
    salaId: hueco.salaId,
    sedeId: hueco.sede.id,
    duracionMinutos: Math.round((Date.parse(hueco.endUtc) - Date.parse(hueco.startUtc)) / MS_POR_MINUTO),
    limpiezaMinutos: laSala?.limpiezaMinutos ?? input.settings.bufferMinutes,
    hueco,
  };
}
