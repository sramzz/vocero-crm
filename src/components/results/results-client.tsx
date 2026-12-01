"use client";

import { useEffect, useState } from "react";
import type {
  AdsBlockDto,
  BotBlockDto,
  HygieneBlockDto,
  SalesBlockDto,
} from "@/lib/analytics";
import { AdsSection } from "./ads-section";
import { BotSection } from "./bot-section";
import { HygieneSection } from "./hygiene-section";
import { defaultRange, RangePicker, type Range } from "./range-picker";
import { Section } from "./section";
import { SalesSection } from "./sales-section";

type EquipoDto = {
  alcance: "personal" | "sedes" | "organizacion";
  atendidos: number;
  oportunidadesRecibidas: number;
  embudo: { etapa: string; cantidad: number }[];
  sedes: { id: string; nombre: string; enCola: number; atendidos: number | null }[];
};

type Block<T> = { data: T | null; loading: boolean; error: string | null };

const inicial = <T,>(): Block<T> => ({ data: null, loading: true, error: null });

/**
 * Pide un bloque y lo deja en su estado. Mientras llega, CONSERVA lo anterior
 * (la sección lo atenúa): vaciar en cada cambio de rango haría saltar la
 * pantalla. Una respuesta que llega tarde, de un rango que ya no es el
 * elegido, se descarta con el `AbortSignal`.
 */
async function cargar<T>(
  url: string,
  set: (update: (prev: Block<T>) => Block<T>) => void,
  signal: AbortSignal
): Promise<void> {
  set((prev) => ({ ...prev, loading: true, error: null }));
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch {
    if (signal.aborted) return;
    set(() => ({ data: null, loading: false, error: "No se pudo cargar. Revisa tu conexión." }));
    return;
  }
  const body = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  if (signal.aborted) return;
  if (!res.ok || !body) {
    set(() => ({
      data: null,
      loading: false,
      error: body?.error?.message ?? "No se pudo calcular este bloque.",
    }));
    return;
  }
  set(() => ({ data: body, loading: false, error: null }));
}

/**
 * 019 — Pantalla Resultados.
 *
 * Cada bloque carga por su cuenta: son una veintena de consultas repartidas en
 * cuatro grupos, y en una sola respuesta el más lento retrasaría a los tres
 * rápidos. Así la pantalla pinta en cascada y un bloque roto muestra su propio
 * error sin tumbar el resto.
 */
export function ResultsClient({
  currency,
  globales,
  agenda,
  today,
  timezone,
}: {
  currency: string;
  globales: boolean;
  agenda: boolean;
  /** Hoy en la zona del negocio (`YYYY-MM-DD`), resuelto en el servidor. */
  today: string;
  timezone: string;
}) {
  const [range, setRange] = useState<Range>(() => defaultRange(today));
  const [equipo, setEquipo] = useState<Block<EquipoDto>>(inicial);
  const [sales, setSales] = useState<Block<SalesBlockDto>>(inicial);
  const [ads, setAds] = useState<Block<AdsBlockDto>>(inicial);
  const [bot, setBot] = useState<Block<BotBlockDto>>(inicial);
  const [hygiene, setHygiene] = useState<Block<HygieneBlockDto>>(inicial);

  useEffect(() => {
    const ctl = new AbortController();
    const q = `from=${range.from}&to=${range.to}`;
    void cargar(`/api/analytics/equipo?${q}`, setEquipo, ctl.signal);
    if (globales) {
      void cargar(`/api/analytics/sales?${q}`, setSales, ctl.signal);
      void cargar(`/api/analytics/ads?${q}`, setAds, ctl.signal);
      void cargar(`/api/analytics/bot?${q}`, setBot, ctl.signal);
    }
    return () => ctl.abort();
  }, [range, globales]);

  // La higiene describe el AHORA: no depende del rango elegido.
  useEffect(() => {
    const ctl = new AbortController();
    if (globales) void cargar("/api/analytics/hygiene", setHygiene, ctl.signal);
    return () => ctl.abort();
  }, [globales]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold tracking-tight">Resultados</h2>
          <p className="text-xs text-text-3">
            Ventas, el trabajo del agente, de dónde llegan y qué se está cayendo.
          </p>
        </div>
        <RangePicker value={range} onChange={setRange} today={today} timezone={timezone} />
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-6">
        <Section title={equipo.data?.alcance === "personal" ? "Mi atención" : "Atención del equipo"}
          loading={equipo.loading} error={equipo.error} hasData={Boolean(equipo.data)}>
          {equipo.data && (
            <div className="space-y-4">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div><dt className="text-sm text-muted-foreground">Clientes atendidos</dt>
                  <dd className="text-xl font-semibold tabular-nums">{equipo.data.atendidos}</dd></div>
                <div><dt className="text-sm text-muted-foreground">Oportunidades recibidas</dt>
                  <dd className="text-xl font-semibold tabular-nums">{equipo.data.oportunidadesRecibidas}</dd></div>
              </dl>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="text-sm font-semibold">Embudo actual</h4>
                  <ul className="mt-1 divide-y">
                    {equipo.data.embudo.map(({ etapa, cantidad }) => (
                      <li key={etapa} className="flex justify-between gap-2 py-1.5 text-sm"><span>{etapa}</span>{cantidad}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm font-semibold">Cola por sede</h4>
                  <ul className="mt-1 divide-y">
                    {equipo.data.sedes.map((sede) => (
                      <li key={sede.id} className="flex justify-between gap-2 py-1.5 text-sm">
                        <span>{sede.nombre}</span>
                        <span>{sede.enCola} en cola{ sede.atendidos === null ? "" : ` · ${sede.atendidos} atendidos`}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </Section>
        {globales && <>
          <SalesSection {...sales} currency={currency} />
          <AdsSection {...ads} />
          <BotSection {...bot} agenda={agenda} />
          <HygieneSection {...hygiene} currency={currency} />
        </>}
      </div>
    </div>
  );
}
