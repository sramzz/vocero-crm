"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { z } from "zod";

const respuestaSchema = z.object({
  estado: z.enum(["online", "offline", "por_confirmar"]),
  turnoIniciadoAt: z.string().nullable(),
});

type Estado = z.infer<typeof respuestaSchema>["estado"];
const INTERVALO_SENAL_MS = 60_000;
const CLAVE_SESION = "vocero-turno-session";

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

  const enviarSenal = useCallback(async () => {
    if (!sessionId.current) return;
    try {
      const respuesta = await fetch("/api/presencia", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accion: "senal", sessionId: sessionId.current }),
      });
      if (respuesta.status === 409) {
        setEstado("por_confirmar");
        setError(null);
        return;
      }
      if (respuesta.ok) {
        setEstado("online");
        setError(null);
      }
      else setError("No se pudo actualizar la presencia. Se reintentará.");
    } catch {
      setError("No se pudo actualizar la presencia. Se reintentará.");
    }
  }, []);

  useEffect(() => {
    let cerrado = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function revisar() {
      const estadoInicial = await leerEstado();
      if (cerrado) return;
      setEstado(estadoInicial);
      if (estadoInicial === null) {
        setError("No se pudo comprobar tu turno.");
        return;
      }
      if (estadoInicial !== "online") return;
      sessionId.current ??= idDePestana();
      await enviarSenal();
    }

    function alVolverAlFrente() {
      if (document.visibilityState === "visible") void revisar();
    }

    void revisar();
    timer = setInterval(() => void revisar(), INTERVALO_SENAL_MS);
    document.addEventListener("visibilitychange", alVolverAlFrente);
    return () => {
      cerrado = true;
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", alVolverAlFrente);
    };
  }, [enviarSenal]);

  async function cambiarTurno() {
    const accion = estado === "online" ? "desconectar" : "conectar";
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
        if (validado.data.estado === "online") setError(null);
      }
    } catch {
      setError("No se pudo cambiar el turno. Vuelve a intentarlo.");
    } finally {
      setGuardando(false);
    }
  }

  const texto = estado === "online" ? "En línea"
    : estado === "por_confirmar" ? "Por confirmar"
      : estado === "offline" ? "Fuera de línea" : "Cargando…";
  const accion = estado === "online" ? "Ponerme fuera de línea"
    : estado === "por_confirmar" ? "Confirmar disponibilidad"
      : "Iniciar turno";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Mi turno</CardTitle>
        <CardDescription>Tu disponibilidad ayuda a repartir las conversaciones que requieren atención humana.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium" role="status">{texto}</span>
        <Button type="button" variant={estado === "online" ? "outline" : "default"}
          disabled={guardando || estado === null} onClick={() => void cambiarTurno()}>
          {guardando ? "Actualizando…" : accion}
        </Button>
        {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
