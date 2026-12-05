"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, MessageSquareText, Sparkles, Video, X } from "lucide-react";
import {
  bookingSegments,
  dayHeading,
  hhmm,
  longDayLabel,
  wallClock,
} from "@/lib/time/calendar";
import type { FilaEstadoEnvio } from "@/server/recordatorios/estado";
import { SelectorHorario } from "./selector-horario";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bookingTitle, bookingTone, canRetrySync, needsCalendarSync, statusLabel, type Booking } from "./booking-look";

const estadoDelEnlace = {
  pending: "Enviado al canal. Esperando acuse.",
  sent: "Enviado.",
  delivered: "Entregado.",
  read: "Leído.",
  failed: "El canal informó que el envío falló.",
};

/** 070 — Cómo se le explica al personal cada motivo de un recordatorio o aviso. */
const MOTIVO_DE_ENVIO: Record<string, string> = {
  // Omitido al decidirlo.
  superado: "ya salía uno más cercano a la cita",
  cita_cambio: "la cita cambió antes de enviarlo",
  cita_sin_recordatorios: "el paciente no los quiso para esta cita",
  contacto_sin_recordatorios: "el paciente no los quiere",
  sin_conversacion: "la cita no tiene conversación",
  sin_whatsapp: "el paciente no está en WhatsApp",
  sin_identidad: "el contacto no tiene WhatsApp utilizable",
  // Nunca llegó a intentarse.
  al_agendar: "ya había pasado al agendar",
  antes_de_activar: "ya había pasado al activar los recordatorios",
  cita_empezada: "la cita ya empezó",
  // Falló al enviarlo.
  not_connected: "WhatsApp estaba desconectado",
  reconnect_required: "WhatsApp estaba desconectado",
  sin_reintento: "WhatsApp estaba desconectado",
  meta_error: "Meta lo rechazó",
  invalid: "la plantilla no está aprobada o le faltan datos",
  not_found: "no se encontró la plantilla o la conversación",
  sandbox_violation: "es una conversación de prueba",
};

const NOMBRE_DEL_AVISO = {
  cancelacion: "Aviso de cancelación",
  reprogramacion: "Aviso de reprogramación",
};

/** «4 dic, 3:00 p. m.», en la hora del negocio. */
function momentoCorto(iso: string, timezone: string): string {
  const { day, minutes } = wallClock(iso, timezone);
  const { day: numero, month } = dayHeading(day);
  const hora = Math.floor(minutes / 60);
  const minuto = String(minutes % 60).padStart(2, "0");
  return `${numero} ${month}, ${hora % 12 || 12}:${minuto} ${hora < 12 ? "a. m." : "p. m."}`;
}

function estadoDeEnvio(fila: FilaEstadoEnvio, timezone: string): string {
  const motivo = MOTIVO_DE_ENVIO[fila.motivo ?? ""] ?? "hubo un error al enviarlo";
  switch (fila.estado) {
    case "enviado":
      return `Enviado ${fila.enviadoAt ? momentoCorto(fila.enviadoAt, timezone) : ""}`.trim();
    case "pendiente":
      return "Pendiente";
    case "enviando":
      return "Enviando…";
    case "incierto":
      return "Incierto: Meta no confirmó";
    case "omitido":
      return `Omitido: ${motivo}`;
    case "fallido":
    case "ya_pasado":
      return `No se envió: ${motivo}`;
    case "reintentar":
      return fila.motivo === "sin_reintento"
        ? `No salió: ${motivo}`
        : "Pendiente: WhatsApp desconectado, se reintenta";
  }
}

