"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useVocabulario } from "@/components/vocabulario";
import {
  barrasDelDia,
  loDelDia,
  mesesVisibles,
  motivoNoElegible,
  resumenDelDia,
  seleccionar,
  SIN_SELECCION,
  type Barra,
  type ClaseDeBarra,
  type DatosDelCalendario,
  type MesVisible,
  type Seleccion,
} from "@/lib/calendario-disponibilidad";
import { weekdayShortNames } from "@/lib/time/calendar";
import { addDaysISO, WEEKDAYS } from "@/lib/time/slots";
import { cn } from "@/lib/utils";

/**
 * 078 · L2, L3 — Los meses de un profesional: un botón por día que el negocio
 * abre, con una franja vertical que va de la primera a la última hora de
 * atención. Qué se dibuja y cómo se dice en voz alta lo decide
 * `src/lib/calendario-disponibilidad.ts`; aquí solo se pinta.
 *
 * L6 — Se eligen días con clic, arrastrando, con Mayús + clic y con el teclado
 * (flechas para moverse, Enter o espacio para elegir). Con el dedo no se
 * arrastra: ese gesto desplaza la página.
 */

export type GestoDelCalendario =
  | { tipo: "clic" | "mayus_clic"; fecha: string }
  | { tipo: "arrastre"; desde: string; hasta: string };

/** Cuánto mueve el foco cada flecha, en días. */
const PASO: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const RAYADO = "bg-[repeating-linear-gradient(135deg,var(--text-4)_0_1.5px,transparent_1.5px_5px)]";

/** Cada tipo con su marca: la misma en el día y en la leyenda. */
const MARCA: Record<ClaseDeBarra, string> = {
  semanal: "rounded-[4px] border border-dashed border-text-3 bg-secondary",
  fija: "rounded-[4px] bg-brand text-brand-fg",
  cualquiera: "rounded-[4px] border-[1.5px] border-brand bg-brand-tint",
  "no-atiende": cn("rounded-[4px] border border-border-strong bg-background", RAYADO),
  pendiente: "rounded-md border-2 border-dashed border-warning",
  festivo: "bg-danger-soft text-danger-text",
};

/** «Consultorio 2» no cabe en un día: «C2». Un nombre sin número se recorta solo. */
function nombreCorto(nombre: string): string {
  const partes = /^(\p{L}).*?(\d+)$/u.exec(nombre.trim());
  return partes ? `${partes[1]!.toLocaleUpperCase("es")}${partes[2]}` : nombre;
}

export function CalendarioMeses({
  datos,
  mes,
  cuantos,
  cargando,
  elegibles,
  seleccion,
  onGesto,
}: {
  datos: DatosDelCalendario;
  /** Cualquier día del primer mes. */
  mes: string;
  cuantos: number;
  cargando: boolean;
  elegibles: readonly string[];
  seleccion: Seleccion;
  onGesto: (gesto: GestoDelCalendario) => void;
}) {
  const meses = useMemo(() => mesesVisibles(mes, cuantos, datos.weeklyHours), [mes, cuantos, datos.weeklyHours]);
  const visibles = useMemo(() => meses.flatMap((m) => m.semanas.flat()).filter((d): d is string => d !== null), [meses]);
  const raiz = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const [arrastre, setArrastre] = useState<{ desde: string; hasta: string } | null>(null);

  // Un solo día en el orden del tabulador: el último que tuvo el foco o el primero que se puede elegir.
  const conTab = foco !== null && visibles.includes(foco)
    ? foco
    : (visibles.find((d) => motivoNoElegible(d, datos) === null) ?? visibles[0]);

  // Soltar fuera del calendario también termina el arrastre.
  useEffect(() => {
    if (!arrastre) return;
    const soltar = () => {
      setArrastre(null);
      if (arrastre.desde !== arrastre.hasta) onGesto({ tipo: "arrastre", ...arrastre });
    };
    const cancelar = () => setArrastre(null);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", cancelar);
    return () => {
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", cancelar);
    };
  }, [arrastre, onGesto]);

  function alTeclear(e: React.KeyboardEvent<HTMLDivElement>) {
    const paso = PASO[e.key];
    const desde = (e.target as HTMLElement).dataset.fecha;
    if (paso === undefined || !desde) return;
    e.preventDefault();
    // Los días que el negocio no abre no están a la vista: se saltan.
    let dia = addDaysISO(desde, paso);
    while (dia >= visibles[0]! && dia <= visibles.at(-1)! && !visibles.includes(dia)) dia = addDaysISO(dia, paso);
    raiz.current?.querySelector<HTMLElement>(`[data-fecha="${dia}"]`)?.focus();
  }

  if (visibles.length === 0) {
    return <p className="p-4 text-sm text-text-3">El negocio no tiene horario de atención. Configúralo en Ajustes → Agenda.</p>;
  }
  const elegidos = arrastre && arrastre.desde !== arrastre.hasta
    ? seleccionar(SIN_SELECCION, { tipo: "arrastre", ...arrastre }, elegibles).dias
    : seleccion.dias;
  return (
    <div
      ref={raiz}
      className={cn("grid select-none gap-x-6 gap-y-8 min-[800px]:grid-cols-3", cargando && "opacity-60")}
      aria-busy={cargando}
      onKeyDown={alTeclear}
    >
      {meses.map((m) => (
        <Mes key={m.mes} mes={m}>
          {(dia) => (
            <Dia
              key={dia}
              dia={dia}
              datos={datos}
              elegido={elegidos.includes(dia)}
              conTab={dia === conTab}
              onFocus={() => setFoco(dia)}
              onClick={(e) => onGesto({ tipo: e.shiftKey ? "mayus_clic" : "clic", fecha: dia })}
              onPointerDown={(e) => {
                if (e.pointerType !== "touch" && e.button === 0 && !e.shiftKey) setArrastre({ desde: dia, hasta: dia });
              }}
              onPointerEnter={() => setArrastre((a) => a && { ...a, hasta: dia })}
            />
          )}
        </Mes>
      ))}
    </div>
  );
}

