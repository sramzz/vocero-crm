/**
 * 075 — Solicitudes de cambio de horario (plan § 8).
 *
 * Esta parte es PURA: qué citas deja sin horario una propuesta. Las funciones
 * que tocan la base (`proponerCambio` y compañía) llegan con las tareas T21b
 * y T53.
 */
import type { FranjaDto, PropuestaCambio } from "@/lib/agenda-profesionales";
import { dayIsoInTz, timeInTz, weekdayKeyOf } from "@/lib/time/slots";

export type CitaParaRevisar = {
  id: string;
  scheduledAt: Date;
  durationMinutes: number;
  sedeId: string | null;
  servicioId: string | null;
  contactoNombre: string;
};

/** ¿Esta franja contiene la cita entera? Hora de pared del negocio. */
function franjaContiene(
  franja: FranjaDto,
  cita: CitaParaRevisar,
  dia: FranjaDto["dia"],
  desde: string,
  hasta: string
): boolean {
  if (franja.dia !== dia) return false;
  // Una cita sin sede no se descarta por la sede de la franja.
  if (cita.sedeId !== null && franja.sedeId !== cita.sedeId) return false;
  if (franja.inicio > desde || franja.fin < hasta) return false;
  if (franja.servicioIds === null) return true;
  return cita.servicioId !== null && franja.servicioIds.includes(cita.servicioId);
}

/**
 * Las citas que la propuesta deja sin horario.
 *
 * - `horario`: queda afectada si NINGUNA franja propuesta la contiene entera
 *   (mismo día de la semana en la zona del negocio, misma sede,
 *   `inicio ≤ hora de la cita` y `fin ≥ hora de fin`, y el servicio de la cita
 *   admitido por la franja). Una cita que cruza la medianoche local queda
 *   afectada siempre: una franja no pasa de un día a otro.
 * - `ausencia`: queda afectada si se cruza con `[desdeUtc, hastaUtc)`.
 */
export function citasAfectadas(input: {
  citas: CitaParaRevisar[];
  propuesta: PropuestaCambio;
  timezone: string;
}): CitaParaRevisar[] {
  const { citas, propuesta, timezone } = input;

  if (propuesta.tipo === "ausencia") {
    const desde = Date.parse(propuesta.desdeUtc);
    const hasta = Date.parse(propuesta.hastaUtc);
    return citas.filter((cita) => {
      const inicio = cita.scheduledAt.getTime();
      const fin = inicio + cita.durationMinutes * 60_000;
      return inicio < hasta && desde < fin;
    });
  }

  return citas.filter((cita) => {
    const fin = new Date(cita.scheduledAt.getTime() + cita.durationMinutes * 60_000);
    const dia = dayIsoInTz(cita.scheduledAt, timezone);
    if (dayIsoInTz(fin, timezone) !== dia) return true;
    const diaSemana = weekdayKeyOf(dia, timezone);
    if (diaSemana === null) return true;
    const desde = timeInTz(cita.scheduledAt.toISOString(), timezone);
    const hasta = timeInTz(fin.toISOString(), timezone);
    return !propuesta.franjas.some((franja) => franjaContiene(franja, cita, diaSemana, desde, hasta));
  });
}
