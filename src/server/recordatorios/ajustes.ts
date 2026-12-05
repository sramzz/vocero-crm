/**
 * 070 — Los ajustes de recordatorios de una organización (plan §2 y §4):
 * lectura con valores por defecto, qué se puede guardar y qué plantilla está
 * lista para enviar.
 */
import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import {
  MINUTOS_POR_DEFECTO,
  normalizarMinutos,
  validarMinutos,
  type VariableCita,
} from "@/lib/recordatorios";
import { countVariables } from "@/lib/templates";
import type { TipoEnvio } from "./tipos";

export type AjustesRecordatorios = {
  /** Interruptor «Enviar recordatorios». */
  activos: boolean;
  /** Antelaciones en minutos, sin repetidos, de la más lejana a la más cercana. */
  minutos: number[];
  /** Desde cuándo rige la lista: solo son elegibles los envíos posteriores. */
  vigentesDesde: Date | null;
  plantillaRecordatorioId: string | null;
  /** El elemento `i` llena la variable `{{i+1}}` de su plantilla. */
  variablesRecordatorio: VariableCita[];
  plantillaCancelacionId: string | null;
  variablesCancelacion: VariableCita[];
  plantillaReprogramacionId: string | null;
  variablesReprogramacion: VariableCita[];
  /** Cómo se saluda a quien no tiene un nombre que sirva. */
  nombreRespaldo: string;
  /** Si la cita no trae `ubicacion`. */
  ubicacionPorDefecto: string | null;
};

type Codigo =
  | "minutos_invalidos"
  | "plantilla_requerida"
  | "plantilla_no_aprobada"
  | "variables_incompletas"
  | "variable_invalida";

export class AjustesRecordatoriosError extends Error {
  constructor(
    readonly code: Codigo,
    message: string
  ) {
    super(message);
    this.name = "AjustesRecordatoriosError";
  }
}

const NOMBRE_RESPALDO_POR_DEFECTO = "paciente";
const ELIGE_PLANTILLA = "Elige la plantilla en Ajustes → Agenda → Recordatorios";

/** Dónde guarda cada tipo de envío su plantilla y sus variables. */
const CAMPOS = {
  recordatorio: { plantilla: "plantillaRecordatorioId", variables: "variablesRecordatorio" },
  cancelacion: { plantilla: "plantillaCancelacionId", variables: "variablesCancelacion" },
  reprogramacion: { plantilla: "plantillaReprogramacionId", variables: "variablesReprogramacion" },
} as const satisfies Record<TipoEnvio, object>;

const TIPOS = Object.keys(CAMPOS) as TipoEnvio[];

type DatosPlantilla = { name: string; status: string; body: string };

/** Por qué una plantilla elegida no se puede enviar con esas variables. */
function revisarPlantilla(
  plantilla: DatosPlantilla,
  variables: VariableCita[]
): AjustesRecordatoriosError | null {
  if (plantilla.status !== "approved") {
    return new AjustesRecordatoriosError(
      "plantilla_no_aprobada",
      `La plantilla «${plantilla.name}» aún no está aprobada por Meta`
    );
  }
  if (variables.length !== countVariables(plantilla.body)) {
    return new AjustesRecordatoriosError(
      "variables_incompletas",
      `Faltan variables por asignar en la plantilla «${plantilla.name}»`
    );
  }
  return null;
}

/** Solo una cita movida tiene fecha y hora anteriores. */
function revisarVariables(
  variables: VariableCita[],
  tipo: TipoEnvio
): AjustesRecordatoriosError | null {
  const usaLasAnteriores = variables.some((v) => v === "fecha_anterior" || v === "hora_anterior");
  if (!usaLasAnteriores || tipo === "reprogramacion") return null;
  return new AjustesRecordatoriosError(
    "variable_invalida",
    "La fecha y la hora anteriores solo sirven en la plantilla de reprogramación"
  );
}

/**
 * Lo primero que impide guardar estos ajustes, o `null`. Pura: `plantillas` son
 * las de la organización que los ajustes nombran, por id.
 */
export function validarAjustes(
  a: AjustesRecordatorios,
  plantillas: Map<string, DatosPlantilla>
): AjustesRecordatoriosError | null {
  const minutos = validarMinutos(a.minutos);
  if (minutos) return new AjustesRecordatoriosError("minutos_invalidos", minutos);
  if (a.activos && !a.plantillaRecordatorioId) {
    return new AjustesRecordatoriosError("plantilla_requerida", ELIGE_PLANTILLA);
  }
  for (const tipo of TIPOS) {
    const variables = a[CAMPOS[tipo].variables];
    const id = a[CAMPOS[tipo].plantilla];
    if (id) {
      const plantilla = plantillas.get(id);
      if (!plantilla) {
        return new AjustesRecordatoriosError(
          "plantilla_no_aprobada",
          "La plantilla elegida ya no existe: elige otra"
        );
      }
      const fallo = revisarPlantilla(plantilla, variables);
      if (fallo) return fallo;
    }
    const fallo = revisarVariables(variables, tipo);
    if (fallo) return fallo;
  }
  return null;
}

/**
 * Desde cuándo rige la lista que se va a guardar. Encender los recordatorios o
 * cambiar la lista estando encendidos la hace regir desde ahora, para que no
 * salga de golpe lo atrasado. Pura.
 */
