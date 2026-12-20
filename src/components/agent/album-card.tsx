"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LIMITES_BANCO, type AlbumDto } from "@/lib/banco-imagenes";

/**
 * 076 — Un álbum del banco de imágenes: cabecera (nombre, contador, «Enviar»,
 * editar, borrar) y el diálogo para crear y editar. La subida y la rejilla
 * de miniaturas viven en la misma tarjeta. Los nombres accesibles son los de
 * plan § 8 («Anclas para el guion de la pantalla»): el guion E2E los busca por
 * rol y nombre.
 */

export type LimitesAlbum = { imagenesPorAlbum: number; maxBytes: number };

/** El `message` del servidor si lo hay; si no, el texto de reserva. */
export async function mensajeDeError(res: Response | null, reserva: string): Promise<string> {
  if (!res) return `${reserva}: revisa tu conexión e inténtalo de nuevo`;
  const cuerpo: { error?: { message?: string } } | null = await res.json().catch(() => null);
  return cuerpo?.error?.message ?? reserva;
}

const claseTexto = "text-sm text-muted-foreground";

/**
 * Crear o editar un álbum. Es un `<dialog>` nativo: `showModal()` cuando
 * `abierto` pasa a `true`, Esc o «Cancelar» lo cierran y el foco vuelve al
 * botón que lo abrió. Un error del servidor se muestra tal cual y el diálogo
 * sigue abierto.
 */
export function DialogoAlbum({
  modo,
  album,
  abierto,
  onCerrar,
  onGuardado,
}: {
  modo: "nuevo" | "editar";
  album?: AlbumDto;
  abierto: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const titulo = modo === "nuevo" ? "Nuevo álbum" : "Editar álbum";
  const dialogo = useRef<HTMLDialogElement>(null);
  const quienAbrio = useRef<HTMLElement | null>(null);
  const id = useId();
  const [nombre, setNombre] = useState(album?.nombre ?? "");
  const [cuando, setCuando] = useState(album?.cuando ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [estabaAbierto, setEstabaAbierto] = useState(abierto);

  // Cada vez que se abre, el formulario parte de lo guardado (no de lo que
  // quedó escrito la vez anterior). Ajuste durante el dibujo, no en un efecto.
  if (abierto !== estabaAbierto) {
    setEstabaAbierto(abierto);
    if (abierto) {
      setNombre(album?.nombre ?? "");
      setCuando(album?.cuando ?? "");
      setError(null);
    }
  }

  useEffect(() => {
    const el = dialogo.current;
    if (!el) return;
    if (abierto && !el.open) {
      // La referencia se guarda ANTES de abrir: showModal() mueve el foco.
      quienAbrio.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
    } else if (!abierto && el.open) {
      el.close();
    }
  }, [abierto]);

  function alCerrar() {
    quienAbrio.current?.focus();
    quienAbrio.current = null;
    onCerrar();
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (guardando) return;
    setGuardando(true);
    setError(null);
    const url =
      modo === "nuevo" || !album
        ? "/api/agent/imagenes/albumes"
        : `/api/agent/imagenes/albumes/${album.id}`;
    const res = await fetch(url, {
      method: modo === "nuevo" || !album ? "POST" : "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nombre, cuando: cuando.trim() === "" ? null : cuando }),
    }).catch(() => null);
    if (!res?.ok) {
      setError(await mensajeDeError(res, "No se pudo guardar el álbum"));
      setGuardando(false);
      return;
    }
    setGuardando(false);
    onGuardado();
    onCerrar();
  }

  return (
    <dialog
      ref={dialogo}
      aria-label={titulo}
      onClose={alCerrar}
      className="w-[calc(100%-2rem)] max-w-md rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-overlay"
    >
      <h3 className="mb-4 font-semibold">{titulo}</h3>
      <form className="space-y-4" onSubmit={(e) => void guardar(e)}>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-nombre`}>Nombre</Label>
          <Input
            id={`${id}-nombre`}
            required
            maxLength={LIMITES_BANCO.nombre}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-cuando`}>Cuándo enviarlas</Label>
          <Textarea
            id={`${id}-cuando`}
            rows={3}
            maxLength={LIMITES_BANCO.cuando}
            value={cuando}
            onChange={(e) => setCuando(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">El agente lo lee para decidir cuándo mandarlas</p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={guardando} onClick={onCerrar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || nombre.trim() === ""}>
            Guardar
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** Un álbum: su cabecera con el interruptor «Enviar», «Editar» y «Borrar álbum». */
export function AlbumCard({
  album,
  onChanged,
}: {
  album: AlbumDto;
  limites: LimitesAlbum;
  onChanged: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = album.imagenes.length;

  async function cambiar(init: RequestInit, reserva: string) {
    setOcupado(true);
    setError(null);
    const res = await fetch(`/api/agent/imagenes/albumes/${album.id}`, init).catch(() => null);
    setOcupado(false);
    if (!res?.ok) {
      setError(await mensajeDeError(res, reserva));
      return;
    }
    onChanged();
  }

  function pausar(activo: boolean) {
    void cambiar(
      { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ activo }) },
      "No se pudo cambiar el álbum"
    );
  }

  function borrar() {
    const ok = window.confirm(`Se borran sus ${n} imágenes. Las ya enviadas siguen en sus chats.`);
    if (!ok) return;
    void cambiar({ method: "DELETE" }, "No se pudo borrar el álbum");
  }

  return (
    <section aria-label={`Álbum ${album.nombre}`} className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium">{album.nombre}</p>
          <p className={claseTexto}>{n} imágenes</p>
        </div>
        <Switch
          label="Enviar"
          checked={album.activo}
          disabled={ocupado}
          onCheckedChange={pausar}
        />
        <Button variant="ghost" size="sm" onClick={() => setEditando(true)}>
          <Pencil className="h-4 w-4" /> Editar
        </Button>
        <Button variant="ghost" size="sm" disabled={ocupado} onClick={borrar}>
          <Trash2 className="h-4 w-4" /> Borrar álbum
        </Button>
      </div>
      {album.cuando && <p className={claseTexto}>{album.cuando}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogoAlbum
        modo="editar"
        album={album}
        abierto={editando}
        onCerrar={() => setEditando(false)}
        onGuardado={onChanged}
      />
    </section>
  );
}
