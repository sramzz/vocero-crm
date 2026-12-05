"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { hora12, longDayLabel, wallClock } from "@/lib/time/calendar";
import type { DisponibilidadAviso } from "@/server/recordatorios/avisos";
import type { ResultadoEnvio } from "@/server/recordatorios/tipos";
import type { Booking } from "./booking-look";
import { motivoDeEnvio } from "./recordatorios-de-cita";

/**
 * 070 — Confirmar que una cita se cancela o se mueve y decidir si se le avisa
 * al paciente por WhatsApp (historias A1 y A2).
 */

export type CambioDeCita = { tipo: "cancelacion" } | { tipo: "reprogramacion"; startUtc: string };

const TEXTOS = {
  cancelacion: { confirmar: "Cancelar cita", enCurso: "Cancelando…", hecho: "La cita quedó cancelada" },
  reprogramacion: { confirmar: "Mover cita", enCurso: "Moviendo…", hecho: "La cita quedó movida" },
};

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
export function textoSinAviso(tipo: CambioDeCita["tipo"], aviso: ResultadoEnvio): string | null {
  if (aviso.estado === "enviado") return null;
  const { hecho } = TEXTOS[tipo];
  // Sin respuesta de Meta pudo haber salido: no se afirma que no.
  if (aviso.estado === "incierto") return `${hecho}. No sabemos si le llegó el aviso: revisa la conversación.`;
  const motivo = motivoDeEnvio(aviso.motivo);
  if (aviso.estado !== "ya_reclamado") return `${hecho}, pero no pudimos avisarle: ${motivo}`;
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
}: {
  booking: Booking;
  cambio: CambioDeCita;
  timezone: string;
  busy: boolean;
  onVolver: () => void;
  onConfirmar: (notificar: boolean) => void;
}) {
  /** `null` mientras se consulta. */
  const [aviso, setAviso] = useState<DisponibilidadAviso | null>(null);
  const [notificar, setNotificar] = useState(() => avisoMarcadoDeEntrada(cambio, b.scheduledAtUtc));

  // Se pregunta al abrir: la plantilla pudo dejar de servir desde que se cargó el calendario.
  useEffect(() => {
    let vigente = true;
    void fetch(`/api/bookings/${b.id}`)
      .then(async (res) => {
        if (!res.ok) return SIN_COMPROBAR;
        const { booking } = (await res.json()) as {
          booking: { avisos: Record<CambioDeCita["tipo"], DisponibilidadAviso> };
        };
        return booking.avisos[cambio.tipo];
      })
      .catch(() => SIN_COMPROBAR)
      .then((leido) => {
        if (vigente) setAviso(leido);
      });
    return () => {
      vigente = false;
    };
  }, [b.id, cambio.tipo]);

  const puedeAvisar = aviso?.disponible === true;
  const marcada = puedeAvisar && notificar;
  const { day, minutes } = wallClock(cambio.tipo === "cancelacion" ? b.scheduledAtUtc : cambio.startUtc, timezone);
  const nombre = b.contact?.name || "este paciente";
  const cuando = `${longDayLabel(day)} a las ${hora12(minutes)}`;
  const pregunta =
    cambio.tipo === "cancelacion"
      ? `¿Cancelar la cita de ${nombre} el ${cuando}?`
      : `¿Mover la cita de ${nombre} al ${cuando}?`;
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

        <div className="flex justify-end gap-2">
          {/* El foco empieza en la salida: un Enter suelto no cancela nada. */}
          <Button type="button" variant="ghost" autoFocus disabled={busy} onClick={onVolver}>
            Volver
          </Button>
          <Button
            type="button"
            variant={cambio.tipo === "cancelacion" ? "destructive" : "default"}
            disabled={busy || aviso === null}
            onClick={() => onConfirmar(marcada)}
          >
            {busy ? enCurso : confirmar}
          </Button>
        </div>
      </div>
    </div>
  );
}
