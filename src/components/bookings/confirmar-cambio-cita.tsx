"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO, type TipoAvisoCambio } from "@/lib/agenda-profesionales";
import { hora12, longDayLabel, wallClock } from "@/lib/time/calendar";
import type { DisponibilidadAviso } from "@/server/recordatorios/avisos";
import type { ModoDeAviso, ResultadoEnvio } from "@/server/recordatorios/tipos";
import type { Booking } from "./booking-look";
import { motivoDeEnvio } from "./recordatorios-de-cita";

/**
 * 070 — Confirmar que una cita se cancela o se mueve y decidir si se le avisa
 * al paciente por WhatsApp (historias A1 y A2).
 */

export type CambioDeCita =
  | { tipo: "cancelacion" }
  | {
      tipo: "reprogramacion";
      startUtc: string;
      /** 075 — la hora elegida es de otro profesional: la cita pasa a él al moverse. */
      profesionalId?: string;
      profesionalNombre?: string;
    };

const TEXTOS: Record<TipoAvisoCambio, { confirmar: string; enCurso: string; hecho: string }> = {
  cancelacion: { confirmar: "Cancelar cita", enCurso: "Cancelando…", hecho: "La cita quedó cancelada" },
  reprogramacion: { confirmar: "Mover cita", enCurso: "Moviendo…", hecho: "La cita quedó movida" },
  // 075: el cambio de profesional o de sala usa las palabras del negocio en su propio diálogo.
  cambio_profesional: { confirmar: "Cambiar", enCurso: "Cambiando…", hecho: "El cambio quedó guardado" },
};

/** 075 — las tres maneras de avisar con el modo por profesional encendido. */
export const OPCIONES_DE_AVISO: { valor: ModoDeAviso; texto: string }[] = [
  { valor: "crm", texto: "WhatsApp, lo envía el CRM" },
  { valor: "recepcion", texto: "Recepción habla con el cliente" },
  { valor: "ninguno", texto: "No avisar" },
];

/**
 * 075 — Cómo empieza la elección de aviso: el CRM si puede avisar **y** el
 * negocio dejó los avisos automáticos; si no, Recepción.
 */
export function avisoDeEntrada(c: { disponible: boolean; automaticos: boolean }): "crm" | "recepcion" {
  return c.disponible && c.automaticos ? "crm" : "recepcion";
}

/**
 * 075 — Lo mismo, sin romper la regla de 070: cancelar una cita cuya hora ya
 * pasó suele ser ordenar la agenda y ahí avisar se decide a propósito (empieza
 * en «No avisar»).
 */
export function avisoInicial(c: {
  cambio: CambioDeCita;
  citaUtc: string;
  disponible: boolean;
  automaticos: boolean;
  ahora?: Date;
}): ModoDeAviso {
  if (!avisoMarcadoDeEntrada(c.cambio, c.citaUtc, c.ahora)) return "ninguno";
  return avisoDeEntrada(c);
}

/**
 * El cuerpo del `PATCH` de cancelar o mover. Sin el modo por profesional, el de
 * 070 (`notificar`); con él, `aviso`, y mover a la hora de otro profesional
 * lleva su `profesionalId`. Un bloqueo no tiene a quién avisar: ninguno de los dos.
 */
export function cuerpoDeCambio(
  cambio: CambioDeCita,
  decision: { notificar: boolean; aviso?: ModoDeAviso } | undefined
): Record<string, unknown> {
  const avisar =
    decision === undefined ? {} : decision.aviso !== undefined ? { aviso: decision.aviso } : { notificar: decision.notificar };
  return cambio.tipo === "cancelacion"
    ? { action: "cancel", ...avisar }
    : {
        action: "reschedule",
        startUtc: cambio.startUtc,
        ...(cambio.profesionalId ? { profesionalId: cambio.profesionalId } : {}),
        ...avisar,
      };
}

const EN_PENDIENTES = "Quedó en Pendientes para avisarle.";

/**
 * 075 — Lo que se cuenta tras un cambio: lo que no salió del aviso del CRM
 * (`textoSinAviso`) y, si quedó un pendiente, que está en Pendientes. `null`
 * si no hay nada que decir.
 */
export function textoDeCambio(
  tipo: TipoAvisoCambio,
  resultado: { aviso?: ResultadoEnvio; pendienteId?: string | null }
): string | null {
  const sinAviso = resultado.aviso ? textoSinAviso(tipo, resultado.aviso) : null;
  if (!resultado.pendienteId) return sinAviso;
  if (!sinAviso) return EN_PENDIENTES;
  return `${sinAviso}${sinAviso.endsWith(".") ? "" : "."} ${EN_PENDIENTES}`;
}

