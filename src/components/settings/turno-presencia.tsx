"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { z } from "zod";

const respuestaSchema = z.object({
  estado: z.enum(["online", "offline", "por_confirmar"]),
  turnoIniciadoAt: z.string().nullable(),
});

const finSchema = z.object({
  total: z.number(), version: z.string(),
  candidatos: z.array(z.object({ id: z.string(), nombre: z.string() })),
});

type Estado = z.infer<typeof respuestaSchema>["estado"];
const INTERVALO_SENAL_MS = 60_000;
const CLAVE_SESION = "vocero-turno-session";
const TURNO_ACTUALIZADO = "vocero-turno-actualizado";

export function textoDelTurno(estado: Estado | null) {
  return estado === "online" ? "En línea"
    : estado === "por_confirmar" ? "Por confirmar"
    : estado === "offline" ? "Fuera de línea" : "Turno sin verificar";
}

function idDePestana(): string {
  const almacen = window.sessionStorage;
  const existente = almacen.getItem(CLAVE_SESION);
  if (existente) return existente;
  const nuevo = crypto.randomUUID();
  almacen.setItem(CLAVE_SESION, nuevo);
  return nuevo;
}

async function leerEstado(): Promise<Estado | null> {
  try {
    const respuesta = await fetch("/api/presencia", { cache: "no-store" });
    const dato: unknown = await respuesta.json();
    const validado = respuestaSchema.safeParse(dato);
    return respuesta.ok && validado.success ? validado.data.estado : null;
  } catch {
    return null;
  }
}

export function TurnoPresencia() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionId = useRef<string | null>(null);
  const [fin, setFin] = useState<z.infer<typeof finSchema> | null>(null);
  const [destino, setDestino] = useState("");

  useEffect(() => {
    let cerrado = false;
    async function revisar() {
      const estadoInicial = await leerEstado();
      if (cerrado) return;
      setEstado(estadoInicial);
      if (estadoInicial === null) setError("No se pudo comprobar tu turno.");
    }
    void revisar();
    const timer = setInterval(() => void revisar(), INTERVALO_SENAL_MS);
    return () => {
      cerrado = true;
      clearInterval(timer);
    };
  }, []);

  async function cambiarTurno() {
    const accion = estado === "online" ? "desconectar" : "conectar";
    if (accion === "desconectar") {
      const respuesta = await fetch("/api/presencia/finalizar").catch(() => null);
      const confirmado = finSchema.safeParse(await respuesta?.json().catch(() => null));
      if (respuesta?.ok && confirmado.success) {
        setFin(confirmado.data);
        setDestino("");
      } else {
        setError("No se pudo consultar tu trabajo pendiente.");
      }
      return;
    }
    setGuardando(true);
    setError(null);
    const nuevoSessionId = idDePestana();
    sessionId.current = nuevoSessionId;
    try {
      const respuesta = await fetch("/api/presencia", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accion, sessionId: nuevoSessionId }),
      });
      const dato: unknown = await respuesta.json();
      const validado = respuestaSchema.safeParse(dato);
      if (!respuesta.ok || !validado.success) {
        setError("No se pudo cambiar el turno. Vuelve a intentarlo.");
      } else {
        setEstado(validado.data.estado);
        window.dispatchEvent(new Event(TURNO_ACTUALIZADO));
        if (validado.data.estado === "online") setError(null);
      }
    } catch {
      setError("No se pudo cambiar el turno. Vuelve a intentarlo.");
    } finally {
      setGuardando(false);
    }
  }

  async function cerrarTurno() {
    if (!fin) return;
    setGuardando(true);
    setError(null);
    try {
      const respuesta = await fetch("/api/presencia/finalizar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: fin.version, nuevoResponsable: destino || null }),
      });
      if (!respuesta.ok) {
        const dato: { error?: { message?: string } } = await respuesta.json();
        setError(dato.error?.message ?? "No se pudo finalizar el turno.");
        return;
      }
      setFin(null);
      setEstado("offline");
      window.dispatchEvent(new Event(TURNO_ACTUALIZADO));
    } catch {
      setError("No se pudo finalizar el turno.");
    } finally {
      setGuardando(false);
    }
  }

  const accion = estado === "online" ? "Finalizar turno"
    : estado === "por_confirmar" ? "Confirmar disponibilidad"
      : "Iniciar turno";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Mi turno</CardTitle>
        <CardDescription>Tu disponibilidad ayuda a repartir las conversaciones que requieren atención humana.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium" role="status">{textoDelTurno(estado)}</span>
        <Button type="button" variant={estado === "online" ? "outline" : "default"}
          disabled={guardando || estado === null} onClick={() => void cambiarTurno()}>
          {guardando ? "Actualizando…" : accion}
        </Button>
        {fin && (
          <div className="basis-full space-y-2 border-t pt-3">
            <p className="text-sm">Conversaciones a tu cargo: {fin.total}</p>
            {fin.total > 0 && (
              <select value={destino} onChange={(e) => setDestino(e.target.value)}
                aria-label="Destino del trabajo" className="rounded-md border bg-background px-2 py-1 text-sm">
                <option value="">Devolver a la cola</option>
                {fin.candidatos.map(({ id, nombre }) => <option key={id} value={id}>{nombre}</option>)}
              </select>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={guardando} onClick={cerrarTurno}>Confirmar cierre</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setFin(null)}>Cancelar</Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}


/** Mantiene la presencia mientras se navega por cualquier pantalla del CRM. */
export function useSenalesTurno() {
  const [estado, setEstado] = useState<Estado | null>(null);
  useEffect(() => {
    let montado = true;
    let revision = 0;
    async function enviar() {
      const turno = ++revision;
      const actual = await leerEstado();
      if (!montado || turno !== revision) return;
      setEstado(actual);
      if (actual !== "online") return;
      await fetch("/api/presencia", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accion: "senal", sessionId: idDePestana() }),
      }).catch(() => null);
    }
    function alVolver() {
      if (document.visibilityState === "visible") void enviar();
    }
    void enviar();
    const timer = setInterval(() => void enviar(), INTERVALO_SENAL_MS);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener(TURNO_ACTUALIZADO, alVolver);
    return () => {
      montado = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener(TURNO_ACTUALIZADO, alVolver);
    };
  }, []);
  return estado;
}
