"use client";

import { useEffect, useMemo, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import { hhmm, workingBands } from "@/lib/time/calendar";
import {
  COLUMNA_SIN_RECURSO,
  columnasDelDia,
  type CitaColocada,
  type ColumnaDelDia,
} from "@/lib/time/rejilla-recursos";
import { cn } from "@/lib/utils";
import { enFrase } from "@/lib/vocabulario";
import type { WeeklyHours } from "@/server/agenda/settings";
import { useVocabulario } from "@/components/vocabulario";
import { bookingTitle, bookingTone, hasDeliveryIssue, type Booking } from "./booking-look";

export { columnasDelDia };

/**
 * 075 — La vista Día por recurso (plan § 12, mockup A): una columna por
 * profesional (o por sala), con sus horas sin atender sombreadas, sus
 * ausencias, y —por sala— la limpieza tras cada cita y las horas reservadas (078).
 *
 * Copia de `time-grid.tsx` la columna de horas y cómo posiciona una cita
 * (arriba y alto en píxeles); no la modifica. Qué columnas hay y qué cita cae
 * en cuál lo decide `columnasDelDia` (puro, con su prueba): aquí solo se pinta.
 */

/** Alto de una hora: el mismo de `TimeGrid` (ahí es privado). */
const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const MIN_EVENT_PX = 18;
const DEFAULT_SCROLL_MIN = 8 * 60;
/** Con más de esto la rejilla se desplaza en horizontal (la columna de horas queda fija). */
const COLUMNAS_SIN_SCROLL = 6;

export function RecursosGrid({
  dia,
  timezone,
  weeklyHours,
  citas,
  recursos,
  modo,
  sedeId,
  onAbrir,
  today,
  nowMinutes,
  tzLabel,
  selectedId,
  ready,
}: {
  dia: string;
  timezone: string;
  weeklyHours: WeeklyHours;
  citas: Booking[];
  recursos: RecursosCalendario;
  modo: "profesional" | "sala";
  sedeId: string | null;
  onAbrir: (id: string) => void;
  today?: string;
  nowMinutes?: number;
  /** "GMT-5": la esquina dice en qué hora está pintada la rejilla. */
  tzLabel?: string;
  selectedId?: string | null;
  /** Las citas de ESTE día ya llegaron: solo entonces se decide el scroll. */
  ready?: boolean;
}) {
  const vocabulario = useVocabulario();
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<string | null>(null);

  const columnas = useMemo(
    () => columnasDelDia({ citas, recursos, modo, sedeId, dia, timezone, weeklyHours, vocabulario }),
    [citas, recursos, modo, sedeId, dia, timezone, weeklyHours, vocabulario]
  );

  // Abre donde empieza el día de trabajo (o antes, si hay una cita más
  // temprano), una sola vez por día: un refresco por SSE no mueve la rejilla.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || ready === false || scrolledFor.current === dia) return;
    scrolledFor.current = dia;
    const starts = [
      ...workingBands(weeklyHours, dia).map((b) => b.startMin),
      ...columnas.flatMap((c) => c.citas.map((p) => p.startMin)),
    ];
    const target = starts.length > 0 ? Math.min(...starts) : DEFAULT_SCROLL_MIN;
    el.scrollTop = Math.max(0, ((target - 45) / 60) * HOUR_PX);
  }, [ready, dia, weeklyHours, columnas]);

  if (columnas.length === 0) {
    return (
      <div className="min-h-0 flex-1 rounded-lg border bg-card p-6 text-sm text-text-3">
        {modo === "profesional"
          ? `No hay ${enFrase(vocabulario.profesional.varios)} con horario${sedeId ? " en esta sede" : ""}.`
          : `No hay ${enFrase(vocabulario.sala.varios)}${sedeId ? " en esta sede" : ""}.`}
      </div>
    );
  }

  const ancha = columnas.length > COLUMNAS_SIN_SCROLL;
  const plantilla = `3.5rem repeat(${columnas.length}, minmax(${ancha ? "9rem" : "7rem"}, 1fr))`;

  return (
    <div
      ref={scrollRef}
      data-rejilla-recursos={modo}
      className="relative min-h-0 flex-1 overflow-auto rounded-lg border bg-card"
      style={{ "--cal-hour": `${HOUR_PX}px` } as React.CSSProperties}
    >
      <div className="grid" style={{ gridTemplateColumns: plantilla, minWidth: ancha ? undefined : "26rem" }}>
        <div className="sticky left-0 top-0 z-40 flex items-end justify-end border-b border-r bg-card px-1.5 pb-1.5 font-mono text-[10px] text-text-3">
          {tzLabel}
        </div>
        {columnas.map((c) => (
          <div
            key={c.id}
            className="sticky top-0 z-30 flex min-w-0 flex-col items-center gap-0.5 border-b border-l bg-card px-2 py-2 text-center"
          >
            <span className="max-w-full truncate text-[13px] font-semibold text-foreground">{c.titulo}</span>
            <span className="max-w-full truncate text-[11px] text-text-3">{c.subtitulo || "\u00a0"}</span>
          </div>
        ))}

        <div className="sticky left-0 z-20 border-r bg-card" style={{ height: DAY_PX }}>
          {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
            <span
              key={h}
              className="absolute right-1.5 -translate-y-1/2 font-mono text-[10.5px] text-text-3"
              style={{ top: h * HOUR_PX }}
            >
              {hhmm(h * 60)}
            </span>
          ))}
        </div>

        {columnas.map((c) => (
          <Columna
            key={c.id}
            columna={c}
            nowMinutes={dia === today && nowMinutes !== undefined ? nowMinutes : null}
            selectedId={selectedId ?? null}
            modo={modo}
            onAbrir={onAbrir}
          />
        ))}
      </div>
    </div>
  );
}

