import { addDaysISO, dayIsoInTz } from "@/lib/time/slots";

/**
 * 075 · T51b — Las reglas de «Mis citas» (la pantalla de la cuenta del doctor)
 * que no dependen de dibujar nada. Puras: la pantalla las llama y la prueba
 * `profesionales-mis-citas-dias.test.ts` las fija.
 */

/** Hoy y los siete días siguientes: lo que el doctor puede recorrer. */
export const DIAS_ADELANTE = 7;

export const TEXTO_SIN_CITAS = "No tienes citas este día.";
export const MENSAJE_SIN_VINCULAR =
  "Tu cuenta aún no está vinculada. Pídeselo a quien administra la agenda.";

/** La ventana de días (los dos extremos incluidos), a partir de «hoy» en la zona del negocio. */
export function ventanaDeMisCitas(hoy: string): { desde: string; hasta: string } {
  return { desde: hoy, hasta: addDaysISO(hoy, DIAS_ADELANTE) };
}

/** El día de al lado dentro de la ventana, o `null` si ya no hay más en esa dirección. */
export function diaVecino(dia: string, hoy: string, paso: 1 | -1): string | null {
  const { desde, hasta } = ventanaDeMisCitas(hoy);
  const vecino = addDaysISO(dia, paso);
  return vecino < desde || vecino > hasta ? null : vecino;
}

type CitaDeLista = {
  kind: "session" | "block";
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  isTest: boolean;
  scheduledAtUtc: string;
};

/**
 * Las citas de un día en la zona del negocio, por hora de inicio. Sin
 * bloqueos (la ausencia no es una cita), sin canceladas y sin las del
 * Laboratorio: lo mismo que Citas esconde por defecto.
 */
export function citasDelDia<T extends CitaDeLista>(citas: readonly T[], dia: string, timezone: string): T[] {
  return citas
    .filter(
      (c) =>
        c.kind === "session" &&
        c.status !== "cancelada" &&
        !c.isTest &&
        dayIsoInTz(new Date(c.scheduledAtUtc), timezone) === dia
    )
    .sort((a, b) => Date.parse(a.scheduledAtUtc) - Date.parse(b.scheduledAtUtc));
}

export type EstadoDeMarca = "libre" | "bloqueado" | "elegido";

/**
 * Los dos botones de una cita. Se habilitan desde la hora de inicio; el que ya
 * se eligió queda marcado y el otro libre (para corregir un toque equivocado).
 * Una cita cancelada, de prueba o un bloqueo no se marcan nunca.
 */
export function botonesDeMarca(
  cita: CitaDeLista,
  ahoraMs: number
): { asistio: EstadoDeMarca; noAsistio: EstadoDeMarca } {
  const cerrado = { asistio: "bloqueado", noAsistio: "bloqueado" } as const;
  if (cita.kind !== "session" || cita.isTest || cita.status === "cancelada") return cerrado;
  if (ahoraMs < Date.parse(cita.scheduledAtUtc)) return cerrado;
  return {
    asistio: cita.status === "realizada" ? "elegido" : "libre",
    noAsistio: cita.status === "no_show" ? "elegido" : "libre",
  };
}

/**
 * Qué muestra la pantalla según lo que ya se sabe del perfil de la cuenta
 * (`GET /api/agenda/mi-perfil`): `undefined` es «aún no llega».
 */
export function contenidoDeMisCitas(estado: {
  perfil: { id: string; nombre: string } | null | undefined;
  /** La lectura del perfil falló. */
  fallo: boolean;
}): "cargando" | "error" | "sin-vincular" | "citas" {
  if (estado.fallo) return "error";
  if (estado.perfil === undefined) return "cargando";
  return estado.perfil === null ? "sin-vincular" : "citas";
}
