"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ListaRecordatorios } from "@/components/settings/recordatorios-lista";
import { BloquePlantilla } from "@/components/settings/recordatorios-plantilla";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useVocabulario } from "@/components/vocabulario";
import type { TipoEnvio } from "@/lib/recordatorios";
import {
  conCuartaPlantilla,
  cuerpoDeGuardado,
  errorDeLista,
  estadoDelInterruptor,
  formularioDe,
  formularioTrasGuardar,
  IDIOMA_SUGERIDO,
  PLANTILLAS_SUGERIDAS,
  textoDeAvisosAutomaticos,
  textosDeBloque,
  tiposDelFormulario,
  valoresDeEjemplo,
  type AjustesGuardados,
  type Bloque,
  type Formulario,
} from "@/lib/recordatorios-formulario";
import type { TemplateDto } from "@/lib/types";

/**
 * 070 — Ajustes → Agenda → Recordatorios: si se envían, cuánto antes, con qué
 * plantillas y los textos de respaldo. Se guarda con su propio botón. Sin
 * permiso o sin agenda la API responde 403 o 404 y la tarjeta no aparece.
 */

const RUTA = "/api/calendar/recordatorios";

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

/** 075 — el interruptor «Enviar los avisos de cambio sin preguntar»: se guarda al tocarlo. */
type Automaticos = { valor: boolean; guardando: boolean; guardado: boolean; error: string | null };

