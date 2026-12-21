"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Video } from "lucide-react";
import { CuentaSinVincular } from "@/components/agenda/cuenta-sin-vincular";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useEvents } from "@/components/use-events";
import {
  TEXTO_SIN_CITAS,
  botonesDeMarca,
  citasDelDia,
  contenidoDeMisCitas,
  diaVecino,
  ventanaDeMisCitas,
  type EstadoDeMarca,
} from "@/lib/mis-citas";
import { bookingSegments, coalesce, hhmm, longDayLabel } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, type Booking } from "./booking-look";

/**
 * 075 · P2 — «Mis citas»: lo único que ve la cuenta del doctor de la agenda.
 * Una lista por día (hoy y los próximos siete, con flechas), cada cita con su
 * hora, el paciente, el tipo, el consultorio y la nota, y dos botones para
 * marcar «Asistió» / «No asistió». No se mueve ni se cancela nada aquí: el
 * servidor tampoco lo deja (`PATCH` responde 403).
 *
 * Lo que llega por la red es la cita del rol (`citaParaElRol`): sin teléfono,
 * sin hilo, sin envíos. Esta pantalla no pide ninguna ruta cerrada al rol.
 */

type Perfil = { id: string; nombre: string };

/** Una ráfaga de avisos de la agenda se paga con una sola lectura. */
const SSE_COALESCE_MS = 400;

