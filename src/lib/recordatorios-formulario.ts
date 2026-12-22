/**
 * 070 — Lo puro de Ajustes → Agenda → Recordatorios: la lista editable, el
 * mapeo y la vista previa de cada plantilla, y qué se manda al guardar. Las
 * reglas son las de `recordatorios.ts`, las mismas del servidor.
 */
import {
  aMinutos,
  CAMPOS_DE_TIPO,
  deMinutos,
  ETIQUETA_VARIABLE_CON_PROFESIONAL,
  motivoPlantillaNoLista,
  revisarVariables,
  validarMinutos,
  type Exigencia,
  type TipoEnvio,
  type Unidad,
  type VariableCita,
} from "@/lib/recordatorios";
import { countVariables, renderBody } from "@/lib/templates";
import { hora12 } from "@/lib/time/calendar";
import type { TemplateDto } from "@/lib/types";
import { enFrase } from "@/lib/vocabulario";
import type { AjustesRecordatorios } from "@/server/recordatorios/ajustes";

/** Los ajustes como los usa la pantalla: `vigentesDesde` lo decide el servidor. */
export type AjustesGuardados = Omit<AjustesRecordatorios, "vigentesDesde">;

/**
 * Los tres envíos de siempre, en el orden de la pantalla. `cambio_profesional`
 * (075) no va aquí: solo existe con la bandera `PROFESIONALES`, y entonces el
 * formulario trae su bloque aparte (`formularioDe(…, true)`).
 */
export const TIPOS_DE_ENVIO: readonly Exclude<TipoEnvio, "cambio_profesional">[] = [
  "recordatorio",
  "cancelacion",
  "reprogramacion",
];

/**
 * 075 — ¿Los ajustes traen la cuarta plantilla? Solo con la bandera
 * `PROFESIONALES`; entonces la tarjeta pinta su bloque (con o sin plantilla
 * elegida: hay que poder elegirla antes de encender el modo).
 */
export function conCuartaPlantilla(guardado: AjustesGuardados): boolean {
  return guardado.plantillaCambioProfesionalId !== undefined || guardado.variablesCambioProfesional !== undefined;
}

/** Los bloques que el formulario pinta, en orden: los tres de siempre y, si lo trae, el cuarto. */
export function tiposDelFormulario(form: Formulario): TipoEnvio[] {
  return form.bloques.cambio_profesional ? [...TIPOS_DE_ENVIO, "cambio_profesional"] : [...TIPOS_DE_ENVIO];
}

/**
 * El título y la ayuda de cada bloque. `profesional` es la palabra del negocio
 * («Doctor», «Profesional»): solo el cuarto bloque la nombra.
 */
export function textosDeBloque(tipo: TipoEnvio, profesional: string): { titulo: string; ayuda: string } {
  switch (tipo) {
    case "recordatorio":
      return { titulo: "Recordatorio", ayuda: "Lo que le llega al paciente antes de su cita." };
    case "cancelacion":
      return { titulo: "Cancelación", ayuda: "El aviso de que su cita se canceló, cuando se decide notificarle." };
    case "reprogramacion":
      return { titulo: "Reprogramación", ayuda: "El aviso de que su cita cambió, cuando se decide notificarle." };
    case "cambio_profesional":
      return {
        titulo: `Misma hora, otro ${enFrase(profesional)}`,
        ayuda: `El aviso de que su cita sigue a la misma hora, pero con otro ${enFrase(profesional)}.`,
      };
  }
}

/** El interruptor «Enviar los avisos de cambio sin preguntar» (`avisosAutomaticos`) y su ayuda. */
export function textoDeAvisosAutomaticos(profesional: string): { titulo: string; ayuda: string } {
  return {
    titulo: "Enviar los avisos de cambio sin preguntar",
    ayuda: `Al mover, cancelar o cambiar de ${enFrase(profesional)}, la opción "lo envía el CRM" viene marcada. Si el envío falla, queda en Pendientes.`,
  };
}

/** Un recordatorio de la lista, tal como se está escribiendo. */
export type Fila = { cantidad: string; unidad: Unidad };
/** Lo que llena una `{{n}}`; vacío mientras nadie lo haya elegido. */
export type Asignacion = VariableCita | "";
export type Bloque = { plantillaId: string | null; variables: Asignacion[] };
export type Formulario = {
  activos: boolean;
  filas: Fila[];
  /** El cuarto bloque (075) existe solo si `formularioDe` se llamó con `conProfesionales`. */
  bloques: Record<Exclude<TipoEnvio, "cambio_profesional">, Bloque> & { cambio_profesional?: Bloque };
  nombreRespaldo: string;
  ubicacionPorDefecto: string;
};

