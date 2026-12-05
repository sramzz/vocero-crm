"use client";

import { useMemo } from "react";
import { bookingSegments, hhmm, weekdayShortNames } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import { bookingTitle, bookingTone, cellText, type Booking } from "./booking-look";

/**
 * 215 — La vista de mes: de lunes a domingo, hasta tres citas por día y
 * «+N más». Tocar el número del día, el «+N más» o el fondo de la celda abre
 * ese día en la vista Día; tocar una cita abre su panel.
 */

const MAX_CHIPS = 3;

export function MonthGrid({
  weeks,
  month,
  bookings,
  timezone,
  today,
  selectedId,
  onSelect,
  onOpenDay,
}: {
  weeks: string[][];
  /** `AAAA-MM` del mes que se está viendo: los demás días se atenúan. */
  month: string;
  bookings: Booking[];
  timezone: string;
  today: string;
  selectedId: string | null;
  onSelect: (b: Booking) => void;
  onOpenDay: (day: string) => void;
}) {
  // Cada cita en el día en que EMPIEZA en la zona del negocio.
  const byDay = useMemo(() => {
    const map = new Map<string, { booking: Booking; startMin: number }[]>();
    for (const b of bookings) {
      const first = bookingSegments(b.scheduledAtUtc, b.durationMinutes, timezone)[0];
      if (!first) continue;
      const list = map.get(first.day) ?? [];
      list.push({ booking: b, startMin: first.startMin });
      map.set(first.day, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.startMin - b.startMin);
    return map;
  }, [bookings, timezone]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto rounded-lg border bg-card">
      <div className="grid min-w-[36rem] grid-cols-7 border-b">
        {weekdayShortNames().map((w) => (
          <div key={w} className="kicker border-l px-2 py-2 text-center first:border-l-0">
            {w}
          </div>
        ))}
      </div>
      <div
        className="grid min-h-0 min-w-[36rem] flex-1 grid-cols-7"
        // El mínimo es el contenido y no un alto fijo: una celda llena crece
        // (y el mes se desplaza) en vez de pintarse sobre la semana siguiente.
        style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(min-content, 1fr))` }}
      >
        {weeks.flat().map((day, i) => {
          const items = byDay.get(day) ?? [];
          const outside = !day.startsWith(month);
          const isToday = day === today;
          const extra = items.length - MAX_CHIPS;
          return (
            <div
              key={day}
              onClick={() => onOpenDay(day)}
              className={cn(
                "flex min-h-[6.5rem] min-w-0 cursor-pointer flex-col gap-0.5 border-l border-t p-1 transition-colors hover:bg-row-hover",
                i % 7 === 0 && "border-l-0",
                i < 7 && "border-t-0",
                outside && "bg-subtle"
              )}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDay(day);
                }}
                aria-label={`Ver el día ${Number(day.slice(8))}`}
                className={cn(
                  "mx-auto flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12.5px] font-semibold tabular-nums hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
                  isToday && "bg-brand text-brand-fg hover:bg-brand-hover",
                  !isToday && outside && "text-text-3",
                  !isToday && !outside && "text-foreground"
                )}
              >
                {Number(day.slice(8))}
              </button>
              {items.slice(0, MAX_CHIPS).map(({ booking: b, startMin }) => {
                const title = bookingTitle(b);
                const cell = cellText(b);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(b);
                    }}
                    aria-label={`${title}, ${hhmm(startMin)}`}
                    title={title}
                    className={cn(
                      "flex w-full min-w-0 items-center gap-1.5 rounded-[5px] px-1 py-px text-left text-[11.5px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
                      b.id === selectedId && "bg-accent",
                      b.status === "cancelada" && "text-text-3 line-through"
                    )}
                  >
                    <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", bookingTone(b).dot)} />
                    <span className="hidden shrink-0 font-mono text-[10.5px] text-text-3 sm:inline">
                      {hhmm(startMin)}
                    </span>
                    {/* En una celda angosta no caben juntos: la sede baja de
                        línea (y parte si es larga) en vez de recortarse o de
                        dejar sin sitio al nombre. */}
                    <span className="flex min-w-0 flex-1 flex-wrap gap-x-1">
                      <span data-principal className="min-w-0 max-w-max grow basis-[4.5em] truncate">
                        {cell.main}
                      </span>
                      {cell.sede && (
                        <span data-sede className="max-w-full shrink-0 break-words">
                          · {cell.sede}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
              {extra > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDay(day);
                  }}
                  className="w-full rounded-[5px] px-1 text-left text-[11px] font-semibold text-text-2 hover:bg-accent"
                >
                  +{extra} más
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
