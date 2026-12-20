import type { WeekdayKey } from "@/lib/time/slots";

export const DIAS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const ETIQUETA_DIA: Record<WeekdayKey, string> = {
  mon: "Lunes", tue: "Martes", wed: "Miércoles", thu: "Jueves",
  fri: "Viernes", sat: "Sábado", sun: "Domingo",
};

export const LIMITES_075 = {
  duracionMinutos: { min: 5, max: 480 },
  limpiezaMinutos: { min: 0, max: 120 },
  porCatalogo: 60,
  nombre: 80,
  descripcion: 300,
  etiqueta: 40,
  etiquetasPorSala: 10,
  franjasPorProfesional: 60,
} as const;

export type ReglaProfesional = "orden" | "menos_citas";

/** Una franja tal como viaja entre pantalla y servidor. */
export type FranjaDto = {
  dia: WeekdayKey;
  inicio: string; // «HH:mm»
  fin: string;
  sedeId: string;
  servicioIds: string[] | null;
};

export type EspecialidadDto = { id: string; nombre: string };

export type ProfesionalDto = {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
  especialidades: EspecialidadDto[];
  /** Sedes donde tiene alguna franja. */
  sedes: { id: string; nombre: string }[];
  cuenta: { memberId: string; nombre: string } | null;
  /** Hay una solicitud de cambio abierta. */
  solicitudPendiente: boolean;
};

export type SalaDto = {
  id: string;
  sedeId: string;
  sedeNombre: string;
  nombre: string;
  orden: number;
  equipamiento: string[];
  /** null ⇒ usa el valor del negocio. */
  limpiezaMinutos: number | null;
  activa: boolean;
};

export type ServicioDto = {
  id: string;
  nombre: string;
  descripcion: string | null;
  duracionMinutos: number;
  especialidad: EspecialidadDto | null;
  equipamientoRequerido: string | null;
  agendablePorAgente: boolean;
  predeterminado: boolean;
  activo: boolean;
  orden: number;
};

export type PropuestaCambio =
  | { tipo: "horario"; franjas: FranjaDto[] }
  | { tipo: "ausencia"; desdeUtc: string; hastaUtc: string; motivo: string | null };

export type TipoAvisoCambio = "cancelacion" | "reprogramacion" | "cambio_profesional";

export type DetallePendiente =
  | { tipo: "solicitud_cambio"; resumen: string; afectadas: number }
  | { tipo: "avisar_cliente"; aviso: TipoAvisoCambio; resumen: string; anteriorUtc: string | null }
  | { tipo: "cambio_aplicado"; resumen: string };

/** Por qué se ofrece ese profesional a esa hora (regla M2). */
export type MotivoOferta = "pedido" | "habitual" | "unico" | "orden" | "menos_citas";

/** Lo que el personal tiene por resolver en la agenda (plan § 8). */
export type PendienteDto = {
  id: string;
  tipo: "solicitud_cambio" | "avisar_cliente" | "cambio_aplicado";
  sede: { id: string; nombre: string } | null;
  profesional: { id: string; nombre: string } | null;
  bookingId: string | null;
  solicitudId: string | null;
  /** Para «Abrir chat»; null si el actor no puede verlo. */
  conversationId: string | null;
  detalle: DetallePendiente;
  /**
   * El aviso por plantilla se puede enviar: la plantilla está lista Y aún no
   * hubo un intento para esa cita, ese tipo y ese horario (solo hay uno).
   */
  avisoDisponible: boolean;
  createdAt: string;
};

/** Una cita que un cambio de horario deja sin horario. */
export type AfectadaDto = {
  bookingId: string;
  /** «lun 21 dic, 15:00» en la zona del negocio. */
  label: string;
  startUtc: string;
  contactoNombre: string;
  servicioNombre: string | null;
  sedeId: string | null;
};

/** Una solicitud de cambio de horario o de ausencia (contrato § 2.7). */
export type SolicitudDto = {
  id: string;
  profesional: { id: string; nombre: string };
  tipo: "horario" | "ausencia";
  estado: "pendiente" | "aprobada" | "rechazada" | "retirada";
  propuesta: PropuestaCambio;
  /** Una frase: «Deja el lunes de 14:00 a 18:00 en Poblado.» */
  resumen: string;
  autorNombre: string | null;
  createdAt: string;
  /** Las que SIGUEN afectadas ahora mismo (se recalcula en cada lectura). */
  afectadas: AfectadaDto[];
  puedoAprobar: boolean;
  puedoRetirar: boolean;
};

/** El aviso del editor de horario: cuántas citas deja fuera el cambio (singular con 1). */
export function textoCitasFuera(n: number): string {
  return n === 1 ? "1 cita queda fuera del nuevo horario" : `${n} citas quedan fuera del nuevo horario`;
}

/** Normaliza una etiqueta de equipamiento para compararla. */
export function claveEquipamiento(texto: string): string {
  return texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}