/** 075 — ¿se le puede avisar de este cambio por el CRM? (el detalle trae `avisos` por tipo). */
export async function leerDisponibilidadDeAviso(bookingId: string, tipo: TipoAvisoCambio): Promise<DisponibilidadAviso> {
  try {
    const res = await fetch(`/api/bookings/${bookingId}`);
    if (!res.ok) return SIN_COMPROBAR;
    const { booking } = (await res.json()) as {
      booking: { avisos: Partial<Record<TipoAvisoCambio, DisponibilidadAviso>> };
    };
    return booking.avisos[tipo] ?? SIN_COMPROBAR;
  } catch {
    return SIN_COMPROBAR;
  }
}

/** 075 — Las tres opciones de aviso. `aviso === null` mientras se comprueba. */
export function OpcionesDeAviso({
  nombre,
  valor,
  aviso,
  disabled,
  onCambio,
}: {
  nombre: string;
  valor: ModoDeAviso;
  aviso: DisponibilidadAviso | null;
  disabled: boolean;
  onCambio: (valor: ModoDeAviso) => void;
}) {
  const puedeAvisar = aviso?.disponible === true;
  return (
    <fieldset className="space-y-2 rounded-md border bg-subtle p-3" data-detalle="aviso">
      <legend className="px-1 text-xs font-semibold text-text-2">Cómo se le avisa al cliente</legend>
      {OPCIONES_DE_AVISO.map((opcion) => {
        const apagada = opcion.valor === "crm" && !puedeAvisar;
        const motivoId = `${nombre}-${opcion.valor}-motivo`;
        return (
          <div key={opcion.valor}>
            <label className="flex items-start gap-2.5">
              <input
                type="radio"
                name={nombre}
                value={opcion.valor}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                checked={valor === opcion.valor}
                disabled={disabled || apagada}
                aria-describedby={opcion.valor === "crm" ? motivoId : undefined}
                onChange={() => onCambio(opcion.valor)}
              />
              <span className="text-sm font-medium">{opcion.texto}</span>
            </label>
            {opcion.valor === "crm" && (
              <p id={motivoId} className="pl-[26px] text-xs text-text-3 empty:hidden">
                {aviso === null ? "Comprobando si se le puede avisar…" : aviso.motivo}
              </p>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

const SIN_COMPROBAR: DisponibilidadAviso = {
  disponible: false,
  motivo: "No pudimos comprobar si se le puede avisar por WhatsApp",
};

/**
 * Si la casilla de aviso empieza marcada. Cancelar una cita cuya hora ya pasó
 * suele ser ordenar la agenda: ahí avisar se decide a propósito.
 */
export function avisoMarcadoDeEntrada(cambio: CambioDeCita, citaUtc: string, ahora: Date = new Date()): boolean {
  return cambio.tipo !== "cancelacion" || Date.parse(citaUtc) >= ahora.getTime();
}

/**
 * Lo que hay que contarle al personal cuando pidió avisar y no consta que
 * saliera un mensaje; `null` si salió. El cambio de la cita ya está hecho en
 * todos los casos.
 */
export function textoSinAviso(tipo: TipoAvisoCambio, aviso: ResultadoEnvio): string | null {
  if (aviso.estado === "enviado") return null;
  const { hecho } = TEXTOS[tipo];
  // Sin respuesta de Meta pudo haber salido: no se afirma que no.
  if (aviso.estado === "incierto") return `${hecho}. No sabemos si le llegó el aviso: revisa la conversación.`;
  const motivo = motivoDeEnvio(aviso.motivo);
  if (aviso.estado !== "ya_reclamado") return `${hecho}, pero no pudimos avisarle: ${motivo}`;
  // 075: el segundo cambio de profesional a la misma hora. El aviso que salió era del cambio anterior.
  if (tipo === "cambio_profesional" && aviso.motivo === "ya_avisado") return `${hecho}. ${MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO}`;
  // Un doble clic, o la cita volvió a un horario del que ya hubo aviso: no es un fallo de ahora.
  const repetido = `${hecho}. No le enviamos otro aviso: ${motivo}. Si hace falta, escríbele desde la conversación.`;
  // Al volver a un horario ya avisado, entre medias pudo salir un aviso con otra hora.
  return tipo === "reprogramacion" && aviso.motivo === "ya_avisado"
    ? `${repetido} Puede que su último mensaje diga otra hora: confírmasela desde la conversación.`
    : repetido;
}

export function ConfirmarCambioCita({
  booking: b,
  cambio,
  timezone,
  busy,
  onVolver,
  onConfirmar,
  modoProfesional = false,
  avisosAutomaticos = false,
}: {
  booking: Booking;
  cambio: CambioDeCita;
  timezone: string;
  busy: boolean;
  onVolver: () => void;
  /** Sin el modo, `aviso` no viaja: es la casilla de 070. */
  onConfirmar: (notificar: boolean, aviso?: ModoDeAviso) => void;
  /** 075 — con el modo por profesional, tres opciones de aviso en vez de la casilla. */
  modoProfesional?: boolean;
  /** 075 — el negocio dejó los avisos automáticos: el CRM empieza elegido. */
  avisosAutomaticos?: boolean;
}) {
  /** `null` mientras se consulta. */
  const [aviso, setAviso] = useState<DisponibilidadAviso | null>(null);
  const [notificar, setNotificar] = useState(() => avisoMarcadoDeEntrada(cambio, b.scheduledAtUtc));
  /** 075 — lo que eligió la persona; mientras no toque nada manda `avisoInicial`. */
  const [elegido, setElegido] = useState<ModoDeAviso | null>(null);

  // Se pregunta al abrir: la plantilla pudo dejar de servir desde que se cargó el calendario.
  useEffect(() => {
    let vigente = true;
    void leerDisponibilidadDeAviso(b.id, cambio.tipo).then((leido) => {
      if (vigente) setAviso(leido);
    });
    return () => {
      vigente = false;
    };
  }, [b.id, cambio.tipo]);

  const puedeAvisar = aviso?.disponible === true;
  const marcada = puedeAvisar && notificar;
  const modo: ModoDeAviso =
    elegido ??
    avisoInicial({ cambio, citaUtc: b.scheduledAtUtc, disponible: puedeAvisar, automaticos: avisosAutomaticos });
  const { day, minutes } = wallClock(cambio.tipo === "cancelacion" ? b.scheduledAtUtc : cambio.startUtc, timezone);
  const nombre = b.contact?.name || "este paciente";
  const cuando = `${longDayLabel(day)} a las ${hora12(minutes)}`;
  const pregunta =
    cambio.tipo === "cancelacion"
      ? `¿Cancelar la cita de ${nombre} el ${cuando}?`
      : `¿Mover la cita de ${nombre} al ${cuando}${cambio.profesionalNombre ? `, con ${cambio.profesionalNombre}` : ""}?`;
  const { confirmar, enCurso } = TEXTOS[cambio.tipo];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
      onClick={busy ? undefined : onVolver}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmar-cambio-pregunta"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm space-y-4 rounded-lg border bg-popover p-5 shadow-pop"
      >
        <h3 id="confirmar-cambio-pregunta" className="text-[16px] font-bold leading-snug">
          {pregunta}
        </h3>

        {modoProfesional ? (
          <OpcionesDeAviso nombre="confirmar-aviso" valor={modo} aviso={aviso} disabled={busy} onCambio={setElegido} />
        ) : (
          <div className="rounded-md border bg-subtle p-3">
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                checked={marcada}
                disabled={!puedeAvisar || busy}
                aria-describedby="confirmar-cambio-motivo"
                onChange={(e) => setNotificar(e.target.checked)}
              />
              <span className="text-sm font-medium">Notificar al paciente por WhatsApp</span>
            </label>
            <p id="confirmar-cambio-motivo" className="pl-[26px] text-xs text-text-3 empty:hidden">
              {aviso === null ? "Comprobando si se le puede avisar…" : aviso.motivo}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          {/* El foco empieza en la salida: un Enter suelto no cancela nada. */}
          <Button type="button" variant="ghost" autoFocus disabled={busy} onClick={onVolver}>
            Volver
          </Button>
          <Button
            type="button"
            variant={cambio.tipo === "cancelacion" ? "destructive" : "default"}
            disabled={busy || aviso === null}
            onClick={() => (modoProfesional ? onConfirmar(modo === "crm", modo) : onConfirmar(marcada))}
          >
            {busy ? enCurso : confirmar}
          </Button>
        </div>
      </div>
    </div>
  );
}