/** 070 — Los recordatorios y avisos de la cita, una línea cada uno. Solo los trae su detalle. */
function Recordatorios({ booking: b, timezone }: { booking: Booking; timezone: string }) {
  /** `filas: null` = no se pudieron leer. */
  const [leido, setLeido] = useState<{ id: string; filas: FilaEstadoEnvio[] | null } | null>(null);

  // `b` es otro objeto cada vez que el calendario se relee: ahí se ponen al día.
  useEffect(() => {
    let vigente = true;
    void fetch(`/api/bookings/${b.id}`)
      .then(async (res) =>
        res.ok ? ((await res.json()) as { booking: { envios: FilaEstadoEnvio[] } }).booking.envios : null
      )
      .catch(() => null)
      .then((filas) => {
        if (!vigente) return;
        // Un tropiezo al releer no borra lo que ya se veía de esta cita.
        setLeido((antes) => (!filas && antes?.id === b.id ? antes : { id: b.id, filas }));
      });
    return () => {
      vigente = false;
    };
  }, [b]);

  if (leido?.id !== b.id || leido.filas?.length === 0) return null;
  return (
    <section className="border-b p-4" aria-label="Recordatorios">
      <p className="kicker mb-2">Recordatorios</p>
      {leido.filas ? (
        <ul className="space-y-1.5">
          {leido.filas.map((fila) => (
            <li
              key={`${fila.tipo} ${fila.minutosAntes} ${fila.horario}`}
              className={cn(
                "text-sm",
                ["fallido", "incierto", "reintentar"].includes(fila.estado) ? "text-warning-text" : "text-text-2"
              )}
            >
              {[
                fila.tipo === "recordatorio" ? `${fila.antes} antes` : NOMBRE_DEL_AVISO[fila.tipo],
                estadoDeEnvio(fila, timezone),
                fila.actorNombre && `por ${fila.actorNombre}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-3">No pudimos cargar los recordatorios.</p>
      )}
    </section>
  );
}

/**
 * 215 — La cita, abierta, sin salir del calendario. Tiene TODO lo que tenía la
 * tarjeta de la lista de antes (acciones, enlace, notas y el reintento del
 * enlace): el calendario cambia cómo se ve la agenda, no lo que se puede hacer
 * con ella.
 */

export type ActResult = { ok: true } | { ok: false; message: string };

export function BookingDrawer({
  booking: b,
  timezone,
  today,
  nowMs,
  onClose,
  onAct,
  onRescheduled,
}: {
  booking: Booking;
  timezone: string;
  today: string;
  nowMs: number;
  onClose: () => void;
  /** PATCH a la cita; devuelve el error del servidor si lo hay. */
  onAct: (body: Record<string, unknown>) => Promise<ActResult>;
  /** La cita se movió: el calendario salta a su día nuevo. */
  onRescheduled: (startUtc: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  // Otra cita, otro panel: ni el error ni el selector de horarios se heredan.
  useEffect(() => {
    setError(null);
    setRescheduling(false);
  }, [b.id]);

  // Escape cierra: el mismo gesto que el cajón del Pipeline.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const result = await onAct(body);
    setBusy(false);
    if (!result.ok) setError(result.message);
    return result.ok;
  }

  const segments = bookingSegments(b.scheduledAtUtc, b.durationMinutes, timezone);
  const first = segments[0];
  const last = segments[segments.length - 1];
  const isSession = b.kind === "session";
  const active = b.status === "agendada";
  const endMs = Date.parse(b.scheduledAtUtc) + b.durationMinutes * 60_000;
  const tone = bookingTone(b);

  return (
    <>
      {/* Velo solo en el celular, donde el panel tapa todo. En escritorio el
          panel es lateral y NO modal, como el detalle de Google: tocar otra
          cita del calendario cambia el panel sin cerrarlo primero. */}
      <button
        aria-label="Cerrar la cita"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 z-40 bg-overlay md:hidden"
      />

      <aside
        role="dialog"
        aria-label={isSession ? bookingTitle(b) : `Bloqueo: ${bookingTitle(b)}`}
        className="fixed inset-y-0 right-0 z-50 flex w-[min(400px,94vw)] flex-col border-l bg-popover shadow-pop lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none"
      >
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="kicker text-text-2">{isSession ? "Cita" : "Bloqueo de horario"}</h3>
          <button
            autoFocus
            onClick={onClose}
            aria-label="Cerrar el panel de la cita"
            className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {/* Qué y cuándo */}
          <section className="space-y-3 border-b p-4">
            <div className="flex items-start gap-3">
              <span aria-hidden className={cn("mt-1.5 h-3 w-3 shrink-0 rounded-full", tone.dot)} />
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-[17px] font-bold leading-snug",
                    b.status === "cancelada" && "text-text-3 line-through"
                  )}
                >
                  {bookingTitle(b)}
                </p>
                {/* Un título escrito a mano no dice con quién es la cita. */}
                {isSession && b.titulo && b.contact && (
                  <p className="mt-0.5 text-sm font-medium">{b.contact.name}</p>
                )}
                {first && last && (
                  <p className="mt-0.5 text-sm text-text-2 first-letter:uppercase">
                    {longDayLabel(first.day)} · {hhmm(first.startMin)} – {hhmm(last.endMin)}
                    {last.day !== first.day && " del día siguiente"}
                  </p>
                )}
                <p className="text-xs text-text-3">
                  {b.durationMinutes} min · {timezone}
                </p>
                {isSession && b.variasSedes && b.sede && (
                  <p className="mt-1 text-sm text-text-2">Sede: {b.sede.nombre}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Badge
                variant={
                  b.status === "realizada"
                    ? "success"
                    : b.status === "no_show"
                      ? "warning"
                      : b.status === "cancelada"
                        ? "secondary"
                        : "default"
                }
              >
                {statusLabel(b)}
              </Badge>
              {isSession && (
                <Badge variant="secondary" className="gap-1">
                  {b.source === "ai" && <Sparkles className="h-3 w-3" />}
                  {b.source === "ai" ? "Agendó la IA" : "Manual"}
                </Badge>
              )}
              {b.isTest && <Badge variant="secondary">Prueba del Laboratorio</Badge>}
              {canRetrySync(b) && <Badge variant="warning">Enlace pendiente</Badge>}
              {needsCalendarSync(b) && <Badge variant="warning">Falta sincronizar Calendar</Badge>}
            </div>

            {active && endMs < nowMs && isSession && (
              <p className="rounded-sm bg-warning-tint px-3 py-2 text-xs text-warning-text">
                La hora ya pasó: márcala como realizada o como que no asistió.
              </p>
            )}
          </section>

          {/* Con quién y dónde (la nota de un bloqueo ya es su título) */}
          {((b.contact && b.conversationId) || b.meetingLink || (b.notes && isSession) ||
            (isSession && (b.titulo || b.ubicacion || b.incluyeGoogleMeet === false))) && (
            <section className="space-y-2 border-b p-4">
              {b.contact && b.conversationId && (
                <Link
                  href={`/inbox?contact=${b.contact.id}`}
                  className="flex w-full items-center justify-center gap-2 rounded-md border bg-secondary px-3 py-2 text-sm font-medium hover:bg-accent"
                >
                  <MessageSquareText className="h-4 w-4" /> Abrir conversación
                </Link>
              )}
              {isSession && b.titulo && (
                <div data-detalle="titulo">
                  <p className="kicker mb-1">Título del evento</p>
                  <p className="text-sm text-text-2">{b.titulo}</p>
                </div>
              )}
              {isSession && b.ubicacion && (
                <div data-detalle="ubicacion">
                  <p className="kicker mb-1">Ubicación</p>
                  <p className="text-sm text-text-2">{b.ubicacion}</p>
                </div>
              )}
              {isSession && b.connector === "google" && b.incluyeGoogleMeet === false && (
                <p data-detalle="sin-videollamada" className="text-sm text-text-2">Sin videollamada</p>
              )}
              {b.meetingLink && (
                <a
                  href={b.meetingLink}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex items-center gap-2 break-all text-sm text-brand-text hover:underline"
                >
                  <Video className="h-4 w-4 shrink-0" /> Enlace de la reunión
                </a>
              )}
              {b.connector === "google" && (
                <p className="text-xs text-text-3">
                  Mueve y cancela desde Vocero: los cambios hechos en Google Calendar no se importan.
                </p>
              )}
              {b.notes && isSession && (
                <div>
                  <p className="kicker mb-1">{b.connector === "google" ? "Descripción del evento" : "Notas"}</p>
                  <p className="whitespace-pre-wrap text-sm text-text-2">{b.notes}</p>
                </div>
              )}
            </section>
          )}

          {/* El proveedor falló al crear la reunión. La cita existe; lo único
              que falta es el enlace, y se reintenta desde aquí — sin esto, un
              hipo del proveedor sería una pérdida silenciosa. */}
          {needsCalendarSync(b) && (
            <section className="border-b p-4" aria-label="Sincronización con Calendar">
              <div className="space-y-2 rounded-sm bg-subtle p-3">
                <p className="text-sm text-text-2">
                  La cita está guardada, pero falta sincronizar Calendar: el evento todavía no se creó.
                </p>
                {b.reconnectGoogle && (
                  <p className="text-sm text-warning-text">Pide al responsable que reconecte Google en Ajustes → Agenda.</p>
                )}
                {b.canManageLink ? (
                  <Button size="sm" variant="secondary" disabled={busy}
                    onClick={() => void run({ action: "retry_sync" })}>
                    Reintentar sincronización
                  </Button>
                ) : (
                  <p className="text-sm text-text-2">La persona responsable puede reintentarlo desde esta cita.</p>
                )}
              </div>
            </section>
          )}

          {canRetrySync(b) && !needsCalendarSync(b) && (
            <section className="border-b p-4">
              <div className="space-y-2 rounded-sm bg-subtle p-3">
                <p className="text-sm text-text-2">
                  La cita está guardada. El proveedor todavía no entregó el enlace.
                </p>
                {b.reconnectGoogle && (
                  <p className="text-sm text-warning-text">Pide al responsable que reconecte Google en Ajustes → Agenda.</p>
                )}
                {b.canManageLink ? (
                  <Button size="sm" variant="secondary" disabled={busy}
                    onClick={() => void run({ action: "retry_link" })}>
                    Reintentar enlace
                  </Button>
                ) : (
                  <p className="text-sm text-text-2">La persona responsable puede reintentar el enlace desde esta cita.</p>
                )}
              </div>
            </section>
          )}

          {b.linkNeedsDelivery && !b.linkPending && b.meetingLink && active && (
            <section className="space-y-2 border-b p-4" aria-label="Entrega del enlace">
              <p className="text-sm font-medium">Entrega del enlace</p>
              {b.linkDelivery ? (
                <p className="text-sm text-text-2" role="status">
                  {estadoDelEnlace[b.linkDelivery.status]}
                  {b.linkDelivery.author && ` Enviado por ${b.linkDelivery.author}.`}
                </p>
              ) : (
                <p className="text-sm text-text-2">Enlace disponible. Falta enviarlo al cliente.</p>
              )}
              {b.conversationId && (!b.linkDelivery || b.linkDelivery.status === "failed") && (
                b.canManageLink ? (
                  <Button size="sm" variant="secondary" disabled={busy}
                    onClick={() => void run({ action: "send_link" })}>
                    {b.linkDelivery ? "Reintentar envío" : "Enviar enlace al cliente"}
                  </Button>
                ) : (
                  <p className="text-sm text-text-2">Abre la conversación para ver quién puede enviar el enlace.</p>
                )
              )}
            </section>
          )}

          {rescheduling && (
            <SelectorHorario
              titulo="Mover a"
              sinHuecos="No hay huecos libres para mover esta cita."
              today={today}
              busy={busy}
              onCancel={() => setRescheduling(false)}
              onPick={async ({ startUtc }) => {
                if (await run({ action: "reschedule", startUtc })) {
                  setRescheduling(false);
                  onRescheduled(startUtc);
                }
              }}
            />
          )}

          {error && (
            <p role="alert" className="mx-4 mt-4 rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}

          {/* Al final: no empuja hacia abajo el selector de horarios ni el error. */}
          {isSession && <Recordatorios booking={b} timezone={timezone} />}
        </div>

        {active && (
          <footer className="flex flex-wrap gap-2 border-t p-4">
            <Button
              size="sm"
              variant={rescheduling ? "default" : "secondary"}
              disabled={busy}
              onClick={() => setRescheduling((r) => !r)}
            >
              <CalendarClock className="h-3.5 w-3.5" /> Reprogramar
            </Button>
            {/* Un bloqueo no se "realiza" ni tiene quien falte: solo se mueve
                o se quita. */}
            {isSession && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run({ action: "status", status: "realizada" })}
                >
                  Realizada
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run({ action: "status", status: "no_show" })}
                >
                  No asistió
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="text-danger-text"
              onClick={() => void run({ action: "cancel" })}
            >
              {isSession ? "Cancelar cita" : "Quitar bloqueo"}
            </Button>
          </footer>
        )}
      </aside>
    </>
  );
}
