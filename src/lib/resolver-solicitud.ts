import type { TipoAvisoCambio } from "@/lib/agenda-profesionales";
import { cuerpoDeCambio } from "@/components/bookings/confirmar-cambio-cita";
import type { ModoDeAviso } from "@/server/recordatorios/tipos";

/**
 * 075 (T56) — Las reglas de la pantalla «Resolver solicitud», sin React: qué
 * puede hacerse con cada cita afectada, cuándo se habilita «Aplicar» y qué se
 * le cuenta a quien resuelve antes de que ocurra. El diálogo solo las pinta.
 * Reutiliza, sin repetirlas, las reglas del cajón de la cita: el cuerpo del
 * `PATCH` (`cuerpoDeCambio`) y cómo se preelige el aviso.
 */

/** Lo que se hace con una cita que el cambio de horario deja fuera. */
export type QueHacer = "mover" | "pasar" | "cancelar";

/** Qué plantilla de aviso corresponde a cada acción (la misma que usa el cajón de la cita). */
export function tipoDeAvisoDe(que: QueHacer): TipoAvisoCambio {
  return que === "mover" ? "reprogramacion" : que === "cancelar" ? "cancelacion" : "cambio_profesional";
}

export type OpcionDeCita = {
  valor: QueHacer;
  texto: string;
  habilitada: boolean;
  /** Lo que se lee junto a una opción apagada («nadie puede»). */
  nota: string | null;
};

/**
 * Las tres opciones de «Qué hacer». «Pasar a otro {profesional}» solo se
 * habilita si `GET /api/bookings/{id}/opciones` dijo que alguien puede a esa
 * hora: sin nadie, está apagada y dice «nadie puede». `null` mientras se
 * busca; `fallo` si la consulta no respondió (no se afirma que nadie pueda).
 */
export function opcionesDeCita(
  estado: { profesionalesLibres: number | null; fallo?: boolean },
  palabraProfesional: string
): OpcionDeCita[] {
  const buscando = estado.profesionalesLibres === null && !estado.fallo;
  const hayAlguien = (estado.profesionalesLibres ?? 0) > 0 && !estado.fallo;
  return [
    { valor: "mover", texto: "Mover", habilitada: true, nota: null },
    {
      valor: "pasar",
      texto: `Pasar a otro ${palabraProfesional} a la misma hora`,
      habilitada: hayAlguien,
      nota: hayAlguien ? null : estado.fallo ? "no se pudo comprobar" : buscando ? "buscando quién puede…" : "nadie puede",
    },
    { valor: "cancelar", texto: "Cancelar", habilitada: true, nota: null },
  ];
}

/** ¿Se puede apretar «Aplicar»? Hay que saber qué hacer, con qué, y cómo se avisa; y no estar ya trabajando. */
export function puedeAplicar(c: {
  que: QueHacer | null;
  startUtc: string | null;
  profesionalId: string | null;
  /** Ya se sabe si se le puede avisar por el CRM (la opción de aviso está preelegida). */
  avisoListo: boolean;
  trabajando: boolean;
}): boolean {
  if (c.trabajando || c.que === null || !c.avisoListo) return false;
  if (c.que === "mover") return c.startUtc !== null;
  if (c.que === "pasar") return c.profesionalId !== null;
  return true;
}

/** El cuerpo del `PATCH /api/bookings/{id}` de cada acción. */
export function cuerpoDeAplicar(c: {
  que: QueHacer;
  startUtc: string | null;
  profesionalId: string | null;
  aviso: ModoDeAviso;
}): Record<string, unknown> {
  if (c.que === "pasar") return { action: "reassign", profesionalId: c.profesionalId, aviso: c.aviso };
  const decision = { notificar: c.aviso === "crm", aviso: c.aviso };
  if (c.que === "cancelar") return cuerpoDeCambio({ tipo: "cancelacion" }, decision);
  return cuerpoDeCambio(
    {
      tipo: "reprogramacion",
      startUtc: c.startUtc ?? "",
      ...(c.profesionalId ? { profesionalId: c.profesionalId } : {}),
    },
    decision
  );
}

const COMO_SE_AVISA: Record<ModoDeAviso, string> = {
  crm: "Se le avisa por WhatsApp desde el CRM.",
  recepcion: "Recepción hablará con el cliente.",
  ninguno: "No se le avisa.",
};

/**
 * La frase que se lee ANTES de apretar «Aplicar»: qué le va a pasar a la cita
 * y cómo se entera el cliente.
 */
export function textoDeLoQuePasara(c: {
  que: QueHacer | null;
  contactoNombre: string;
  /** «lun 21 dic, 15:00»: cuándo es la cita hoy. */
  label: string;
  aviso: ModoDeAviso;
  /** La hora elegida al mover («mar 22 dic, 10:00»). */
  nuevaHora?: string | null;
  /** Con quién queda (al pasar o al mover a la hora de otro). */
  profesionalNombre?: string | null;
}): string {
  const cierre = COMO_SE_AVISA[c.aviso];
  if (c.que === null) return `Elige qué hacer con la cita de ${c.contactoNombre}.`;
  if (c.que === "cancelar") return `Se cancelará la cita de ${c.contactoNombre} del ${c.label}. ${cierre}`;
  if (c.que === "mover") {
    if (!c.nuevaHora) return `Elige a qué hora se mueve la cita de ${c.contactoNombre}.`;
    const con = c.profesionalNombre ? `, con ${c.profesionalNombre}` : "";
    return `Se moverá la cita de ${c.contactoNombre} al ${c.nuevaHora}${con}. ${cierre}`;
  }
  if (!c.profesionalNombre) return `Elige a quién pasa la cita de ${c.contactoNombre}.`;
  return `La cita de ${c.contactoNombre} del ${c.label} pasará a ${c.profesionalNombre}, a la misma hora. ${cierre}`;
}

/**
 * Quien no puede aprobar ve la solicitud, sin botones, y se le dice quién la
 * resuelve. Una solicitud que ya no está pendiente tampoco se edita.
 */
export function vistaDeSolicitud(s: {
  puedoAprobar: boolean;
  estado?: "pendiente" | "aprobada" | "rechazada" | "retirada";
}): { editable: boolean; nota: string | null } {
  const estado = s.estado ?? "pendiente";
  if (estado !== "pendiente") {
    return { editable: false, nota: `Esta solicitud ya fue ${estado === "aprobada" ? "aprobada" : estado === "rechazada" ? "rechazada" : "retirada"}.` };
  }
  return s.puedoAprobar
    ? { editable: true, nota: null }
    : { editable: false, nota: "Lo resuelve quien supervisa la sede." };
}
