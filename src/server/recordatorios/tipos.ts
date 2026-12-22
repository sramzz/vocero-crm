/** 070 — Vocabulario del registro de recordatorios y avisos (`envio_cita`). */
import type { TipoEnvio } from "@/lib/recordatorios";

export type { TipoEnvio };

/**
 * 075 — Cómo se le avisa al paciente de un cambio hecho desde la pantalla Citas:
 * el CRM manda la plantilla, recepción le avisa a mano (queda un pendiente), o
 * nadie. `notificar: true` (070) equivale a `"crm"`.
 */
export const MODOS_DE_AVISO = ["crm", "recepcion", "ninguno"] as const;
export type ModoDeAviso = (typeof MODOS_DE_AVISO)[number];

export type EstadoEnvio =
  | "enviando"
  | "enviado"
  | "omitido"
  | "fallido"
  | "reintentar"
  | "incierto";

export type MotivoOmision =
  | "superado"
  | "cita_cambio"
  | "cita_sin_recordatorios"
  | "contacto_sin_recordatorios"
  | "sin_conversacion"
  | "sin_whatsapp"
  /** El contacto no tiene teléfono ni BSUID al que mandarle. */
  | "sin_identidad"
  /** Solo avisos: al ir a mandarlo, la plantilla de ese tipo no estaba lista. */
  | "plantilla_no_lista";

/** Lo que `avisos.ts` contesta, además de lo que anota el envío. */
export type MotivoDeAviso =
  /** Una cita del Laboratorio: ni se reclama. */
  | "cita_de_prueba"
  /** Ya salió un aviso de ese horario. */
  | "ya_avisado"
  /** Ya hay un aviso de ese horario que no consta como enviado, y no se repite. */
  | "aviso_ya_intentado"
  /** Algo falló fuera del envío. */
  | "error_desconocido";

/** Lo que hace único un envío: una vez como máximo por esta combinación. */
export type ClaveEnvio = {
  bookingId: string;
  tipo: TipoEnvio;
  /** Antelación en minutos; 0 en los avisos. */
  minutosAntes: number;
  /** El `scheduledAt` de la cita al que corresponde. */
  horario: Date;
};

export type ResultadoEnvio = {
  estado: EstadoEnvio | "ya_reclamado";
  envioId: string | null;
  messageId?: string;
  motivo?: string;
};
