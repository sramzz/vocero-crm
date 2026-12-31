"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Inbox } from "lucide-react";
import {
  ACCENT_PRESETS,
  DEFAULT_BRANDING,
  isValidHex,
  resolveAccentSet,
  type AccentSet,
} from "@/lib/branding";
import { cn } from "@/lib/utils";
import { useResolvedTheme } from "@/components/use-theme";
import { navItemClass } from "@/components/app-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Los tokens del acento, para sobreescribirlos SOLO dentro de la muestra. */
function accentVars(s: AccentSet): React.CSSProperties {
  return {
    "--accent": s.accent,
    "--accent-hover": s.hover,
    "--accent-soft": s.soft,
    "--accent-tint": s.tint,
    "--accent-text": s.text,
    "--accent-fg": s.fg,
  } as React.CSSProperties;
}

/**
 * 081 · M — El color de acento de la marca, en Apariencia. A diferencia del
 * tema, es del negocio entero: por eso lleva botón y solo la ve quien puede
 * cambiar la marca. Hasta guardar, lo único que cambia es la muestra.
 */
export function AcentoCard({
  inicial,
}: {
  /** El hex guardado. */
  inicial: string;
}) {
  const router = useRouter();
  const mode = useResolvedTheme();
  const [accent, setAccent] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const elegido = accent.toLowerCase();
  const esDeLista = elegido in ACCENT_PRESETS;
  // Como se verá en el tema activo: en uno oscuro el color se aclara.
  const muestra = resolveAccentSet(accent, mode);

  function elegir(hex: string) {
    setAccent(hex);
    setGuardado(false);
    setError(null);
  }

  async function guardar() {
    setGuardando(true);
    setGuardado(false);
    setError(null);
    const res = await fetch("/api/settings/branding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accent }),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo guardar. Revisa la conexión.");
      return;
    }
    setGuardado(true);
    // El layout raíz inyecta el acento: con esto toda la app toma el nuevo.
    router.refresh();
  }

  const pastilla =
    "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Color de acento</CardTitle>
        <CardDescription>
          El color de los botones, los enlaces y lo seleccionado. Es el mismo para todo el equipo y
          para la pantalla de inicio de sesión.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(ACCENT_PRESETS).map(([hex, preset]) => (
            <button
              key={hex}
              type="button"
              aria-pressed={elegido === hex}
              onClick={() => elegir(hex)}
              className={cn(
                pastilla,
                elegido === hex
                  ? "border-text-2 bg-secondary"
                  : "border-border-strong hover:bg-accent"
              )}
            >
              <span
                aria-hidden
                className="h-4 w-4 rounded-full"
                style={{ background: resolveAccentSet(hex, mode).accent }}
              />
              {preset.label}
            </button>
          ))}
          <label
            className={cn(
              pastilla,
              "cursor-pointer",
              !esDeLista ? "border-text-2 bg-secondary" : "border-border-strong hover:bg-accent"
            )}
          >
            <input
              type="color"
              value={isValidHex(accent) ? accent : DEFAULT_BRANDING.accent}
              onChange={(e) => elegir(e.target.value)}
              className="h-4 w-4 cursor-pointer appearance-none border-0 bg-transparent p-0"
            />
            Personalizado
          </label>
        </div>
        <p className="text-xs text-text-3">
          Con un color personalizado, los tonos derivados (hover, fondos suaves) se calculan solos y
          se ajusta el contraste.
        </p>

        <section
          aria-label="Muestra del color"
          style={accentVars(muestra)}
          className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-md border border-border-strong bg-background p-4"
        >
          <span className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg shadow-sm">
            Botón de ejemplo
          </span>
          <span className="text-[13px] font-medium text-brand-text underline underline-offset-2">
            Enlace de ejemplo
          </span>
          <span className={cn(navItemClass(true), "w-44")}>
            <Inbox className="h-[17px] w-[17px] text-brand" strokeWidth={1.8} aria-hidden />
            <span className="flex-1">Bandeja</span>
          </span>
        </section>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {guardado && (
          <p role="status" className="text-sm text-success-text">
            Color guardado ✓
          </p>
        )}
        <Button disabled={guardando} onClick={() => void guardar()}>
          {guardando ? "Guardando…" : "Guardar color"}
        </Button>
      </CardContent>
    </Card>
  );
}
