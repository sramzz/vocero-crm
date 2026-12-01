"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Sede } from "@/lib/equipo";

type Respuesta = { respuesta: string; sedeId: string };
type Configuracion =
  | { mode: "dedicated"; sedeId: string }
  | { mode: "shared"; pregunta: string; respuestas: Respuesta[] };

type DatosIniciales = {
  connection: { phoneNumberId: string; displayPhoneNumber: string | null } | null;
  sedes: Sede[];
  config: Configuracion | null;
};

function configInicial(datos: DatosIniciales): Configuracion {
  if (datos.config) {
    if (datos.config.mode === "dedicated") return datos.config;
    return {
      ...datos.config,
      respuestas: datos.config.respuestas.map(({ respuesta, sedeId }) => ({ respuesta, sedeId })),
    };
  }
  return {
    mode: "dedicated",
    sedeId: datos.sedes.find((sede) => sede.predeterminada)?.id ?? datos.sedes[0]?.id ?? "",
  };
}

export function WhatsappRouting({ phoneNumberId }: { phoneNumberId: string }) {
  const [datos, setDatos] = useState<DatosIniciales | null>(null);
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    void fetch("/api/settings/whatsapp/routing")
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudo cargar la recepción");
        return response.json() as Promise<DatosIniciales>;
      })
      .then((resultado) => {
        if (!vigente || resultado.connection?.phoneNumberId !== phoneNumberId) return;
        setDatos(resultado);
        setConfig(configInicial(resultado));
      })
      .catch((fallo: unknown) => {
        if (vigente) setError(fallo instanceof Error ? fallo.message : "No se pudo cargar la recepción");
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [phoneNumberId]);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!config) return;
    setGuardando(true);
    setAviso(null);
    setError(null);
    try {
      const response = await fetch("/api/settings/whatsapp/routing", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phoneNumberId, configuracion: config }),
      });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "No se pudo guardar la recepción");
      setAviso("Configuración guardada");
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo guardar la recepción");
    } finally {
      setGuardando(false);
    }
  }

  const sedes = datos?.sedes ?? [];
  const sedePredeterminada = sedes.find((sede) => sede.predeterminada)?.id ?? sedes[0]?.id ?? "";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recepción por sede</CardTitle>
        <CardDescription>
          Elige una sede para este número o comparte el número entre varias sedes con una pregunta y respuestas. Las respuestas desconocidas pasan a Recepción.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {cargando && <p className="text-sm text-muted-foreground">Cargando configuración…</p>}
        {!cargando && !datos?.connection && (
          <p className="text-sm text-muted-foreground">Conecta un número de WhatsApp para configurar su sede.</p>
        )}
        {!cargando && datos?.connection && config && (
          <form onSubmit={guardar} className="space-y-5">
            <fieldset disabled={guardando || sedes.length === 0} className="space-y-5">
              <legend className="text-sm font-medium">
                Número: {datos.connection.displayPhoneNumber ?? phoneNumberId}
              </legend>
              <label className="flex items-start gap-2 text-sm">
                <input
                  className="mt-1 accent-primary"
                  type="radio"
                  name="whatsapp-routing-mode"
                  checked={config.mode === "dedicated"}
                  onChange={() => setConfig({ mode: "dedicated", sedeId: sedePredeterminada })}
                />
                <span>Este número pertenece a una sede</span>
              </label>
              {config.mode === "dedicated" && (
                <div className="ml-6 space-y-1.5">
                  <Label htmlFor="whatsapp-routing-dedicated">Sede del número</Label>
                  <select
                    id="whatsapp-routing-dedicated"
                    required
                    className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    value={config.sedeId}
                    onChange={(event) => setConfig({ ...config, sedeId: event.target.value })}
                  >
                    {sedes.map((sede) => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
                  </select>
                </div>
              )}

              <label className="flex items-start gap-2 text-sm">
                <input
                  className="mt-1 accent-primary"
                  type="radio"
                  name="whatsapp-routing-mode"
                  checked={config.mode === "shared"}
                  onChange={() => setConfig({
                    mode: "shared",
                    pregunta: "¿En qué ciudad te encuentras?",
                    respuestas: [],
                  })}
                />
                <span>Este número se comparte entre varias sedes</span>
              </label>

              {config.mode === "shared" && (
                <div className="ml-6 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="whatsapp-routing-question">Pregunta para identificar la sede</Label>
                    <Input id="whatsapp-routing-question" required maxLength={500}
                      value={config.pregunta}
                      onChange={(event) => setConfig({ ...config, pregunta: event.target.value })} />
                  </div>
                  <fieldset className="space-y-3">
                    <legend className="text-sm font-medium">Respuestas reconocidas</legend>
                    {config.respuestas.map((regla, index) => (
                      <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <div className="space-y-1">
                          <Label htmlFor={`whatsapp-routing-response-${index}`}>Ciudad o respuesta</Label>
                          <Input id={`whatsapp-routing-response-${index}`} required maxLength={120}
                            value={regla.respuesta}
                            onChange={(event) => setConfig({
                              ...config,
                              respuestas: config.respuestas.map((actual, i) =>
                                i === index ? { ...actual, respuesta: event.target.value } : actual),
                            })} />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`whatsapp-routing-sede-${index}`}>Sede asignada</Label>
                          <select id={`whatsapp-routing-sede-${index}`} required
                            className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            value={regla.sedeId}
                            onChange={(event) => setConfig({
                              ...config,
                              respuestas: config.respuestas.map((actual, i) =>
                                i === index ? { ...actual, sedeId: event.target.value } : actual),
                            })}>
                            {sedes.map((sede) => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
                          </select>
                        </div>
                        <Button type="button" variant="ghost" className="self-end"
                          aria-label={`Quitar respuesta ${index + 1}`}
                          onClick={() => setConfig({
                            ...config,
                            respuestas: config.respuestas.filter((_, i) => i !== index),
                          })}>
                          Quitar
                        </Button>
                      </div>
                    ))}
                    <Button type="button" variant="outline" disabled={config.respuestas.length >= 100}
                      onClick={() => setConfig({
                        ...config,
                        respuestas: [...config.respuestas, { respuesta: "", sedeId: sedePredeterminada }],
                      })}>
                      Añadir respuesta
                    </Button>
                  </fieldset>
                  {config.respuestas.length === 0 && (
                    <p className="text-sm text-muted-foreground">Añade al menos una respuesta. Las ciudades pueden compartir una sede.</p>
                  )}
                </div>
              )}
            </fieldset>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {aviso && <p role="status" className="text-sm text-success-text">{aviso}</p>}
            <Button type="submit" disabled={guardando || sedes.length === 0 ||
              (config.mode === "shared" && config.respuestas.length === 0)}>
              {guardando ? "Guardando…" : "Guardar recepción"}
            </Button>
            {sedes.length === 0 && (
              <p className="text-sm text-muted-foreground">Crea una sede antes de configurar la recepción.</p>
            )}
          </form>
        )}
        {error && !datos?.connection && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