export function RecordatoriosCard() {
  const profesional = useVocabulario().profesional.uno;
  const [servidor, setServidor] = useState<{ guardado: AjustesGuardados; negocio: string; conProfesionales: boolean } | null>(null);
  const [plantillas, setPlantillas] = useState<TemplateDto[]>([]);
  const [form, setForm] = useState<Formulario | null>(null);
  const [problema, setProblema] = useState<"sin_acceso" | "fallo" | null>(null);
  const [ocupado, setOcupado] = useState<"guardando" | "creando" | "actualizando" | null>(null);
  /** Tras guardar: lo que no viajó (vacío = todo guardado). */
  const [guardadoCon, setGuardadoCon] = useState<string[] | null>(null);
  const [error, setError] = useState<{ donde: TipoEnvio | "pie"; mensaje: string } | null>(null);
  /** Solo con la bandera `PROFESIONALES`: `null` = no existe (o no se pudo leer). */
  const [automaticos, setAutomaticos] = useState<Automaticos | null>(null);
  const carga = useRef(0);

  const refrescarPlantillas = useCallback(async () => {
    const lista = await leerPlantillas();
    if (lista.ok) setPlantillas(lista.data.templates);
    return lista;
  }, []);

  const cargar = useCallback(async () => {
    const esta = ++carga.current;
    setProblema(null);
    const [ajustes, lista] = await Promise.all([
      pedir<{ ajustes: AjustesGuardados; negocio: string }>(RUTA),
      leerPlantillas(),
    ]);
    // Solo la última carga pinta: una que llegue tarde pisaría lo que se está escribiendo.
    if (esta !== carga.current) return;
    if (!ajustes.ok || !lista.ok) {
      // A medias no se pinta: guardar sin las plantillas leídas las borraría.
      const sinAcceso = !ajustes.ok && (ajustes.status === 403 || ajustes.status === 404);
      setProblema(sinAcceso ? "sin_acceso" : "fallo");
      return;
    }
    const { ajustes: guardado, negocio } = ajustes.data;
    // 075 — con la bandera, los ajustes traen la cuarta plantilla; la tarjeta solo la pinta (y el
    // interruptor de avisos) con el modo por profesional encendido: con el modo apagado es la de siempre.
    let cuarta = false;
    let automaticosLeidos: Automaticos | null = null;
    if (conCuartaPlantilla(guardado)) {
      const ajustesDeAgenda = await pedir<{ settings: { avisosAutomaticos?: boolean; agendarPorProfesional?: boolean } }>(
        "/api/calendar/settings"
      );
      if (esta !== carga.current) return;
      if (ajustesDeAgenda.ok && ajustesDeAgenda.data.settings.agendarPorProfesional === true) {
        cuarta = true;
        automaticosLeidos = {
          valor: ajustesDeAgenda.data.settings.avisosAutomaticos === true,
          guardando: false,
          guardado: false,
          error: null,
        };
      }
    }
    setServidor({ guardado, negocio, conProfesionales: cuarta });
    setPlantillas(lista.data.templates);
    setForm(formularioDe(guardado, lista.data.templates, cuarta));
    setAutomaticos(automaticosLeidos);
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
      ...envio.omitidos.map((o) => `${textosDeBloque(o.tipo, profesional).titulo} quedó sin guardar: ${o.motivo}`),
    ]);
  }

  async function cambiarAutomaticos(valor: boolean) {
    setAutomaticos({ valor, guardando: true, guardado: false, error: null });
    const r = await pedir("/api/calendar/settings", "PUT", { avisosAutomaticos: valor });
    setAutomaticos(
      r.ok
        ? { valor, guardando: false, guardado: true, error: null }
        : { valor: !valor, guardando: false, guardado: false, error: r.mensaje ?? "No se pudo guardar el cambio" }
    );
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
    const consulta = await pedir("/api/templates/sync", "POST");
    const lista = await refrescarPlantillas();
    if (!consulta.ok) {
      setError({ donde: tipo, mensaje: consulta.mensaje ?? "No se pudo consultar a Meta" });
    } else if (!lista.ok) {
      setError({ donde: tipo, mensaje: lista.mensaje ?? "No se pudieron leer las plantillas: vuelve a intentarlo" });
    }
    setOcupado(null);
  }

  if (problema === "sin_acceso") return null;

  const interruptor = form && servidor && estadoDelInterruptor(form, servidor.guardado, plantillas);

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
        {!problema && form && servidor && interruptor && (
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
                  disabled={interruptor.bloqueado}
                  onCheckedChange={(activos) => editar({ activos })}
                />
              </div>
              {interruptor.avisos.map((aviso) => (
                <p key={aviso} className="text-xs text-warning-text">{aviso}</p>
              ))}
              {form.activos !== servidor.guardado.activos && (
                <p className="text-xs text-text-2">Guarda para {form.activos ? "encenderlos" : "apagarlos"}.</p>
              )}
            </div>

            <ListaRecordatorios filas={form.filas} onCambiar={(filas) => editar({ filas })} />

            {tiposDelFormulario(form).map((tipo) => {
              const bloque = form.bloques[tipo];
              if (!bloque) return null;
              return (
                <BloquePlantilla
                  key={tipo}
                  tipo={tipo}
                  {...textosDeBloque(tipo, profesional)}
                  conProfesionales={servidor.conProfesionales}
                  activos={form.activos}
                  bloque={bloque}
                  guardado={servidor.guardado}
                  plantillas={plantillas}
                  valores={valoresDeEjemplo(servidor.negocio, form.ubicacionPorDefecto)}
                  ocupado={ocupado !== null}
                  error={error?.donde === tipo ? error.mensaje : null}
                  onCambiar={(nuevo) => editarBloque(tipo, nuevo)}
                  onCrear={(ejemplos) => void crearSugerida(tipo, ejemplos)}
                  onActualizar={() => void actualizarEstado(tipo)}
                />
              );
            })}

            {automaticos && (
              <div className="space-y-1.5 border-t pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold">{textoDeAvisosAutomaticos(profesional).titulo}</p>
                    <p className="text-xs text-text-2">{textoDeAvisosAutomaticos(profesional).ayuda}</p>
                  </div>
                  <Switch
                    label={textoDeAvisosAutomaticos(profesional).titulo}
                    checked={automaticos.valor}
                    disabled={automaticos.guardando}
                    onCheckedChange={(valor) => void cambiarAutomaticos(valor)}
                  />
                </div>
                {automaticos.guardado && <p role="status" className="text-xs text-brand-text">Guardado</p>}
                {automaticos.error && <p role="alert" className="text-xs text-destructive">{automaticos.error}</p>}
              </div>
            )}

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
