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
import { atiendeServicio, salaAdmiteServicio } from "@/lib/agenda-profesionales";
import { dayIsoInTz } from "@/lib/time/slots";
import { leerAtencion } from "@/server/agenda/profesionales/atencion";
import { cargarEntrada } from "@/server/agenda/profesionales/carga";
import { tomarTurnoDeAgenda } from "@/server/agenda/profesionales/turno";
import {
  buscarHueco,
  type HuecoProfesional,
} from "@/server/agenda/profesionales/disponibilidad";
import {
  estaLibre,
  profesionalesAptos,
  reservadaParaOtro,
  ventanasDelDia,
  type EntradaMotor,
} from "@/server/agenda/profesionales/motor";
import { obtenerSala } from "@/server/agenda/profesionales/salas";
import { servicioPredeterminado } from "@/server/agenda/profesionales/servicios";
import { publish } from "@/server/events/bus";
import { BookingError, sincronizarTituloDeCita } from "@/server/agenda/service";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";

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
  salaIds: string[] | null;
  agendablePorAgente: boolean;
  ocultoAlAgente: boolean;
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
      salaIds: porDefecto.salaIds,
      agendablePorAgente: porDefecto.agendablePorAgente,
      ocultoAlAgente: porDefecto.ocultoAlAgente,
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
      salaIds: servicio.salaIds,
      agendablePorAgente: servicio.agendablePorAgente,
      ocultoAlAgente: servicio.ocultoAlAgente,
      activo: servicio.activo,
    })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, eq(servicio.id, servicioId)))
    .limit(1);
  if (!fila) throw new BookingError("invalid", "Ese servicio no existe.");
  return fila;
}

/** ¿El profesional existe, está activo y atiende ese servicio? (079: también mira lo que tiene excluido.) */
async function profesionalHaceElServicio(
  organizationId: string,
  profesionalId: string,
  servicio: ServicioLeido
): Promise<boolean> {
  const atencion = await leerAtencion(organizationId, profesionalId);
  return atencion !== null && atiendeServicio(atencion, servicio);
}

/**
 * Qué profesional, sala y sede tendrá la cita. Lanza `BookingError`:
 *  - `invalid` si falta el servicio, no existe o está inactivo;
 *  - `invalid` («Ese servicio no existe.») si `porAgente` y está oculto al
 *    agente (079);
 *  - `invalid` («Ese servicio lo agenda el personal.») si `porAgente` y el
 *    servicio no es agendable por el agente;
 *  - `invalid` («Ese profesional no hace ese servicio.») si viene
 *    `profesionalId` y no existe, está inactivo o no hace ese servicio
 *    (→ `422 invalid_body`, contrato § 3.2). Se decide ANTES de buscar hueco;
 *  - `invalid` («Esa sala no existe.») si viene `salaId` y no existe, está
 *    inactiva o es de otra organización (080);
 *  - `slot_taken` si a esa hora ya no hay profesional o sala. Si lo que falla
 *    es solo la sala pedida, el mensaje lo dice (080 G9).
 *
 * Con `profesionalId` el hueco tiene que ser de ESE profesional (no se cambia
 * de doctor en silencio). Sin él, manda la regla M2 pero vale cualquier apto:
 * lo que se confirma es la hora que la persona eligió. `salaId` es un filtro
 * más del motor: la sala que se guarda la elige siempre él (080 R1).
 */
