"use client";

import { useMemo } from "react";
import { useVocabulario } from "@/components/vocabulario";
import {
  barrasDelDia,
  loDelDia,
  mesesVisibles,
  resumenDelDia,
  type Barra,
  type ClaseDeBarra,
  type DatosDelCalendario,
  type MesVisible,
} from "@/lib/calendario-disponibilidad";
import { weekdayShortNames } from "@/lib/time/calendar";
import { WEEKDAYS } from "@/lib/time/slots";
import { cn } from "@/lib/utils";

/**
 * 078 · L2, L3 — Los meses de un profesional: un botón por día que el negocio
 * abre, con una franja vertical que va de la primera a la última hora de
 * atención. Qué se dibuja y cómo se dice en voz alta lo decide
 * `src/lib/calendario-disponibilidad.ts`; aquí solo se pinta.
 */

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
}: {
  datos: DatosDelCalendario;
  /** Cualquier día del primer mes. */
  mes: string;
  cuantos: number;
  cargando: boolean;
}) {
  const meses = useMemo(() => mesesVisibles(mes, cuantos, datos.weeklyHours), [mes, cuantos, datos.weeklyHours]);

  if (meses[0]?.columnas.length === 0) {
    return <p className="p-4 text-sm text-text-3">El negocio no tiene horario de atención. Configúralo en Ajustes → Agenda.</p>;
  }
  return (
    <div className={cn("grid gap-x-6 gap-y-8 min-[800px]:grid-cols-3", cargando && "opacity-60")} aria-busy={cargando}>
      {meses.map((m) => (
        <Mes key={m.mes} mes={m} datos={datos} />
      ))}
    </div>
  );
}

function Mes({ mes, datos }: { mes: MesVisible; datos: DatosDelCalendario }) {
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
        {mes.semanas.flat().map((dia, i) =>
          dia === null ? <span key={`${mes.mes}-${i}`} aria-hidden /> : <Dia key={dia} dia={dia} datos={datos} />
        )}
      </div>
    </section>
  );
}

function Dia({ dia, datos }: { dia: string; datos: DatosDelCalendario }) {
  const vocabulario = useVocabulario();
  const { festivo, enPendientes } = loDelDia(dia, datos);
  const barras = barrasDelDia(dia, datos).filter((b) => b.clase !== "festivo" && b.clase !== "pendiente");
  const resumen = resumenDelDia(dia, datos, vocabulario);
  const esHoy = dia === datos.hoy;

  return (
    <button
      type="button"
      data-fecha={dia}
      data-festivo={festivo ? "" : undefined}
      aria-label={resumen}
      title={resumen}
      className={cn(
        "relative flex min-w-0 flex-col items-stretch gap-1 rounded-md p-0.5 pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        dia < datos.hoy && "opacity-50"
      )}
    >
      <span
        className={cn(
          "mx-auto flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-semibold tabular-nums",
          festivo && MARCA.festivo,
          esHoy && "bg-foreground text-background"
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