/* ------------------------------------------------------------------ lista */

export function filaDeMinutos(minutos: number): Fila {
  const { cantidad, unidad } = deMinutos(minutos);
  return { cantidad: String(cantidad), unidad };
}

export function minutosDeFila({ cantidad, unidad }: Fila): number {
  return cantidad.trim() ? aMinutos(Number(cantidad), unidad) : Number.NaN;
}

export function errorDeFila(fila: Fila): string | null {
  const minutos = minutosDeFila(fila);
  return Number.isNaN(minutos) ? "Escribe una cantidad" : validarMinutos([minutos]);
}

export function errorDeLista(filas: Fila[]): string | null {
  return filas.map(errorDeFila).find(Boolean) ?? validarMinutos(filas.map(minutosDeFila));
}

/** Un día, una hora, una semana, dos días, tres horas. */
const PROPUESTAS = [1440, 60, 10080, 2880, 180];

/** La primera propuesta que aún no está en la lista. */
export function filaNueva(filas: Fila[]): Fila {
  const puestas = new Set(filas.map(minutosDeFila));
  return filaDeMinutos(PROPUESTAS.find((m) => !puestas.has(m)) ?? 1440);
}

/* ------------------------------------------------------------- plantillas */

export const IDIOMA_SUGERIDO = "es";

/** plan §7. La hora va antes de la fecha: «p. m.» nunca queda pegada a un punto. */
export const PLANTILLAS_SUGERIDAS: Record<
  TipoEnvio,
  { name: string; body: string; variables: readonly VariableCita[] }
> = {
  recordatorio: {
    name: "recordatorio_cita",
    body: "Hola {{1}}, te recordamos tu cita en {{2}} a las {{3}} del {{4}}. Si necesitas cambiarla, respóndenos por aquí.",
    variables: ["nombre", "negocio", "hora", "fecha"],
  },
  cancelacion: {
    name: "cita_cancelada",
    body: "Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.",
    variables: ["nombre", "hora", "fecha"],
  },
  reprogramacion: {
    name: "cita_reprogramada",
    body: "Hola {{1}}, tu cita cambió: ahora es a las {{2}} del {{3}}. Si no te sirve, respóndenos por aquí.",
    variables: ["nombre", "hora", "fecha"],
  },
  cambio_profesional: {
    name: "cita_cambio_profesional",
    body: "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí.",
    variables: ["nombre", "hora", "fecha", "profesional"],
  },
};

/** La que ya usa el nombre de la sugerida en su idioma: Meta no admite otra igual. */
export function sugeridaExistente(plantillas: TemplateDto[], tipo: TipoEnvio): TemplateDto | undefined {
  const { name } = PLANTILLAS_SUGERIDAS[tipo];
  return plantillas.find((p) => p.name === name && p.language === IDIOMA_SUGERIDO);
}

/**
 * Lo que se puede elegir para una `{{n}}` en ese tipo de envío. «Quién atiende»
 * (075) solo se ofrece con `conProfesionales`: sin la bandera, la lista es la
 * de siempre.
 */
export function variablesDe(tipo: TipoEnvio, conProfesionales = false): VariableCita[] {
  return (Object.keys(ETIQUETA_VARIABLE_CON_PROFESIONAL) as VariableCita[]).filter(
    (v) => (conProfesionales || v !== "profesional") && !revisarVariables([v], tipo)
  );
}

/**
 * Cómo llegan asignadas las variables al poner una plantilla en un bloque: la
 * guardada, con lo guardado; la del texto sugerido, con su mapeo hecho; las
 * demás, sin asignar.
 */
export function asignacionPara(
  plantilla: TemplateDto | undefined,
  tipo: TipoEnvio,
  guardado: AjustesGuardados
): Asignacion[] {
  if (!plantilla) return [];
  const campos = CAMPOS_DE_TIPO[tipo];
  const sugerida = PLANTILLAS_SUGERIDAS[tipo];
  const base =
    plantilla.id === guardado[campos.plantilla]
      ? (guardado[campos.variables] ?? [])
      : plantilla.body.trim() === sugerida.body
        ? sugerida.variables
        : [];
  return Array.from({ length: countVariables(plantilla.body) }, (_, i) => base[i] ?? "");
}