export async function resolverRecursos(input: {
  organizationId: string;
  startUtc: string;
  servicioId: string | null | undefined;
  profesionalId: string | null | undefined;
  /** 080 — La sala que eligió la persona que agenda. */
  salaId?: string | null;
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
  // 079 AN2 — Antes que la de abajo: uno oculto tampoco lo agenda el agente, y
  // «lo agenda el personal» le diría que existe.
  if (input.porAgente && servicio.ocultoAlAgente) throw new BookingError("invalid", "Ese servicio no existe.");
  if (input.porAgente && !servicio.agendablePorAgente) {
    throw new BookingError("invalid", "Ese servicio lo agenda el personal.");
  }
  if (
    input.profesionalId &&
    !(await profesionalHaceElServicio(input.organizationId, input.profesionalId, servicio))
  ) {
    throw new BookingError("invalid", "Ese profesional no hace ese servicio.");
  }

  if (input.salaId && !(await obtenerSala(input.organizationId, input.salaId))?.activa) {
    throw new BookingError("invalid", "Esa sala no existe.");
  }

  const consulta = {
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
  };
  const hueco = await buscarHueco(input.organizationId, input.startUtc, {
    ...consulta, ...(input.salaId ? { salaId: input.salaId } : {}),
  });
  if (!hueco) {
    const enOtraSala = input.salaId ? await buscarHueco(input.organizationId, input.startUtc, consulta) : null;
    throw new BookingError(
      "slot_taken",
      enOtraSala ? "Esa sala no se puede usar a esa hora." : "Ese horario acaba de ocuparse."
    );
  }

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

// ─── Reasignar (T41) ────────────────────────────────────────────────────────

/** Lo que `quienesPueden` necesita de la cita que se reasigna. */
export type CitaAReasignar = {
  scheduledAt: Date;
  duracionMinutos: number;
  sedeId: string | null;
  profesionalId: string | null;
  salaId: string | null;
};

/** Lo que `quienesPueden` lee de la entrada del motor (cargada SIN la propia cita). */
export type EntradaDeReasignacion = Pick<
  EntradaMotor,
  | "servicio"
  | "profesionales"
  | "franjas"
  | "salas"
  | "ocupadoProfesional"
  | "ocupadoSala"
  | "reservasSala"
  | "cierres"
  | "horarioNegocio"
  | "timezone"
>;

/**
 * Quién y dónde puede atender esa cita a SU hora. PURA: mismas reglas que el
 * motor, pero sobre un instante fijo y sin el aviso mínimo (la cita ya existe).
 *
 * - Profesionales: aptos para el servicio, distintos del actual, con un tramo
 *   —una franja de esa sede que admite el servicio, recortada al horario del
 *   negocio— que contenga la cita ENTERA, y libres a esa hora (ni citas, ni
 *   ausencias, ni un cierre general). La cita conserva su sala: no puede estar
 *   reservada para otro, y si el tramo es una fecha con consultorio fijo tiene
 *   que ser ese (078 K3).
 * - Salas: de la sede de la cita, distintas de la actual, que admiten el
 *   servicio (su lista y su equipamiento, 079) y libres durante la cita MÁS su propia limpieza
 *   (`ocupadoSala` ya trae la limpieza de las demás sumada a su fin), sin una
 *   reserva de otro profesional en ese rato (078 K3).
 *
 * Una cita sin sede (de antes de la 075) no tiene a quién ofrecerle nada. La
 * salida va en el orden del motor: por `orden` y luego por id.
 */
export function quienesPueden(
  entrada: EntradaDeReasignacion,
  cita: CitaAReasignar
): { profesionalIds: string[]; salaIds: string[] } {
  const sinNadie = { profesionalIds: [], salaIds: [] };
  if (cita.sedeId === null || !(cita.duracionMinutos > 0)) return sinNadie;
  const inicioMs = cita.scheduledAt.getTime();
  const finMs = inicioMs + cita.duracionMinutos * MS_POR_MINUTO;
  const porOrden = <T extends { orden: number; id: string }>(a: T, b: T) =>
    a.orden - b.orden || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // 078 — Hasta cuándo retiene la cita su propia sala (con la limpieza).
  const limpiezaMinutos = entrada.salas.find((s) => s.id === cita.salaId)?.limpiezaMinutos ?? 0;
  const finSalaMs = finMs + limpiezaMinutos * MS_POR_MINUTO;
  const reservasDeSuSala = cita.salaId === null ? undefined : entrada.reservasSala?.[cita.salaId];

  const dia = dayIsoInTz(cita.scheduledAt, entrada.timezone);
  const cierreGeneral = !estaLibre(entrada.cierres, inicioMs, finMs);
  const profesionalIds = cierreGeneral
    ? []
    : profesionalesAptos(entrada.servicio, entrada.profesionales)
        .filter((p) => p.id !== cita.profesionalId)
        .filter((p) =>
          ventanasDelDia({
            diaISO: dia,
            timezone: entrada.timezone,
            servicioId: entrada.servicio.id,
            franjas: entrada.franjas.filter((f) => f.profesionalId === p.id),
            horarioNegocio: entrada.horarioNegocio,
          }).some((t) => t.sedeId === cita.sedeId && t.desdeMs <= inicioMs && finMs <= t.hastaMs
            && (t.salaId === null || t.salaId === cita.salaId))
        )
        .filter((p) => !reservadaParaOtro(reservasDeSuSala, p.id, inicioMs, finSalaMs))
        .filter((p) => estaLibre(entrada.ocupadoProfesional[p.id] ?? [], inicioMs, finMs))
        .sort(porOrden)
        .map((p) => p.id);

  const salaIds = entrada.salas
    .filter((s) => s.sedeId === cita.sedeId && s.id !== cita.salaId)
    .filter((s) => salaAdmiteServicio(s, entrada.servicio))
    .filter((s) => estaLibre(entrada.ocupadoSala[s.id] ?? [], inicioMs, finMs + s.limpiezaMinutos * MS_POR_MINUTO))
    .filter((s) =>
      !reservadaParaOtro(entrada.reservasSala?.[s.id], cita.profesionalId, inicioMs, finMs + s.limpiezaMinutos * MS_POR_MINUTO))
    .sort(porOrden)
    .map((s) => s.id);

  return { profesionalIds, salaIds };
}

type CitaLeida = typeof schema.booking.$inferSelect;

async function leerCita(organizationId: string, bookingId: string): Promise<CitaLeida> {
  const { booking } = schema;
  const [fila] = await getDb()
    .select()
    .from(booking)
    .where(scoped(booking.organizationId, organizationId, eq(booking.id, bookingId)))
    .limit(1);
  if (!fila) throw new BookingError("not_found", "La cita no existe");
  return fila;
}

type OpcionesCalculadas = {
  profesionales: { id: string; nombre: string }[];
  salas: { id: string; nombre: string; limpiezaMinutos: number }[];
};

/**
 * Las opciones de una cita ya leída: carga el día de la cita sin la propia cita.
 *
 * Con `destino` (078 K3) cada lista se mira con lo OTRO que también cambia:
 * los profesionales para la sala de destino y las salas para el profesional de
 * destino. Al cambiar los dos a la vez, validar cada uno contra lo que la cita
 * tiene hoy dejaba a un doctor en el consultorio reservado de otro.
 */
async function opcionesDe(
  organizationId: string,
  fila: CitaLeida,
  destino: { profesionalId?: string; salaId?: string } = {}
): Promise<OpcionesCalculadas> {
  const vacio: OpcionesCalculadas = { profesionales: [], salas: [] };
  // Una cita de antes de la 075 no tiene servicio: el motor no sabe qué ofrecerle.
  if (!fila.servicioId) return vacio;
  const settings = await getSettings(organizationId);
  const dia = dayIsoInTz(fila.scheduledAt, settings.timezone);
  const cargada = await cargarEntrada(organizationId, {
    servicioId: fila.servicioId,
    fromISO: dia,
    toISO: dia,
    now: new Date(),
    settings,
    excludeBookingId: fila.id,
  });
  if (cargada === null) return vacio;

  const cita: CitaAReasignar = {
    scheduledAt: fila.scheduledAt,
    duracionMinutos: fila.durationMinutes,
    sedeId: fila.sedeId,
    profesionalId: fila.profesionalId,
    salaId: fila.salaId,
  };
  const { profesionalIds } = quienesPueden(cargada.entrada, { ...cita, salaId: destino.salaId ?? cita.salaId });
  const { salaIds } = quienesPueden(cargada.entrada, { ...cita, profesionalId: destino.profesionalId ?? cita.profesionalId });
  const profesionales = profesionalIds.map((id) => ({ id, nombre: cargada.nombres.profesional[id] ?? "" }));
  if (salaIds.length === 0) return { profesionales, salas: [] };

  const { sala } = schema;
  const nombres = await getDb()
    .select({ id: sala.id, nombre: sala.nombre })
    .from(sala)
    .where(scoped(sala.organizationId, organizationId));
  const nombreDe = new Map(nombres.map((n) => [n.id, n.nombre]));
  const salas = salaIds.map((id) => ({
    id,
    nombre: nombreDe.get(id) ?? "",
    limpiezaMinutos: cargada.entrada.salas.find((s) => s.id === id)?.limpiezaMinutos ?? 0,
  }));
  return { profesionales, salas };
}

/** Quién y dónde puede atender esa cita a su hora (para los selectores). */
export async function opcionesDeReasignacion(
  organizationId: string,
  bookingId: string
): Promise<{ profesionales: { id: string; nombre: string }[]; salas: { id: string; nombre: string }[] }> {
  const opciones = await opcionesDe(organizationId, await leerCita(organizationId, bookingId));
  return {
    profesionales: opciones.profesionales,
    salas: opciones.salas.map(({ id, nombre }) => ({ id, nombre })),
  };
}

/** 23P01 (exclusión) o 40P01 (deadlock entre las dos restricciones): la escritura no dejó nada. */
function esChoque(err: unknown): boolean {
  const codigoDe = (e: unknown) =>
    typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  const causa = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  return [codigoDe(err), codigoDe(causa)].some((c) => c === "23P01" || c === "40P01");
}

/**
 * Pasa una cita a otro profesional o a otra sala, a la MISMA hora.
 *
 * El destino tiene que estar entre las opciones de la cita: si no, o si la
 * base lo rechaza por choque, `slot_taken` (no se cambia a otro en silencio).
 * Lo que ya tiene la cita no cuenta como cambio. Si cambia solo el
 * profesional, la sala se conserva; si cambia la sala, la cita toma su
 * limpieza. `scheduled_at` y la duración no se tocan. Al final se pone al día
 * el título del evento del calendario (`sincronizarTituloDeCita`, T61).
 */
export async function reasignarCita(input: {
  organizationId: string;
  bookingId: string;
  profesionalId?: string;
  salaId?: string;
}): Promise<{ booking: typeof schema.booking.$inferSelect; profesionalAnterior: string | null }> {
  const { organizationId, bookingId } = input;
  const fila = await leerCita(organizationId, bookingId);
  if (fila.kind !== "session" || fila.status !== "agendada") {
    throw new BookingError("invalid", "Solo se reasigna una cita agendada.");
  }
  const cambiaProfesional = input.profesionalId !== undefined && input.profesionalId !== fila.profesionalId;
  const cambiaSala = input.salaId !== undefined && input.salaId !== fila.salaId;
  if (!cambiaProfesional && !cambiaSala) {
    throw new BookingError("invalid", "No hay nada que cambiar en esa cita.");
  }

  const { booking } = schema;
  const cambios: Partial<typeof schema.booking.$inferInsert> = {};
  let actualizada: CitaLeida | undefined;
  // M5: comprobar que el destino sigue libre y escribirlo van dentro del turno
  // de la organización, como al crear y al mover (`turno.ts`).
  const soltarTurno = await tomarTurnoDeAgenda(organizationId);
  try {
    const opciones = await opcionesDe(organizationId, fila, { profesionalId: input.profesionalId, salaId: input.salaId });
    const profesionalOk = !cambiaProfesional || opciones.profesionales.some((p) => p.id === input.profesionalId);
    const salaElegida = cambiaSala ? opciones.salas.find((s) => s.id === input.salaId) : undefined;
    if (!profesionalOk || (cambiaSala && !salaElegida)) {
      throw new BookingError("slot_taken", "Ese profesional o ese consultorio ya no está libre a esa hora.");
    }

    if (cambiaProfesional) cambios.profesionalId = input.profesionalId;
    if (salaElegida) {
      cambios.salaId = salaElegida.id;
      cambios.limpiezaMinutos = salaElegida.limpiezaMinutos;
    }

    try {
      [actualizada] = await getDb()
        .update(booking)
        .set(cambios)
        // Sigue agendada: si la cancelaron entre la lectura y esta escritura no
        // se toca ninguna fila (reasignar no revive una cancelación).
        .where(scoped(booking.organizationId, organizationId, eq(booking.id, bookingId), eq(booking.status, "agendada")))
        .returning();
    } catch (err) {
      if (esChoque(err)) {
        throw new BookingError("slot_taken", "Ese profesional o ese consultorio acaba de ocuparse.");
      }
      throw err;
    }
  } finally {
    soltarTurno();
  }
  if (!actualizada) throw new BookingError("invalid", "Solo se reasigna una cita agendada.");

  publish(organizationId, { type: "booking.updated", data: { bookingId } });
  // El título del evento externo dice quién y dónde: se pone al día sin
  // esperarlo (nunca lanza; una caída del proveedor no deshace lo guardado).
  void sincronizarTituloDeCita(organizationId, bookingId);
  return { booking: actualizada, profesionalAnterior: fila.profesionalId };
}
