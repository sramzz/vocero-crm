import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import {
  bookingSegments,
  layoutOverlaps,
  offHoursBands,
  weekdayKeyOfDate,
  type DaySegment,
} from "@/lib/time/calendar";
import type { WeekdayKey } from "@/lib/time/slots";
import { enFrase, VOCABULARIO_POR_DEFECTO, type Vocabulario } from "@/lib/vocabulario";
import type { WeeklyHours } from "@/server/agenda/settings";

/**
 * 075 — La parte pura de la vista Día por recurso (plan § 12, mockup A): qué
 * columnas hay, qué cita cae en cuál, qué horas se sombrean y qué se ve con
 * cada filtro. `recursos-grid.tsx` solo pinta lo que esto devuelve.
 *
 * Todo en la zona del negocio: el día y el minuto de cada cita los decide
 * `bookingSegments`, no el reloj del navegador.
 */

/** Lo que la rejilla necesita de una cita (el `BookingListItem` lo cumple). */
export type CitaRejilla = {
  id: string;
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  scheduledAtUtc: string;
  durationMinutes: number;
  isTest: boolean;
  limpiezaMinutos: number;
  profesional: { id: string; nombre: string; activo: boolean } | null;
  sala: { id: string; nombre: string } | null;
  sede: { id: string; nombre: string } | null;
};

export type Banda = { startMin: number; endMin: number };

export type CitaColocada<T extends CitaRejilla> = DaySegment & {
  booking: T;
  col: number;
  cols: number;
  /** Un bloqueo de un profesional: su «No atiende». */
  ausencia: boolean;
};

export type ColumnaDelDia<T extends CitaRejilla> = {
  id: string;
  titulo: string;
  subtitulo: string;
  citas: CitaColocada<T>[];
  /** Las horas en que ese recurso no atiende (se sombrean). */
  sombras: Banda[];
  /** Por consultorio: lo que la limpieza retiene tras cada cita. */
  limpiezas: { bookingId: string; startMin: number; endMin: number }[];
  /** 078 — Por consultorio: las horas de una fecha suelta que lo tiene fijo (K5). */
  reservas: { profesionalId: string; nombre: string; startMin: number; endMin: number }[];
};

/** El id de la columna «Sin {profesional}» / «Sin {sala}». */
export const COLUMNA_SIN_RECURSO = "sin-recurso";

const aMinutos = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** Lo que queda fuera de las bandas «abiertas» (unidas si se tocan o cruzan), en 0–1440. */
export function fueraDe(abiertas: Banda[]): Banda[] {
  const orden = abiertas.filter((b) => b.endMin > b.startMin).sort((a, b) => a.startMin - b.startMin);
  const sombras: Banda[] = [];
  let cursor = 0;
  for (const b of orden) {
    if (b.startMin > cursor) sombras.push({ startMin: cursor, endMin: b.startMin });
    cursor = Math.max(cursor, b.endMin);
  }
  if (cursor < 1440) sombras.push({ startMin: cursor, endMin: 1440 });
  return sombras;
}

/** Las citas que retienen un consultorio (y por tanto su limpieza): `ESTADOS_QUE_OCUPAN` del motor. */
const RETIENE_SALA = new Set<CitaRejilla["status"]>(["agendada", "realizada"]);