export function MisCitas({ hoy, timezone }: { hoy: string; timezone: string }) {
  const [perfil, setPerfil] = useState<Perfil | null | undefined>(undefined);
  const [falloPerfil, setFalloPerfil] = useState(false);
  const [dia, setDia] = useState(hoy);
  const [citas, setCitas] = useState<Booking[] | null>(null);
  const [falloCitas, setFalloCitas] = useState(false);
  const [ahora, setAhora] = useState<number | null>(null);
  const [marcando, setMarcando] = useState<string | null>(null);
  const [errorMarca, setErrorMarca] = useState<string | null>(null);
  const ventana = useMemo(() => ventanaDeMisCitas(hoy), [hoy]);
  const secuencia = useRef(0);

  // La hora se lee en el cliente (no en el servidor): habilita los botones sin recargar.
  useEffect(() => {
    setAhora(Date.now());
    const t = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const cargarPerfil = useCallback(async () => {
    setFalloPerfil(false);
    const res = await fetch("/api/agenda/mi-perfil").catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { profesional: Perfil | null } | null) : null;
    if (!json) return setFalloPerfil(true);
    setPerfil(json.profesional);
  }, []);

  const cargarCitas = useCallback(async () => {
    const id = ++secuencia.current;
    const res = await fetch(`/api/bookings?from=${ventana.desde}&to=${ventana.hasta}`).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { bookings: Booking[] } | null) : null;
    if (id !== secuencia.current) return;
    if (!json) return setFalloCitas(true);
    setFalloCitas(false);
    setCitas(json.bookings);
  }, [ventana]);

  useEffect(() => {
    void cargarPerfil();
  }, [cargarPerfil]);
  useEffect(() => {
    if (perfil) void cargarCitas();
  }, [perfil, cargarCitas]);

  const sse = useMemo(() => coalesce(() => void cargarCitas(), SSE_COALESCE_MS), [cargarCitas]);
  useEffect(() => () => sse.cancel(), [sse]);
  useEvents({ onBookingUpdated: sse.trigger, onReconnect: sse.trigger });

  const marcar = useCallback(
    async (cita: Booking, status: "realizada" | "no_show") => {
      setMarcando(cita.id);
      setErrorMarca(null);
      const res = await fetch(`/api/bookings/${encodeURIComponent(cita.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "status", status }),
      }).catch(() => null);
      if (res?.ok) {
        setCitas((actuales) => actuales?.map((c) => (c.id === cita.id ? { ...c, status } : c)) ?? actuales);
        await cargarCitas();
      } else {
        const json = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        setErrorMarca(json?.error?.message ?? "No se pudo marcar la cita. Inténtalo de nuevo.");
      }
      setMarcando(null);
    },
    [cargarCitas]
  );

  const contenido = contenidoDeMisCitas({ perfil, fallo: falloPerfil });
  const delDia = useMemo(() => citasDelDia(citas ?? [], dia, timezone), [citas, dia, timezone]);
  const anterior = diaVecino(dia, hoy, -1);
  const siguiente = diaVecino(dia, hoy, 1);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-6">
        <h1 className="mr-1 text-[17px] font-bold tracking-tight">Mis citas</h1>
        {contenido === "citas" && (
          <>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={() => setDia(hoy)} disabled={dia === hoy}>
                Hoy
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Día anterior"
                disabled={anterior === null}
                onClick={() => anterior && setDia(anterior)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Día siguiente"
                disabled={siguiente === null}
                onClick={() => siguiente && setDia(siguiente)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <h2 aria-live="polite" className="text-[17px] font-semibold tracking-tight first-letter:uppercase">
              {longDayLabel(dia)}
              {dia === hoy && (
                <span className="ml-2 rounded-full bg-brand px-2 py-px align-middle text-[10.5px] font-semibold text-brand-fg">
                  Hoy
                </span>
              )}
            </h2>
          </>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6">
        {contenido === "cargando" && (
          <p role="status" className="py-8 text-center text-sm text-text-3">
            Cargando tus citas…
          </p>
        )}
        {contenido === "error" && (
          <Reintento texto="No se pudo cargar tu perfil." onReintentar={() => void cargarPerfil()} />
        )}
        {contenido === "sin-vincular" && <CuentaSinVincular />}
        {contenido === "citas" && (
          <>
            {errorMarca && (
              <p role="alert" className="mb-3 rounded-md border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
                {errorMarca}
              </p>
            )}
            {falloCitas ? (
              <Reintento texto="No se pudieron cargar tus citas." onReintentar={() => void cargarCitas()} />
            ) : citas === null ? (
              <p role="status" className="py-8 text-center text-sm text-text-3">
                Cargando tus citas…
              </p>
            ) : delDia.length === 0 ? (
              <EmptyState icon={CalendarDays} className="min-h-0 rounded-lg border bg-card p-8" title={TEXTO_SIN_CITAS} />
            ) : (
              <ul className="space-y-2">
                {delDia.map((cita) => (
                  <FilaDeCita
                    key={cita.id}
                    cita={cita}
                    timezone={timezone}
                    ahora={ahora}
                    ocupada={marcando === cita.id}
                    onMarcar={marcar}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Reintento({ texto, onReintentar }: { texto: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-sm text-text-2">
      <p>{texto}</p>
      <Button variant="outline" size="sm" onClick={onReintentar}>
        Reintentar
      </Button>
    </div>
  );
}

function FilaDeCita({
  cita,
  timezone,
  ahora,
  ocupada,
  onMarcar,
}: {
  cita: Booking;
  timezone: string;
  ahora: number | null;
  ocupada: boolean;
  onMarcar: (cita: Booking, status: "realizada" | "no_show") => void;
}) {
  const tramos = bookingSegments(cita.scheduledAtUtc, cita.durationMinutes, timezone);
  const primero = tramos[0];
  const ultimo = tramos[tramos.length - 1];
  const botones = ahora === null ? { asistio: "bloqueado", noAsistio: "bloqueado" } as const : botonesDeMarca(cita, ahora);
  const donde = [
    cita.servicio?.nombre ?? "Cita",
    cita.sala?.nombre ?? null,
    cita.variasSedes ? (cita.sede?.nombre ?? null) : null,
  ].filter((parte): parte is string => parte !== null);
  const nota = cita.notes?.trim();

  return (
    <li
      data-cita={cita.id}
      data-estado={cita.status}
      className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-3"
    >
      <span className="w-[6.5rem] shrink-0 pt-0.5 font-mono text-[12px] text-text-2">
        {primero && ultimo ? `${hhmm(primero.startMin)} – ${hhmm(ultimo.endMin)}` : cita.time}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="break-words text-sm font-semibold">{cita.contact?.name || "Paciente sin nombre"}</p>
        <p className="break-words text-xs text-text-3">{donde.join(" · ")}</p>
        {nota && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-text-2">{nota}</p>}
        {cita.meetingLink && cita.status === "agendada" && (
          <a
            href={cita.meetingLink}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline"
          >
            <Video className="h-3.5 w-3.5" aria-hidden /> Abrir la reunión
          </a>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {(cita.status === "realizada" || cita.status === "no_show") && (
          <span
            data-testid="estado-de-la-cita"
            className={cn(
              "rounded-full border px-2 py-px text-[11px] font-semibold",
              cita.status === "realizada"
                ? "border-success-soft bg-success-tint text-success-text"
                : "border-warning-soft bg-warning-tint text-warning-text"
            )}
          >
            {STATUS_LABEL[cita.status]}
          </span>
        )}
        <BotonDeMarca
          texto="Asistió"
          estado={botones.asistio}
          ocupada={ocupada}
          onClick={() => onMarcar(cita, "realizada")}
        />
        <BotonDeMarca
          texto="No asistió"
          estado={botones.noAsistio}
          ocupada={ocupada}
          onClick={() => onMarcar(cita, "no_show")}
        />
      </div>
    </li>
  );
}

function BotonDeMarca({
  texto,
  estado,
  ocupada,
  onClick,
}: {
  texto: string;
  estado: EstadoDeMarca;
  ocupada: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={estado === "elegido" ? "default" : "outline"}
      aria-pressed={estado === "elegido"}
      // El elegido no se apaga: se ve marcado, y tocarlo otra vez no hace nada.
      disabled={estado === "bloqueado" || ocupada}
      title={estado === "bloqueado" ? "Se habilita a la hora de inicio de la cita" : undefined}
      onClick={estado === "elegido" ? undefined : onClick}
    >
      {texto}
    </Button>
  );
}
