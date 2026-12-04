"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { SelectorHorario } from "@/components/bookings/selector-horario";
import { Button } from "@/components/ui/button";
import type { DaySlot } from "@/lib/time/calendar";
import type { ConversationDto } from "@/lib/types";

const confirmacion = z.object({ label: z.string(), linkPending: z.boolean() });
const fallo = z.object({ error: z.object({ message: z.string() }) });

export function AgendarHilo({ hilo }: { hilo: ConversationDto }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const guardando = useRef(false);
  const [abierto, setAbierto] = useState(false);
  const [seleccion, setSeleccion] = useState<DaySlot | null>(null);
  const [revision, setRevision] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cita, setCita] = useState<(z.infer<typeof confirmacion> & { dia: string }) | null>(null);

  function abrir() {
    setSeleccion(null);
    setCita(null);
    setError(null);
    setAbierto(true);
    dialogo.current?.showModal();
  }

  async function agendar() {
    if (!seleccion || guardando.current) return;
    guardando.current = true;
    setOcupado(true);
    setError(null);
    try {
      const respuesta = await fetch("/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "session", contactId: hilo.contact.id,
          conversationId: hilo.id, startUtc: seleccion.startUtc }),
      });
      const datos: unknown = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        const detalle = fallo.safeParse(datos);
        setError(respuesta.status === 404 ? "La conversación ya no está a tu cargo."
          : detalle.success ? detalle.data.error.message : "No se pudo agendar la cita.");
        if (respuesta.status === 409) {
          setSeleccion(null);
          setRevision((actual) => actual + 1);
        }
        return;
      }
      setCita({ ...confirmacion.parse(datos), dia: seleccion.dayIso });
    } catch {
      setError("No se pudo confirmar el resultado. Revisa Citas antes de volver a intentar.");
    } finally {
      guardando.current = false;
      setOcupado(false);
    }
  }

  return (
    <>
      <Button type="button" size="sm" onClick={abrir}
        className="h-9 gap-1.5 duration-150 motion-safe:active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none">
        <CalendarPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden />
        Agendar cita
      </Button>
      <dialog ref={dialogo} aria-label="Agendar cita" onClose={() => setAbierto(false)}
        onCancel={(evento) => { if (guardando.current) evento.preventDefault(); }}
        className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border bg-card text-foreground shadow-xl backdrop:bg-overlay">
        <header className="border-b p-4">
          <h3 className="font-semibold">Agendar cita</h3>
          <p className="mt-1 text-sm text-muted-foreground">{hilo.contact.name}</p>
        </header>
        {abierto && !cita && (
          <SelectorHorario key={revision} titulo="Elige un horario" sinHuecos="No hay horarios disponibles."
            elegido={seleccion?.startUtc ?? ""} busy={ocupado} onDayChange={() => setSeleccion(null)} onPick={setSeleccion} />
        )}
        {cita && (
          <div role="status" className="space-y-2 p-4 text-sm">
            <p className="font-medium">Cita agendada · {cita.label}</p>
            {cita.linkPending && <p>El enlace aún está pendiente. Puedes reintentarlo desde Citas.</p>}
            <Link className="font-medium text-brand-ink underline" href={`/bookings?vista=semana&fecha=${cita.dia}`}>
              Ver en Citas
            </Link>
          </div>
        )}
        {error && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{error}</p>}
        <footer className="flex justify-end gap-2 p-4">
          <Button variant="ghost" disabled={ocupado} onClick={() => dialogo.current?.close()}>
            {cita ? "Cerrar" : "Cancelar"}
          </Button>
          {!cita && <Button disabled={!seleccion || ocupado} onClick={agendar}>
            {ocupado ? "Agendando…" : "Confirmar cita"}
          </Button>}
        </footer>
      </dialog>
    </>
  );
}
