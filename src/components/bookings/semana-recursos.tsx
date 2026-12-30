"use client";

import { useEffect, useMemo, useRef } from "react";
import { AlertTriangle, Sparkles } from "lucide-react";
import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import {
  bookingSegments,
  dayHeading,
  hhmm,
  layoutOverlaps,
  longDayLabel,
  offHoursBands,
  workingBands,
  type DaySegment,
} from "@/lib/time/calendar";
import {
  abreviarSala,
  bajarAlPaso,
  carrilesDeLaTira,
  contenidoDeCita,
  cuentaComoCita,
  esDelFoco,
  franjasLibres,
  horaDeLaFranja,
  inicialesDe,
  nombreAccesibleDeCita,
  personaDeCita,
  repartirPorFoco,
  resumenDelDia,
  sombrasDelFoco,
  ventanasDelFoco,
  type Foco,
  type OcupacionSemana,
} from "@/lib/time/semana-recursos";
import type { Banda } from "@/lib/time/rejilla-recursos";
import { cn } from "@/lib/utils";
import type { WeeklyHours } from "@/server/agenda/settings";
import { bookingTone, hasDeliveryIssue, type Booking } from "./booking-look";

/**
 * 080 — La Semana con el modo por profesional: cada cita dice persona, tipo,
 * con quién y en qué sala. Con foco, lo suyo queda al frente y lo demás pasa a
 * una tira angosta al borde derecho del día.
 *
 * Reproduce la estructura de `time-grid.tsx` (columna de horas, cabecera fija,
 * una columna por día, línea de «ahora») sin tocarlo: esa rejilla es la de quien
 * no agenda por profesional. Qué cabe en cada bloque y qué va a la tira lo
 * decide `semana-recursos.ts` (puro, con su prueba).
 *
 * Con la ocupación de la semana, las horas libres del foco son botones para
 * agendar (L1). Lo ocupado que no es una cita de la pantalla no se dibuja: solo
 * deja de ser hora libre (L2).
 */

/** Alto de una hora: el mismo de `TimeGrid` (ahí es privado). */
const HOUR_PX = 48;
const DAY_PX = HOUR_PX * 24;
const MIN_EVENT_PX = 18;
const DEFAULT_SCROLL_MIN = 8 * 60;
/** Ancho de cada columna de la tira. */
const CARRIL_PX = 16;

/** Desde aquí las tres líneas de un bloque caben con aire; más abajo (50–70 min) van apretadas. */
const TRES_LINEAS_PX = 60;
const aPx = (minutos: number) => (minutos / 60) * HOUR_PX;
/** «HH:mm» de un borde de banda: el final del día es 24:00, no 00:00. */
const borde = (minutos: number) => (minutos === 1440 ? "24:00" : hhmm(minutos));

/** Lo que se está agendando: el bloque que se ve en la rejilla mientras el panel está abierto (G7). */
export type Fantasma = { dia: string; inicioMin: number; minutos: number; titulo: string; detalle: string; valido: boolean };

/** Una hora de «Buscar hueco» dibujada en la rejilla. */
export type HuecoEnSemana = { startUtc: string; dia: string; inicioMin: number; minutos: number; etiqueta: string; nombre: string };

type Tramo = DaySegment & { booking: Booking };
type Colocado = Tramo & { col: number; cols: number };

