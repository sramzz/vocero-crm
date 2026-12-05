"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ETIQUETA_VARIABLE, MAX_RECORDATORIOS, nombreUnidad, type TipoEnvio, type Unidad } from "@/lib/recordatorios";
import {
  asignacionPara,
  cuerpoDeGuardado,
  errorDeFila,
  errorDeLista,
  filaNueva,
  formularioDe,
  formularioTrasGuardar,
  IDIOMA_SUGERIDO,
  motivoDeBloque,
  PLANTILLAS_SUGERIDAS,
  sugeridaExistente,
  TIPOS_DE_ENVIO,
  valoresDeEjemplo,
  variablesDe,
  vistaPrevia,
  type AjustesGuardados,
  type Asignacion,
  type Bloque,
  type Fila,
  type Formulario,
} from "@/lib/recordatorios-formulario";
import { templateLanguageName } from "@/lib/template-languages";
import type { TemplateDto } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * 070 — Ajustes → Agenda → Recordatorios: si se envían, cuánto antes, con qué
 * plantillas y los textos de respaldo. Se guarda con su propio botón. Sin
 * permiso o sin agenda la API responde 403 o 404 y la tarjeta no aparece.
 */

const RUTA = "/api/calendar/recordatorios";

const BLOQUES: Record<TipoEnvio, { titulo: string; ayuda: string }> = {
  recordatorio: { titulo: "Recordatorio", ayuda: "Lo que le llega al paciente antes de su cita." },
  cancelacion: { titulo: "Cancelación", ayuda: "El aviso de que su cita se canceló, cuando se decide notificarle." },
  reprogramacion: { titulo: "Reprogramación", ayuda: "El aviso de que su cita cambió, cuando se decide notificarle." },
};

/** `entre` es el estado dentro de una frase: «Meta» conserva su mayúscula. */
const ESTADO = {
  draft: { etiqueta: "Borrador", entre: "borrador", variante: "secondary" },
  pending: { etiqueta: "Pendiente de Meta", entre: "pendiente de Meta", variante: "warning" },
  approved: { etiqueta: "Aprobada", entre: "aprobada", variante: "success" },
  rejected: { etiqueta: "Rechazada por Meta", entre: "rechazada por Meta", variante: "destructive" },
} as const;

const UNIDADES: Unidad[] = ["minutos", "horas", "dias", "semanas"];

const SELECT =
  "h-9 rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:opacity-50";

type Respuesta<T> = { ok: true; data: T } | { ok: false; status: number; mensaje: string | null };

