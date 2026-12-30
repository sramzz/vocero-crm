"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { textoServicioDeLista } from "@/lib/agenda-profesionales";
import { textoSinHuecos, type Jornada } from "@/lib/agendar-semana";
import { leerJson } from "@/lib/leer-json";
import { groupSlotsByDay, hhmm, longDayLabel, wallClock } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import type { LecturaDeTipos } from "./agendar-panel";
import { DialogoLateral } from "./dialogo-lateral";

/**
 * 080 — «Buscar hueco» (H1–H6): se elige qué se va a agendar y salen las primeras
 * horas de la semana visible, en la lista y en la rejilla. Tocar una abre el panel
 * con todo puesto. Las horas son las del motor (`GET /api/calendar/availability`).
 */

const recurso = z.object({ id: z.string(), nombre: z.string() });
const huecosSchema = z.object({
  slots: z.array(z.object({
    startUtc: z.string(), endUtc: z.string(), dayIso: z.string(), time: z.string(),
    profesional: recurso, sede: recurso, sala: recurso,
  })),
});
export type Hueco = z.infer<typeof huecosSchema>["slots"][number];

/** Lo que se busca. Vive en `BookingsClient`: al volver del panel sigue como estaba. */
export type Busqueda = { servicio: { id: string; nombre: string } | null; jornada: Jornada };

/** Las horas de una consulta. `huecos` es `null` mientras llegan. */
export function useHuecos(consulta: string | null): { huecos: Hueco[] | null; falla: boolean; releer: () => void } {
  const [lectura, setLectura] = useState<{ consulta: string; huecos: Hueco[] | null } | null>(null);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    if (!consulta) return;
    const aborto = new AbortController();
    setLectura(null);
    void leerJson(`/api/calendar/availability?${consulta}`, huecosSchema, aborto.signal).then((leido) => {
      if (!aborto.signal.aborted) setLectura({ consulta, huecos: leido?.slots ?? null });
    });
    return () => aborto.abort();
  }, [consulta, vuelta]);
  const vigente = lectura?.consulta === consulta ? lectura : null;
  return {
    huecos: vigente?.huecos ?? null,
    falla: vigente !== null && vigente.huecos === null,
    releer: () => setVuelta((n) => n + 1),
  };
}

const JORNADAS: { valor: Jornada; texto: string }[] = [
  { valor: "todo", texto: "Todo el día" },
  { valor: "manana", texto: "Mañana" },
  { valor: "tarde", texto: "Tarde" },
];

const FILA =
  "flex min-h-10 w-full items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left transition-colors hover:border-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

export function BuscarHueco({
  busqueda,
  onBusqueda,
  lecturaDeTipos,
  huecos,
  falla,
  onReintentar,
  timezone,
  resaltado,
  onResaltar,
  onElegir,
  onSemanaSiguiente,
  debajo,
  onCerrar,
}: {
  busqueda: Busqueda;
  onBusqueda: (busqueda: Busqueda) => void;
  lecturaDeTipos: LecturaDeTipos;
  /** Las que se enseñan, ya filtradas; `null` mientras llegan. */
  huecos: Hueco[] | null;
  falla: boolean;
  onReintentar: () => void;
  timezone: string;
  /** El `startUtc` de la hora señalada, aquí o en la rejilla. */
  resaltado: string | null;
  onResaltar: (startUtc: string | null) => void;
  onElegir: (hueco: Hueco) => void;
  onSemanaSiguiente: () => void;
  debajo: boolean;
  onCerrar: () => void;
}) {
  const { servicio, jornada } = busqueda;
  const { tipos } = lecturaDeTipos;

  return (
    <DialogoLateral titulo="Buscar hueco" panel="huecos" debajo={debajo} onCerrar={onCerrar}>
      {!servicio ? (
        <section className="space-y-2 p-3" aria-label="¿Qué se va a agendar?">
          <p className="text-sm font-medium">¿Qué se va a agendar?</p>
          {lecturaDeTipos.falla && <Falla onReintentar={lecturaDeTipos.releer} />}
          {!tipos && !lecturaDeTipos.falla && <p className="text-sm text-text-3">Cargando…</p>}
          {tipos?.map((t, i) => (
            <button
              key={t.id}
              type="button"
              // Los tipos llegan después de abrir: el teclado entra por el primero.
              autoFocus={i === 0}
              onClick={() => onBusqueda({ ...busqueda, servicio: { id: t.id, nombre: t.nombre } })}
              className={cn(FILA, "text-sm font-medium")}
            >
              {textoServicioDeLista(t)}
            </button>
          ))}
        </section>
      ) : (
        <section className="space-y-3 p-3">
          <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3">
            <span className="min-w-0 truncate text-sm font-semibold">{servicio.nombre}</span>
            <Button type="button" size="sm" variant="ghost" autoFocus onClick={() => onBusqueda({ ...busqueda, servicio: null })}>
              Cambiar
            </Button>
          </div>
          <div role="group" aria-label="Jornada" className="flex rounded-full border bg-secondary p-0.5">
            {JORNADAS.map(({ valor, texto }) => (
              <button
                key={valor}
                type="button"
                aria-pressed={jornada === valor}
                onClick={() => onBusqueda({ ...busqueda, jornada: valor })}
                className={cn(
                  "h-7 flex-1 whitespace-nowrap rounded-full px-2 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                  jornada === valor ? "bg-background text-foreground shadow-sm" : "text-text-2 hover:text-foreground"
                )}
              >
                {texto}
              </button>
            ))}
          </div>

          {falla ? <Falla onReintentar={onReintentar} />
            : huecos === null ? <p className="text-sm text-text-3">Buscando…</p>
            : huecos.length === 0 ? (
              <div className="space-y-2">
                <p role="status" className="text-sm text-text-2">{textoSinHuecos(servicio.nombre, jornada)}</p>
                <Button type="button" size="sm" variant="outline" onClick={onSemanaSiguiente}>
                  Buscar en la semana siguiente
                </Button>
              </div>
            ) : groupSlotsByDay(huecos).map(([dia, delDia]) => (
              <div key={dia} className="space-y-1">
                <h4 className="kicker">{longDayLabel(dia)}</h4>
                {delDia.map((h) => (
                  <button
                    key={h.startUtc}
                    type="button"
                    data-hueco-fila={h.startUtc}
                    onClick={() => onElegir(h)}
                    onMouseEnter={() => onResaltar(h.startUtc)}
                    onMouseLeave={() => onResaltar(null)}
                    onFocus={() => onResaltar(h.startUtc)}
                    onBlur={() => onResaltar(null)}
                    className={cn(FILA, resaltado === h.startUtc && "border-brand bg-brand-soft")}
                  >
                    <span className="font-mono text-sm font-semibold">{h.time}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{h.profesional.nombre}</span>
                      <span className="block truncate text-xs text-text-2">
                        {h.sala.nombre}, hasta las {hhmm(wallClock(h.endUtc, timezone).minutes)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
        </section>
      )}
    </DialogoLateral>
  );
}

function Falla({ onReintentar }: { onReintentar: () => void }) {
  return (
    <p role="alert" className="text-sm text-danger-text">
      No se pudieron leer las opciones.{" "}
      <button type="button" onClick={onReintentar} className="font-semibold underline">
        Reintentar
      </button>
    </p>
  );
}
