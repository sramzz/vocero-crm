/**
 * 052 — El filtro «Por vencer» de la bandeja y el aviso «Vence en…» de la
 * fila. Puros, para probarlos sin navegador. («Sin responder» se quitó en la
 * enmienda del 2026-10-23.)
 *
 * 077 — También la regla de «Sin asignar» (068), que vivía en la lista.
 */

/** Margen para contestar antes de que cierre la ventana del canal. */
export const POR_VENCER_MS = 2 * 3_600_000;

type ConVentana = { windowOpen: boolean; windowRemainingMs: number };

/** La ventana sigue abierta pero le quedan 2 h o menos. */
export function porVencer(c: ConVentana): boolean {
  return c.windowOpen && c.windowRemainingMs > 0 && c.windowRemainingMs <= POR_VENCER_MS;
}

/** «Vence en 1 h 20 min» / «Vence en 45 min» / «Vence en menos de 1 min». */
export function etiquetaVence(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "Vence en menos de 1 min";
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `Vence en ${m} min`;
  return m === 0 ? `Vence en ${h} h` : `Vence en ${h} h ${m} min`;
}

/** Lo que la regla de «Sin asignar» mira de una conversación. */
type ConTrabajo = {
  tramo?: { sedeId: string | null; phoneNumberId: string | null } | null;
  soloHistorial?: boolean;
  trabajo?: {
    estado: "cola" | "atencion" | "espera" | "finalizado";
    propio: boolean;
    responsable?: string | null;
  } | null;
  aiEnabled: boolean;
  handoffAt: string | null;
  lastMessageAt: string | null;
};

/** La lleva la IA: nunca pasó a una persona, o quien la llevaba se la devolvió. */
export function conLaIa(hilo: ConTrabajo): boolean {
  return (!hilo.trabajo || hilo.trabajo.estado === "finalizado") && hilo.aiEnabled && !hilo.handoffAt;
}

export function estaAbierta(hilo: ConTrabajo): boolean {
  return Boolean(hilo.tramo && !hilo.soloHistorial &&
    (hilo.trabajo && !conLaIa(hilo) ? hilo.trabajo.estado !== "finalizado" : hilo.lastMessageAt));
}

export function sinResponsable(hilo: ConTrabajo): boolean {
  const trabajo = hilo.trabajo;
  return estaAbierta(hilo) && !trabajo?.propio && !trabajo?.responsable && trabajo?.estado !== "atencion";
}

/** 068/077 — Entra en «Sin asignar»: abierta, sin persona, y en una sede (o en Recepción si puedes verla). */
export function enColaSinAsignar(hilo: ConTrabajo, puedeRecepcion: boolean): boolean {
  return sinResponsable(hilo) && Boolean(hilo.tramo?.sedeId || (puedeRecepcion && hilo.tramo?.phoneNumberId));
}
