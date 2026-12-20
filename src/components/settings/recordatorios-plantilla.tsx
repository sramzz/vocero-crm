"use client";

import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { SELECT } from "@/components/settings/recordatorios-lista";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { etiquetaDeVariable, type TipoEnvio } from "@/lib/recordatorios";
import {
  asignacionPara,
  avisoDePendiente,
  PLANTILLAS_SUGERIDAS,
  sugeridaExistente,
  variablesDe,
  vistaPrevia,
  type AjustesGuardados,
  type Asignacion,
  type Bloque,
  type valoresDeEjemplo,
} from "@/lib/recordatorios-formulario";
import { templateLanguageName } from "@/lib/template-languages";
import type { TemplateDto } from "@/lib/types";
import { cn } from "@/lib/utils";

export const BLOQUES: Record<TipoEnvio, { titulo: string; ayuda: string }> = {
  recordatorio: { titulo: "Recordatorio", ayuda: "Lo que le llega al paciente antes de su cita." },
  cancelacion: { titulo: "Cancelación", ayuda: "El aviso de que su cita se canceló, cuando se decide notificarle." },
  reprogramacion: { titulo: "Reprogramación", ayuda: "El aviso de que su cita cambió, cuando se decide notificarle." },
  cambio_profesional: {
    titulo: "Misma hora, otro profesional",
    ayuda: "El aviso de que su cita sigue a la misma hora, pero con otro profesional.",
  },
};

/** `entre` es el estado dentro de una frase: «Meta» conserva su mayúscula. */
const ESTADO = {
  draft: { etiqueta: "Borrador", entre: "borrador", variante: "secondary" },
  pending: { etiqueta: "Pendiente de Meta", entre: "pendiente de Meta", variante: "warning" },
  approved: { etiqueta: "Aprobada", entre: "aprobada", variante: "success" },
  rejected: { etiqueta: "Rechazada por Meta", entre: "rechazada por Meta", variante: "destructive" },
} as const;

/** 070 — La plantilla de un tipo de envío: cuál es, qué llena cada variable y cómo queda. */
export function BloquePlantilla({
  tipo,
  activos,
  bloque,
  guardado,
  plantillas,
  valores,
  ocupado,
  error,
  onCambiar,
  onCrear,
  onActualizar,
}: {
  tipo: TipoEnvio;
  /** Si el formulario deja los recordatorios encendidos. */
  activos: boolean;
  bloque: Bloque;
  guardado: AjustesGuardados;
  plantillas: TemplateDto[];
  valores: ReturnType<typeof valoresDeEjemplo>;
  ocupado: boolean;
  error: string | null;
  onCambiar: (bloque: Bloque) => void;
  onCrear: (ejemplos: string[]) => void;
  onActualizar: () => void;
}) {
  const { titulo, ayuda } = BLOQUES[tipo];
  const sugerida = PLANTILLAS_SUGERIDAS[tipo];
  const existente = sugeridaExistente(plantillas, tipo);
  const elegida = plantillas.find((p) => p.id === bloque.plantillaId);
  const ofrecidas = plantillas.filter((p) => p.status === "approved" || p.id === bloque.plantillaId);
  const elegir = (id: string) => {
    const nueva = plantillas.find((p) => p.id === id);
    onCambiar({ plantillaId: nueva?.id ?? null, variables: asignacionPara(nueva, tipo, guardado) });
  };
  const asignar = (indice: number, valor: Asignacion) =>
    onCambiar({ ...bloque, variables: bloque.variables.map((v, i) => (i === indice ? valor : v)) });
  const esperaAMeta = elegida?.status === "pending" || (!elegida && existente?.status === "pending");

  return (
    <section aria-label={titulo} className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold">{titulo}</h4>
          <p className="text-xs text-text-2">{ayuda}</p>
        </div>
        {elegida && elegida.status !== "approved" && (
          <Badge variant={ESTADO[elegida.status].variante}>{ESTADO[elegida.status].etiqueta}</Badge>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`rec-plantilla-${tipo}`}>Plantilla</Label>
        <select
          id={`rec-plantilla-${tipo}`}
          value={elegida?.id ?? ""}
          onChange={(e) => elegir(e.target.value)}
          className={cn(SELECT, "w-full")}
        >
          <option value="">Sin plantilla</option>
          {ofrecidas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {templateLanguageName(p.language)}
              {p.status !== "approved" && ` (${ESTADO[p.status].entre})`}
            </option>
          ))}
        </select>
      </div>

      {elegida && bloque.variables.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {bloque.variables.map((valor, i) => (
            <div key={i} className="flex items-center gap-2">
              <span aria-hidden className="w-10 shrink-0 font-mono text-xs text-text-2">{`{{${i + 1}}}`}</span>
              <select
                aria-label={`Qué llena {{${i + 1}}}`}
                value={valor}
                onChange={(e) => asignar(i, e.target.value as Asignacion)}
                className={cn(SELECT, "min-w-0 flex-1")}
              >
                <option value="">Elige…</option>
                {variablesDe(tipo).map((v) => (
                  <option key={v} value={v}>{etiquetaDeVariable(v)}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}

      {elegida && (
        <figure className="space-y-1">
          <div className="rounded-lg bg-chat p-3">
            <p
              data-vista-previa
              className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-lg border border-bubble-out-border bg-bubble-out px-3 py-2 text-sm text-bubble-out-text shadow-sm"
            >
              {vistaPrevia(elegida.body, bloque.variables, valores)}
            </p>
          </div>
          <figcaption className="text-xs text-text-3">Vista previa con una cita de ejemplo.</figcaption>
        </figure>
      )}

      {elegida?.status === "pending" && <p className="text-xs text-text-2">{avisoDePendiente(tipo, activos)}</p>}
      {elegida?.status === "rejected" && (
        <p className="text-xs text-destructive">Meta la rechazó: elige otra o revísala en Plantillas.</p>
      )}
      {!elegida && existente && (
        <p className="text-xs text-text-2">
          {existente.body.trim() !== sugerida.body
            ? `Ya tienes una plantilla «${sugerida.name}» en español con otro texto: elígela en la lista si está aprobada, o crea otra en `
            : existente.status === "rejected"
              ? `Meta rechazó la plantilla sugerida «${sugerida.name}». Revísala en `
              : `La plantilla sugerida «${sugerida.name}» ya está creada (${ESTADO[existente.status].entre}). También está en `}
          <Link href="/settings/templates" className="underline underline-offset-2">Plantillas</Link>.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {!existente && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={ocupado}
            title={sugerida.body}
            onClick={() => onCrear(sugerida.variables.map((v) => valores[v]))}
          >
            <Plus className="h-3.5 w-3.5" />
            Crear plantilla sugerida
          </Button>
        )}
        {!elegida && existente && existente.status !== "rejected" && existente.body.trim() === sugerida.body && (
          <Button type="button" variant="outline" size="sm" onClick={() => elegir(existente.id)}>
            Usar plantilla sugerida
          </Button>
        )}
        {esperaAMeta && (
          <Button type="button" variant="ghost" size="sm" disabled={ocupado} onClick={onActualizar}>
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar estado
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </section>
  );
}
