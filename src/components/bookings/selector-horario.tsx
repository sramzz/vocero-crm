"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { addDaysISO } from "@/lib/time/slots";
import { dayHeading, groupSlotsByDay, type DaySlot } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";

/** 069 — lo que el diálogo de agendar necesita saber del negocio. */
export const opcionesAgenda = z.object({
  connector: z.string(),
  googleMeetPorDefecto: z.boolean(),
  /** 070 — las sedes activas entre las que se puede agendar. */
  sedes: z.array(z.object({ id: z.string(), nombre: z.string() })),
});
export type OpcionesAgenda = z.infer<typeof opcionesAgenda>;

const disponibilidad = z.object({
  opciones: opcionesAgenda.optional(),
  slots: z.array(z.object({ startUtc: z.string(), dayIso: z.string(), time: z.string() })),
});

/** Consulta los huecos del negocio al abrir el selector de fecha y hora. */
export function SelectorHorario({
  titulo,
  sinHuecos,
  elegido,
  today,
  busy,
  onCancel,
  onDayChange,
  onPick,
  onOpciones,
}: {
  titulo: string;
  sinHuecos: string;
  elegido?: string;
  today?: string;
  busy: boolean;
  onCancel?: () => void;
  onDayChange?: () => void;
  onPick: (slot: DaySlot) => void;
  /** Con la misma lectura de huecos llegan el conector, el Meet por defecto y las sedes. */
  onOpciones?: (opciones: OpcionesAgenda) => void;
}) {
  const [slots, setSlots] = useState<DaySlot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const onOpcionesRef = useRef(onOpciones);
  onOpcionesRef.current = onOpciones;

  useEffect(() => {
    // Cerrar el panel (o cambiar de cita) cancela la consulta en vuelo.
    const abort = new AbortController();
    async function consultar() {
      try {
        const respuesta = await fetch("/api/calendar/availability", { signal: abort.signal });
        if (!respuesta.ok) throw new Error("Agenda no disponible");
        const { slots, opciones } = disponibilidad.parse(await respuesta.json());
        if (abort.signal.aborted) return;
        if (opciones) onOpcionesRef.current?.(opciones);
        setSlots(slots);
      } catch {
        if (abort.signal.aborted) return;
        setFailed(true);
        setSlots([]);
      }
    }
    void consultar();
    return () => abort.abort();
  }, []);

  const days = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);
  const selected = day ?? days[0]?.[0] ?? null;
  const times = days.find(([d]) => d === selected)?.[1] ?? [];

  return (
    <section className="space-y-3 border-b p-4" aria-label={titulo}>
      <div className="flex items-center justify-between">
        <p className="kicker">{titulo}</p>
        {onCancel && <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-text-3 hover:text-foreground"
        >
          Cancelar
        </button>}
      </div>

      {slots === null && <p className="text-sm text-text-3">Buscando huecos libres…</p>}
      {slots !== null && days.length === 0 && (
        <p className="text-sm text-text-3">
          {failed
            ? "No se pudo comprobar la disponibilidad. Intenta de nuevo."
            : sinHuecos}
        </p>
      )}

      {days.length > 0 && (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Días con huecos">
            {days.map(([d, list]) => {
              const h = dayHeading(d);
              const prefix = d === today ? "Hoy" : today && d === addDaysISO(today, 1) ? "Mañana" : h.weekday;
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  disabled={busy}
                  onClick={() => {
                    if (d === selected) return;
                    setDay(d);
                    onDayChange?.();
                  }}
                  aria-pressed={d === selected}
                  className={cn(
                    "flex shrink-0 flex-col items-center rounded-md border px-2.5 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
                    d === selected ? "border-brand bg-brand-tint text-brand-text" : "hover:bg-accent"
                  )}
                >
                  <span className="text-[11px] font-medium first-letter:uppercase">{prefix}</span>
                  <span className="text-sm font-semibold tabular-nums">
                    {h.day} {h.month}
                  </span>
                  <span className="text-[10.5px] text-text-3">{list.length} libres</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Horarios libres">
            {times.map((s) => (
              <button
                key={s.startUtc}
                type="button"
                data-start={s.startUtc}
                disabled={busy}
                aria-pressed={elegido === undefined ? undefined : s.startUtc === elegido}
                onClick={() => onPick(s)}
                className={cn(
                  "rounded-md border px-1 py-1.5 font-mono text-[12.5px] transition-colors hover:border-brand hover:bg-brand-tint hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft disabled:opacity-50",
                  s.startUtc === elegido && "border-brand bg-brand-tint text-brand-text"
                )}
              >
                {s.time}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
