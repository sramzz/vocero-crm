"use client";

import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Pencil, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  LIMITES_BANCO,
  avisoDeBorrarAlbum,
  cuentaDeImagenes,
  type AlbumDto,
  type ImagenDto,
} from "@/lib/banco-imagenes";
import { IMAGEN_ADJUNTA } from "@/lib/imagen-adjunta";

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
 * El motivo por el que una imagen ni se intenta subir, o `null` si pasa. La
 * regla de `IMAGEN_ADJUNTA` y los mismos textos que el servidor; así no se
 * sube lo que se va a rechazar.
 */
export function rechazoEnNavegador(file: { type: string; size: number }, maxBytes: number): string | null {
  // Un `type` vacío no se rechaza aquí: algunos navegadores no lo dan para una imagen válida y el
  // servidor decide por los bytes. Uno declarado y no admitido, sí.
  if (file.type !== "" && !IMAGEN_ADJUNTA.mimes.test(file.type)) return "Formato no admitido. Usa JPEG, PNG o WebP";
  if (file.size > maxBytes) return `La imagen pasa del límite de ${maxBytes / 1024 / 1024} MB de WhatsApp`;
  return null;
}

type Rechazo = { nombre: string; mensaje: string };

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

/**
 * Un álbum: su cabecera con el interruptor «Enviar», «Editar» y «Borrar
 * álbum», y la subida de imágenes (con el permiso marcado, una por una).
 */
