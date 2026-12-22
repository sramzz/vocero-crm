"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock, MessageSquareText, Sparkles, Video, X } from "lucide-react";
import { useVocabulario } from "@/components/vocabulario";
import { consultaDeReprogramar, filasDeDetalle, reprogramacionDeHueco } from "@/lib/agenda-profesionales";
import { enFrase } from "@/lib/vocabulario";
import { bookingSegments, hhmm, longDayLabel } from "@/lib/time/calendar";
import type { ModoDeAviso, ResultadoEnvio } from "@/server/recordatorios/tipos";
import { CambiarRecurso } from "./cambiar-recurso";
import { ConfirmarCambioCita, cuerpoDeCambio, textoDeCambio, type CambioDeCita } from "./confirmar-cambio-cita";
import { RecordatoriosDeCita } from "./recordatorios-de-cita";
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

/**
 * 215 — La cita, abierta, sin salir del calendario. Tiene TODO lo que tenía la
 * tarjeta de la lista de antes (acciones, enlace, notas y el reintento del
 * enlace): el calendario cambia cómo se ve la agenda, no lo que se puede hacer
 * con ella.
 */

/** `aviso`: 070, lo que pasó con el mensaje al paciente cuando se pidió avisarle. */
export type ActResult =
  | { ok: true; aviso?: ResultadoEnvio; pendienteId?: string | null }
  | { ok: false; message: string };

