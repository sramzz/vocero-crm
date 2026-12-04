"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CirclePlay, Power } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const respuestaSchema = z.object({ estado: z.enum(["online", "offline", "por_confirmar"]) });
const finSchema = z.object({
  total: z.number(), version: z.string(),
  candidatos: z.array(z.object({ id: z.string(), nombre: z.string() })),
});
const errorSchema = z.object({ error: z.object({ message: z.string() }) });

type Estado = z.infer<typeof respuestaSchema>["estado"];
const CLAVE_SESION = "vocero-turno-session";
const estados = {
  online: { texto: "En línea", accion: "Finalizar turno", tono: "bg-success-tint text-success-text" },
  offline: { texto: "Fuera de línea", accion: "Iniciar turno", tono: "bg-secondary text-foreground" },
  por_confirmar: { texto: "Por confirmar", accion: "Confirmar turno", tono: "bg-warning-tint text-warning-text" },
  consultando: { texto: "Comprobando turno…", accion: "Iniciar turno", tono: "bg-secondary text-text-2" },
  sin_verificar: { texto: "Turno sin verificar", accion: "Reintentar", tono: "bg-warning-tint text-warning-text" },
};

function idDePestana() {
  const existente = window.sessionStorage.getItem(CLAVE_SESION);
  if (existente) return existente;
  const nuevo = crypto.randomUUID();
  window.sessionStorage.setItem(CLAVE_SESION, nuevo);
  return nuevo;
}

