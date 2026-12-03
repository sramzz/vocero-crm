"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import type { ConversationDto, MessageDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AgendarHilo } from "./agendar-hilo";

const equipoSchema = z.object({
  candidatos: z.array(z.object({ id: z.string(), nombre: z.string() })),
  omitidos: z.object({ sinTurno: z.number(), sinCupo: z.number() }),
});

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
  const contexto = traspaso && estado !== "finalizado" ? mensajes.filter((mensaje) =>
    mensaje.conversationId === hilo.id && mensaje.direction === "in" && mensaje.text?.trim()
    && mensaje.createdAt <= traspaso
  ).slice(-3) : [];
  const etiqueta = estado === "cola" ? "En cola humana"
    : estado === "espera" ? "Esperando al cliente" : propio ? "A tu cargo"
    : estado === "atencion" ? "En atención" : estado === "finalizado" ? "Atención finalizada"
    : hilo.handoffAt ? "Atención humana" : hilo.aiEnabled ? "En atención con IA" : "IA en pausa";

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
      enEncabezado ? "order-last w-full border-t px-1 pt-2 lg:w-auto lg:max-w-[65%] lg:border-0 lg:pt-0"
        : "shrink-0 border-t bg-card px-3 py-2")}>
      <div className="mr-auto">
        <span className="font-medium">{etiqueta}</span>
        {!propio && hilo.trabajo?.responsable && (
          <p className="text-xs text-muted-foreground">Responsable: {hilo.trabajo.responsable}</p>
        )}
      </div>
      {agendaActiva && propio && hilo.tramo && <AgendarHilo hilo={hilo} />}
      {!propio && (puedeAsignar || (recepcion && puedeRecepcion)) && (
        <Button size="sm" variant="outline" disabled={ocupado} onClick={() => cambiar("asumir")}>
          Tomar conversación
        </Button>
      )}
      {propio && (
        <Button size="sm" variant="outline" disabled={ocupado}
          onClick={() => cambiar(estado === "espera" ? "atencion" : "espera")}>
          {estado === "espera" ? "Volver a atender" : "Esperando al cliente"}
        </Button>
      )}
      {propio && (
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => cambiar("finalizar")}>
          Finalizar atención
        </Button>
      )}
      {hilo.puedeMarcarCompraNueva && !compraNueva && (
        <Button size="sm" variant="outline" disabled={ocupado} onClick={() => setCompraNueva(true)}>
          Marcar compra nueva
        </Button>
      )}
      {compraNueva && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={preferirAnterior} onChange={(e) => setPreferirAnterior(e.target.checked)} />
            Preferir representante anterior
          </label>
          <Button size="sm" disabled={ocupado} onClick={() => cambiar("compra_nueva")}>Abrir oportunidad</Button>
          <Button size="sm" variant="ghost" onClick={() => setCompraNueva(false)}>Cancelar</Button>
        </div>
      )}
      {(puedeAsignar || (propio && !recepcion)) && !selectorAbierto && (
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => {
          setError(null);
          setEquipo(null);
          setDestino("");
          setFalloEquipo(false);
          setSelectorAbierto(true);
        }}>
          {puedeAsignar ? "Asignar" : "Ceder"}
        </Button>
      )}
      {selectorAbierto && (
        <div className="flex flex-wrap gap-2">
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