const asignadas = (bloque: Bloque) => bloque.variables.filter((v) => v !== "");

/**
 * Lo que le falta a lo elegido en un bloque para enviarse (o, con
 * `admitePendiente`, para dejarlo elegido), con el texto de `plantillaLista`.
 */
export function motivoDeBloque(
  bloque: Bloque,
  plantillas: TemplateDto[],
  tipo: TipoEnvio,
  exigencia?: Exigencia
): string | null {
  const elegida = plantillas.find((p) => p.id === bloque.plantillaId);
  return motivoPlantillaNoLista(elegida, asignadas(bloque), tipo, exigencia);
}

/* ------------------------------------------------------------ interruptor */

export type EstadoDelInterruptor = {
  /** Solo se impide ENCENDER: apagar, o deshacer un apagado sin guardar, siempre se puede. */
  bloqueado: boolean;
  /** Lo que se explica debajo, una línea por cosa. */
  avisos: string[];
};

/**
 * «En pausa» habla de lo guardado, que es lo que mira el barrido
 * (`plantillaLista`); lo que falta en la pantalla se dice aparte.
 */
export function estadoDelInterruptor(
  form: Formulario,
  guardado: AjustesGuardados,
  plantillas: TemplateDto[]
): EstadoDelInterruptor {
  // Encendidos que se van a apagar: no hay nada que explicar.
  if (guardado.activos && !form.activos) return { bloqueado: false, avisos: [] };
  const enPantalla = motivoDeBloque(form.bloques.recordatorio, plantillas, "recordatorio");
  const pausa = guardado.activos
    ? motivoPlantillaNoLista(
        plantillas.find((p) => p.id === guardado.plantillaRecordatorioId),
        guardado.variablesRecordatorio,
        "recordatorio"
      )
    : null;
  return {
    bloqueado: !form.activos && enPantalla !== null,
    avisos: [pausa && `En pausa: ${pausa}`, enPantalla !== pausa && enPantalla].filter(
      (aviso): aviso is string => Boolean(aviso)
    ),
  };
}

/**
 * Lo que se le dice a quien eligió una plantilla que Meta aún revisa. Con los
 * recordatorios encendidos, la de recordatorio no se puede guardar así: los
 * dejaría en pausa sin que nadie lo decidiera (`validarAjustes`).
 */
export function avisoDePendiente(tipo: TipoEnvio, activos: boolean): string {
  if (tipo === "recordatorio" && activos) {
    return "Meta aún la revisa. Con los recordatorios encendidos se guarda cuando Meta la apruebe; mientras, deja la que tenías o apágalos para dejarla elegida.";
  }
  return "Meta aún la revisa. Puedes guardarla ya: no se envía hasta que la apruebe.";
}

/* ----------------------------------------------------------- vista previa */

/** La cita de ejemplo con que se pinta cada plantilla. */
export function valoresDeEjemplo(negocio: string, ubicacionPorDefecto: string): Record<VariableCita, string> {
  return {
    nombre: "Ana Pérez",
    fecha: "viernes 11 de diciembre",
    hora: hora12(15 * 60),
    sede: "Centro",
    ubicacion: ubicacionPorDefecto.trim() || negocio,
    negocio,
    profesional: "Dra. Ruiz",
    fecha_anterior: "jueves 10 de diciembre",
    hora_anterior: hora12(10 * 60),
  };
}

/** El mensaje con la cita de ejemplo; lo que falta asignar se sigue viendo como `{{n}}`. */
export function vistaPrevia(body: string, variables: Asignacion[], valores: Record<VariableCita, string>): string {
  return renderBody(
    body,
    Array.from({ length: countVariables(body) }, (_, i) => {
      const variable = variables[i];
      return variable ? valores[variable] : `{{${i + 1}}}`;
    })
  );
}

/* ---------------------------------------------------------------- guardar */

function bloqueGuardado(guardado: AjustesGuardados, tipo: TipoEnvio, plantillas: TemplateDto[]): Bloque {
  const campos = CAMPOS_DE_TIPO[tipo];
  // Los campos del cuarto tipo (075) no vienen con la bandera apagada.
  const plantillaId = guardado[campos.plantilla] ?? null;
  const elegida = plantillas.find((p) => p.id === plantillaId);
  return {
    plantillaId,
    variables: elegida ? asignacionPara(elegida, tipo, guardado) : [...(guardado[campos.variables] ?? [])],
  };
}

