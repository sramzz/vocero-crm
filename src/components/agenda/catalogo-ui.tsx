"use client";

import { useEffect, useRef } from "react";

/**
 * 075 — Lo que comparten las tres pantallas del catálogo de Ajustes
 * (Doctores, Consultorios, Tipos de cita): una petición que no lanza y un
 * diálogo nativo con nombre accesible, cierre con Esc y el foco de vuelta al
 * botón que lo abrió.
 */

export type RespuestaCatalogo<T> =
  | { ok: true; status: number; json: T }
  | {
      ok: false;
      status: number;
      /** `error.code` de la respuesta, si la hay. */
      code: string | null;
      /** El mensaje del servidor, o el de respaldo si no hubo respuesta. */
      message: string;
      /** El cuerpo entero (p. ej. `{ citas: 3 }` en un `409 con_citas`). */
      json: Record<string, unknown> | null;
    };

/** `fetch` que nunca lanza: un fallo de red es una respuesta `ok: false`. */
export async function pedir<T = unknown>(
  ruta: string,
  metodo: "GET" | "POST" | "PATCH" | "PUT" | "DELETE" = "GET",
  cuerpo?: object,
  mensaje = "No se pudo completar la acción"
): Promise<RespuestaCatalogo<T>> {
  try {
    const respuesta = await fetch(ruta, {
      method: metodo,
      headers: cuerpo ? { "content-type": "application/json" } : undefined,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const json: unknown = await respuesta.json().catch(() => null);
    if (respuesta.ok) return { ok: true, status: respuesta.status, json: json as T };
    const crudo = typeof json === "object" && json !== null ? (json as Record<string, unknown>) : null;
    const error = crudo?.error as { code?: unknown; message?: unknown } | undefined;
    return {
      ok: false,
      status: respuesta.status,
      code: typeof error?.code === "string" ? error.code : null,
      message: typeof error?.message === "string" && error.message ? error.message : mensaje,
      json: crudo,
    };
  } catch {
    return { ok: false, status: 0, code: null, message: mensaje, json: null };
  }
}

/**
 * `<dialog>` nativo: `role="dialog"` con nombre, `Escape` lo cierra y, al
 * cerrar, el foco vuelve al elemento que lo tenía al abrir. El contenido solo
 * se monta mientras está abierto: cada apertura parte de un formulario limpio.
 */
export function Dialogo({
  abierto,
  nombre,
  onCerrar,
  children,
}: {
  abierto: boolean;
  /** Su nombre accesible. */
  nombre: string;
  onCerrar: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const abridor = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (abierto && !dialogo.open) {
      abridor.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialogo.showModal();
    } else if (!abierto && dialogo.open) {
      dialogo.close();
    }
  }, [abierto]);

  return (
    <dialog
      ref={ref}
      aria-label={nombre}
      onClose={(e) => {
        // El evento llega después de cerrarse: si ya se volvió a abrir, es el
        // de antes y cerraría el que se acaba de abrir.
        if (e.currentTarget.open) return;
        onCerrar();
        abridor.current?.focus();
      }}
      className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-overlay"
    >
      {abierto ? children : null}
    </dialog>
  );
}