async function pedir<T>(url: string, method = "GET", cuerpo?: unknown): Promise<Respuesta<T>> {
  const res = await fetch(url, {
    method,
    ...(cuerpo !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (res?.ok && data) return { ok: true, data: data as T };
  return { ok: false, status: res?.status ?? 0, mensaje: data?.error?.message ?? null };
}

const leerPlantillas = () => pedir<{ templates: TemplateDto[] }>("/api/templates");

export function RecordatoriosCard() {
  const [servidor, setServidor] = useState<{ guardado: AjustesGuardados; negocio: string } | null>(null);
  const [plantillas, setPlantillas] = useState<TemplateDto[]>([]);
  const [form, setForm] = useState<Formulario | null>(null);
  const [problema, setProblema] = useState<"sin_acceso" | "fallo" | null>(null);
  const [ocupado, setOcupado] = useState<"guardando" | "creando" | "actualizando" | null>(null);
  /** Tras guardar: lo que no viajó (vacío = todo guardado). */
  const [guardadoCon, setGuardadoCon] = useState<string[] | null>(null);
  const [error, setError] = useState<{ donde: TipoEnvio | "pie"; mensaje: string } | null>(null);

  const refrescarPlantillas = useCallback(async () => {
    const lista = await leerPlantillas();
    if (lista.ok) setPlantillas(lista.data.templates);
  }, []);

  const cargar = useCallback(async () => {
    setProblema(null);
    const [ajustes, lista] = await Promise.all([
      pedir<{ ajustes: AjustesGuardados; negocio: string }>(RUTA),
      leerPlantillas(),
    ]);
    if (!ajustes.ok || !lista.ok) {
      // A medias no se pinta: guardar sin las plantillas leídas las borraría.
      const sinAcceso = !ajustes.ok && (ajustes.status === 403 || ajustes.status === 404);
      setProblema(sinAcceso ? "sin_acceso" : "fallo");
      return;
    }
    const { ajustes: guardado, negocio } = ajustes.data;
    setServidor({ guardado, negocio });
    setPlantillas(lista.data.templates);
    setForm(formularioDe(guardado, lista.data.templates));
    // En modo agencia el webhook de Meta no llega aquí: lo pendiente se le pregunta.
    if (lista.data.templates.some((t) => t.status === "pending")) {
      await pedir("/api/templates/sync", "POST");
      await refrescarPlantillas();
    }
  }, [refrescarPlantillas]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function editar(cambios: Partial<Formulario>) {
    setForm((f) => f && { ...f, ...cambios });
    setGuardadoCon(null);
    setError(null);
  }

  function editarBloque(tipo: TipoEnvio, bloque: Bloque) {
    setForm((f) => f && { ...f, bloques: { ...f.bloques, [tipo]: bloque } });
    setGuardadoCon(null);
    setError(null);
  }

  async function guardar() {
    if (!form || !servidor) return;
    const envio = cuerpoDeGuardado(form, servidor.guardado, plantillas);
    setOcupado("guardando");
    setGuardadoCon(null);
    setError(null);
    const r = await pedir<{ ajustes: AjustesGuardados }>(RUTA, "PUT", envio.cuerpo);
    setOcupado(null);
    if (!r.ok) {
      setError({ donde: "pie", mensaje: r.mensaje ?? "No se pudieron guardar los recordatorios" });
      return;
    }
    setServidor({ ...servidor, guardado: r.data.ajustes });
    setForm(formularioTrasGuardar(form, r.data.ajustes, plantillas, envio));
    setGuardadoCon([
      ...(envio.listaSinGuardar ? [`La lista quedó sin guardar: ${errorDeLista(form.filas)}`] : []),
      ...envio.omitidos.map((o) => `${BLOQUES[o.tipo].titulo} quedó sin guardar: ${o.motivo}`),
    ]);
  }

  async function crearSugerida(tipo: TipoEnvio, ejemplos: string[]) {
    const sugerida = PLANTILLAS_SUGERIDAS[tipo];
    setOcupado("creando");
    setError(null);
    const r = await pedir<{ template: TemplateDto }>("/api/templates", "POST", {
      name: sugerida.name,
      language: IDIOMA_SUGERIDO,
      category: "UTILITY",
      body: sugerida.body,
      examples: ejemplos,
    });
    setOcupado(null);
    if (!r.ok) {
      setError({ donde: tipo, mensaje: r.mensaje ?? "No se pudo crear la plantilla" });
      return;
    }
    const creada = r.data.template;
    setPlantillas((lista) => [...lista.filter((t) => t.id !== creada.id), creada]);
    editarBloque(tipo, { plantillaId: creada.id, variables: [...sugerida.variables] });
  }

  async function actualizarEstado(tipo: TipoEnvio) {
    setOcupado("actualizando");
    setError(null);
    const r = await pedir("/api/templates/sync", "POST");
    if (!r.ok) setError({ donde: tipo, mensaje: r.mensaje ?? "No se pudo consultar a Meta" });
    await refrescarPlantillas();
    setOcupado(null);
  }

  if (problema === "sin_acceso") return null;

  const motivo = form && motivoDeBloque(form.bloques.recordatorio, plantillas, "recordatorio");
  // Solo se impide ENCENDER: apagar, o deshacer un apagado sin guardar, siempre se puede.
  const noSePuedeEncender = Boolean(motivo) && !form?.activos && !servidor?.guardado.activos;
  const enPausa =
    servidor?.guardado.activos &&
    form?.activos &&
    form.bloques.recordatorio.plantillaId === servidor.guardado.plantillaRecordatorioId;

  return (
    <Card role="region" aria-label="Recordatorios y avisos">
      <CardHeader>
        <CardTitle>Recordatorios y avisos</CardTitle>
        <CardDescription>
          Mensajes de WhatsApp sobre cada cita: recordatorios antes, y avisos si se cancela o se
          mueve. Salen con plantillas aprobadas por Meta.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {problema === "fallo" && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">No pudimos cargar los recordatorios.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
              Reintentar
            </Button>
          </div>
        )}
        {!problema && !form && <p className="text-sm text-text-3">Cargando…</p>}
        {!problema && form && servidor && (
          <fieldset disabled={ocupado === "guardando"} className="min-w-0 space-y-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">Enviar recordatorios</p>
                  <p className="text-xs text-text-2">Cada cita por venir recibe los de la lista.</p>
                </div>
                <Switch
                  label="Enviar recordatorios"
                  checked={form.activos}
                  disabled={noSePuedeEncender}
                  onCheckedChange={(activos) => editar({ activos })}
                />
              </div>
              {motivo && (noSePuedeEncender || form.activos) && (
                <p className="text-xs text-warning-text">{enPausa ? `En pausa: ${motivo}` : motivo}</p>
              )}
              {form.activos !== servidor.guardado.activos && (
                <p className="text-xs text-text-2">Guarda para {form.activos ? "encenderlos" : "apagarlos"}.</p>
              )}
            </div>

            <ListaRecordatorios filas={form.filas} onCambiar={(filas) => editar({ filas })} />

            {TIPOS_DE_ENVIO.map((tipo) => (
              <BloquePlantilla
                key={tipo}
                tipo={tipo}
                bloque={form.bloques[tipo]}
                guardado={servidor.guardado}
                plantillas={plantillas}
                valores={valoresDeEjemplo(servidor.negocio, form.ubicacionPorDefecto)}
                ocupado={ocupado !== null}
                error={error?.donde === tipo ? error.mensaje : null}
                onCambiar={(bloque) => editarBloque(tipo, bloque)}
                onCrear={(ejemplos) => void crearSugerida(tipo, ejemplos)}
                onActualizar={() => void actualizarEstado(tipo)}
              />
            ))}

            <div className="space-y-4 border-t pt-4">
              <div className="space-y-1.5">
                <Label htmlFor="rec-respaldo">Nombre si el contacto no tiene uno</Label>
                <Input
                  id="rec-respaldo"
                  maxLength={200}
                  placeholder="paciente"
                  value={form.nombreRespaldo}
                  onChange={(e) => editar({ nombreRespaldo: e.target.value })}
                />
                <p className="text-xs text-text-2">
                  Se usa cuando el contacto no tiene nombre o solo tiene su teléfono.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rec-direccion">Dirección por defecto</Label>
                <Input
                  id="rec-direccion"
                  maxLength={200}
                  value={form.ubicacionPorDefecto}
                  onChange={(e) => editar({ ubicacionPorDefecto: e.target.value })}
                />
                <p className="text-xs text-text-2">
                  Llena «Ubicación» cuando la cita no trae una. Si la dejas vacía, va el nombre del
                  negocio.
                </p>
              </div>
            </div>

            <div className="space-y-2 border-t pt-4">
              <div className="flex items-center gap-3">
                <Button type="button" disabled={ocupado !== null} onClick={() => void guardar()}>
                  {ocupado === "guardando" ? "Guardando…" : "Guardar"}
                </Button>
                {guardadoCon && <span role="status" className="text-sm text-brand-text">Guardado</span>}
              </div>
              {guardadoCon?.map((linea) => (
                <p key={linea} className="text-xs text-warning-text">{linea}</p>
              ))}
              {error?.donde === "pie" && (
                <p role="alert" className="text-sm text-destructive">{error.mensaje}</p>
              )}
            </div>
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}

function ListaRecordatorios({ filas, onCambiar }: { filas: Fila[]; onCambiar: (filas: Fila[]) => void }) {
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

function BloquePlantilla({
  tipo,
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
                  <option key={v} value={v}>{ETIQUETA_VARIABLE[v]}</option>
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

      {elegida?.status === "pending" && (
        <p className="text-xs text-text-2">Cuando Meta la apruebe, guarda para usarla.</p>
      )}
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
