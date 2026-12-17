"use client";

import { useEffect, useState } from "react";
import { ArrowRightLeft, CircleCheck, Clock3, Play, Sparkles, UserRoundCheck } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import type { ConversationDto, MessageDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AgendarHilo } from "./agendar-hilo";

const equipoSchema = z.object({
  candidatos: z.array(z.object({ id: z.string(), nombre: z.string() })),
  omitidos: z.object({ sinTurno: z.number(), sinCupo: z.number() }),
});

const CONTROL_ATENCION = "h-9 gap-1.5 duration-150 max-md:whitespace-normal max-md:px-2 motion-safe:active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none";

export function TrabajoHilo({ hilo, mensajes, agendaActiva, enEncabezado, puedeAsignar, puedeRecepcion, actualizar }: {
  hilo: ConversationDto;
  mensajes: readonly MessageDto[];
  agendaActiva: boolean;
  enEncabezado: boolean;
  puedeAsignar: boolean;
  puedeRecepcion: boolean;
  actualizar: () => void;
}) {
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [equipo, setEquipo] = useState<z.infer<typeof equipoSchema> | null>(null);
  const [falloEquipo, setFalloEquipo] = useState(false);
  const [destino, setDestino] = useState("");
  const [porDemora, setPorDemora] = useState(false);
  const [compraNueva, setCompraNueva] = useState(false);
  const [preferirAnterior, setPreferirAnterior] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const propio = Boolean(hilo.trabajo?.propio);
  const recepcion = Boolean(hilo.tramo?.phoneNumberId);
  const estado = hilo.trabajo?.estado;
  useEffect(() => {
    if (!selectorAbierto) return;
    const solicitud = new AbortController();
    let consultando = false;
    async function cargar() {
      if (consultando) return;
      consultando = true;
      try {
        const respuesta = await fetch(`/api/conversations/${hilo.id}/trabajo`, { signal: solicitud.signal });
        const datos = equipoSchema.safeParse(await respuesta.json());
        if (solicitud.signal.aborted) return;
        if (!respuesta.ok || !datos.success) throw new Error("Equipo no disponible");
        setEquipo(datos.data);
        setFalloEquipo(false);
      } catch {
        if (!solicitud.signal.aborted) setFalloEquipo(true);
      } finally {
        consultando = false;
      }
    }
    void cargar();
    const intervalo = setInterval(() => void cargar(), 3000);
    return () => {
      solicitud.abort();
      clearInterval(intervalo);
    };
  }, [hilo.id, selectorAbierto]);
  if (hilo.soloHistorial) return null;
  const traspaso = hilo.handoffAt;
  const conIa = hilo.aiEnabled && !traspaso;
  const contexto = traspaso && estado !== "finalizado" ? mensajes.filter((mensaje) =>
    mensaje.conversationId === hilo.id && mensaje.direction === "in" && mensaje.text?.trim()
    && mensaje.createdAt <= traspaso
  ).slice(-3) : [];
  const etiqueta = estado === "cola" ? "En cola humana"
    : estado === "espera" ? "Esperando al cliente" : propio ? "A tu cargo"
    : estado === "atencion" ? "En atención" : estado === "finalizado" && !conIa ? "Atención finalizada"
    : hilo.handoffAt ? "Atención humana" : conIa ? "En atención con IA" : "IA en pausa";

  async function cambiar(accion: string, memberId?: string) {
    setOcupado(true);
    setError(null);
    try {
      const nueva = accion === "compra_nueva";
      const ruta = nueva ? "oportunidad" : "trabajo";
      const version = hilo.trabajo?.version ?? 0;
      const respuesta = await fetch(`/api/conversations/${hilo.id}/${ruta}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(nueva ? { version, preferirAnterior } : {
          accion, version, memberId, porDemora: accion === "asignar" ? porDemora : undefined,
        }),
      });
      if (!respuesta.ok) {
        const dato: { error?: { message?: string } } = await respuesta.json();
        setError(dato.error?.message ?? "No se pudo cambiar la atención");
      } else {
        setSelectorAbierto(false);
        setDestino("");
        setPorDemora(false);
        setCompraNueva(false);
      }
      actualizar();
    } catch {
      setError("No se pudo cambiar la atención");
    } finally {
      setOcupado(false);
    }
  }

  const candidatos = equipo?.candidatos ?? [];
  const candidatoVigente = candidatos.some(({ id }) => id === destino);

  return (
    <section aria-label="Atención" className={cn("flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm",
      enEncabezado ? "mt-2.5 border-t pt-2.5"
        : "shrink-0 border-t bg-card px-3 py-2")}>
      <div className={cn("mr-auto", enEncabezado && "flex basis-full items-center gap-1.5 text-xs font-semibold text-text-2 lg:basis-auto")}>
        {enEncabezado && <UserRoundCheck className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />}
        <span className={enEncabezado ? undefined : "font-medium"}>{etiqueta}</span>
        {!propio && hilo.trabajo?.responsable && (
          <p className="text-xs text-muted-foreground">Responsable: {hilo.trabajo.responsable}</p>
        )}
      </div>
      <div className={cn("flex min-w-0 flex-wrap items-center gap-2",
        enEncabezado && "max-md:grid max-md:w-full max-md:grid-cols-2")}>
        {agendaActiva && propio && hilo.tramo && <AgendarHilo hilo={hilo} />}
        {!propio && (puedeAsignar || (recepcion && puedeRecepcion)) && (
          <Button type="button" size="sm" className={CONTROL_ATENCION} disabled={ocupado} onClick={() => cambiar("asumir")}>
            Tomar conversación
          </Button>
        )}
        {propio && (
          <Button type="button" size="sm" variant="outline" className={CONTROL_ATENCION} disabled={ocupado}
            onClick={() => cambiar(estado === "espera" ? "atencion" : "espera")}>
            {estado === "espera" ? <Play className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
              : <Clock3 className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />}
            {estado === "espera" ? "Volver a atender" : "Esperando al cliente"}
          </Button>
        )}
        {hilo.puedeMarcarCompraNueva && !compraNueva && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setCompraNueva(true)}>
            Marcar compra nueva
          </Button>
        )}
        {(puedeAsignar || (propio && !recepcion)) && !selectorAbierto && (
          <Button type="button" size="sm" variant="outline" className={CONTROL_ATENCION} disabled={ocupado} onClick={() => {
            setError(null);
            setEquipo(null);
            setDestino("");
            setFalloEquipo(false);
            setSelectorAbierto(true);
          }}>
            <ArrowRightLeft className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
            {puedeAsignar ? "Asignar" : "Ceder"}
          </Button>
        )}
        {propio && (
          <Button type="button" size="sm" variant="outline" className={CONTROL_ATENCION} disabled={ocupado}
            title="Dejas de llevar la conversación y la IA vuelve a contestar" onClick={() => cambiar("devolver_ia")}>
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
            Devolver a la IA
          </Button>
        )}
        {propio && (
          <Button type="button" size="sm" variant="outline" className={cn(CONTROL_ATENCION, "border-border text-text-2")}
            title="Dejas de llevar la conversación y la IA queda en pausa" disabled={ocupado} onClick={() => cambiar("finalizar")}>
            <CircleCheck className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
            Finalizar atención
          </Button>
        )}
      </div>
      {compraNueva && (
        <div className="flex basis-full flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={preferirAnterior} onChange={(e) => setPreferirAnterior(e.target.checked)} />
            Preferir representante anterior
          </label>
          <Button size="sm" disabled={ocupado} onClick={() => cambiar("compra_nueva")}>Abrir oportunidad</Button>
          <Button size="sm" variant="ghost" onClick={() => setCompraNueva(false)}>Cancelar</Button>
        </div>
      )}
      {selectorAbierto && (
        <div className="flex basis-full flex-wrap gap-2">
          <select aria-label="Persona responsable" value={candidatoVigente ? destino : ""}
            disabled={!candidatos.length || falloEquipo} onChange={(e) => setDestino(e.target.value)}
            className="rounded-md border bg-background px-2 py-1">
            <option value="">{falloEquipo ? "No se pudo cargar el equipo" : !equipo ? "Cargando equipo…"
              : candidatos.length ? "Elige una persona" : "Sin personas disponibles"}</option>
            {candidatos.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
          </select>
          {puedeAsignar && hilo.trabajo?.estado === "atencion" && (
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={porDemora} onChange={(e) => setPorDemora(e.target.checked)} />
              Reasignar por demora
            </label>
          )}
          <Button size="sm" disabled={!candidatoVigente || ocupado || falloEquipo} onClick={() => cambiar(puedeAsignar ? "asignar" : "ceder", destino)}>
            Confirmar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectorAbierto(false)}>Cancelar</Button>
          {!falloEquipo && equipo && (
            <p className="basis-full text-xs text-muted-foreground" aria-live="polite">
              {equipo.omitidos.sinTurno > 0 && `Fuera de turno: ${equipo.omitidos.sinTurno}. `}
              {equipo.omitidos.sinCupo > 0 && `Sin cupo: ${equipo.omitidos.sinCupo}. `}
              {!candidatos.length && !equipo.omitidos.sinTurno && !equipo.omitidos.sinCupo &&
                "No hay personas elegibles en este ámbito."}
              {destino && !candidatoVigente && "La persona elegida ya no está disponible."}
            </p>
          )}
        </div>
      )}
      {error && <p role="alert" className="basis-full text-xs text-destructive">{error}</p>}
      {contexto.length > 0 && (
        <section aria-label="Contexto del traspaso" className="basis-full border-t pt-2 text-xs">
          <details>
            <summary className="cursor-pointer font-medium text-brand-ink">Mensajes del cliente antes del traspaso</summary>
            <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-muted-foreground">
              {contexto.map((mensaje) => (
                <li key={mensaje.id} className="break-words border-l-2 border-border pl-2">
                  {mensaje.text}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
    </section>
  );
}
