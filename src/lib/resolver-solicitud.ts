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

// ── T56b · aprobar o rechazar ───────────────────────────────────────────────

/** «Falta 1 cita» / «Faltan 2 citas». */
export function textoFaltan(n: number): string {
  return n === 1 ? "Falta 1 cita" : `Faltan ${n} citas`;
}

/** El botón «Aprobar cambio»: apagado mientras quede una cita afectada o esté trabajando. */
export function estadoDeAprobar(c: { afectadas: number; trabajando: boolean }): { habilitado: boolean; texto: string } {
  if (c.afectadas > 0) return { habilitado: false, texto: textoFaltan(c.afectadas) };
  if (c.trabajando) return { habilitado: false, texto: "Aprobando…" };
  return { habilitado: true, texto: "Aprobar cambio" };
}

/** Lo que se lee junto a «Aprobar cambio», antes de apretarlo. */
export function textoDeAprobar(profesionalNombre: string): string {
  return `Aprobar cambia el horario de ${profesionalNombre} como lo pidió y cierra la solicitud.`;
}

/** La confirmación de «Rechazar». */
export const TEXTO_DE_RECHAZO = "El horario queda como estaba. Las citas ya movidas no se deshacen.";

export type ResultadoDeSolicitud =
  | { tipo: "hecho" }
  /** 409 `citas_sin_resolver`: mientras tanto se añadió otra cita; hay que volver a pedir la solicitud. */
  | { tipo: "faltan"; mensaje: string }
  /** 409 `ya_resuelta` o 404: otra persona la resolvió. Se dice y se cierra. */
  | { tipo: "ya_resuelta"; mensaje: string }
  | { tipo: "error"; mensaje: string };

/**
 * Qué hacer con lo que contestó `PATCH /api/agenda/solicitudes/{id}`. `status`
 * es `null` si la red falló; `json` es lo que se pudo leer del cuerpo (o `null`).
 */
export function resultadoDeSolicitud(
  status: number | null,
  json: unknown,
  accion: "aprobar" | "rechazar" | "retirar" = "aprobar"
): ResultadoDeSolicitud {
  if (status === null) return { tipo: "error", mensaje: "No se pudo conectar con el servidor. Intenta de nuevo." };
  if (status >= 200 && status < 300) return { tipo: "hecho" };
  const cuerpo = (json && typeof json === "object" ? json : {}) as {
    error?: { code?: unknown; message?: unknown };
    afectadas?: unknown;
  };
  const codigo = typeof cuerpo.error?.code === "string" ? cuerpo.error.code : null;
  const mensajeDelServidor = typeof cuerpo.error?.message === "string" && cuerpo.error.message ? cuerpo.error.message : null;

  if (status === 409 && codigo === "citas_sin_resolver") {
    const n = typeof cuerpo.afectadas === "number" && cuerpo.afectadas > 0 ? cuerpo.afectadas : null;
    const base = "Mientras tanto se añadió una cita que también hay que resolver.";
    return { tipo: "faltan", mensaje: n === null ? base : `${base} ${textoFaltan(n)}.` };
  }
  if ((status === 409 && codigo === "ya_resuelta") || status === 404) {
    return {
      tipo: "ya_resuelta",
      mensaje: status === 404 ? "Esa solicitud ya no existe." : "Otra persona ya resolvió esta solicitud.",
    };
  }
  if (status === 403) {
    return { tipo: "error", mensaje: `No tienes permiso para ${accion === "retirar" ? "retirar" : "resolver"} esta solicitud.` };
  }
  return { tipo: "error", mensaje: mensajeDelServidor ?? "No se pudo completar la acción. Intenta de nuevo." };
}

/** Lo que se lee junto a «Retirar solicitud» (editor de horario), antes de apretarlo. */
export function textoDeRetirar(): string {
  return "Retirar anula esta solicitud: el horario sigue como está.";
}