function Columna({
  columna,
  nowMinutes,
  selectedId,
  modo,
  onAbrir,
}: {
  columna: ColumnaDelDia<Booking>;
  nowMinutes: number | null;
  selectedId: string | null;
  modo: "profesional" | "sala";
  onAbrir: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={columna.titulo}
      data-recurso={columna.id}
      className="cal-hours relative isolate border-l"
      style={{ height: DAY_PX }}
    >
      {columna.sombras.map((b) => (
        <div
          key={`${b.startMin}-${b.endMin}`}
          aria-hidden
          data-sombra
          className="cal-off pointer-events-none absolute inset-x-0"
          style={{ top: (b.startMin / 60) * HOUR_PX + 1, height: ((b.endMin - b.startMin) / 60) * HOUR_PX - 1 }}
        />
      ))}

      {/* 078 · K5 — Detrás de las citas: el consultorio es de ese profesional en esas horas. */}
      {columna.reservas.map((r) => (
        <div
          key={`reserva-${r.profesionalId}-${r.startMin}`}
          data-reserva={r.profesionalId}
          title={`Reservado · ${r.nombre} · ${hhmm(r.startMin)}–${hhmm(r.endMin)}`}
          className="pointer-events-none absolute inset-x-0.5 overflow-hidden rounded-[4px] border border-dashed border-brand bg-brand-tint px-1.5 py-0.5 text-[10.5px] font-semibold leading-tight text-brand-text"
          style={{ top: (r.startMin / 60) * HOUR_PX + 1, height: ((r.endMin - r.startMin) / 60) * HOUR_PX - 2 }}
        >
          {`Reservado · ${r.nombre}`}
        </div>
      ))}

      {columna.limpiezas.map((l) => (
        <div
          key={`limpieza-${l.bookingId}`}
          data-limpieza
          title="Limpieza"
          className="booking-hatch pointer-events-none absolute inset-x-1 z-[5] overflow-hidden rounded-[4px] border border-border-strong px-1 text-[10px] leading-none text-text-3"
          style={{
            top: (l.startMin / 60) * HOUR_PX + 1,
            height: Math.max(8, ((l.endMin - l.startMin) / 60) * HOUR_PX - 2),
          }}
        >
          Limpieza
        </div>
      ))}

      {columna.citas.map((p) => (
        <Evento
          key={`${p.booking.id}:${p.day}`}
          colocada={p}
          modo={modo}
          selected={p.booking.id === selectedId}
          sinRecurso={columna.id === COLUMNA_SIN_RECURSO}
          onAbrir={onAbrir}
        />
      ))}

      {nowMinutes !== null && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-danger"
          style={{ top: (nowMinutes / 60) * HOUR_PX }}
        >
          <span className="absolute -left-[5px] -top-[6px] h-2.5 w-2.5 rounded-full bg-danger" />
        </div>
      )}
    </div>
  );
}

