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
  CAMPOS_DE_TIPO as CAMPOS,
  ELIGE_PLANTILLA,
  MINUTOS_POR_DEFECTO,
  motivoPlantillaNoLista,
  normalizarMinutos,
  revisarPlantilla,
  revisarVariables,
  validarMinutos,
  type FalloDePlantilla,
  type VariableCita,
} from "@/lib/recordatorios";
import { countVariables } from "@/lib/templates";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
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
  /**
   * 075 — el aviso «misma hora, otro profesional». Solo existen con la bandera
   * `PROFESIONALES`: apagada, no se leen, no se guardan y no salen en la respuesta.
   */
  plantillaCambioProfesionalId?: string | null;
  variablesCambioProfesional?: VariableCita[];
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

/** Los tres envíos de siempre. */
const TIPOS_DE_SIEMPRE: TipoEnvio[] = ["recordatorio", "cancelacion", "reprogramacion"];

/**
 * Los envíos que estos ajustes traen: los tres de siempre y, solo si vienen sus
 * campos (075: únicamente con la bandera `PROFESIONALES`), «misma hora, otro
 * profesional». Unos ajustes sin ellos se revisan exactamente como antes.
 */
function tiposDe(a: AjustesRecordatorios): TipoEnvio[] {
  const conCambio = a.plantillaCambioProfesionalId !== undefined || a.variablesCambioProfesional !== undefined;
  return conCambio ? [...TIPOS_DE_SIEMPRE, "cambio_profesional"] : TIPOS_DE_SIEMPRE;
}

/** La plantilla elegida para un tipo; sin el campo (bandera apagada), ninguna. */
const plantillaDe = (a: AjustesRecordatorios, tipo: TipoEnvio): string | null => a[CAMPOS[tipo].plantilla] ?? null;
/** Su mapeo de variables; sin el campo, vacío. */
const variablesDeTipo = (a: AjustesRecordatorios, tipo: TipoEnvio): VariableCita[] => a[CAMPOS[tipo].variables] ?? [];

type DatosPlantilla = { name: string; status: string; body: string };

const comoError = (fallo: FalloDePlantilla | null) =>
  fallo && new AjustesRecordatoriosError(fallo.code, fallo.message);

const NO_EXISTE = "La plantilla elegida ya no existe: elige otra";

/** Los campos que solo existen con la bandera `PROFESIONALES`. */
const CLAVES_DE_075: ReadonlySet<string> = new Set([
  CAMPOS.cambio_profesional.plantilla,
  CAMPOS.cambio_profesional.variables,
]);

/** ¿Algún mapeo pedido usa «Quién atiende»? Sin la bandera no puede guardarse. */
function usaLaVariableNueva(cambios: Partial<AjustesRecordatorios>): boolean {
  return TIPOS_DE_SIEMPRE.some((tipo) => cambios[CAMPOS[tipo].variables]?.includes("profesional"));
}

/** ¿Este guardado enciende lo que ese tipo envía? Solo los recordatorios tienen interruptor. */
function enciende(antes: AjustesRecordatorios, a: AjustesRecordatorios, tipo: TipoEnvio): boolean {
  return tipo === "recordatorio" && a.activos && !antes.activos;
}

/**
 * ¿Este guardado tiene que revisar la plantilla de ese tipo? Solo si cambia la
 * elegida o su mapeo o, la de recordatorio, si enciende los recordatorios.
 */
function tocaPlantilla(antes: AjustesRecordatorios, a: AjustesRecordatorios, tipo: TipoEnvio): boolean {
  return (
    enciende(antes, a, tipo) ||
    plantillaDe(a, tipo) !== plantillaDe(antes, tipo) ||
    variablesDeTipo(a, tipo).join() !== variablesDeTipo(antes, tipo).join()
  );
}

/**
 * Lo primero que impide guardar `a` sobre lo que había en `antes`, o `null`.
 * Pura: `plantillas` son las de la organización que `a` nombra, por id.
 *
 * Una plantilla que Meta aún revisa se puede dejar elegida con su mapeo, para
 * no tener que rehacerlo cuando la apruebe; encender exige que la de
 * recordatorio ya esté aprobada.
 *
 * Lo que el guardado no toca no se vuelve a revisar, y apagar solo exige que
 * una plantilla recién elegida sea de la organización: que Meta rechace después
 * una ya elegida no puede impedir apagar ni cambiar otra cosa. El envío la
 * revisa otra vez (`plantillaLista`).
 */
