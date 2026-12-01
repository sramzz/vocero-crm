"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { guardarEquipo } from "@/components/settings/guardar-equipo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WEEKDAYS, type Interval, type WeekdayKey } from "@/lib/time/slots";
import { operacionesResponseSchema } from "@/server/equipo/validacion-operacion";

type Configuracion = z.infer<typeof operacionesResponseSchema>;
type Horario = NonNullable<Configuracion["recepcion"]>["horario"];

const NOMBRES_DIAS: Record<WeekdayKey, string> = {
  mon: "Lunes", tue: "Martes", wed: "Miércoles", thu: "Jueves",
  fri: "Viernes", sat: "Sábado", sun: "Domingo",
};

function EditorHorario({ prefijo, valor, onChange }: {
  prefijo: string;
  valor: Horario;
  onChange: (valor: Horario) => void;
}) {
  function cambiarIntervalo(dia: WeekdayKey, indice: number, clave: keyof Interval, nuevo: string) {
    onChange({
      ...valor,
      weeklyHours: {
        ...valor.weeklyHours,
        [dia]: (valor.weeklyHours[dia] ?? []).map((intervalo, i) =>
          i === indice ? { ...intervalo, [clave]: nuevo } : intervalo
        ),
      },
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {WEEKDAYS.map((dia) => {
          const intervalos = valor.weeklyHours[dia] ?? [];
          return (
            <fieldset key={dia} className="min-w-0 space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">{NOMBRES_DIAS[dia]}</legend>
              {intervalos.map((intervalo, indice) => (
                <div className="flex items-end gap-2" key={indice}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <Label htmlFor={`${prefijo}-${dia}-inicio-${indice}`} className="text-xs text-muted-foreground">Desde</Label>
                    <Input id={`${prefijo}-${dia}-inicio-${indice}`} type="time" value={intervalo.start}
                      onChange={(evento) => cambiarIntervalo(dia, indice, "start", evento.target.value)} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <Label htmlFor={`${prefijo}-${dia}-fin-${indice}`} className="text-xs text-muted-foreground">Hasta</Label>
                    <Input id={`${prefijo}-${dia}-fin-${indice}`} type="time" value={intervalo.end}
                      onChange={(evento) => cambiarIntervalo(dia, indice, "end", evento.target.value)} />
                  </div>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Quitar horario de ${NOMBRES_DIAS[dia]}`}
                    onClick={() => onChange({
                      ...valor,
                      weeklyHours: {
                        ...valor.weeklyHours,
                        [dia]: intervalos.filter((_, i) => i !== indice),
                      },
                    })}>Quitar</Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => onChange({
                ...valor,
                weeklyHours: {
                  ...valor.weeklyHours,
                  [dia]: [...intervalos, { start: "09:00", end: "18:00" }],
                },
              })}>Añadir intervalo</Button>
            </fieldset>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${prefijo}-timezone`}>Zona horaria IANA</Label>
          <Input id={`${prefijo}-timezone`} value={valor.timezone} onChange={(evento) => onChange({ ...valor, timezone: evento.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${prefijo}-umbral`}>Umbral de espera en minutos</Label>
          <Input id={`${prefijo}-umbral`} type="number" min={1} max={1440} value={valor.umbralMinutos}
            onChange={(evento) => onChange({ ...valor, umbralMinutos: Number(evento.target.value) })} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefijo}-fechas-cerradas`}>Fechas cerradas</Label>
        <Input id={`${prefijo}-fechas-cerradas`} placeholder="AAAA-MM-DD, AAAA-MM-DD" value={valor.fechasCerradas.join(", ")}
          onChange={(evento) => onChange({
            ...valor,
            fechasCerradas: evento.target.value.split(",").map((fecha) => fecha.trim()).filter(Boolean),
          })} />
        <p className="text-xs text-muted-foreground">Se interpretan en la zona horaria elegida.</p>
      </div>
    </div>
  );
}

function GuardarHorario({ tipo, prefijo, configuracion, onSave }: {
  tipo: "sede" | "recepcion";
  prefijo: string;
  configuracion: Configuracion["sedes"][number] | NonNullable<Configuracion["recepcion"]>;
  onSave: (tipo: "sede" | "recepcion", horario: Horario, sede?: Configuracion["sedes"][number]) => Promise<void>;
}) {
  const esSede = "modoReparto" in configuracion;
  const [horario, setHorario] = useState<Horario>(configuracion.horario);
  const [modo, setModo] = useState<"shared" | "individual">(esSede ? configuracion.modoReparto : "shared");
  const [cupo, setCupo] = useState(esSede ? configuracion.cupo : 5);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      await onSave(tipo, horario, esSede ? { ...configuracion, modoReparto: modo, cupo } : undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {esSede && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`reparto-${configuracion.id}`}>Reparto</Label>
            <select id={`reparto-${configuracion.id}`} className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={modo} onChange={(evento) => setModo(evento.target.value === "individual" ? "individual" : "shared")}>
              <option value="shared">Equipo compartido</option>
              <option value="individual">Comisión individual</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`cupo-${configuracion.id}`}>Cupo por representante</Label>
            <Input id={`cupo-${configuracion.id}`} type="number" min={1} max={1000} value={cupo}
              onChange={(evento) => setCupo(Number(evento.target.value))} />
          </div>
        </div>
      )}
      <EditorHorario prefijo={prefijo} valor={horario} onChange={setHorario} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar configuración"}</Button>
    </form>
  );
}

export function OperacionClient() {
  const router = useRouter();
  const [configuracion, setConfiguracion] = useState<Configuracion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const response = await fetch("/api/settings/operacion");
      const resultado: unknown = await response.json();
      const parsed = operacionesResponseSchema.safeParse(resultado);
      if (!response.ok || !parsed.success) {
        setError("No se pudo leer la configuración de operación");
        return;
      }
      setConfiguracion(parsed.data);
    } catch {
      setError("No se pudo leer la configuración de operación");
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  async function guardar(
    tipo: "sede" | "recepcion",
    horario: Horario,
    sede?: Configuracion["sedes"][number]
  ) {
    setOcupado(true);
    const body = sede
      ? { tipo: "sede" as const, sedeId: sede.id, modoReparto: sede.modoReparto, cupo: sede.cupo, horario }
      : { tipo: "recepcion" as const, horario };
    const fallo = await guardarEquipo("/api/settings/operacion", "PUT", body, "No se pudo guardar la configuración");
    setOcupado(false);
    if (fallo) throw new Error(fallo);
    await cargar();
    router.refresh();
  }

  if (!configuracion) {
    return <p role={error ? "alert" : undefined} className="text-sm text-muted-foreground">{error ?? "Cargando políticas y horarios…"}</p>;
  }

  return (
    <section className="max-w-3xl space-y-6" aria-labelledby="politicas-operacion">
      <div>
        <h3 id="politicas-operacion" className="text-lg font-semibold">Operación y horarios</h3>
        <p className="mt-1 text-sm text-muted-foreground">Define el reparto, el cupo, el horario local y el umbral de espera.</p>
      </div>
      {configuracion.sedes.map((sede) => (
        <Card key={sede.id}>
          <CardHeader>
            <CardTitle>{sede.nombre}</CardTitle>
            <CardDescription>Política y atención humana de esta sede.</CardDescription>
          </CardHeader>
          <CardContent>
            <GuardarHorario key={`sede-${sede.id}`} tipo="sede" prefijo={`sede-${sede.id}`} configuracion={sede} onSave={guardar} />
          </CardContent>
        </Card>
      ))}
      {configuracion.recepcion && (
        <Card>
          <CardHeader>
            <CardTitle>Recepción del número compartido</CardTitle>
            <CardDescription>{configuracion.recepcion.displayPhoneNumber ?? configuracion.recepcion.phoneNumberId}</CardDescription>
          </CardHeader>
          <CardContent>
            <GuardarHorario key={`recepcion-${configuracion.recepcion.phoneNumberId}`} tipo="recepcion" prefijo="recepcion"
              configuracion={configuracion.recepcion} onSave={guardar} />
          </CardContent>
        </Card>
      )}
      {ocupado && <p className="sr-only" role="status">Guardando configuración</p>}
    </section>
  );
}
