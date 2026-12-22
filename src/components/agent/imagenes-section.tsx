"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { AlbumCard, DialogoAlbum, mensajeDeError, type LimitesAlbum } from "@/components/agent/album-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LIMITES_BANCO, type AlbumDto } from "@/lib/banco-imagenes";

/**
 * 076 — «Imágenes» en la pantalla Agente: los álbumes de fotos que el agente
 * puede mandar cuando un cliente las pide. Quien no puede editar el
 * conocimiento (la misma facultad de `/api/kb`) no la ve: ni se pinta ni pide
 * nada al servidor.
 */

/**
 * El aviso de que las fotos no saldrán todavía: la herramienta «Enviar
 * imágenes» está apagada y ya hay alguna imagen cargada. Si no, `null`.
 */
export function avisoHerramienta(herramientaEncendida: boolean, albumes: AlbumDto[]): string | null {
  if (herramientaEncendida) return null;
  if (!albumes.some((a) => a.imagenes.length > 0)) return null;
  return "El agente no las enviará hasta que enciendas «Enviar imágenes» en las herramientas de arriba.";
}

type Estado = { fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo" };

export function ImagenesSection({
  puedeEditar,
  herramientaEncendida,
}: {
  puedeEditar: boolean;
  herramientaEncendida: boolean;
}) {
  const [albumes, setAlbumes] = useState<AlbumDto[]>([]);
  const [limites, setLimites] = useState<LimitesAlbum>({
    imagenesPorAlbum: LIMITES_BANCO.imagenesPorAlbum,
    maxBytes: LIMITES_BANCO.maxBytes,
  });
  const [estado, setEstado] = useState<Estado>({ fase: "cargando" });
  const [creando, setCreando] = useState(false);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/agent/imagenes").catch(() => null);
    if (!res?.ok) {
      setEstado({ fase: "error", mensaje: await mensajeDeError(res, "No se pudieron cargar las imágenes") });
      return;
    }
    const cuerpo: { albumes: AlbumDto[]; limites: LimitesAlbum } | null = await res.json().catch(() => null);
    if (!cuerpo || !Array.isArray(cuerpo.albumes)) {
      setEstado({ fase: "error", mensaje: "No se pudieron cargar las imágenes" });
      return;
    }
    setAlbumes(cuerpo.albumes);
    setLimites(cuerpo.limites);
    setEstado({ fase: "listo" });
  }, []);

  // Sin permiso no se pide nada. El `return null` va DESPUÉS de todos los hooks.
  useEffect(() => {
    if (!puedeEditar) return;
    void cargar();
  }, [puedeEditar, cargar]);

  if (!puedeEditar) return null;

  const aviso = avisoHerramienta(herramientaEncendida, albumes);

  return (
    <section aria-label="Imágenes">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>Imágenes</CardTitle>
              <CardDescription>
                Fotos que el agente puede enviar cuando un cliente las pide. Agrúpalas por servicio.
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setCreando(true)}>
              <Plus className="h-4 w-4" /> Nuevo álbum
            </Button>
          </div>
          {aviso && <p className="text-xs text-warning-text">{aviso}</p>}
        </CardHeader>
        <CardContent className="space-y-3">
          {estado.fase === "cargando" && <p className="py-2 text-center text-xs text-muted-foreground">Cargando…</p>}
          {estado.fase === "error" && (
            <div className="space-y-2 py-2 text-center">
              <p role="alert" className="text-sm text-destructive">
                {estado.mensaje}
              </p>
              <Button size="sm" variant="outline" onClick={() => void cargar()}>
                Reintentar
              </Button>
            </div>
          )}
          {estado.fase === "listo" && albumes.length === 0 && (
            <p className="py-2 text-center text-xs text-muted-foreground">
              Aún no hay álbumes. Crea uno por servicio: «Diseño de sonrisa», «Ortodoncia»…
            </p>
          )}
          {albumes.map((album) => (
            <AlbumCard key={album.id} album={album} limites={limites} onChanged={() => void cargar()} />
          ))}
        </CardContent>
      </Card>
      <DialogoAlbum
        modo="nuevo"
        abierto={creando}
        onCerrar={() => setCreando(false)}
        onGuardado={() => void cargar()}
      />
    </section>
  );
}
