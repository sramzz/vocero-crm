/**
 * 070 — Recordatorios de cita: lo que comparten la pantalla y el servidor.
 * Puro y sin imports de servidor: la UI pinta y valida la lista y las
 * plantillas con las mismas reglas con que el servidor las guarda.
 */
import { countVariables } from "@/lib/templates";

/** Dato de la cita que puede llenar una variable `{{n}}` de la plantilla. */
export type VariableCita =
  | "nombre"
  | "fecha"
  | "hora"
  | "sede"
  | "ubicacion"
  | "negocio"
  /** 075 — quién atiende la cita; solo con la bandera `PROFESIONALES`. */
  | "profesional"
  | "fecha_anterior"
  | "hora_anterior";

export type Unidad = "minutos" | "horas" | "dias" | "semanas";

/** `cambio_profesional` (075): «misma hora, otro profesional»; solo con la bandera `PROFESIONALES`. */
export type TipoEnvio = "recordatorio" | "cancelacion" | "reprogramacion" | "cambio_profesional";

/** Dónde guardan los ajustes la plantilla de cada tipo de envío y sus variables. */
export const CAMPOS_DE_TIPO = {
  recordatorio: { plantilla: "plantillaRecordatorioId", variables: "variablesRecordatorio" },
  cancelacion: { plantilla: "plantillaCancelacionId", variables: "variablesCancelacion" },
  reprogramacion: { plantilla: "plantillaReprogramacionId", variables: "variablesReprogramacion" },
  cambio_profesional: { plantilla: "plantillaCambioProfesionalId", variables: "variablesCambioProfesional" },
} as const satisfies Record<TipoEnvio, object>;

export const ELIGE_PLANTILLA = "Elige la plantilla en Ajustes → Agenda → Recordatorios";

/** Una semana, un día y una hora antes. */
export const MINUTOS_POR_DEFECTO: readonly number[] = [10080, 1440, 60];

export const MAX_RECORDATORIOS = 5;
export const MIN_MINUTOS = 15;
/** 8 semanas. */
export const MAX_MINUTOS = 80_640;

/**
 * Las variables de siempre. Sin «profesional» (075): es la lista que valida la
 * API y la que ofrece la pantalla con la bandera apagada, y no cambia.
 */
export const ETIQUETA_VARIABLE: Record<Exclude<VariableCita, "profesional">, string> = {
  nombre: "Nombre del paciente",
  fecha: "Fecha",
  hora: "Hora",
  sede: "Sede",
  ubicacion: "Ubicación",
  negocio: "Nombre del negocio",
  fecha_anterior: "Fecha anterior",
  hora_anterior: "Hora anterior",
};

/** 075 — las de siempre más «Quién atiende», para quien tiene la bandera `PROFESIONALES`. */
export const ETIQUETA_VARIABLE_CON_PROFESIONAL: Record<VariableCita, string> = {
  ...ETIQUETA_VARIABLE,
  profesional: "Quién atiende",
};

/** El texto de una variable en la pantalla, también «Quién atiende». */
export function etiquetaDeVariable(variable: VariableCita): string {
  return ETIQUETA_VARIABLE_CON_PROFESIONAL[variable];
}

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

/** «día» o «días», según la cantidad. */
export function nombreUnidad(unidad: Unidad, cantidad: number): string {
  return NOMBRE_UNIDAD[unidad][cantidad === 1 ? "uno" : "varios"];
}

/** «1 semana», «2 días», «90 minutos». */
export function textoAntelacion(minutos: number): string {
  const { cantidad, unidad } = deMinutos(minutos);
  return `${cantidad} ${nombreUnidad(unidad, cantidad)}`;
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

/** Por qué una plantilla elegida no se puede enviar, con su código de la API. */
export type FalloDePlantilla = {
  code: "plantilla_no_aprobada" | "variables_incompletas" | "variable_invalida";
  message: string;
};

type DatosPlantilla = { name: string; status: string; body: string };

/**
 * Para enviar, la plantilla tiene que estar aprobada. Para dejarla elegida
 * también sirve la que Meta aún revisa (`admitePendiente`).
 */
export type Exigencia = { admitePendiente?: boolean };

/** Su estado tiene que servir y tener asignadas tantas variables como pide. */
export function revisarPlantilla(
  plantilla: DatosPlantilla,
  variables: readonly VariableCita[],
  { admitePendiente = false }: Exigencia = {}
): FalloDePlantilla | null {
  const enRevision = admitePendiente && plantilla.status === "pending";
  if (plantilla.status !== "approved" && !enRevision) {
    return {
      code: "plantilla_no_aprobada",
      message: `La plantilla «${plantilla.name}» aún no está aprobada por Meta`,
    };
  }
  if (variables.length !== countVariables(plantilla.body)) {
    return {
      code: "variables_incompletas",
      message: `Faltan variables por asignar en la plantilla «${plantilla.name}»`,
    };
  }
  return null;
}

/** Solo una cita movida tiene fecha y hora anteriores. */
export function revisarVariables(
  variables: readonly VariableCita[],
  tipo: TipoEnvio
): FalloDePlantilla | null {
  const usaLasAnteriores = variables.some((v) => v === "fecha_anterior" || v === "hora_anterior");
  if (!usaLasAnteriores || tipo === "reprogramacion") return null;
  return {
    code: "variable_invalida",
    message: "La fecha y la hora anteriores solo sirven en la plantilla de reprogramación",
  };
}

/**
 * Lo que le falta a la plantilla de un tipo para poder enviarse (o, con
 * `admitePendiente`, para dejarla elegida), o `null` si no le falta nada. Sin
 * plantilla (o con una que ya no existe), la que falta elegir.
 */
export function motivoPlantillaNoLista(
  plantilla: DatosPlantilla | undefined,
  variables: readonly VariableCita[],
  tipo: TipoEnvio,
  exigencia?: Exigencia
): string | null {
  if (!plantilla) return ELIGE_PLANTILLA;
  return (revisarPlantilla(plantilla, variables, exigencia) ?? revisarVariables(variables, tipo))?.message ?? null;
}
