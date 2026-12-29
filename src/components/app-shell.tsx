"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import type { Branding } from "@/lib/branding";
import type { Apariencia } from "@/lib/temas";
import type { ResolvedCommit } from "@/lib/version";
import { AppNav } from "@/components/app-nav";
import { BrandLogo } from "@/components/brand-mark";
import { cn } from "@/lib/utils";
import { esSoloProfesional } from "@/lib/auth/roles";
import { MantenerSesion } from "@/components/mantener-sesion";
import { BandaSinConexion } from "@/components/banda-sin-conexion";
import { TurnoPresencia } from "@/components/turno-presencia";
import { AtajosGlobales } from "@/components/atajos-globales";
import { VocabularioProvider } from "@/components/vocabulario";
import { VOCABULARIO_POR_DEFECTO, type Vocabulario } from "@/lib/vocabulario";

/**
 * Cascarón de la app en dos modos:
 *
 * - Escritorio (lg+): el panel lateral es una columna fija, como siempre.
 * - Móvil/tableta: el lateral sale de la izquierda como cajón sobre un velo,
 *   y arriba queda una barra azul marino con el hamburguesa y la marca. El
 *   cajón se cierra solo al navegar (el `pathname` cambia) y con Escape.
 *
 * La altura usa `100dvh` (no `100vh`) porque en el navegador móvil la barra de
 * direcciones se encoge al hacer scroll: con `vh` el compositor de la Bandeja
 * queda debajo del borde visible.
 */
export function AppShell({
  branding,
  userName,
  role,
  apariencia,
  commit,
  agenda = false,
  profesionales = false,
  pendientes = false,
  vocabulario = VOCABULARIO_POR_DEFECTO,
  kicker,
  aviso = null,
  children,
}: {
  branding: Branding;
  userName: string;
  role: string;
  apariencia: Apariencia;
  /** Commit resuelto en el servidor, con su procedencia (ver `resolveCommit`). */
  commit?: ResolvedCommit;
  /** 015 — ¿esta instancia tiene agenda? Lo decide el servidor. */
  agenda?: boolean;
  /** 075 — ¿esta instancia agenda por profesional? Lo decide el servidor. */
  profesionales?: boolean;
  /** 075 — ¿corre el modo por profesional (bandera e interruptor)? «Citas» lleva el contador de pendientes. */
  pendientes?: boolean;
  /** 075 — Las palabras del negocio (Doctor, Consultorio…), para las pantallas. */
  vocabulario?: Vocabulario;
  /** 028 — La etiqueta bajo el logo (`navKicker`). */
  kicker?: string;
  /**
   * Franja de aviso por encima de TODA la aplicación (#85).
   *
   * Va aquí y no dentro de una pantalla porque lo que anuncia no es de una
   * pantalla: es que el agente no puede contestar. Quien tiene ese problema
   * no está mirando Ajustes, está mirando su bandeja y preguntándose por qué
   * no responde nadie.
   */
  aviso?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const esBandeja = pathname === "/inbox" || pathname.startsWith("/inbox/");
  const [navOpen, setNavOpen] = useState(false);

  // Navegar = cerrar el cajón. Sin esto, tocar "Pipeline" deja el velo encima
  // de la pantalla recién cargada.
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  // 075 — Sin la bandera, las palabras son las de por defecto aunque el
  // negocio hubiera guardado otras.
  const palabras = profesionales ? vocabulario : VOCABULARIO_POR_DEFECTO;

  return (
    <VocabularioProvider value={palabras}>
      {/* 061 · D1 — El marco: en escritorio la app son tarjetas separadas sobre
          un fondo suave; en el teléfono la pantalla entera es la tarjeta. */}
      <div className="app-marco app-escala flex overflow-hidden lg:gap-[var(--hueco)] lg:p-[var(--hueco)]">
        {navOpen && (
          <button
            aria-label="Cerrar el menú"
            tabIndex={-1}
            onClick={() => setNavOpen(false)}
            className="fixed inset-0 z-40 bg-overlay lg:hidden"
          />
        )}

        <AppNav
          branding={branding}
          commit={commit}
          userName={userName}
          role={role}
          apariencia={apariencia}
          agenda={agenda}
          profesionales={profesionales}
          pendientes={pendientes}
          kicker={kicker}
          open={navOpen}
          onClose={() => setNavOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col bg-background lg:gap-[var(--hueco)] lg:bg-transparent">
          <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 border-b bg-background px-2 text-foreground lg:min-h-9 lg:border-0 lg:bg-transparent lg:px-0">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:hidden">
              <button
                onClick={() => setNavOpen(true)}
                aria-label="Abrir el menú"
                aria-expanded={navOpen}
                className="grid size-11 shrink-0 place-items-center rounded-md text-text-2 hover:bg-accent hover:text-foreground"
              >
                <Menu className="h-5 w-5" strokeWidth={1.8} />
              </button>
              <BrandLogo branding={branding} className="min-w-0 overflow-hidden [&>span:last-child]:truncate max-[399px]:[&>span:last-child]:sr-only" />
            </div>
            {/* 075 — La cuenta del doctor no atiende chats: no tiene turno. */}
            {!esSoloProfesional(role) && <TurnoPresencia />}
          </header>

          {aviso}
          {/* 077 — La sesión se renueva con el uso, y si venció lleva a iniciar sesión. */}
          <MantenerSesion />
          {/* 056 — El tiempo real caído se ve desde cualquier pantalla. */}
          <BandaSinConexion />
          {/* 055 — Ctrl+K y «?» desde cualquier pantalla. */}
          <AtajosGlobales agenda={agenda} profesionales={profesionales} role={role} />

          {/* La Bandeja trae sus propias tarjetas (lista, hilo, panel); el resto
              de las pantallas vive en una sola. */}
          <main
            className={cn(
              "min-h-0 min-w-0 flex-1 overflow-hidden bg-background",
              esBandeja ? "lg:bg-transparent" : "lg:tarjeta"
            )}
          >
            {children}
          </main>
        </div>
      </div>
    </VocabularioProvider>
  );
}
