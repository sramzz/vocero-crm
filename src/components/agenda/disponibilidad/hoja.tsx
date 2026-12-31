"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/** Cada tamaño lleva su cadena entera: las clases `lg:` de `normal` le ganarían al ancho de `amplio`. */
const CLASES = {
  /** Al lado del calendario en pantallas anchas; encima en las medianas; en el teléfono, una hoja abajo que deja tocar los días (078 · L9). */
  normal:
    "fixed inset-x-0 bottom-0 z-50 flex max-h-[65dvh] flex-col rounded-t-lg border-t bg-popover pb-[env(safe-area-inset-bottom)] shadow-pop focus:outline-none min-[800px]:left-auto min-[800px]:top-0 min-[800px]:max-h-none min-[800px]:w-[380px] min-[800px]:rounded-none min-[800px]:border-l min-[800px]:border-t-0 lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none",
  /** 081 · K1 — Pantalla completa en el teléfono; encima del borde derecho hasta 1279 px; al lado del calendario desde 1280. */
  amplio:
    "fixed inset-0 z-50 flex flex-col bg-popover pb-[env(safe-area-inset-bottom)] shadow-pop focus:outline-none min-[800px]:left-auto min-[800px]:w-[460px] min-[800px]:border-l xl:static xl:z-auto xl:min-h-0 xl:shrink-0 xl:shadow-none",
};

/**
 * 081 — La hoja lateral de «Disponibilidad»: el formulario de fechas y el
 * horario de la semana. Pone a sus hijos en la columna sin zona de
 * desplazamiento: cada contenido trae la suya.
 */
export function Hoja({
  titulo,
  subtitulo,
  onCerrar,
  tamano = "normal",
  children,
}: {
  titulo: string;
  subtitulo: string;
  onCerrar: () => void;
  tamano?: keyof typeof CLASES;
  children: React.ReactNode;
}) {
  const raiz = useRef<HTMLElement>(null);
  // Al abrirse recibe el foco, para que se lea qué se abrió.
  useEffect(() => raiz.current?.focus(), []);
  return (
    <aside
      ref={raiz}
      role="dialog"
      aria-modal="false"
      aria-label={titulo}
      tabIndex={-1}
      className={CLASES[tamano]}
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight">{titulo}</h2>
          <p className="truncate text-xs text-text-2">{subtitulo}</p>
        </div>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onCerrar}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-text-2 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>
      {children}
    </aside>
  );
}
