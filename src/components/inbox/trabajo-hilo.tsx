"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ConversationDto } from "@/lib/types";

type Candidato = { id: string; nombre: string };

export function TrabajoHilo({ hilo, puedeAsignar, puedeRecepcion, actualizar }: {
  hilo: ConversationDto;
  puedeAsignar: boolean;
  puedeRecepcion: boolean;
  actualizar: () => void;
}) {
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null);
  const [destino, setDestino] = useState("");
  const [porDemora, setPorDemora] = useState(false);
  const [compraNueva, setCompraNueva] = useState(false);
  const [preferirAnterior, setPreferirAnterior] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const propio = Boolean(hilo.trabajo?.propio);
  const recepcion = Boolean(hilo.tramo?.phoneNumberId);
  const estado = hilo.trabajo?.estado;
  if (hilo.soloHistorial) return null;
  const etiqueta = recepcion ? "Recepción" : estado === "cola" ? "Sin asignar"
    : estado === "espera" ? "Esperando al cliente" : propio ? "A tu cargo"
    : estado === "atencion" ? "En atención" : "Agente";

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
        setCandidatos(null);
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

  async function cargar() {
    setError(null);
    const respuesta = await fetch(`/api/conversations/${hilo.id}/trabajo`).catch(() => null);
    if (!respuesta?.ok) return setError("No se pudo cargar el equipo");
    const datos: { candidatos: Candidato[] } = await respuesta.json();
    setCandidatos(datos.candidatos);
  }

  return (
    <section aria-label="Atención" className="flex flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm">
      <span className="mr-auto font-medium">{etiqueta}</span>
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
      {(puedeAsignar || (propio && !recepcion)) && candidatos === null && (
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={cargar}>
          {puedeAsignar ? "Asignar" : "Ceder"}
        </Button>
      )}
      {candidatos && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Persona responsable" value={destino} onChange={(e) => setDestino(e.target.value)}
            className="rounded-md border bg-background px-2 py-1">
            <option value="">{candidatos.length ? "Elige una persona" : "Nadie en línea"}</option>
            {candidatos.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
          </select>
          {puedeAsignar && hilo.trabajo?.estado === "atencion" && (
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={porDemora} onChange={(e) => setPorDemora(e.target.checked)} />
              Reasignar por demora
            </label>
          )}
          <Button size="sm" disabled={!destino || ocupado} onClick={() => cambiar(puedeAsignar ? "asignar" : "ceder", destino)}>
            Confirmar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setCandidatos(null)}>Cancelar</Button>
        </div>
      )}
      {error && <p role="alert" className="basis-full text-xs text-destructive">{error}</p>}
    </section>
  );
}
