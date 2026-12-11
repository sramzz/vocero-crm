"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  armarBloques,
  informeEnTexto,
  type Bloque,
  type Diagnostico,
  type Tono,
} from "@/lib/revisar-meta";

/**
 * 074 — «Revisar la conexión con Meta»: le pregunta a Meta, sin cambiar nada,
 * por dónde llegan los mensajes, si se puede enviar, si están las plantillas
 * y cómo va el nombre para mostrar.
 *
 * NO revisa al abrir la pantalla: cada revisión son más de diez llamadas a
 * Meta y cuenta para el límite de la ruta. Solo el botón. Los textos salen de
 * `src/lib/revisar-meta.ts`; aquí no se escribe ninguno suelto salvo los de
 * la propia tarjeta (título, campo y botones).
 */

const ESTILO: Record<Tono, { caja: string; texto: string; Icono: typeof Info }> = {
  exito: {
    caja: "border-success-soft bg-success-tint",
    texto: "text-success-text",
    Icono: CheckCircle2,
  },
  aviso: {
    caja: "border-warning-soft bg-warning-tint",
    texto: "text-warning-text",
    Icono: AlertTriangle,
  },
  peligro: {
    caja: "border-danger-soft bg-danger-tint",
    texto: "text-danger-text",
    Icono: AlertTriangle,
  },
  apagado: {
    caja: "border-border bg-muted",
    texto: "text-muted-foreground",
    Icono: Info,
  },
};

export function RevisarMetaCard() {
  const [cuenta, setCuenta] = useState("");
  const [revisando, setRevisando] = useState(false);
  const [diag, setDiag] = useState<Diagnostico | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function revisar() {
    setRevisando(true);
    try {
      const res = await fetch(
        "/api/settings/whatsapp/revisar" + (cuenta ? "?cuenta=" + cuenta : "")
      );
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        setDiag(json as Diagnostico);
        setError(null);
      } else {
        setError(json?.error?.message ?? "Sin conexión con el servidor.");
      }
    } catch {
      setError("Sin conexión con el servidor.");
    } finally {
      setRevisando(false);
    }
  }

  function copiar() {
    if (!diag) return;
    void navigator.clipboard
      .writeText(informeEnTexto(diag, horaDe(diag)))
      .then(() => {
        setCopiado(true);
        setTimeout(() => setCopiado(false), 1500);
      })
      .catch(() => {});
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Revisar la conexión con Meta</CardTitle>
        <CardDescription>
          Pregunta a Meta, sin cambiar nada, por dónde llegan los mensajes, si se
          puede enviar, si están las plantillas y cómo va el nombre para mostrar
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="revisar-meta-cuenta">Otra cuenta (opcional)</Label>
            <Input
              id="revisar-meta-cuenta"
              inputMode="numeric"
              autoComplete="off"
              placeholder="ID de otra Cuenta de mensajes"
              value={cuenta}
              onChange={(e) => setCuenta(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <Button disabled={revisando} onClick={() => void revisar()}>
            {revisando ? "Revisando…" : "Revisar ahora"}
          </Button>
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}

        {diag && (
          <div className="space-y-3">
            {armarBloques(diag, "pantalla").map((b) => (
              <BloqueRevisado key={b.clave} bloque={b} />
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs text-muted-foreground">Revisado a las {horaDe(diag)}</p>
              <Button variant="outline" size="sm" onClick={copiar}>
                <Copy className="h-3.5 w-3.5" aria-hidden />
                {copiado ? "Copiado ✓" : "Copiar informe"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function horaDe(d: Diagnostico): string {
  return new Date(d.revisadoEn).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
}

function BloqueRevisado({ bloque }: { bloque: Bloque }) {
  const { caja, texto, Icono } = ESTILO[bloque.tono];
  const nombre = bloque.clave === "nombre";
  return (
    <section aria-label={bloque.titulo} className={cn("min-w-0 rounded-lg border p-3", caja)}>
      <div className="flex items-start gap-2">
        <Icono className={cn("mt-0.5 h-4 w-4 shrink-0", texto)} aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {bloque.titulo}
          </h3>
          <p className={cn("text-sm font-medium [overflow-wrap:anywhere]", texto)}>
            {bloque.frase}
            {bloque.etiqueta && (
              <>
                {" — "}
                <span className="font-semibold">{bloque.etiqueta}</span>
              </>
            )}
            {bloque.nuevo && <span className="font-normal">{`; ${bloque.nuevo}`}</span>}
          </p>
          {bloque.nota && <p className="text-xs text-muted-foreground">{bloque.nota}</p>}
          {bloque.filas.length > 0 && (
            <ul
              className={cn(
                "space-y-1 text-xs text-foreground [overflow-wrap:anywhere]",
                nombre && "text-muted-foreground"
              )}
            >
              {bloque.filas.map((fila, i) => (
                <li key={i}>
                  {fila.map((p, j) =>
                    p.meta ? (
                      <span key={j} lang="en">
                        {p.texto}
                      </span>
                    ) : (
                      <span key={j}>{p.texto}</span>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