export function columnasDelDia<T extends CitaRejilla>(entrada: {
  citas: readonly T[];
  recursos: RecursosCalendario;
  modo: "profesional" | "sala";
  /** Con sede, solo sus columnas y sus citas. `null` = todas. */
  sedeId: string | null;
  /** `YYYY-MM-DD` en la zona del negocio. */
  dia: string;
  timezone: string;
  /** El horario del negocio: por consultorio, lo que no abre se sombrea. */
  weeklyHours?: WeeklyHours;
  vocabulario?: Vocabulario;
}): ColumnaDelDia<T>[] {
  const { citas, recursos, modo, sedeId, dia, timezone } = entrada;
  const palabras = entrada.vocabulario ?? VOCABULARIO_POR_DEFECTO;
  const diaSemana: WeekdayKey = weekdayKeyOfDate(dia);
  const enMinutos = (f: { inicio: string; fin: string }): Banda => ({ startMin: aMinutos(f.inicio), endMin: aMinutos(f.fin) });
  const fechasDelDia = recursos.fechas.filter((f) => f.fecha === dia);

  type Base = { id: string; titulo: string; subtitulo: string; sombras: Banda[]; reservas: ColumnaDelDia<T>["reservas"] };
  const bases: Base[] = [];

  if (modo === "profesional") {
    for (const p of recursos.profesionales) {
      const semanales = recursos.franjas.filter((f) => f.profesionalId === p.id);
      const fechas = recursos.fechas.filter((f) => f.profesionalId === p.id);
      // «Con sede, Ruiz (que no atiende ahí) no tiene columna».
      if (sedeId && ![...semanales, ...fechas].some((f) => f.sedeId === sedeId)) continue;
      // Ese día atiende lo de cada semana más sus fechas sueltas (078).
      const delDia = [...semanales.filter((f) => f.dia === diaSemana), ...fechas.filter((f) => f.fecha === dia)]
        .filter((f) => !sedeId || f.sedeId === sedeId);
      bases.push({
        id: p.id,
        titulo: p.nombre,
        subtitulo: p.especialidades,
        sombras: fueraDe(delDia.map(enMinutos)),
        reservas: [],
      });
    }
  } else {
    const fuera = entrada.weeklyHours ? offHoursBands(entrada.weeklyHours, dia) : [];
    for (const s of recursos.salas) {
      if (sedeId && s.sedeId !== sedeId) continue;
      const reservas = fechasDelDia.filter((f) => f.salaId === s.id).flatMap((f) => {
        const quien = recursos.profesionales.find((p) => p.id === f.profesionalId);
        return quien ? [{ profesionalId: quien.id, nombre: quien.nombre, ...enMinutos(f) }] : [];
      });
      bases.push({ id: s.id, titulo: s.nombre, subtitulo: s.sedeNombre, sombras: fuera, reservas });
    }
  }

  const columnas = new Map<string, ColumnaDelDia<T>>(
    bases.map((b) => [b.id, { ...b, citas: [], limpiezas: [] }])
  );
  // Las colocadas, antes de repartir el ancho de cada columna.
  const crudas = new Map<string, (DaySegment & { booking: T; ausencia: boolean })[]>();
  const colocar = (columnaId: string, booking: T, ausencia: boolean) => {
    for (const s of bookingSegments(booking.scheduledAtUtc, booking.durationMinutes, timezone)) {
      if (s.day !== dia) continue;
      const lista = crudas.get(columnaId) ?? [];
      lista.push({ ...s, booking, ausencia });
      crudas.set(columnaId, lista);
    }
  };

  const recursoDe = (b: T) => (modo === "profesional" ? b.profesional : b.sala);
  const extras = new Map<string, { id: string; titulo: string; subtitulo: string }>();
  let haySinRecurso = false;

  for (const b of citas) {
    if (b.kind === "block") {
      // Un cierre de toda la agenda ocupa todas las columnas; el bloqueo de
      // un recurso, solo la suya (la ausencia de un doctor no cierra su
      // consultorio ni al revés). Un recurso sin columna aquí no crea una.
      const propio = recursoDe(b);
      const ajeno = modo === "profesional" ? b.sala !== null : b.profesional !== null;
      if (propio) {
        if (columnas.has(propio.id)) colocar(propio.id, b, modo === "profesional");
      } else if (!ajeno) {
        for (const id of columnas.keys()) colocar(id, b, false);
      }
      continue;
    }
    if (sedeId && b.sede?.id !== sedeId) continue;
    const recurso = recursoDe(b);
    if (!recurso) {
      haySinRecurso = true;
      colocar(COLUMNA_SIN_RECURSO, b, false);
    } else if (columnas.has(recurso.id)) {
      colocar(recurso.id, b, false);
    } else {
      // Su recurso no tiene columna (ya no atiende, o su horario cambió):
      // la cita no desaparece, queda en una columna propia.
      const inactivo = modo === "profesional" && b.profesional?.activo === false;
      extras.set(recurso.id, { id: recurso.id, titulo: recurso.nombre, subtitulo: inactivo ? "Ya no atiende" : "" });
      colocar(recurso.id, b, false);
    }
  }

  for (const e of extras.values()) {
    columnas.set(e.id, { ...e, citas: [], sombras: [], limpiezas: [], reservas: [] });
  }
  if (haySinRecurso) {
    const palabra = modo === "profesional" ? palabras.profesional.uno : palabras.sala.uno;
    columnas.set(COLUMNA_SIN_RECURSO, {
      id: COLUMNA_SIN_RECURSO, titulo: `Sin ${enFrase(palabra)}`, subtitulo: "", citas: [], sombras: [], limpiezas: [], reservas: [],
    });
  }

  for (const [id, lista] of crudas) {
    const columna = columnas.get(id);
    if (columna) columna.citas = layoutOverlaps(lista);
  }

  if (modo === "sala") {
    for (const columna of columnas.values()) {
      for (const c of columna.citas) {
        const b = c.booking;
        if (b.kind !== "session" || b.isTest || !RETIENE_SALA.has(b.status) || b.limpiezaMinutos <= 0) continue;
        // La limpieza empieza donde acaba la cita; si esta sigue al día
        // siguiente, la limpieza ya no es de este día.
        if (c.continuesAfter) continue;
        const endMin = Math.min(1440, c.endMin + b.limpiezaMinutos);
        if (endMin > c.endMin) columna.limpiezas.push({ bookingId: b.id, startMin: c.endMin, endMin });
      }
    }
  }

  return [...columnas.values()];
}