/**
 * `conProfesionales` (075, la bandera `PROFESIONALES`) añade el cuarto bloque,
 * «misma hora, otro profesional». Es pura y no lee la bandera: quien la llama
 * en el servidor le pasa `profesionalesEnabled()`. Sin él, el formulario es el
 * de siempre.
 */
export function formularioDe(
  guardado: AjustesGuardados,
  plantillas: TemplateDto[],
  conProfesionales = false
): Formulario {
  const bloque = (tipo: TipoEnvio) => bloqueGuardado(guardado, tipo, plantillas);
  const bloques: Formulario["bloques"] = {
    recordatorio: bloque("recordatorio"),
    cancelacion: bloque("cancelacion"),
    reprogramacion: bloque("reprogramacion"),
  };
  if (conProfesionales) bloques.cambio_profesional = bloque("cambio_profesional");
  return {
    activos: guardado.activos,
    filas: guardado.minutos.map(filaDeMinutos),
    bloques,
    nombreRespaldo: guardado.nombreRespaldo,
    ubicacionPorDefecto: guardado.ubicacionPorDefecto ?? "",
  };
}

export type Envio = {
  /** El cuerpo del `PUT`: lo que no va, el servidor lo deja como está. */
  cuerpo: Partial<AjustesGuardados>;
  /** Bloques que se quedan en la pantalla sin guardar, y por qué. */
  omitidos: { tipo: TipoEnvio; motivo: string }[];
  listaSinGuardar: boolean;
};

/**
 * Qué se manda al guardar. Solo viajan las plantillas que se tocaron, también
 * las que Meta aún revisa. Al apagar, lo que esté a medias se queda en la
 * pantalla: apagar siempre se puede, y el servidor no revisa lo que se guarda
 * apagando. Lo demás que no sirva viaja, y el servidor responde por qué.
 */
export function cuerpoDeGuardado(form: Formulario, guardado: AjustesGuardados, plantillas: TemplateDto[]): Envio {
  const apaga = guardado.activos && !form.activos;
  const listaSinGuardar = apaga && errorDeLista(form.filas) !== null;
  const cuerpo: Envio["cuerpo"] = {
    activos: form.activos,
    nombreRespaldo: form.nombreRespaldo,
    ubicacionPorDefecto: form.ubicacionPorDefecto.trim() ? form.ubicacionPorDefecto : null,
  };
  // Una fila vacía viaja como 0: que la rechace el servidor, con su mensaje.
  if (!listaSinGuardar) cuerpo.minutos = form.filas.map((f) => minutosDeFila(f) || 0);

  const omitidos: Envio["omitidos"] = [];
  // Sin el cuarto bloque (bandera apagada), el cuerpo es el de siempre.
  for (const tipo of tiposDelFormulario(form)) {
    const bloque = form.bloques[tipo];
    if (!bloque) continue;
    const antes = bloqueGuardado(guardado, tipo, plantillas);
    if (bloque.plantillaId === antes.plantillaId && bloque.variables.join() === antes.variables.join()) continue;
    const aMedias =
      apaga && bloque.plantillaId !== null
        ? motivoDeBloque(bloque, plantillas, tipo, { admitePendiente: true })
        : null;
    if (aMedias !== null) {
      omitidos.push({ tipo, motivo: aMedias });
      continue;
    }
    const campos = CAMPOS_DE_TIPO[tipo];
    cuerpo[campos.plantilla] = bloque.plantillaId;
    cuerpo[campos.variables] = asignadas(bloque);
  }
  return { cuerpo, omitidos, listaSinGuardar };
}

/** El formulario tras un guardado: lo del servidor, y lo que no viajó como se escribió. */
export function formularioTrasGuardar(
  form: Formulario,
  guardado: AjustesGuardados,
  plantillas: TemplateDto[],
  envio: Envio
): Formulario {
  // El cuarto bloque (075) sigue en la pantalla si ya estaba.
  const nuevo = formularioDe(guardado, plantillas, form.bloques.cambio_profesional !== undefined);
  for (const { tipo } of envio.omitidos) {
    const escrito = form.bloques[tipo];
    if (escrito) nuevo.bloques[tipo] = escrito;
  }
  return envio.listaSinGuardar ? { ...nuevo, filas: form.filas } : nuevo;
}
