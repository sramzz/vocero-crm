/**
 * 070 — Lo que llena cada `{{n}}` de las plantillas de cita (plan §7). Pura.
 *
 * Meta rechaza el envío si un parámetro llega vacío o con saltos de línea:
 * ningún valor sale así de aquí.
 */
import type { VariableCita } from "@/lib/recordatorios";
import { NOMBRE_SIN_PERFIL } from "@/server/inbox/identity";

export type DatosCita = {
  contactName: string;
  scheduledAt: Date;
  /** El horario que tenía antes de moverla; solo lo usa la reprogramación. */
  anteriorAt: Date | null;
  sedeNombre: string | null;
  ubicacion: string | null;
  negocio: string;
  timezone: string;
};

const MAX_PARAMETRO = 200;
const SOLO_TELEFONO = /^\+?[\d\s()-]+$/;
const NOMBRE_POR_DEFECTO = "paciente";
/** Último recurso, por si hasta el nombre del negocio está en blanco. */
const SIN_DATO = "-";

/** Sin saltos ni tabuladores, espacios colapsados y como mucho 200 caracteres. */
export function limpiarParametro(texto: string): string {
  return (
    texto
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_PARAMETRO)
      // El corte puede partir un emoji por la mitad o dejar un espacio colgando.
      .replace(/[\uD800-\uDBFF]$/, "")
      .trimEnd()
  );
}

/**
 * El nombre del contacto; si está vacío, es solo un teléfono o es el nombre
 * provisional que la ingesta pone a quien no trae perfil, el respaldo.
 */
export function nombreParaPlantilla(nombre: string, respaldo: string): string {
  const limpio = limpiarParametro(nombre);
  if (limpio && !SOLO_TELEFONO.test(limpio) && limpio !== NOMBRE_SIN_PERFIL) return limpio;
  return limpiarParametro(respaldo) || NOMBRE_POR_DEFECTO;
}

function leerPartes(utc: Date, tz: string, formato: Intl.DateTimeFormatOptions) {
  const partes = new Intl.DateTimeFormat("es-CO", { timeZone: tz, ...formato }).formatToParts(utc);
  return (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? "";
}

/** «viernes 11 de diciembre», en la zona del negocio. */
export function fechaParaPlantilla(utc: Date, tz: string): string {
  const parte = leerPartes(utc, tz, { weekday: "long", day: "numeric", month: "long" });
  return `${parte("weekday")} ${parte("day")} de ${parte("month")}`;
}

/**
 * «3:00 p. m.», en la zona del negocio. El «a. m.»/«p. m.» lo pone el código:
 * `Intl` lo escribe distinto según la versión de Node.
 */
export function horaParaPlantilla(utc: Date, tz: string): string {
  const parte = leerPartes(utc, tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const h24 = Number(parte("hour"));
  const minutos = parte("minute").padStart(2, "0");
  return `${h24 % 12 || 12}:${minutos} ${h24 < 12 ? "a. m." : "p. m."}`;
}

function primeroConTexto(...candidatos: (string | null)[]): string {
  return candidatos.map((c) => limpiarParametro(c ?? "")).find(Boolean) ?? SIN_DATO;
}

type Opciones = { nombreRespaldo: string; ubicacionPorDefecto: string | null };

function valorDe(variable: VariableCita, datos: DatosCita, opciones: Opciones): string {
  const { scheduledAt, timezone, negocio } = datos;
  const anterior = datos.anteriorAt ?? scheduledAt;
  switch (variable) {
    case "nombre":
      return nombreParaPlantilla(datos.contactName, opciones.nombreRespaldo);
    case "fecha":
      return fechaParaPlantilla(scheduledAt, timezone);
    case "hora":
      return horaParaPlantilla(scheduledAt, timezone);
    case "sede":
      return primeroConTexto(datos.sedeNombre, negocio);
    case "ubicacion":
      return primeroConTexto(datos.ubicacion, opciones.ubicacionPorDefecto, negocio);
    case "negocio":
      return primeroConTexto(negocio);
    case "fecha_anterior":
      return fechaParaPlantilla(anterior, timezone);
    case "hora_anterior":
      return horaParaPlantilla(anterior, timezone);
  }
}

/** El elemento `i` del resultado llena la variable `{{i+1}}`. */
export function valoresDePlantilla(
  mapeo: VariableCita[],
  datos: DatosCita,
  opciones: Opciones
): string[] {
  return mapeo.map((variable) => valorDe(variable, datos, opciones));
}