export function BookingDrawer({
  booking: b,
  timezone,
  today,
  nowMs,
  onClose,
  onAct,
  onRescheduled,
  modoProfesional = false,
  avisosAutomaticos = false,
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
  /** 075 — el modo por profesional corre: la cita dice quién, dónde y qué. */
  modoProfesional?: boolean;
  /** 075 — el negocio dejó los avisos automáticos: «Cambiar» preelige el CRM. */
  avisosAutomaticos?: boolean;
}) {
  const vocabulario = useVocabulario();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  /** 075 — «Mover a» con las horas de cualquier profesional, no solo del de la cita. */
  const [conCualquiera, setConCualquiera] = useState(false);
  const [porConfirmar, setPorConfirmar] = useState<CambioDeCita | null>(null);
  /** 075 — el diálogo de «Cambiar» doctor o consultorio, si está abierto. */
  const [cambiando, setCambiando] = useState<"profesional" | "sala" | null>(null);
  const [sinAviso, setSinAviso] = useState<{ id: string; texto: string } | null>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  /** 070: a dónde vuelve el foco cuando se cierre el diálogo de confirmación. */
  const alCerrarElDialogo = useRef<Element | null>(null);

  // Otra cita, otro panel: ni el error ni el selector de horarios se heredan.
  // (La advertencia de un aviso va con el id de su cita.)
  useEffect(() => {
    setError(null);
    setRescheduling(false);
    setConCualquiera(false);
    setPorConfirmar(null);
    setCambiando(null);
  }, [b.id]);

  // Escape cierra: el mismo gesto que el cajón del Pipeline. Con el diálogo de
  // confirmación abierto lo cierra solo a él, y no mientras está guardando.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!porConfirmar && !cambiando) onClose();
      else if (!busy) {
        setPorConfirmar(null);
        setCambiando(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose, porConfirmar, cambiando]);

  // Se enfoca ya cerrado el diálogo: mientras el panel está inerte nada de él lo recibe.
  useEffect(() => {
    const destino = alCerrarElDialogo.current;
    if (porConfirmar || cambiando || !destino) return;
    alCerrarElDialogo.current = null;
    // Safari no enfoca un botón al hacerle clic: ahí no hay a cuál volver.
    const sirve = destino instanceof HTMLElement && destino !== document.body && destino.isConnected;
    (sirve ? destino : cerrar.current)?.focus();
  }, [porConfirmar, cambiando]);

  async function run(body: Record<string, unknown>): Promise<ActResult> {
    setBusy(true);
    setError(null);
    setSinAviso(null);
    const result = await onAct(body);
    setBusy(false);
    if (!result.ok) setError(result.message);
    return result;
  }

  /** Cancela o mueve. Con la decisión, deja dicho si el aviso no salió. */
  async function aplicar(cambio: CambioDeCita, decision?: { notificar: boolean; aviso?: ModoDeAviso }) {
    const result = await run(cuerpoDeCambio(cambio, decision));
    // Hecho el cambio, lo que abrió el diálogo ya no está o ya no viene al caso.
    if (result.ok) alCerrarElDialogo.current = cerrar.current;
    setPorConfirmar(null);
    if (!result.ok) return;
    const texto = textoDeCambio(cambio.tipo, result);
    setSinAviso(texto ? { id: b.id, texto } : null);
    if (cambio.tipo === "reprogramacion") {
      setRescheduling(false);
      onRescheduled(cambio.startUtc);
    }
  }

  /** 075 — pasa la cita a otro profesional o sala, a la misma hora. */
  async function reasignar(cambio: {
    profesionalId?: string;
    salaId?: string;
    aviso?: ModoDeAviso;
  }): Promise<{ ok: true } | { ok: false; message: string }> {
    const result = await run({ action: "reassign", ...cambio });
    if (!result.ok) return { ok: false, message: result.message };
    alCerrarElDialogo.current = cerrar.current;
    setCambiando(null);
    const texto = textoDeCambio("cambio_profesional", result);
    setSinAviso(texto ? { id: b.id, texto } : null);
    return { ok: true };
  }

  /** Abre «Cambiar»: el foco vuelve al botón que lo abrió. */
  function abrirCambio(que: "profesional" | "sala") {
    alCerrarElDialogo.current = document.activeElement;
    setCambiando(que);
  }

  /** Una cita se confirma antes; un bloqueo no tiene a quién avisarle. */
  function pedir(cambio: CambioDeCita) {
    if (b.kind !== "session") {
      void aplicar(cambio);
      return;
    }
    alCerrarElDialogo.current = document.activeElement;
    setPorConfirmar(cambio);
  }

  const segments = bookingSegments(b.scheduledAtUtc, b.durationMinutes, timezone);
  const first = segments[0];
  const last = segments[segments.length - 1];
  const isSession = b.kind === "session";
  const active = b.status === "agendada";
  const endMs = Date.parse(b.scheduledAtUtc) + b.durationMinutes * 60_000;
  const tone = bookingTone(b);
  const filas = filasDeDetalle(b, modoProfesional, vocabulario);
  /** 075 — «Cambiar»: solo con el modo encendido, una cita agendada y quien puede gestionarla. */
  const consultaMover = useMemo(
    () =>
      consultaDeReprogramar({
        modoProfesional,
        citaId: b.id,
        profesionalId: b.profesional?.id,
        cualquiera: conCualquiera,
      }),
    [modoProfesional, b.id, b.profesional?.id, conCualquiera]
  );
  const puedeCambiar = modoProfesional && isSession && active && b.puedoGestionar;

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

      {/* 070: con el diálogo de confirmación abierto, el panel de debajo no
          recibe ni el foco ni los clics. */}
      <aside
        role="dialog"
        aria-label={isSession ? bookingTitle(b) : `Bloqueo: ${bookingTitle(b)}`}
        inert={porConfirmar !== null || cambiando !== null}
        className="fixed inset-y-0 right-0 z-50 flex w-[min(400px,94vw)] flex-col border-l bg-popover shadow-pop lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none"
      >
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="kicker text-text-2">{isSession ? "Cita" : "Bloqueo de horario"}</h3>
          <button
            ref={cerrar}
            autoFocus
            onClick={onClose}
            aria-label="Cerrar el panel de la cita"
            className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </header>

        {/* 070: fuera de lo que se desplaza, para que se vea sin buscarlo. */}
        {sinAviso?.id === b.id && (
          <p
            role="status"
            data-detalle="sin-aviso"
            className="border-b bg-warning-tint px-4 py-3 text-sm text-warning-text"
          >
            {sinAviso.texto}
          </p>
        )}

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
                {filas.length > 0 && (
                  <dl data-detalle="recursos" className="mt-2 space-y-0.5 text-sm">
                    {filas.map((fila) => (
                      <div key={fila.clave} data-detalle={fila.clave} className="flex flex-wrap items-baseline gap-x-1.5">
                        <dt className="text-text-3">{fila.etiqueta}:</dt>
                        <dd className="font-medium text-text-2">{fila.valor}</dd>
                        {puedeCambiar && (fila.clave === "profesional" || fila.clave === "sala") && (
                          <button
                            type="button"
                            data-detalle={`cambiar-${fila.clave}`}
                            aria-label={`Cambiar ${enFrase(vocabulario[fila.clave].uno)}`}
                            disabled={busy}
                            onClick={() => abrirCambio(fila.clave as "profesional" | "sala")}
                            className="rounded text-xs font-semibold text-brand-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft disabled:opacity-50"
                          >
                            Cambiar
                          </button>
                        )}
                      </div>
                    ))}
                  </dl>
                )}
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
              consulta={consultaMover}
              onCancel={() => setRescheduling(false)}
              onPick={(hueco) => pedir(reprogramacionDeHueco(hueco, b.profesional?.id))}
            />
          )}

          {rescheduling && consultaMover && b.profesional && (
            <p className="px-4 pb-3 text-sm">
              <button
                type="button"
                data-detalle="mover-cualquiera"
                onClick={() => setConCualquiera((v) => !v)}
                className="rounded font-semibold text-brand-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
              >
                {conCualquiera
                  ? `Ver solo con ${b.profesional.nombre}`
                  : `Ver con cualquier ${enFrase(vocabulario.profesional.uno)}`}
              </button>
            </p>
          )}

          {error && (
            <p role="alert" className="mx-4 mt-4 rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}

          {/* Al final: no empuja hacia abajo el selector de horarios ni el error. */}
          {isSession && <RecordatoriosDeCita booking={b} timezone={timezone} />}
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
              onClick={() => pedir({ tipo: "cancelacion" })}
            >
              {isSession ? "Cancelar cita" : "Quitar bloqueo"}
            </Button>
          </footer>
        )}
      </aside>

      {porConfirmar && (
        <ConfirmarCambioCita
          booking={b}
          cambio={porConfirmar}
          timezone={timezone}
          busy={busy}
          onVolver={() => setPorConfirmar(null)}
          modoProfesional={modoProfesional}
          avisosAutomaticos={avisosAutomaticos}
          onConfirmar={(notificar, aviso) => void aplicar(porConfirmar, { notificar, aviso })}
        />
      )}

      {cambiando && (
        <CambiarRecurso
          booking={b}
          que={cambiando}
          avisosAutomaticos={avisosAutomaticos}
          busy={busy}
          onCerrar={() => setCambiando(null)}
          onConfirmar={reasignar}
        />
      )}
    </>
  );
}
