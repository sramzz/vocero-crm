"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { guardarEquipo } from "@/components/settings/guardar-equipo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Sede } from "@/lib/equipo";

export function SedesClient({ sedes, puedeCrear }: { sedes: Sede[]; puedeCrear: boolean }) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const fallo = await guardarEquipo("/api/settings/sedes", "POST", { nombre }, "No se pudo crear la sede");
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    setNombre("");
    router.refresh();
  }

  return (
    <section className="max-w-2xl space-y-6" aria-labelledby="sedes">
      <h3 id="sedes" className="text-lg font-semibold">Sedes</h3>
      {puedeCrear && (
        <Card>
          <CardHeader><CardTitle>Crear sede</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={crear} className="space-y-3">
              <Label htmlFor="sede-nombre">Nombre de la sede</Label>
              <Input id="sede-nombre" required maxLength={120} disabled={guardando}
                value={nombre} onChange={(e) => setNombre(e.target.value)} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" disabled={guardando || !nombre.trim()}>
                {guardando ? "Creando…" : "Crear sede"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
      {sedes.length ? (
        <ul className="divide-y rounded-lg border bg-card">
          {sedes.map((sede) => (
            <li key={sede.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>{sede.nombre}</span>
              {sede.predeterminada && <Badge variant="secondary">Predeterminada</Badge>}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No tienes sedes asignadas.</p>}
    </section>
  );
}