export function AlbumCard({
  album,
  limites,
  onChanged,
}: {
  album: AlbumDto;
  limites: LimitesAlbum;
  onChanged: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permiso, setPermiso] = useState(false);
  const [subiendo, setSubiendo] = useState<{ i: number; n: number } | null>(null);
  const [rechazos, setRechazos] = useState<Rechazo[]>([]);
  const [avisoPermiso, setAvisoPermiso] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const subiendoYa = useRef(false);
  const profundidad = useRef(0);
  const n = album.imagenes.length;
  const lleno = n >= limites.imagenesPorAlbum;
  const sinSubida = !permiso || lleno || subiendo !== null;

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
    const ok = window.confirm(avisoDeBorrarAlbum(n));
    if (!ok) return;
    void cambiar({ method: "DELETE" }, "No se pudo borrar el álbum");
  }

  /** Una por una, en serie: la que el navegador o el servidor rechaza queda en la lista de rechazos. */
  async function subir(archivos: File[]) {
    if (archivos.length === 0 || subiendoYa.current) return;
    subiendoYa.current = true;
    setRechazos([]);
    const fallos: Rechazo[] = [];
    try {
      for (const [indice, archivo] of archivos.entries()) {
        setSubiendo({ i: indice + 1, n: archivos.length });
        const motivo = rechazoEnNavegador(archivo, limites.maxBytes);
        if (motivo) {
          fallos.push({ nombre: archivo.name, mensaje: motivo });
          continue;
        }
        const res = await fetch(`/api/agent/imagenes/albumes/${album.id}/imagenes?autorizo=1`, {
          method: "POST",
          headers: { "content-type": archivo.type || "application/octet-stream" },
          body: archivo,
        }).catch(() => null);
        if (!res?.ok) {
          fallos.push({ nombre: archivo.name, mensaje: await mensajeDeError(res, "No se pudo subir la imagen") });
        }
      }
    } finally {
      subiendoYa.current = false;
      setSubiendo(null);
      setRechazos(fallos);
      onChanged();
    }
  }

  const esArchivos = (e: DragEvent<HTMLElement>) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <section
      aria-label={`Álbum ${album.nombre}`}
      className={`space-y-3 rounded-md border p-3 ${arrastrando ? "border-brand bg-brand-tint" : ""}`}
      onDragEnter={(e) => {
        if (!esArchivos(e)) return;
        e.preventDefault();
        profundidad.current++;
        if (!editando) setArrastrando(true);
      }}
      onDragOver={(e) => {
        if (!esArchivos(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!esArchivos(e)) return;
        profundidad.current = Math.max(0, profundidad.current - 1);
        if (profundidad.current === 0) setArrastrando(false);
      }}
      onDrop={(e) => {
        if (!esArchivos(e)) return;
        e.preventDefault();
        profundidad.current = 0;
        setArrastrando(false);
        if (editando) return;
        if (!permiso) {
          setAvisoPermiso(true);
          return;
        }
        void subir(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium">{album.nombre}</p>
          <p className={claseTexto}>{cuentaDeImagenes(n)}</p>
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

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={permiso}
            onChange={(e) => {
              setPermiso(e.target.checked);
              if (e.target.checked) setAvisoPermiso(false);
            }}
          />
          Tengo permiso para compartir estas imágenes con clientes
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={sinSubida}
            onClick={() => entrada.current?.click()}
          >
            <Upload className="h-4 w-4" /> Subir imágenes
          </Button>
          {lleno && <p className={claseTexto}>Llegaste a 30</p>}
          {subiendo && (
            <p role="status" className={claseTexto}>
              Subiendo {subiendo.i} de {subiendo.n}…
            </p>
          )}
          <input
            ref={entrada}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            disabled={sinSubida}
            onChange={(e) => {
              const archivos = Array.from(e.target.files ?? []);
              e.target.value = "";
              void subir(archivos);
            }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          JPEG, PNG o WebP, hasta 5 MB. Mejor si pesan menos de 500 KB.
        </p>
        {avisoPermiso && (
          <p role="alert" className="text-sm text-destructive">
            Marca primero que tienes permiso para compartirlas.
          </p>
        )}
        {rechazos.length > 0 && (
          <ul aria-label="Imágenes rechazadas" className="space-y-1 text-sm text-destructive">
            {rechazos.map((r, indice) => (
              <li key={`${indice}-${r.nombre}`}>
                {r.nombre} — {r.mensaje}
              </li>
            ))}
          </ul>
        )}
      </div>

      {n > 0 && (
        <ul aria-label="Imágenes del álbum" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {album.imagenes.map((imagen, indice) => (
            <Miniatura
              key={imagen.id}
              imagen={imagen}
              posicion={indice + 1}
              total={n}
              onChanged={onChanged}
            />
          ))}
        </ul>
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

/**
 * Una imagen de la rejilla: la miniatura (desde el CRM, `loading="lazy"`), su
 * pie —se guarda al salir del campo o con Enter, y solo si cambió— y los
 * botones de icono para subirla o bajarla de lugar y borrarla.
 */
function Miniatura({
  imagen,
  posicion,
  total,
  onChanged,
}: {
  imagen: ImagenDto;
  posicion: number;
  total: number;
  onChanged: () => void;
}) {
  const [pie, setPie] = useState(imagen.pie ?? "");
  const [ocupada, setOcupada] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Lo último que se mandó a guardar: salir del campo tras Enter no repite el PATCH.
  const guardado = useRef(imagen.pie ?? "");

  async function llamar(init: RequestInit, reserva: string): Promise<boolean> {
    setError(null);
    const res = await fetch(`/api/agent/imagenes/${imagen.id}`, init).catch(() => null);
    if (!res?.ok) {
      setError(await mensajeDeError(res, reserva));
      return false;
    }
    onChanged();
    return true;
  }

  async function guardarPie() {
    if (pie === guardado.current) return;
    const anterior = guardado.current;
    guardado.current = pie;
    const ok = await llamar(
      { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ pie }) },
      "No se pudo guardar el pie"
    );
    if (!ok) guardado.current = anterior;
  }

  async function mover(direccion: "arriba" | "abajo") {
    setOcupada(true);
    await llamar(
      { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ mover: direccion }) },
      "No se pudo cambiar el orden"
    );
    setOcupada(false);
  }

  async function borrar() {
    if (!window.confirm("Se borra del banco. Las ya enviadas siguen en sus chats.")) return;
    setOcupada(true);
    await llamar({ method: "DELETE" }, "No se pudo borrar la imagen");
    setOcupada(false);
  }

  return (
    <li className="space-y-1.5">
      {/* eslint-disable-next-line @next/next/no-img-element -- el binario sale del CRM con la sesión; next/image no aporta aquí */}
      <img
        src={`/api/agent/imagenes/${imagen.id}/archivo`}
        loading="lazy"
        alt={imagen.pie || `Imagen ${posicion}`}
        className="aspect-square w-full rounded-md object-cover"
      />
      <Input
        aria-label={`Pie de la imagen ${posicion}`}
        maxLength={LIMITES_BANCO.pie}
        value={pie}
        onChange={(e) => setPie(e.target.value)}
        onBlur={() => void guardarPie()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void guardarPie();
          }
        }}
      />
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Subir en el orden"
          disabled={ocupada || posicion === 1}
          onClick={() => void mover("arriba")}
        >
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Bajar en el orden"
          disabled={ocupada || posicion === total}
          onClick={() => void mover("abajo")}
        >
          <ArrowDown className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Borrar imagen" disabled={ocupada} onClick={() => void borrar()}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
