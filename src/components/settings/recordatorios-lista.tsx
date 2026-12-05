"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_RECORDATORIOS, nombreUnidad, type Unidad } from "@/lib/recordatorios";
import { errorDeFila, errorDeLista, filaNueva, type Fila } from "@/lib/recordatorios-formulario";
import { cn } from "@/lib/utils";

const UNIDADES: Unidad[] = ["minutos", "horas", "dias", "semanas"];

/** Los selectores nativos de la tarjeta de recordatorios. */
export const SELECT =
  "h-9 rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:opacity-50";

/** 070 — «Cuándo salen»: la lista editable de antelaciones. */
export function ListaRecordatorios({ filas, onCambiar }: { filas: Fila[]; onCambiar: (filas: Fila[]) => void }) {
  const errores = filas.map(errorDeFila);
  // Lo de la lista entera (vacía) solo si ninguna fila tiene ya su propio error.
  const errorGeneral = errores.some(Boolean) ? null : errorDeLista(filas);
  const llena = filas.length >= MAX_RECORDATORIOS;
  const cambiar = (indice: number, cambios: Partial<Fila>) =>
    onCambiar(filas.map((f, i) => (i === indice ? { ...f, ...cambios } : f)));

  return (
    <section aria-label="Cuándo salen" className="space-y-3 border-t pt-4">
      <div>
        <h4 className="text-sm font-semibold">Cuándo salen</h4>
        <p className="text-xs text-text-2">
          Cuánto antes de la cita: entre 15 minutos y 8 semanas, máximo {MAX_RECORDATORIOS}.
        </p>
      </div>
      <ul className="space-y-2">
        {filas.map((fila, i) => (
          <li key={i} className="space-y-1">
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                inputMode="numeric"
                aria-label={`Cantidad del recordatorio ${i + 1}`}
                aria-invalid={Boolean(errores[i])}
                aria-describedby={errores[i] ? `rec-error-${i}` : undefined}
                value={fila.cantidad}
                onChange={(e) => cambiar(i, { cantidad: e.target.value })}
                className={cn("w-20", errores[i] && "border-destructive")}
              />
              <select
                aria-label={`Unidad del recordatorio ${i + 1}`}
                value={fila.unidad}
                onChange={(e) => cambiar(i, { unidad: e.target.value as Unidad })}
                className={cn(SELECT, "w-32")}
              >
                {UNIDADES.map((u) => (
                  <option key={u} value={u}>{nombreUnidad(u, Number(fila.cantidad))}</option>
                ))}
              </select>
              <span className="text-sm text-text-2">antes</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Quitar el recordatorio ${i + 1}`}
                onClick={() => onCambiar(filas.filter((_, j) => j !== i))}
                className="ml-auto shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            {errores[i] && <p id={`rec-error-${i}`} className="text-xs text-destructive">{errores[i]}</p>}
          </li>
        ))}
      </ul>
      {errorGeneral && <p className="text-xs text-destructive">{errorGeneral}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={llena} onClick={() => onCambiar([...filas, filaNueva(filas)])}>
          <Plus className="h-3.5 w-3.5" />
          Agregar recordatorio
        </Button>
        {llena && <span className="text-xs text-text-2">Máximo {MAX_RECORDATORIOS} recordatorios</span>}
      </div>
    </section>
  );
}
