"use client";

import { useVocabulario } from "@/components/vocabulario";
import { ETIQUETA_DIA } from "@/lib/agenda-profesionales";
import {
  entradasDelPanel,
  fraseDeEntrada,
  type DatosDelCalendario,
  type Entrada,
} from "@/lib/calendario-disponibilidad";
import { diaCorto, diaLargo, enumerar } from "@/lib/disponibilidad-fechas";
import { weekdayShortNames } from "@/lib/time/calendar";
import { WEEKDAYS, type WeekdayKey } from "@/lib/time/slots";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/** Un renglón de `GET /api/agenda/disponibilidad/profesionales`. */
export type ProfesionalDeLaLista = {
  id: string;
  nombre: string;
  especialidades: string;
  diasSemana: WeekdayKey[];
  fechasFuturas: number;
  puedo: "directo" | "propio";
};

/** Hasta cuántos días de un grupo se nombran. */
const DIAS_A_LA_VISTA = 3;

/**
 * 078 · L4, L5 — El panel: a quién se está viendo y lo que tiene en los meses a
 * la vista. «Cada semana» es de solo lectura y abre la hoja donde se edita (081).
 * En el teléfono va debajo del calendario y a quién se ve se elige arriba (L9).
 */
export function PanelProfesionales({
  lista,
  elegido,
  onElegir,
  fijo,
  datos,
  rango,
  onEditarSemanal,
  onEntrada,
  onQuitarAusencia,
}: {
  lista: ProfesionalDeLaLista[];
  elegido: string | null;
  onElegir: (id: string) => void;
  /** La cuenta del doctor: sin lista. */
  fijo: boolean;
  datos: DatosDelCalendario | null;
  rango: { from: string; to: string };
  /** Abre la hoja «Horario de la semana». */
  onEditarSemanal: (() => void) | null;
  /** Abre lo cargado para cambiarlo, o para copiarlo a otros días. */
  onEntrada: (entrada: Entrada, accion: "editar" | "copiar") => void;
  /** Quita una ausencia suelta; las de un grupo o una serie preguntan antes cuáles. */
  onQuitarAusencia: (entrada: Entrada) => void;
}) {
  const { profesional } = useVocabulario();
  return (
    <aside
      aria-label={profesional.varios}
      className="order-last shrink-0 space-y-5 border-t p-4 min-[800px]:order-none min-[800px]:w-[270px] min-[800px]:overflow-y-auto min-[800px]:border-r min-[800px]:border-t-0"
    >
      {!fijo && (
        <ul aria-label={profesional.varios} className="hidden space-y-1 min-[800px]:block">
          {lista.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                data-profesional={p.id}
                aria-pressed={p.id === elegido}
                onClick={() => onElegir(p.id)}
                className={cn(
                  "w-full rounded-md px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  p.id === elegido ? "bg-brand-tint text-brand-text" : "hover:bg-accent"
                )}
              >
                <span className="block text-sm font-semibold">{p.nombre}</span>
                {p.especialidades && <span className="block text-xs text-text-2">{p.especialidades}</span>}
                <span className="block text-xs text-text-3">{cuandoAtiende(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {datos && (
        <>
          <Entradas clase="atiende" titulo="Días agregados" vacio="No hay días agregados en estos meses." datos={datos} rango={rango} onEntrada={onEntrada} />
          <Entradas clase="no_atiende" titulo="No atiende" vacio="No hay ausencias en estos meses." datos={datos} rango={rango} onEntrada={onEntrada} onQuitar={onQuitarAusencia} />
          <CadaSemana datos={datos} onEditar={onEditarSemanal} />
        </>
      )}
    </aside>
  );
}

/** «lun, mié · +2 días». */
function cuandoAtiende(p: ProfesionalDeLaLista): string {
  const semana = p.diasSemana.map((d) => weekdayShortNames()[WEEKDAYS.indexOf(d)]).join(", ");
  const fechas = p.fechasFuturas > 0 ? `+${p.fechasFuturas} ${p.fechasFuturas === 1 ? "día" : "días"}` : "";
  return [semana, fechas].filter(Boolean).join(" · ") || "Sin horario";
}

function Entradas({
  clase,
  titulo,
  vacio,
  datos,
  rango,
  onEntrada,
  onQuitar,
}: {
  clase: Entrada["clase"];
  titulo: string;
  vacio: string;
  datos: DatosDelCalendario;
  rango: { from: string; to: string };
  onEntrada: (entrada: Entrada, accion: "editar" | "copiar") => void;
  onQuitar?: (entrada: Entrada) => void;
}) {
  const accion = "rounded-sm font-semibold text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const entradas = entradasDelPanel(datos).filter((e) => e.clase === clase);
  return (
    <section aria-label={titulo} className="space-y-1.5">
      <h3 className="text-sm font-semibold">{titulo}</h3>
      {entradas.length === 0 ? (
        <p className="text-xs text-text-3">{vacio}</p>
      ) : (
        <ul className="space-y-1.5">
          {entradas.map((e) => (
            <li key={e.ids.join()} data-entrada={e.dias[0]} className="rounded-md border bg-card px-3 py-2 text-xs">
              <button
                type="button"
                onClick={() => onEntrada(e, "editar")}
                className="block w-full rounded-sm text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TextoDeEntrada entrada={e} datos={datos} rango={rango} />
              </button>
              <span className="mt-1 flex gap-3">
                <button type="button" onClick={() => onEntrada(e, "copiar")} className={accion}>
                  Copiar a otros días
                </button>
                {onQuitar && (
                  <button type="button" onClick={() => (e.serie ? onEntrada(e, "editar") : onQuitar(e))} className={accion}>
                    Quitar
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TextoDeEntrada({ entrada: e, datos, rango }: { entrada: Entrada; datos: DatosDelCalendario; rango: { from: string; to: string } }) {
  const { sala } = useVocabulario();
  const salas = e.salaIds.map((id) => datos.salas.find((s) => s.id === id)?.nombre ?? `Cualquier ${enFrase(sala.uno)} libre`);
  const detalle = [e.horas.join(", "), e.clase === "atiende" ? [...new Set(salas)].join(", ") : e.motivo].filter(Boolean).join(" · ");
  return (
    <>
      <span className="block font-semibold first-letter:uppercase">{fraseDeEntrada(e, datos, rango) ?? cualesDias(e.dias)}</span>
      <span className="block text-text-2">{detalle}</span>
    </>
  );
}

/** «martes 9 de marzo», «9 mar y 10 mar», «5 días: 9 mar, 10 mar, 11 mar y 2 más». */
function cualesDias(dias: string[]): string {
  if (dias.length === 1) return diaLargo(dias[0]!);
  if (dias.length <= DIAS_A_LA_VISTA) return enumerar(dias.map(diaCorto));
  return `${dias.length} días: ${enumerar([dias.slice(0, DIAS_A_LA_VISTA).map(diaCorto).join(", "), `${dias.length - DIAS_A_LA_VISTA} más`])}`;
}

function CadaSemana({ datos, onEditar }: { datos: DatosDelCalendario; onEditar: (() => void) | null }) {
  const dias = WEEKDAYS.map((dia) => ({ dia, franjas: datos.semanal.filter((f) => f.dia === dia) })).filter((d) => d.franjas.length > 0);
  return (
    <section aria-label="Cada semana" className="space-y-1.5">
      <h3 className="text-sm font-semibold">Cada semana</h3>
      {dias.length === 0 ? (
        <p className="text-xs text-text-3">No tiene horario semanal. Solo atiende los días agregados.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {dias.map(({ dia, franjas }) => (
            <li key={dia} className="flex justify-between gap-3">
              <span className="text-text-2">{ETIQUETA_DIA[dia]}</span>
              <span className="text-right tabular-nums">{franjas.map((f) => `${f.inicio}–${f.fin}`).sort().join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      {onEditar && (
        <button type="button" onClick={onEditar} className="inline-block text-xs font-semibold text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Editar horario semanal
        </button>
      )}
    </section>
  );
}
