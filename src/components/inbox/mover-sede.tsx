"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ConversationDto } from "@/lib/types";

export function MoverSede({ conversacion, alMover }: {
  conversacion: ConversationDto;
  alMover: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [sedes, setSedes] = useState<{ id: string; nombre: string }[]>([]);
  const [sedeId, setSedeId] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!conversacion.tramo) return null;
  const tramo = conversacion.tramo;
  const recepcion = Boolean(tramo.phoneNumberId);
  const titulo = recepcion ? "Enviar a una sede" : "Cambiar de sede";

  async function abrir() {
    dialogo.current?.showModal();
    setError(null);
    setSedeId("");
    const respuesta = await fetch(`/api/conversations/${conversacion.id}/sede`).catch(() => null);
    if (!respuesta?.ok) {
      setError("No se pudieron cargar las sedes");
      return;
    }
    const { sedes }: { sedes: { id: string; nombre: string }[] } = await respuesta.json();
    setSedes(sedes);
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const respuesta = await fetch(`/api/conversations/${conversacion.id}/sede`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tramoId: tramo.id, sedeId, nota: nota.trim() || null }),
    }).catch(() => null);
    setGuardando(false);
    if (!respuesta?.ok) {
      const fallo: { error?: { message?: string } } | undefined = await respuesta?.json().catch(() => undefined);
      setError(fallo?.error?.message ?? "No se pudo mover la conversación");
      return;
    }
    dialogo.current?.close();
    alMover();
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={abrir}>{titulo}</Button>
      <dialog ref={dialogo} aria-label={titulo}
        className="w-[calc(100%-2rem)] max-w-md rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-overlay">
        <h3 className="mb-4 font-semibold">{titulo}</h3>
        <form className="space-y-4" onSubmit={guardar}>
          <div className="space-y-1.5">
            <Label htmlFor="destino-conversacion">Sede de destino</Label>
            <select id="destino-conversacion" required className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={sedeId} onChange={(evento) => setSedeId(evento.target.value)}>
              <option value="">Elegir sede</option>
              {sedes.map((sede) => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nota-traspaso">Nota para la sede de destino</Label>
            <Textarea id="nota-traspaso" required={!recepcion} maxLength={4000}
              value={nota} onChange={(evento) => setNota(evento.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={guardando} onClick={() => dialogo.current?.close()}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !sedeId || (!recepcion && !nota.trim())}>
              Confirmar destino
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