export function validarAjustes(
  a: AjustesRecordatorios,
  plantillas: Map<string, DatosPlantilla>,
  antes: AjustesRecordatorios
): AjustesRecordatoriosError | null {
  const minutos = validarMinutos(a.minutos);
  if (minutos) return new AjustesRecordatoriosError("minutos_invalidos", minutos);
  // Una plantilla recién elegida tiene que ser de esta organización, aunque se esté apagando.
  const tipos = tiposDe(a);
  const ajena = tipos.some((tipo) => {
    const id = plantillaDe(a, tipo);
    return id !== null && id !== plantillaDe(antes, tipo) && !plantillas.has(id);
  });
  if (ajena) return new AjustesRecordatoriosError("plantilla_no_aprobada", NO_EXISTE);
  if (antes.activos && !a.activos) return null;
  for (const tipo of tipos.filter((t) => tocaPlantilla(antes, a, t))) {
    const variables = variablesDeTipo(a, tipo);
    const id = plantillaDe(a, tipo);
    if (id) {
      const plantilla = plantillas.get(id);
      if (!plantilla) {
        return new AjustesRecordatoriosError("plantilla_no_aprobada", NO_EXISTE);
      }
      // Con los recordatorios encendidos, su plantilla tiene que estar aprobada: una
      // pendiente los dejaría en pausa sin que nadie lo decidiera. Los avisos sí la admiten.
      const admitePendiente = !(tipo === "recordatorio" && a.activos);
      const fallo = comoError(revisarPlantilla(plantilla, variables, { admitePendiente }));
      if (fallo) return fallo;
    } else if (tipo === "recordatorio" && a.activos) {
      return new AjustesRecordatoriosError("plantilla_requerida", ELIGE_PLANTILLA);
    }
    const fallo = comoError(revisarVariables(variables, tipo));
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
  // 075 — la cuarta plantilla solo se lee con la bandera: apagada, ni siquiera
  // existe en la respuesta, tenga lo que tenga la fila.
  const conProfesionales = profesionalesEnabled();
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
      ...(conProfesionales ? { plantillaCambioProfesionalId: null, variablesCambioProfesional: [] } : {}),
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
    ...(conProfesionales
      ? {
          plantillaCambioProfesionalId: fila.plantillaCambioProfesionalId,
          variablesCambioProfesional: fila.variablesCambioProfesional,
        }
      : {}),
  };
}

/** Las plantillas de la organización que los ajustes nombran. */
async function plantillasElegidas(
  organizationId: string,
  a: AjustesRecordatorios
): Promise<Map<string, DatosPlantilla>> {
  const ids = tiposDe(a)
    .map((tipo) => plantillaDe(a, tipo))
    .filter((id): id is string => id !== null);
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
  // 075 — sin la bandera, la cuarta plantilla no existe: lo que llegue de ella se ignora.
  const conProfesionales = profesionalesEnabled();
  if (!conProfesionales && usaLaVariableNueva(cambios)) {
    throw new AjustesRecordatoriosError("variable_invalida", "La variable «Quién atiende» no está disponible");
  }
  // `undefined` = no lo tocaron; `null` = lo vaciaron a propósito.
  const tocados = Object.fromEntries(
    Object.entries(cambios).filter(
      ([clave, valor]) => valor !== undefined && (conProfesionales || !CLAVES_DE_075.has(clave))
    )
  );
  const pedidos: AjustesRecordatorios = { ...antes, ...tocados };
  const despues: AjustesRecordatorios = {
    ...pedidos,
    minutos: normalizarMinutos(pedidos.minutos),
    nombreRespaldo: pedidos.nombreRespaldo.trim() || NOMBRE_RESPALDO_POR_DEFECTO,
    ubicacionPorDefecto: pedidos.ubicacionPorDefecto?.trim() || null,
  };

  const error = validarAjustes(despues, await plantillasElegidas(organizationId, despues), antes);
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
  const { template } = schema;
  const [fila] = plantillaId
    ? await getDb()
        .select()
        .from(template)
        .where(scoped(template.organizationId, organizationId, eq(template.id, plantillaId)))
        .limit(1)
    : [];
  const motivo = motivoPlantillaNoLista(fila, variables, tipo);
  return fila && motivo === null
    ? { ok: true, template: fila }
    : { ok: false, motivo: motivo ?? ELIGE_PLANTILLA };
}

/** El `{{negocio}}` de las plantillas: el que sale en el envío y en la vista previa. */
export async function nombreDelNegocio(organizationId: string): Promise<string> {
  const { organization } = schema;
  const [fila] = await getDb()
    .select({ name: organization.name })
    .from(organization)
    .where(scoped(organization.id, organizationId))
    .limit(1);
  return fila?.name ?? "";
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