function Evento({
  colocada,
  modo,
  selected,
  sinRecurso,
  onAbrir,
}: {
  colocada: CitaColocada<Booking>;
  modo: "profesional" | "sala";
  selected: boolean;
  sinRecurso: boolean;
  onAbrir: (id: string) => void;
}) {
  const { booking: b, startMin, endMin, col, cols, ausencia } = colocada;
  const top = (startMin / 60) * HOUR_PX;
  const height = Math.max(MIN_EVENT_PX, ((endMin - startMin) / 60) * HOUR_PX - 2);
  const start = hhmm(startMin);
  const end = hhmm(endMin);
  const title = bookingTitle(b);
  const compact = height < 40;
  const esBloqueo = b.kind === "block";
  const cliente = b.contact?.name || b.titulo?.trim() || "Cita";
  // La otra mitad de la pareja: por doctor se ve el consultorio; por consultorio, el doctor.
  const otro = sinRecurso ? null : modo === "profesional" ? b.sala?.nombre : b.profesional?.nombre;

  return (
    <button
      type="button"
      data-cita={b.id}
      onClick={() => onAbrir(b.id)}
      aria-label={ausencia ? `No atiende, ${start} a ${end}` : `${title}, ${start} a ${end}`}
      title={esBloqueo ? title : `${title} · ${start} a ${end}`}
      className={cn(
        "absolute z-10 overflow-hidden rounded-[6px] border text-left leading-tight shadow-sm transition-[box-shadow,filter] hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
        cols > 1 ? "px-1" : "px-1.5",
        "py-1 text-[11.5px]",
        bookingTone(b).box,
        selected && "ring-2 ring-brand ring-offset-1 ring-offset-background"
      )}
      style={{
        top: top + 1,
        height,
        left: `calc(${(col / cols) * 100}% + 2px)`,
        width: `calc(${100 / cols}% - 4px)`,
        paddingTop: compact ? 1 : undefined,
      }}
    >
      {esBloqueo ? (
        <span className="block truncate font-semibold">{ausencia ? "No atiende" : title}</span>
      ) : (
        <>
          <span className="flex min-w-0 items-center gap-1 font-semibold">
            {hasDeliveryIssue(b) && (
              <AlertTriangle aria-label="Sin enlace de la reunión" className="h-3 w-3 shrink-0" strokeWidth={2} />
            )}
            <span className="min-w-0 truncate">
              {b.isTest && "Prueba · "}
              {cliente}
            </span>
            {/* Una cita corta no tiene alto para tres líneas: la hora va junto al nombre. */}
            {compact && cols === 1 && <span className="shrink-0 font-mono text-[10.5px] font-normal opacity-80">{start}</span>}
          </span>
          {!compact && (
            <>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] opacity-80">
                {start}
                {b.servicio ? ` · ${b.servicio.nombre}` : ""}
              </span>
              {otro && <span className="block truncate text-[10.5px] opacity-80">{otro}</span>}
            </>
          )}
        </>
      )}
    </button>
  );
}
