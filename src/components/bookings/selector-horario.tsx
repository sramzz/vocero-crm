"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { addDaysISO } from "@/lib/time/slots";
import { consultaAQuery, etiquetaDeHora, hayVariasSedes } from "@/lib/agenda-profesionales";
import { dayHeading, groupSlotsByDay, type DaySlot } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";

/** 069 — lo que el diálogo de agendar necesita saber del negocio. */
export const opcionesAgenda = z.object({
  connector: z.string(),
  googleMeetPorDefecto: z.boolean(),
  /** 070 — las sedes activas entre las que se puede agendar. */
  sedes: z.array(z.object({ id: z.string(), nombre: z.string() })),
  /** 075 — con la bandera PROFESIONALES; ausentes en una instancia sin ella. */
  modoProfesional: z.boolean().optional(),
  /** 079 — la del negocio: en ella van los precios. */
  moneda: z.string().optional(),
  servicios: z
    .array(z.object({
      id: z.string(),
      nombre: z.string(),
      duracionMinutos: z.number(),
      predeterminado: z.boolean(),
      /** 079 — su especialidad y quién lo atiende, en el orden en que se ofrecen. */
      especialidad: z.object({ id: z.string(), nombre: z.string() }).nullish(),
      profesionalIds: z.array(z.string()).optional(),
      precioCentavos: z.number().nullish(),
      sesiones: z.number().nullish(),
    }))
    .optional(),
  profesionales: z.array(z.object({ id: z.string(), nombre: z.string() })).optional(),
});
export type OpcionesAgenda = z.infer<typeof opcionesAgenda>;

/** 075 — a quién se ofrece primero y por qué no hay horas (solo con el modo encendido). */
export type LecturaProfesional = {
  /** 079 — `origen`: si asistió con él o es el de su última cita. */
  preferido: { id: string; nombre: string; motivo: string; origen?: string | null } | null;
  motivoVacio: string | null;
};

const disponibilidad = z.object({
  opciones: opcionesAgenda.optional(),
  slots: z.array(
    z.object({
      startUtc: z.string(),
      dayIso: z.string(),
      time: z.string(),
      profesional: z.object({ id: z.string(), nombre: z.string() }).optional(),
      sede: z.object({ id: z.string(), nombre: z.string() }).optional(),
      motivo: z.string().optional(),
    })
  ),
  preferido: z.object({ id: z.string(), nombre: z.string(), motivo: z.string(), origen: z.string().nullish() }).nullish(),
  motivoVacio: z.string().nullish(),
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
  consulta,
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
  onOpciones?: (opciones: OpcionesAgenda, lectura: LecturaProfesional) => void;
  /**
   * 075 — Parámetros que se añaden a la consulta (`servicioId`, `profesionalId`…).
   * Cuando cambian, se vuelven a pedir las horas. Sin ella, la consulta es la de hoy.
   */
  consulta?: Record<string, string>;
}) {
  const [slots, setSlots] = useState<DaySlot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const onOpcionesRef = useRef(onOpciones);
  onOpcionesRef.current = onOpciones;

  // La consulta como texto: un objeto nuevo con lo mismo no vuelve a pedir las horas.
  const query = consultaAQuery(consulta);

  useEffect(() => {
    // Cerrar el panel (o cambiar de cita) cancela la consulta en vuelo.
    const abort = new AbortController();
    // Una consulta distinta (otro tipo de cita, otro profesional) parte de cero.
    setSlots(null);
    setFailed(false);
    setDay(null);
    async function consultar() {
      try {
        const respuesta = await fetch(`/api/calendar/availability${query}`, { signal: abort.signal });
        if (!respuesta.ok) throw new Error("Agenda no disponible");
        const { slots, opciones, preferido, motivoVacio } = disponibilidad.parse(await respuesta.json());
        if (abort.signal.aborted) return;
        if (opciones) onOpcionesRef.current?.(opciones, { preferido: preferido ?? null, motivoVacio: motivoVacio ?? null });
        setSlots(slots);
      } catch {
        if (abort.signal.aborted) return;
        setFailed(true);
        setSlots([]);
      }
    }
    void consultar();
    return () => abort.abort();
  }, [query]);

  const days = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);
  const variasSedes = useMemo(() => hayVariasSedes(slots ?? []), [slots]);
  const conProfesional = (slots ?? []).some((s) => s.profesional);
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
          <div className={cn("grid gap-1.5", conProfesional ? "grid-cols-3" : "grid-cols-4")} role="group" aria-label="Horarios libres">
            {times.map((s) => {
              const quien = etiquetaDeHora(s, variasSedes);
              return (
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
                  {quien ? (
                    <>
                      <span className="block">{s.time}</span>
                      <span className="mt-0.5 block font-sans text-[10.5px] leading-tight text-text-3">{quien}</span>
                    </>
                  ) : (
                    s.time
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
