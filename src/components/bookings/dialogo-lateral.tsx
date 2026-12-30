"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 080 — El `<dialog>` de la semana (plan § 8.3): en 1024 px o más ocupa el lugar
 * del riel, sin tapar la rejilla (`show()`); en menos es una hoja con fondo
 * (`showModal()`, y el navegador atrapa el foco): lateral, o inferior en un celular. Esc lo cierra en los dos.
 *
 * El foco inicial va a lo marcado con `data-foco-inicial`. A dónde vuelve al
 * cerrar lo decide quien lo abre.
 */
export function DialogoLateral({
  titulo,
  panel,
  debajo = false,
  onCerrar,
  children,
}: {
  titulo: string;
  /** La marca para los guiones: `data-panel`. */
  panel: string;
  /** Hay algo abierto encima: Esc es suyo. */
  debajo?: boolean;
  onCerrar: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  const cede = useRef(debajo);
  cede.current = debajo;

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    const ancha = window.matchMedia("(min-width: 1024px)");
    const abrir = () => {
      if (dialogo.open) dialogo.close();
      if (ancha.matches) dialogo.show();
      else dialogo.showModal();
      dialogo.querySelector<HTMLElement>("[data-foco-inicial]")?.focus();
    };
    // Sin fondo, el navegador no cierra con Esc. `preventDefault` avisa a los
    // demás de que esa pulsación ya se usó: no quita también el foco del riel.
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !ancha.matches || cede.current) return;
      e.preventDefault();
      cerrar.current();
    };
    abrir();
    ancha.addEventListener("change", abrir);
    window.addEventListener("keydown", alPulsar);
    return () => {
      ancha.removeEventListener("change", abrir);
      window.removeEventListener("keydown", alPulsar);
      dialogo.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={titulo}
      data-panel={panel}
      onCancel={(e) => {
        e.preventDefault();
        onCerrar();
      }}
      className={cn(
        "overflow-y-auto border bg-card text-foreground backdrop:bg-overlay",
        // Hoja inferior, hoja lateral y, desde 1024 px, el sitio del riel.
        "m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-lg shadow-xl",
        "sm:ml-auto sm:mt-0 sm:h-dvh sm:max-h-none sm:w-96 sm:rounded-none",
        "lg:static lg:m-0 lg:h-full lg:w-full lg:rounded-lg lg:shadow-none"
      )}
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-card px-3 py-2.5">
        <h3 className="font-semibold">{titulo}</h3>
        <Button type="button" size="sm" variant="ghost" onClick={onCerrar}>
          Cerrar
        </Button>
      </header>
      {children}
    </dialog>
  );
}