async function solicitar(url: string, metodo = "GET", cuerpo?: object) {
  const respuesta = await fetch(url, {
    method: metodo,
    cache: "no-store",
    ...(cuerpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
  }).catch(() => null);
  const dato: unknown = await respuesta?.json().catch(() => null);
  return { ok: respuesta?.ok ?? false, dato };
}

export function TurnoPresencia() {
  const [estado, setEstado] = useState<Estado | "consultando" | "sin_verificar">("consultando");
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fin, setFin] = useState<z.infer<typeof finSchema> | null>(null);
  const [destino, setDestino] = useState("");
  const dialogo = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const nuevaRevision = useCallback(() => ++revision.current, []);

  const revisar = useCallback(async () => {
    const lectura = nuevaRevision();
    const respuesta = await solicitar("/api/presencia");
    const validado = respuestaSchema.safeParse(respuesta.dato);
    if (lectura !== revision.current) return;
    const actual = respuesta.ok && validado.success ? validado.data.estado : "sin_verificar";
    setEstado(actual);
    if (actual !== "online") return;
    try {
      await solicitar("/api/presencia", "PUT", { accion: "senal", sessionId: idDePestana() });
    } catch {
      // La verificación del servidor ya confirmó el estado. La próxima lectura lo actualiza.
    }
  }, [nuevaRevision]);

  useEffect(() => {
    function alVolver() {
      if (document.visibilityState === "visible") void revisar();
    }
    function sinConexion() {
      nuevaRevision();
      setEstado("sin_verificar");
    }
    void revisar();
    const timer = setInterval(() => void revisar(), 60_000);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", sinConexion);
    return () => {
      nuevaRevision();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", sinConexion);
    };
  }, [nuevaRevision, revisar]);

  useEffect(() => {
    if (fin && !dialogo.current?.open) dialogo.current?.showModal();
  }, [fin]);

  function aplicarEstado(actual: Estado) {
    nuevaRevision();
    setEstado(actual);
  }

  async function cambiarTurno() {
    if (pendiente || estado === "consultando") return;
    setPendiente(true);
    setError(null);
    try {
      if (estado === "sin_verificar") {
        await revisar();
      } else if (estado === "online") {
        const respuesta = await solicitar("/api/presencia/finalizar");
        const confirmado = finSchema.safeParse(respuesta.dato);
        if (respuesta.ok && confirmado.success) {
          setDestino("");
          setFin(confirmado.data);
        } else {
          setError("No pudimos consultar tus conversaciones. Vuelve a intentarlo.");
        }
      } else {
        const respuesta = await solicitar("/api/presencia", "PUT", { accion: "conectar", sessionId: idDePestana() });
        const validado = respuestaSchema.safeParse(respuesta.dato);
        if (respuesta.ok && validado.success) aplicarEstado(validado.data.estado);
        else setError("No pudimos iniciar el turno. Vuelve a intentarlo.");
      }
    } catch {
      setError("No pudimos actualizar tu turno. Vuelve a intentarlo.");
    } finally {
      setPendiente(false);
    }
  }

  async function cerrarTurno() {
    if (!fin || pendiente) return;
    setPendiente(true);
    setError(null);
    const respuesta = await solicitar("/api/presencia/finalizar", "POST", { version: fin.version, nuevoResponsable: destino || null });
    if (respuesta.ok) {
      aplicarEstado("offline");
      dialogo.current?.close();
    } else {
      const fallo = errorSchema.safeParse(respuesta.dato);
      setError(fallo.success ? fallo.data.error.message : "No pudimos finalizar tu turno. Vuelve a intentarlo.");
    }
    setPendiente(false);
  }

  const { texto, accion, tono } = estados[estado];
  const Icono = estado === "online" ? Power : CirclePlay;
  const bloqueado = pendiente || estado === "consultando";

  return (
    <>
      <div role="group" aria-label="Mi turno" className="ml-auto flex shrink-0 items-center gap-2">
        <span className="hidden pr-0.5 text-sm font-medium text-text-2 lg:inline">Mi turno</span>
        <span role="status" className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", tono)}>
          <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
          {texto}
        </span>
        <Button type="button" variant={estado === "online" || estado === "sin_verificar" ? "outline" : "default"}
          className={cn("h-11 gap-1.5 px-3 text-xs motion-safe:active:scale-[0.97] lg:h-9 lg:px-3.5 lg:text-sm",
            estado === "consultando" && "invisible")}
          aria-disabled={bloqueado} aria-busy={pendiente} onClick={() => void cambiarTurno()}>
          {estado !== "sin_verificar" && <Icono className="size-4" strokeWidth={1.8} aria-hidden />}
          {pendiente && !fin ? "Actualizando…" : accion}
        </Button>
      </div>

      {error && !fin && <p role="alert" className="basis-full pb-2 text-right text-xs text-destructive">{error}</p>}

      <dialog ref={dialogo} aria-labelledby="titulo-fin-turno" aria-describedby="detalle-fin-turno"
        className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border bg-card p-5 text-foreground backdrop:bg-overlay sm:p-6"
        onCancel={(evento) => { if (pendiente) evento.preventDefault(); }}
        onClose={() => { setFin(null); setError(null); }}>
        <h2 id="titulo-fin-turno" className="text-lg font-bold">Finalizar turno</h2>
        {fin && (
          <div className="mt-2 space-y-4">
            <p id="detalle-fin-turno" className="text-sm text-text-2">
              Pasarás a estar fuera de línea. {fin.total === 0 ? "No tienes conversaciones a tu cargo."
                : `Conversaciones a tu cargo: ${fin.total}. Elige quién seguirá atendiéndolas.`}
            </p>
            {fin.total > 0 && (
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>Destino de las conversaciones</span>
                <select value={destino} onChange={(evento) => setDestino(evento.target.value)}
                  className="block min-h-11 w-full rounded-lg border border-border-strong bg-background px-3 text-sm font-normal">
                  <option value="">Devolver a la cola</option>
                  {fin.candidatos.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
                </select>
              </label>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={pendiente} onClick={() => dialogo.current?.close()}>Cancelar</Button>
              <Button type="button" disabled={pendiente} onClick={() => void cerrarTurno()}>
                {pendiente ? "Finalizando…" : "Finalizar turno"}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
