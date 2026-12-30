"use client";

import { useVocabulario } from "@/components/vocabulario";
import type { FilasDelRiel, Foco } from "@/lib/time/semana-recursos";
import { cn } from "@/lib/utils";
import { enFrase } from "@/lib/vocabulario";

/**
 * 080 — El riel de la semana (V2, V6): «Toda la semana», los profesionales y
 * las salas, con cuántas citas tiene cada uno. Tocar uno pone el foco; tocarlo
 * otra vez, o «Toda la semana», lo quita. En menos de 1024 px es un selector.
 */

const LETRAS = ["L", "M", "X", "J", "V", "S", "D"];
const NOMBRES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const FILA =
  "flex min-h-10 w-full flex-col justify-center gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft";

const valorDe = (foco: Foco | null) => (foco ? `${foco.tipo}:${foco.id}` : "");

export function RielRecursos({
  filas,
  foco,
  onFoco,
}: {
  filas: FilasDelRiel;
  foco: Foco | null;
  onFoco: (foco: Foco | null) => void;
}) {
  const v = useVocabulario();
  const elegido = valorDe(foco);
  const alternar = (tipo: Foco["tipo"], id: string) => onFoco(elegido === `${tipo}:${id}` ? null : { tipo, id });
  const clases = (activa: boolean) =>
    cn(FILA, activa ? "border-brand bg-brand-tint text-brand-text" : "border-transparent hover:bg-accent");

  return (
    <>
      <nav
        aria-label={`${v.profesional.varios} y ${enFrase(v.sala.varios)}`}
        data-riel
        className="hidden min-h-0 flex-col gap-3 overflow-y-auto rounded-lg border bg-card p-2 lg:flex"
      >
        <button type="button" aria-pressed={foco === null} onClick={() => onFoco(null)} className={clases(foco === null)}>
          <span className="text-[13px] font-semibold">Toda la semana</span>
          <span className="text-[11px] text-text-3">
            {v.profesional.varios} y {enFrase(v.sala.varios)} a la vez
          </span>
        </button>

        <section className="space-y-1">
          <h3 className="kicker px-2.5">{v.profesional.varios}</h3>
          {filas.profesionales.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={elegido === `profesional:${p.id}`}
              onClick={() => alternar("profesional", p.id)}
              className={clases(elegido === `profesional:${p.id}`)}
            >
              <span className="w-full truncate text-[13px] font-semibold">{p.nombre}</span>
              {p.detalle && <span className="w-full truncate text-[11px] text-text-3">{p.detalle}</span>}
              <span className="flex w-full items-center justify-between gap-2">
                <DiasQueAtiende dias={p.dias} />
                <Cuenta hoy={p.hoy} semana={p.semana} />
              </span>
            </button>
          ))}
        </section>

        <section className="space-y-1">
          <h3 className="kicker px-2.5">{v.sala.varios}</h3>
          {filas.salas.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={elegido === `sala:${s.id}`}
              onClick={() => alternar("sala", s.id)}
              className={clases(elegido === `sala:${s.id}`)}
            >
              <span className="w-full truncate text-[13px] font-semibold">{s.nombre}</span>
              <span className="flex w-full items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[11px] text-text-3">{s.detalle}</span>
                <Cuenta hoy={s.hoy} semana={s.semana} />
              </span>
            </button>
          ))}
        </section>
      </nav>

      <label className="flex min-w-0 items-center gap-2 text-sm text-text-2 lg:hidden">
        <span className="shrink-0">Ver la semana de</span>
        <select
          value={elegido}
          onChange={(e) => {
            const [tipo, ...resto] = e.target.value.split(":");
            onFoco(e.target.value ? { tipo: tipo === "sala" ? "sala" : "profesional", id: resto.join(":") } : null);
          }}
          className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft"
        >
          <option value="">Toda la semana</option>
          <optgroup label={v.profesional.varios}>
            {filas.profesionales.map((p) => (
              <option key={p.id} value={`profesional:${p.id}`}>{p.nombre}</option>
            ))}
          </optgroup>
          <optgroup label={v.sala.varios}>
            {filas.salas.map((s) => (
              <option key={s.id} value={`sala:${s.id}`}>{s.nombre}</option>
            ))}
          </optgroup>
        </select>
      </label>
    </>
  );
}

function Cuenta({ hoy, semana }: { hoy: number; semana: number }) {
  return (
    <span className="ml-auto shrink-0 font-mono text-[10.5px] text-text-3">
      {hoy} hoy · {semana} sem.
    </span>
  );
}

/** «L M X J V S D», con las de los días en que atiende resaltadas (y dichas al lector de pantalla). */
function DiasQueAtiende({ dias }: { dias: boolean[] }) {
  const atiende = dias.flatMap((si, i) => (si && NOMBRES[i] ? [NOMBRES[i]] : []));
  return (
    <span className="flex gap-1 font-mono text-[10.5px]">
      <span className="sr-only">{atiende.length ? `Atiende: ${atiende.join(", ")}.` : "Sin horario esta semana."}</span>
      {LETRAS.map((letra, i) => (
        <span
          key={letra}
          aria-hidden
          title={dias[i] ? `Atiende el ${NOMBRES[i]}` : undefined}
          className={dias[i] ? "font-bold text-foreground" : "text-text-4"}
        >
          {letra}
        </span>
      ))}
    </span>
  );
}
