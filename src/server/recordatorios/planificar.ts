/**
 * 070 — Qué recordatorio toca (plan §5). Pura: ni base de datos ni reloj; el
 * barrido le pasa las citas, los envíos previos y la hora.
 */
import type { EstadoEnvio, MotivoOmision } from "./tipos";

export type CitaParaPlan = {
  id: string;
  scheduledAt: Date;
  /** Cuándo recibió la cita su horario actual (al agendar o al moverla). */
  horarioFijadoAt: Date;
  sinRecordatorios: boolean;
  contactoSinRecordatorios: boolean;
  canal: "whatsapp" | "instagram" | "messenger" | "tiktok";
  conversationId: string | null;
};

/** Una fila de `envio_cita` de tipo recordatorio. */
export type EnvioPrevio = {
  bookingId: string;
  minutosAntes: number;
  horario: Date;
  estado: EstadoEnvio;
};

export type EntradaPlan = {
  ahora: Date;
  minutos: number[];
  /** Desde cuándo rige la lista de recordatorios vigente. */
  vigentesDesde: Date;
  citas: CitaParaPlan[];
  envios: EnvioPrevio[];
};

export type Decision =
  | { bookingId: string; minutosAntes: number; horario: Date; accion: "enviar" | "reintentar" }
  | { bookingId: string; minutosAntes: number; horario: Date; accion: "omitir"; motivo: MotivoOmision };

const MS_POR_MINUTO = 60_000;

function llave(bookingId: string, minutosAntes: number, horario: Date): string {
  return `${bookingId}|${minutosAntes}|${horario.getTime()}`;
}

/** Antelaciones cuya hora de envío es elegible y ya llegó. */
function vencidas(cita: CitaParaPlan, entrada: EntradaPlan): number[] {
  return entrada.minutos.filter((minutosAntes) => {
    const envioAt = cita.scheduledAt.getTime() - minutosAntes * MS_POR_MINUTO;
    return (
      // Estrictas: ni lo que ya había pasado al fijar el horario, ni lo
      // atrasado al encender los recordatorios o cambiar la lista.
      envioAt > cita.horarioFijadoAt.getTime() &&
      envioAt > entrada.vigentesDesde.getTime() &&
      envioAt <= entrada.ahora.getTime()
    );
  });
}

/**
 * Por qué esta cita no puede recibir recordatorios; el primero que aplica. El
 * detalle de la cita lo anticipa con esta misma función (`estado.ts`).
 */
export function impedimentoDeCita(
  cita: Pick<CitaParaPlan, "sinRecordatorios" | "contactoSinRecordatorios" | "conversationId" | "canal">
): MotivoOmision | null {
  if (cita.sinRecordatorios) return "cita_sin_recordatorios";
  if (cita.contactoSinRecordatorios) return "contacto_sin_recordatorios";
  if (cita.conversationId === null) return "sin_conversacion";
  if (cita.canal !== "whatsapp") return "sin_whatsapp";
  return null;
}

export function planificarRecordatorios(entrada: EntradaPlan): Decision[] {
  const previos = new Map(
    entrada.envios.map((e) => [llave(e.bookingId, e.minutosAntes, e.horario), e.estado])
  );
  const decisiones: Decision[] = [];

  for (const cita of entrada.citas) {
    if (cita.scheduledAt.getTime() <= entrada.ahora.getTime()) continue;

    const pendientes = vencidas(cita, entrada);
    // Tras una caída vencen varios a la vez: solo sale el más cercano a la cita.
    const masCercano = Math.min(...pendientes);

    for (const minutosAntes of pendientes) {
      const previo = previos.get(llave(cita.id, minutosAntes, cita.scheduledAt));
      if (previo !== undefined && previo !== "reintentar") continue;

      const base = { bookingId: cita.id, minutosAntes, horario: cita.scheduledAt };
      const motivo = minutosAntes === masCercano ? impedimentoDeCita(cita) : "superado";
      decisiones.push(
        motivo
          ? { ...base, accion: "omitir", motivo }
          : { ...base, accion: previo === "reintentar" ? "reintentar" : "enviar" }
      );
    }
  }

  return decisiones;
}