function Mes({ mes, children }: { mes: MesVisible; children: (dia: string) => React.ReactNode }) {
  const columnas = { gridTemplateColumns: `repeat(${mes.columnas.length}, minmax(0, 1fr))` };
  return (
    <section aria-label={mes.nombre} data-mes={mes.mes} className="min-w-0">
      <h2 className="mb-2 text-sm font-semibold first-letter:uppercase">{mes.nombre}</h2>
      <div aria-hidden className="mb-1 grid gap-1" style={columnas}>
        {mes.columnas.map((dia) => (
          <span key={dia} className="kicker truncate text-center">
            {weekdayShortNames()[WEEKDAYS.indexOf(dia)]}
          </span>
        ))}
      </div>
      <div className="grid gap-1" style={columnas}>
        {mes.semanas.flat().map((dia, i) => (dia === null ? <span key={`${mes.mes}-${i}`} aria-hidden /> : children(dia)))}
      </div>
    </section>
  );
}

function Dia({
  dia,
  datos,
  elegido,
  conTab,
  ...eventos
}: {
  dia: string;
  datos: DatosDelCalendario;
  elegido: boolean;
  /** El único del calendario al que llega el tabulador. */
  conTab: boolean;
} & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, "onFocus" | "onClick" | "onPointerDown" | "onPointerEnter">) {
  const vocabulario = useVocabulario();
  const { festivo, enPendientes } = loDelDia(dia, datos);
  const barras = barrasDelDia(dia, datos).filter((b) => b.clase !== "festivo" && b.clase !== "pendiente");
  const resumen = resumenDelDia(dia, datos, vocabulario);
  // Sigue recibiendo el foco, para que su motivo se lea: por eso no es `disabled`.
  const noElegible = motivoNoElegible(dia, datos) !== null;

  return (
    <button
      type="button"
      data-fecha={dia}
      data-festivo={festivo ? "" : undefined}
      data-elegido={elegido ? "true" : undefined}
      aria-label={resumen}
      aria-pressed={elegido}
      aria-disabled={noElegible || undefined}
      title={resumen}
      tabIndex={conTab ? 0 : -1}
      className={cn(
        "relative flex min-w-0 scroll-mt-4 flex-col items-stretch gap-1 rounded-md p-0.5 pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        noElegible ? "cursor-default" : "hover:bg-row-hover",
        elegido && "bg-brand-soft hover:bg-brand-soft",
        dia < datos.hoy && "opacity-50"
      )}
      {...eventos}
    >
      <span
        className={cn(
          "mx-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-semibold tabular-nums",
          festivo && MARCA.festivo,
          dia === datos.hoy && "bg-foreground text-background"
        )}
      >
        {Number(dia.slice(8))}
      </span>
      <span className="relative block h-[76px] overflow-hidden rounded-sm bg-subtle">
        {barras.map((b, i) => (
          <BarraDelDia key={i} barra={b} />
        ))}
      </span>
      {enPendientes && <span data-clase="pendiente" className={cn("pointer-events-none absolute inset-0", MARCA.pendiente)} />}
    </button>
  );
}

function BarraDelDia({ barra }: { barra: Barra }) {
  return (
    <span
      data-clase={barra.clase}
      className={cn("absolute inset-x-0.5 flex min-h-1 items-center justify-center overflow-hidden", MARCA[barra.clase])}
      style={{ top: `${barra.desdePct}%`, height: `${barra.hastaPct - barra.desdePct}%` }}
    >
      {barra.clase === "fija" && (
        <>
          <span aria-hidden className="truncate px-0.5 text-[10px] font-bold leading-none">{nombreCorto(barra.texto)}</span>
          <span className="sr-only">{barra.texto}</span>
        </>
      )}
    </span>
  );
}

const TEXTO_DE_LEYENDA: [ClaseDeBarra, string][] = [
  ["fija", "fijo"],
  ["cualquiera", "cualquiera libre"],
  ["semanal", "Cada semana"],
  ["no-atiende", "No atiende"],
  ["festivo", "Festivo"],
  ["pendiente", "En Pendientes"],
];

/** Los seis tipos (L3). Los dos primeros llevan la palabra del negocio delante. */
export function Leyenda() {
  const { sala } = useVocabulario();
  return (
    <ul aria-label="Leyenda" className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-text-2">
      {TEXTO_DE_LEYENDA.map(([clase, texto]) => (
        <li key={clase} className="flex items-center gap-1.5">
          <span aria-hidden className={cn("inline-block h-3.5 w-4", MARCA[clase], clase === "festivo" && "rounded-full")} />
          {clase === "fija" || clase === "cualquiera" ? `${sala.uno}: ${texto}` : texto}
        </li>
      ))}
    </ul>
  );
}
