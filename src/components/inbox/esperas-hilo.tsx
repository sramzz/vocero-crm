"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";

type Reloj = { minutos: number; vencida: boolean };
type Esperas = { cliente: Reloj | null; humana: Reloj | null; responsablePorConfirmar: boolean };

export function EsperasHilo({ id, revision }: { id: string; revision: number }) {
  const [esperas, setEsperas] = useState<Esperas | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    async function actualizar() {
      const respuesta = await fetch(`/api/conversations/${id}/esperas`, { signal: ctl.signal }).catch(() => null);
      if (respuesta?.ok) {
        const detalle: Esperas = await respuesta.json();
        if (!ctl.signal.aborted) setEsperas(detalle);
      }
    }
    void actualizar();
    const timer = setInterval(() => void actualizar(), 60_000);
    return () => {
      ctl.abort();
      clearInterval(timer);
    };
  }, [id, revision]);

  if (!esperas) return null;
  const estados = [
    { nombre: "Cliente sin respuesta", reloj: esperas.cliente },
    { nombre: "Pendiente de atención humana", reloj: esperas.humana },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {estados.map(({ nombre, reloj }) => reloj && (
        <Badge key={nombre} variant={reloj.vencida ? "destructive" : "secondary"}>
          {nombre} · {Math.floor(reloj.minutos)} min
        </Badge>
      ))}
      {esperas.responsablePorConfirmar && <Badge variant="secondary">Responsable por confirmar</Badge>}
    </div>
  );
}
