"use client";

import { useEffect, useState, type FormEvent } from "react";
import { pedir } from "@/components/agenda/catalogo-ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { diaLargo, LIMITES_078, type FestivoDto } from "@/lib/disponibilidad-fechas";

/**
 * 078 · G1 — Los festivos del negocio. No cierran la agenda (G4): avisan al
 * cargar un día suelto y se omiten en las repeticiones. Cada cambio guarda la
 * lista entera (`PUT /api/agenda/festivos`).
 */
export function FestivosCard() {
  const [festivos, setFestivos] = useState<FestivoDto[] | null>(null);
  const [fecha, setFecha] = useState("");
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void pedir<{ festivos: FestivoDto[] }>("/api/agenda/festivos", "GET", undefined, "No se pudieron cargar los festivos").then((r) => {
      if (r.ok) setFestivos(r.json.festivos);
      else setError(r.message);
    });
  }, []);

  async function guardar(lista: FestivoDto[]): Promise<boolean> {
    setError(null);
    setGuardando(true);
    const r = await pedir<{ festivos: FestivoDto[] }>("/api/agenda/festivos", "PUT", { festivos: lista }, "No se pudieron guardar los festivos");
    setGuardando(false);
    if (!r.ok) setError(r.message);
    else setFestivos(r.json.festivos);
    return r.ok;
  }

  async function agregar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!festivos || !(await guardar([...festivos, { fecha, nombre: nombre.trim() }]))) return;
    setFecha("");
    setNombre("");
  }

  const lleno = (festivos?.length ?? 0) >= LIMITES_078.festivos;
  return (
    <Card role="region" aria-labelledby="festivos-titulo">
      <CardHeader>
        <CardTitle id="festivos-titulo">Festivos</CardTitle>
        <CardDescription>
          Al cargar la disponibilidad de un día festivo, la agenda avisa; al repetir cada semana, lo omite. El horario de
          siempre no cambia.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {festivos?.length === 0 && <p className="text-sm text-text-3">Todavía no hay festivos.</p>}
        {festivos && festivos.length > 0 && (
          <ul aria-label="Festivos" className="divide-y rounded-md border">
            {festivos.map((f) => (
              <li key={f.fecha} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium">{f.nombre}</span>
                  <span className="text-text-2">{` · ${diaLargo(f.fecha)} de ${f.fecha.slice(0, 4)}`}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Quitar ${f.nombre}`}
                  disabled={guardando}
                  onClick={() => void guardar(festivos.filter((x) => x.fecha !== f.fecha))}
                >
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void agregar(e)}>
          <div className="space-y-1.5">
            <Label htmlFor="festivo-fecha">Fecha</Label>
            <Input id="festivo-fecha" type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="min-w-[10rem] flex-1 space-y-1.5">
            <Label htmlFor="festivo-nombre">Nombre</Label>
            <Input
              id="festivo-nombre"
              required
              maxLength={LIMITES_078.nombreFestivo}
              placeholder="Año Nuevo"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={guardando || !festivos || lleno || !fecha || !nombre.trim()}>
            Agregar festivo
          </Button>
        </form>
        {lleno && <p className="text-xs text-text-3">{`Caben hasta ${LIMITES_078.festivos} festivos: quita los que ya pasaron.`}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