export function SemanaRecursos({
  days,
  bookings,
  timezone,
  weeklyHours,
  today,
  nowMinutes,
  tzLabel,
  recursos,
  foco,
  ocupacion,
  fantasma,
  huecos,
  huecoResaltado,
  selectedId,
  ready,
  onSelect,
  onOpenDay,
  onAgendar,
  onHueco,
  onResaltarHueco,
}: {
  days: string[];
  bookings: Booking[];
  timezone: string;
  weeklyHours: WeeklyHours;
  today: string;
  nowMinutes: number;
  /** "GMT-5": la esquina dice en qué hora está pintada la rejilla. */
  tzLabel: string;
  recursos: RecursosCalendario;
  foco: Foco | null;
  /** Lo libre y lo ocupado de esta semana; `null` mientras llega, si falló o si quien mira no agenda. */
  ocupacion: OcupacionSemana | null;
  fantasma: Fantasma | null;
  /** Mientras los hay, ocupan el lugar de las franjas libres. */
  huecos: HuecoEnSemana[];
  huecoResaltado: string | null;
  selectedId: string | null;
  /** Las citas de ESTA semana ya llegaron: solo entonces se decide el scroll. */
  ready: boolean;
  /** La cita entera, como en `TimeGrid`. */
  onSelect: (b: Booking) => void;
  onOpenDay: (day: string) => void;
  /** Se tocó una hora: en una franja libre o en un espacio vacío. Sin él, quien mira no agenda. */
  onAgendar?: (dia: string, minuto: number) => void;
  onHueco: (startUtc: string) => void;
  onResaltarHueco: (startUtc: string | null) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<string | null>(null);

  const porDia = useMemo(() => {
    const mapa = new Map<string, Tramo[]>(days.map((d) => [d, []]));
    for (const b of bookings) {
      for (const s of bookingSegments(b.scheduledAtUtc, b.durationMinutes, timezone)) {
        mapa.get(s.day)?.push({ ...s, booking: b });
      }
    }
    return mapa;
  }, [bookings, days, timezone]);

  // Las horas del foco, por día: cuándo atiende, qué se sombrea y qué le queda libre.
  const delFoco = useMemo(() => {
    if (!foco || !ocupacion) return null;
    return new Map(days.map((dia) => {
      const base = { ocupacion, foco, dia, weeklyHours };
      return [dia, {
        ventanas: ventanasDelFoco(base),
        sombras: sombrasDelFoco(base),
        libres: franjasLibres({ ...base, salas: recursos.salas, timezone }),
      }] as const;
    }));
  }, [foco, ocupacion, days, weeklyHours, recursos.salas, timezone]);
  const nombreDelFoco = foco
    ? (foco.tipo === "profesional" ? recursos.profesionales : recursos.salas).find((r) => r.id === foco.id)?.nombre ?? ""
    : "";

  // Abre donde empieza el día de trabajo (o antes, si hay una cita más
  // temprano), una sola vez por semana: un refresco por SSE no mueve la rejilla.
  const semana = days[0] ?? "";
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !ready || scrolledFor.current === semana) return;
    scrolledFor.current = semana;
    const inicios = [
      ...days.flatMap((d) => workingBands(weeklyHours, d).map((b) => b.startMin)),
      ...[...porDia.values()].flat().map((t) => t.startMin),
    ];
    const objetivo = inicios.length > 0 ? Math.min(...inicios) : DEFAULT_SCROLL_MIN;
    el.scrollTop = Math.max(0, aPx(objetivo - 45));
  }, [ready, semana, days, weeklyHours, porDia]);

  return (
    <div
      ref={scrollRef}
      data-semana-recursos
      data-foco={foco ? `${foco.tipo}:${foco.id}` : undefined}
      className="relative min-h-0 flex-1 overflow-auto rounded-lg border bg-card"
      style={{ "--cal-hour": `${HOUR_PX}px` } as React.CSSProperties}
    >
      <div className="grid" style={{ gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(5.5rem, 1fr))`, minWidth: "40rem" }}>
        {/* Encabezados pegados arriba. Capas: esquina > días > horas > columnas. */}
        <div className="sticky left-0 top-0 z-40 flex items-end justify-end border-b border-r bg-card px-1.5 pb-1.5 font-mono text-[10px] text-text-3">
          {tzLabel}
        </div>
        {days.map((day) => {
          const h = dayHeading(day);
          const esHoy = day === today;
          const citas = (porDia.get(day) ?? []).filter(
            (t) => !t.continuesBefore && cuentaComoCita(t.booking) && esDelFoco(t.booking, foco)
          ).length;
          const horas = delFoco?.get(day);
          return (
            <div key={day} className="sticky top-0 z-30 flex flex-col items-center border-b border-l bg-card pb-1.5 pt-2">
              <button
                type="button"
                onClick={() => onOpenDay(day)}
                aria-label={`Ver el ${h.weekday} ${h.day} en la vista de día`}
                className="flex flex-col items-center gap-0.5 rounded-md px-2 transition-colors hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
              >
                <span className={cn("kicker", esHoy && "text-brand-text")}>{h.weekday}</span>
                <span
                  className={cn(
                    "flex h-8 min-w-8 items-center justify-center rounded-full px-1 text-[17px] font-semibold tabular-nums",
                    esHoy ? "bg-brand text-brand-fg" : "text-foreground"
                  )}
                >
                  {h.day}
                </span>
              </button>
              <span data-resumen-dia={day} className="max-w-full truncate px-1 text-[11px] text-text-3">
                {resumenDelDia({
                  foco: horas ? foco : null, dia: day, hoy: today, citas,
                  ventanas: horas?.ventanas ?? [], libres: horas?.libres ?? [],
                })}
              </span>
            </div>
          );
        })}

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

        {days.map((day) => (
          <Dia
            key={day}
            day={day}
            tramos={porDia.get(day) ?? []}
            timezone={timezone}
            sombras={delFoco?.get(day)?.sombras ?? offHoursBands(weeklyHours, day)}
            libres={huecos.length > 0 ? [] : (delFoco?.get(day)?.libres ?? [])}
            huecos={huecos.filter((h) => h.dia === day)}
            huecoResaltado={huecoResaltado}
            onHueco={onHueco}
            onResaltarHueco={onResaltarHueco}
            nombreDelFoco={nombreDelFoco}
            pasoMinutos={ocupacion?.pasoMinutos ?? 30}
            fantasma={fantasma?.dia === day ? fantasma : null}
            onAgendar={onAgendar}
            recursos={recursos}
            foco={foco}
            nowMinutes={day === today ? nowMinutes : null}
            selectedId={selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
}

function Dia({
  day,
  tramos,
  timezone,
  sombras,
  libres,
  huecos,
  huecoResaltado,
  nombreDelFoco,
  pasoMinutos,
  fantasma,
  onAgendar,
  onHueco,
  onResaltarHueco,
  recursos,
  foco,
  nowMinutes,
  selectedId,
  onSelect,
}: {
  day: string;
  tramos: Tramo[];
  timezone: string;
  sombras: Banda[];
  libres: Banda[];
  huecos: HuecoEnSemana[];
  huecoResaltado: string | null;
  nombreDelFoco: string;
  pasoMinutos: number;
  fantasma: Fantasma | null;
  onAgendar?: (dia: string, minuto: number) => void;
  onHueco: (startUtc: string) => void;
  onResaltarHueco: (startUtc: string | null) => void;
  recursos: RecursosCalendario;
  foco: Foco | null;
  nowMinutes: number | null;
  selectedId: string | null;
  onSelect: (b: Booking) => void;
}) {
  const { frente, carriles } = useMemo(() => {
    const reparto = repartirPorFoco(tramos.map((t) => t.booking), foco);
    const delFrente = new Set(reparto.frente);
    return {
      frente: layoutOverlaps(tramos.filter((t) => delFrente.has(t.booking))),
      carriles: carrilesDeLaTira(reparto.tira, recursos.salas),
    };
  }, [tramos, foco, recursos.salas]);
  const anchoTira = carriles.length * CARRIL_PX;

  return (
    <div
      data-day={day}
      className={cn("cal-hours relative isolate border-l", onAgendar && "cursor-pointer")}
      style={{ height: DAY_PX }}
      // Tocar un espacio vacío agenda a esa hora; las citas y las franjas detienen el clic.
      onClick={onAgendar && ((e) => onAgendar(day, bajarAlPaso(minutoDelClic(e), pasoMinutos)))}
    >
      {sombras.map((b) => (
        <div
          key={b.startMin}
          aria-hidden
          data-sombra={`${borde(b.startMin)}|${borde(b.endMin)}`}
          className="cal-off pointer-events-none absolute inset-x-0"
          style={{ top: aPx(b.startMin) + 1, height: aPx(b.endMin - b.startMin) - 1 }}
        />
      ))}

      <div className="absolute inset-y-0 left-0" style={{ right: anchoTira }}>
        {onAgendar && libres.map((b) => (
          <FranjaLibre
            key={b.startMin}
            banda={b}
            nombre={`Agendar con ${nombreDelFoco}, ${longDayLabel(day)}, libre de ${borde(b.startMin)} a ${borde(b.endMin)}`}
            marca={`${day}|${borde(b.startMin)}|${borde(b.endMin)}`}
            onTocar={(minuto) => onAgendar(day, horaDeLaFranja(b, pasoMinutos, minuto))}
          />
        ))}
        {layoutOverlaps(huecos.map((h) => ({ ...h, startMin: h.inicioMin, endMin: h.inicioMin + h.minutos }))).map((h) => (
          <button
            key={h.startUtc}
            type="button"
            data-hueco={h.startUtc}
            aria-label={h.nombre}
            title={h.nombre}
            onClick={(e) => {
              e.stopPropagation();
              onHueco(h.startUtc);
            }}
            onMouseEnter={() => onResaltarHueco(h.startUtc)}
            onMouseLeave={() => onResaltarHueco(null)}
            onFocus={() => onResaltarHueco(h.startUtc)}
            onBlur={() => onResaltarHueco(null)}
            className={cn(
              "absolute z-[12] overflow-hidden rounded-[6px] border border-brand px-1.5 text-left font-mono text-[10.5px] font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
              h.startUtc === huecoResaltado ? "bg-brand text-brand-fg" : "bg-brand-tint text-brand-text"
            )}
            style={{
              top: aPx(h.startMin) + 1,
              height: Math.max(MIN_EVENT_PX, aPx(h.minutos) - 2),
              left: `calc(${(h.col / h.cols) * 100}% + 2px)`,
              width: `calc(${100 / h.cols}% - 4px)`,
            }}
          >
            {h.etiqueta}
          </button>
        ))}
        {fantasma && <BloqueFantasma fantasma={fantasma} />}
        {frente.map((c) => (
          <Bloque
            key={c.booking.id}
            colocado={c}
            nombre={nombreAccesibleDeCita(c.booking, day, timezone)}
            selected={c.booking.id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>

      {carriles.length > 0 && (
        <div data-tira className="absolute inset-y-0 right-0 z-10 flex border-l bg-card" style={{ width: anchoTira + 1 }}>
          {carriles.map((carril) => (
            <div key={carril.salaId ?? "sin-sala"} className="relative h-full" style={{ width: CARRIL_PX }}>
              {tramos
                .filter((t) => carril.citas.includes(t.booking))
                .map((t) => (
                  <EnLaTira
                    key={t.booking.id}
                    tramo={t}
                    abreviatura={carril.abreviatura}
                    nombre={nombreAccesibleDeCita(t.booking, day, timezone)}
                    selected={t.booking.id === selectedId}
                    onSelect={onSelect}
                  />
                ))}
            </div>
          ))}
        </div>
      )}

      {nowMinutes !== null && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-danger"
          style={{ top: aPx(nowMinutes) }}
        >
          <span className="absolute -left-[5px] -top-[6px] h-2.5 w-2.5 rounded-full bg-danger" />
        </div>
      )}
    </div>
  );
}

/** A qué minuto del día corresponde un clic en la columna. */
function minutoDelClic(e: React.MouseEvent): number {
  const columna = (e.currentTarget as HTMLElement).closest("[data-day]") ?? e.currentTarget;
  const y = e.clientY - columna.getBoundingClientRect().top;
  return Math.min(1439, Math.max(0, Math.floor((y / HOUR_PX) * 60)));
}

/** Unas horas libres del foco: un botón detrás de las citas. */
function FranjaLibre({
  banda,
  nombre,
  marca,
  onTocar,
}: {
  banda: Banda;
  nombre: string;
  marca: string;
  /** `null`: con teclado no hay punto tocado. */
  onTocar: (minuto: number | null) => void;
}) {
  return (
    <button
      type="button"
      data-libre={marca}
      aria-label={nombre}
      onClick={(e) => {
        e.stopPropagation();
        onTocar(e.detail === 0 ? null : minutoDelClic(e));
      }}
      className="absolute inset-x-0.5 flex items-start overflow-hidden rounded-[6px] border border-dashed border-border-strong px-1.5 pt-0.5 text-left font-mono text-[10.5px] leading-tight text-text-3 transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand-text focus-visible:border-brand focus-visible:bg-brand-soft focus-visible:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      style={{ top: aPx(banda.startMin) + 1, height: aPx(banda.endMin - banda.startMin) - 2 }}
    >
      <span className="truncate">Libre {borde(banda.startMin)}–{borde(banda.endMin)}</span>
    </button>
  );
}

function BloqueFantasma({ fantasma: f }: { fantasma: Fantasma }) {
  const alto = Math.max(MIN_EVENT_PX, aPx(Math.min(f.minutos, 1440 - f.inicioMin)) - 2);
  return (
    <div
      data-fantasma
      data-valido={f.valido}
      className={cn(
        // El borde va por fuera de la caja (`outline`): media hora son 22 px y dentro caben dos líneas justas.
        "pointer-events-none absolute inset-x-0.5 z-[15] flex flex-col overflow-hidden rounded-[6px] px-1.5 shadow-sm outline-dashed",
        alto < 40
          ? "justify-center text-[10px] leading-[10px] outline-1 -outline-offset-1"
          : "pt-1 text-[11px] leading-tight outline-2 -outline-offset-2",
        f.valido ? "bg-brand-tint text-brand-text outline-brand" : "bg-danger-tint text-danger-text outline-danger"
      )}
      style={{ top: aPx(f.inicioMin) + 1, height: alto }}
    >
      <p className="shrink-0 truncate font-semibold">{f.titulo}</p>
      <p className="shrink-0 truncate">{f.detalle}</p>
    </div>
  );
}

const BLOQUE =
  "absolute z-10 overflow-hidden rounded-[6px] border text-left shadow-sm transition-[box-shadow,filter] hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft";
const ELEGIDO = "ring-2 ring-brand ring-offset-1 ring-offset-background";

function Bloque({
  colocado,
  nombre,
  selected,
  onSelect,
}: {
  colocado: Colocado;
  nombre: string;
  selected: boolean;
  onSelect: (b: Booking) => void;
}) {
  const { booking: b, startMin, endMin, col, cols } = colocado;
  const contenido = contenidoDeCita({ minutos: endMin - startMin, columnas: cols });
  const alto = Math.max(MIN_EVENT_PX, aPx(endMin - startMin) - 2);
  const profesional =
    b.kind === "block" ? b.profesional?.nombre
    : contenido.profesional === "completo" ? b.profesional?.nombre
    : contenido.profesional === "iniciales" && b.profesional ? inicialesDe(b.profesional.nombre)
    : undefined;
  const tipo = contenido.servicio ? b.servicio?.nombre : undefined;
  const sala = b.sala && <Sala nombre={b.sala.nombre} corta={contenido.sala === "corta"} />;

  return (
    <button
      type="button"
      data-cita={b.id}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(b);
      }}
      aria-label={nombre}
      title={nombre}
      className={cn(
        BLOQUE,
        "flex flex-col [container-type:inline-size]",
        cols > 1 ? "px-1" : "px-1.5",
        contenido.lineas < 3 ? "justify-center text-[10.5px] leading-none"
          : alto >= TRES_LINEAS_PX ? "gap-0.5 py-1 text-[11.5px] leading-tight"
          : "justify-center text-[11px] leading-[12px]",
        bookingTone(b).box,
        selected && ELEGIDO
      )}
      style={{
        top: aPx(startMin) + 1,
        height: alto,
        left: `calc(${(col / cols) * 100}% + 2px)`,
        width: `calc(${100 / cols}% - 4px)`,
      }}
    >
      {/* Media hora son 24 px: la sala va al lado de las dos líneas, no en la primera, que la haría crecer. */}
      <span className="flex w-full min-w-0 shrink-0 items-center gap-1">
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1">
            {b.source === "ai" && b.kind === "session" && (
              <Sparkles aria-hidden className="h-2.5 w-2.5 shrink-0" strokeWidth={2} />
            )}
            {hasDeliveryIssue(b) && <AlertTriangle aria-hidden className="h-2.5 w-2.5 shrink-0" strokeWidth={2} />}
            <span className="min-w-0 flex-1 truncate font-semibold">{personaDeCita(b)}</span>
          </span>
          {contenido.lineas === 2 && (tipo || profesional) && (
            <span className="block truncate opacity-80">{[profesional, tipo].filter(Boolean).join(" · ")}</span>
          )}
        </span>
        {contenido.lineas < 3 && sala}
      </span>
      {contenido.lineas === 3 && (
        <>
          {tipo && <span className="block w-full shrink-0 truncate opacity-80">{tipo}</span>}
          <span className="flex w-full min-w-0 shrink-0 items-center gap-1">
            {profesional && <span className="min-w-0 flex-1 truncate opacity-80">{profesional}</span>}
            {sala}
          </span>
        </>
      )}
    </button>
  );
}

/** Una cita que no es del foco: solo su hora y su sala. El nombre completo va en `title` y en el nombre accesible. */
function EnLaTira({
  tramo,
  abreviatura,
  nombre,
  selected,
  onSelect,
}: {
  tramo: Tramo;
  abreviatura: string;
  nombre: string;
  selected: boolean;
  onSelect: (b: Booking) => void;
}) {
  const { booking: b, startMin, endMin } = tramo;
  return (
    <button
      type="button"
      data-cita={b.id}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(b);
      }}
      aria-label={nombre}
      title={nombre}
      className={cn(
        BLOQUE,
        "inset-x-0 flex items-center justify-center rounded-[4px] font-mono text-[9px] font-semibold leading-none",
        bookingTone(b).box,
        selected && ELEGIDO
      )}
      style={{ top: aPx(startMin) + 1, height: Math.max(MIN_EVENT_PX, aPx(endMin - startMin) - 2) }}
    >
      {abreviatura}
    </button>
  );
}

/** La etiqueta del consultorio: nunca desaparece. En un bloque que quedó angosto se abrevia (V1). */
function Sala({ nombre, corta }: { nombre: string; corta: boolean }) {
  const abreviada = abreviarSala(nombre);
  return (
    <span
      data-sala-chip
      className="shrink-0 rounded-[4px] border border-current px-1 font-mono text-[9.5px] font-semibold leading-none no-underline"
    >
      {corta ? abreviada : (
        <>
          <span className="[@container_(max-width:140px)]:hidden">{nombre}</span>
          <span className="hidden [@container_(max-width:140px)]:inline">{abreviada}</span>
        </>
      )}
    </span>
  );
}
