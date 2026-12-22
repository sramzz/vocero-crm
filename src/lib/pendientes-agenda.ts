import { MOTIVO_AVISO_YA_INTENTADO, type PendienteDto } from "@/lib/agenda-profesionales";
import { FILTRO_BAJA, FILTRO_SIN } from "@/lib/filtro-citas-profesional";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";

/**
 * 075 (T55) — Las reglas del panel de Pendientes, sin React: qué botones lleva
 * cada tipo de pendiente, qué se dice cuando no se ofrece el aviso por
 * WhatsApp y qué filas fijas hay arriba. Así una prueba unitaria las afirma
 * sin dibujar nada.
 */

export type AccionDePendiente = "resolver_solicitud" | "enviar_aviso" | "abrir_chat" | "ya_avise" | "entendido";

/** Lo que se le dice a quien no puede enviar el aviso si el servidor no dio el motivo. */
const SIN_MOTIVO = "No se puede enviar este aviso por WhatsApp";

/**
 * El texto que reemplaza a «Enviar aviso por WhatsApp» cuando no se ofrece: el
 * motivo que dio el servidor. Si ya se intentó, el intento se gastó (salió o
 * falló) y el aviso se da por el chat: se dice.
 */
export function textoSinAviso(motivo: string | null | undefined): string {
  const texto = motivo?.trim() || SIN_MOTIVO;
  if (texto !== MOTIVO_AVISO_YA_INTENTADO) return texto;
  return `${texto}. Avísale por el chat.`;
}

/**
 * Los botones de un pendiente, en el orden en que se pintan, y el texto que
 * ocupa el lugar del aviso cuando no se ofrece (solo en `avisar_cliente`).
 * «Abrir chat» solo con conversación; «Enviar aviso» solo con `avisoDisponible`.
 */
export function botonesDePendiente(
  p: Pick<PendienteDto, "tipo" | "avisoDisponible" | "avisoMotivo" | "conversationId">
): { acciones: AccionDePendiente[]; sinAviso: string | null } {
  if (p.tipo === "solicitud_cambio") return { acciones: ["resolver_solicitud"], sinAviso: null };
  if (p.tipo === "cambio_aplicado") return { acciones: ["entendido"], sinAviso: null };
  const acciones: AccionDePendiente[] = [];
  if (p.avisoDisponible) acciones.push("enviar_aviso");
  if (p.conversationId) acciones.push("abrir_chat");
  acciones.push("ya_avise");
  return { acciones, sinAviso: p.avisoDisponible ? null : textoSinAviso(p.avisoMotivo) };
}

/** La frase de un pendiente: lo que dice su detalle. */
export function frasePendiente(p: Pick<PendienteDto, "detalle">): string {
  return p.detalle.resumen;
}

/** «1 cita afectada» / «2 citas afectadas» (solo en una solicitud). */
export function textoCitasAfectadas(p: Pick<PendienteDto, "detalle">): string | null {
  if (p.detalle.tipo !== "solicitud_cambio") return null;
  const n = p.detalle.afectadas;
  return `${n} ${n === 1 ? "cita afectada" : "citas afectadas"}`;
}

export type FilaFija = {
  clave: "sin-profesional" | "ya-no-atienden";
  texto: string;
  /** Debajo del texto, si hace falta. */
  ayuda: string | null;
  /** El filtro de la Lista al que lleva «Ver». */
  filtro: string;
};

const citas = (n: number) => `${n} ${n === 1 ? "cita" : "citas"}`;

/**
 * Las dos filas fijas de arriba: citas sin profesional y citas de profesionales
 * que ya no atienden. Una con cero no existe. Las palabras son las del negocio.
 */
export function filasFijas(
  numeros: { citasSinProfesional: number; citasDeInactivos: number },
  v: Pick<Vocabulario, "profesional">
): FilaFija[] {
  const filas: FilaFija[] = [];
  if (numeros.citasSinProfesional > 0) {
    filas.push({
      clave: "sin-profesional",
      texto: `${citas(numeros.citasSinProfesional)} sin ${enFrase(v.profesional.uno)}`,
      ayuda: null,
      filtro: FILTRO_SIN,
    });
  }
  if (numeros.citasDeInactivos > 0) {
    filas.push({
      clave: "ya-no-atienden",
      texto: `${citas(numeros.citasDeInactivos)} de ${enFrase(v.profesional.varios)} que ya no atienden`,
      ayuda: `Pásalas a otro ${enFrase(v.profesional.uno)} o cancélalas.`,
      filtro: FILTRO_BAJA,
    });
  }
  return filas;
}

/** ¿No hay nada que mostrar? Solo si la lista cargó, está vacía y no hay filas fijas. */
export function panelVacio(
  datos: { pendientes: readonly unknown[]; citasSinProfesional: number; citasDeInactivos: number } | null
): boolean {
  return datos !== null && datos.pendientes.length === 0 && datos.citasSinProfesional === 0 && datos.citasDeInactivos === 0;
}

/** El número del botón «Pendientes» (y del menú): vacío si es 0 o aún no se sabe. */
export function numeroDelContador(total: number | null | undefined): string | null {
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) return null;
  return total > 99 ? "99+" : String(total);
}
