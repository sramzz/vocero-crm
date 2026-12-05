/**
 * 070 — Recordatorios de cita: lo que comparten la pantalla y el servidor.
 * Puro y sin imports de servidor: la UI pinta y valida la lista con las mismas
 * reglas con que el servidor la guarda.
 */

/** Dato de la cita que puede llenar una variable `{{n}}` de la plantilla. */
export type VariableCita =
  | "nombre"
  | "fecha"
  | "hora"
  | "sede"
  | "ubicacion"
  | "negocio"
  | "fecha_anterior"
  | "hora_anterior";

export type Unidad = "minutos" | "horas" | "dias" | "semanas";

/** Una semana, un día y una hora antes. */
export const MINUTOS_POR_DEFECTO: readonly number[] = [10080, 1440, 60];

export const MAX_RECORDATORIOS = 5;
export const MIN_MINUTOS = 15;
/** 8 semanas. */
export const MAX_MINUTOS = 80_640;

export const ETIQUETA_VARIABLE: Record<VariableCita, string> = {
  nombre: "Nombre del paciente",
  fecha: "Fecha",
  hora: "Hora",
  sede: "Sede",
  ubicacion: "Ubicación",
  negocio: "Nombre del negocio",
  fecha_anterior: "Fecha anterior",
  hora_anterior: "Hora anterior",
};

const MINUTOS_POR_UNIDAD: Record<Unidad, number> = {
  minutos: 1,
  horas: 60,
  dias: 1440,
  semanas: 10080,
};

const NOMBRE_UNIDAD: Record<Unidad, { uno: string; varios: string }> = {
  minutos: { uno: "minuto", varios: "minutos" },
  horas: { uno: "hora", varios: "horas" },
  dias: { uno: "día", varios: "días" },
  semanas: { uno: "semana", varios: "semanas" },
};

export function aMinutos(cantidad: number, unidad: Unidad): number {
  return cantidad * MINUTOS_POR_UNIDAD[unidad];
}

/** La unidad más grande que divide exacto; si ninguna, minutos. */
export function deMinutos(minutos: number): { cantidad: number; unidad: Unidad } {
  const unidad =
    (["semanas", "dias", "horas"] as const).find(
      (u) => minutos % MINUTOS_POR_UNIDAD[u] === 0
    ) ?? "minutos";
  return { cantidad: minutos / MINUTOS_POR_UNIDAD[unidad], unidad };
}

/** «1 semana», «2 días», «90 minutos». */
export function textoAntelacion(minutos: number): string {
  const { cantidad, unidad } = deMinutos(minutos);
  const nombre = NOMBRE_UNIDAD[unidad];
  return `${cantidad} ${cantidad === 1 ? nombre.uno : nombre.varios}`;
}

/** Sin repetidos y de la más lejana a la más cercana a la cita. */
export function normalizarMinutos(lista: number[]): number[] {
  return [...new Set(lista)].sort((a, b) => b - a);
}

/** El mensaje de error para mostrar, o `null` si la lista sirve. */
export function validarMinutos(lista: number[]): string | null {
  if (lista.length === 0) return "Agrega al menos un recordatorio";
  if (lista.length > MAX_RECORDATORIOS) return `Máximo ${MAX_RECORDATORIOS} recordatorios`;
  if (!lista.every(Number.isInteger)) return "Usa minutos enteros";
  if (!lista.every((m) => m >= MIN_MINUTOS && m <= MAX_MINUTOS)) {
    return "Cada recordatorio va entre 15 minutos y 8 semanas antes";
  }
  return null;
}