export function nuevoVigentesDesde(
  antes: AjustesRecordatorios,
  despues: AjustesRecordatorios,
  ahora: Date
): Date | null {
  if (!despues.activos) return antes.vigentesDesde;
  const lista = (a: AjustesRecordatorios) => normalizarMinutos(a.minutos).join();
  return !antes.activos || lista(antes) !== lista(despues) ? ahora : antes.vigentesDesde;
}

export async function leerAjustesRecordatorios(
  organizationId: string
): Promise<AjustesRecordatorios> {
  const { ajustesRecordatorios } = schema;
  const [fila] = await getDb()
    .select()
    .from(ajustesRecordatorios)
    .where(scoped(ajustesRecordatorios.organizationId, organizationId))
    .limit(1);
  // Sin fila: apagados, con la lista por defecto y nada elegido.
  if (!fila) {
    return {
      activos: false,
      minutos: [...MINUTOS_POR_DEFECTO],
      vigentesDesde: null,
      plantillaRecordatorioId: null,
      variablesRecordatorio: [],
      plantillaCancelacionId: null,
      variablesCancelacion: [],
      plantillaReprogramacionId: null,
      variablesReprogramacion: [],
      nombreRespaldo: NOMBRE_RESPALDO_POR_DEFECTO,
      ubicacionPorDefecto: null,
    };
  }
  return {
    activos: fila.activos,
    minutos: fila.minutos,
    vigentesDesde: fila.vigentesDesde,
    plantillaRecordatorioId: fila.plantillaRecordatorioId,
    variablesRecordatorio: fila.variablesRecordatorio,
    plantillaCancelacionId: fila.plantillaCancelacionId,
    variablesCancelacion: fila.variablesCancelacion,
    plantillaReprogramacionId: fila.plantillaReprogramacionId,
    variablesReprogramacion: fila.variablesReprogramacion,
    nombreRespaldo: fila.nombreRespaldo,
    ubicacionPorDefecto: fila.ubicacionPorDefecto,
  };
}

/** Las plantillas de la organización que los ajustes nombran. */
async function plantillasElegidas(
  organizationId: string,
  a: AjustesRecordatorios
): Promise<Map<string, DatosPlantilla>> {
  const ids = TIPOS.map((tipo) => a[CAMPOS[tipo].plantilla]).filter((id) => id !== null);
  if (ids.length === 0) return new Map();
  const { template } = schema;
  const filas = await getDb()
    .select()
    .from(template)
    .where(scoped(template.organizationId, organizationId, inArray(template.id, ids)));
  return new Map(filas.map((t) => [t.id, t]));
}

/**
 * Guarda los cambios sobre lo vigente. `vigentesDesde` no se recibe: lo decide
 * `nuevoVigentesDesde`. Lanza `AjustesRecordatoriosError`.
 */
export async function guardarAjustesRecordatorios(
  organizationId: string,
  cambios: Partial<Omit<AjustesRecordatorios, "vigentesDesde">>,
  ahora: Date = new Date()
): Promise<AjustesRecordatorios> {
  const antes = await leerAjustesRecordatorios(organizationId);
  // `undefined` = no lo tocaron; `null` = lo vaciaron a propósito.
  const tocados = Object.fromEntries(
    Object.entries(cambios).filter(([, valor]) => valor !== undefined)
  );
  const pedidos: AjustesRecordatorios = { ...antes, ...tocados };
  const despues: AjustesRecordatorios = {
    ...pedidos,
    minutos: normalizarMinutos(pedidos.minutos),
    nombreRespaldo: pedidos.nombreRespaldo.trim() || NOMBRE_RESPALDO_POR_DEFECTO,
    ubicacionPorDefecto: pedidos.ubicacionPorDefecto?.trim() || null,
  };

  const error = validarAjustes(despues, await plantillasElegidas(organizationId, despues));
  if (error) throw error;
  despues.vigentesDesde = nuevoVigentesDesde(antes, despues, ahora);

  const { ajustesRecordatorios } = schema;
  await getDb()
    .insert(ajustesRecordatorios)
    .values({ id: newId("ajustesRecordatorios"), organizationId, ...despues })
    .onConflictDoUpdate({ target: ajustesRecordatorios.organizationId, set: despues });
  return despues;
}

/** La plantilla de un tipo de envío, o por qué todavía no se puede enviar. */
export async function plantillaLista(
  organizationId: string,
  plantillaId: string | null,
  variables: VariableCita[],
  tipo: TipoEnvio
): Promise<
  { ok: true; template: typeof schema.template.$inferSelect } | { ok: false; motivo: string }
> {
  const sinElegir = { ok: false as const, motivo: ELIGE_PLANTILLA };
  if (!plantillaId) return sinElegir;
  const { template } = schema;
  const [fila] = await getDb()
    .select()
    .from(template)
    .where(scoped(template.organizationId, organizationId, eq(template.id, plantillaId)))
    .limit(1);
  if (!fila) return sinElegir;
  const fallo = revisarPlantilla(fila, variables) ?? revisarVariables(variables, tipo);
  return fallo ? { ok: false, motivo: fallo.message } : { ok: true, template: fila };
}

/** Las que se pueden elegir en la pantalla, con cuántas variables pide cada una. */
export async function plantillasAprobadas(organizationId: string) {
  const { template } = schema;
  const filas = await getDb()
    .select()
    .from(template)
    .where(scoped(template.organizationId, organizationId, eq(template.status, "approved")))
    .orderBy(template.name, template.language);
  return filas.map((t) => ({
    id: t.id,
    name: t.name,
    language: t.language,
    body: t.body,
    variables: countVariables(t.body),
  }));
}
