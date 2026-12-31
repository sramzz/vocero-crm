"use client";

import { useId } from "react";
import { camposDePlantilla, vistaPrevia } from "@/lib/templates";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * 081 · P — Los huecos de una plantilla con su nombre y, debajo, el mensaje
 * como lo leerá la persona. Lo usan Contactos («Escribir primero») y la
 * Bandeja (ventana cerrada).
 *
 * Es controlado: quien lo usa guarda `valores` y los reinicia con
 * `valoresIniciales` al cambiar de plantilla. El botón de enviar también es
 * suyo, con `faltantes` para saber si puede.
 */
export function PlantillaCampos({
  body,
  valores,
  onValores,
}: {
  body: string;
  valores: string[];
  onValores: (valores: string[]) => void;
}) {
  const id = useId();
  const campos = camposDePlantilla(body);

  return (
    <div className="space-y-3">
      {campos.map((c, i) => (
        <div key={c.n} className="space-y-1.5">
          <Label htmlFor={`${id}-${c.n}`}>{c.etiqueta}</Label>
          <Input
            id={`${id}-${c.n}`}
            aria-label={c.etiqueta}
            aria-describedby={c.pista ? `${id}-${c.n}-pista` : undefined}
            value={valores[i] ?? ""}
            onChange={(e) =>
              onValores(campos.map((_, j) => (j === i ? e.target.value : (valores[j] ?? ""))))
            }
          />
          {c.pista && (
            <p id={`${id}-${c.n}-pista`} className="text-xs text-text-3">
              {c.pista}
            </p>
          )}
        </div>
      ))}

      <section aria-label="Así lo leerá la persona" className="space-y-1.5">
        <p className="text-xs font-medium text-text-2">Así lo leerá la persona</p>
        <div
          data-vista-previa
          className="whitespace-pre-wrap break-words rounded-md border bg-subtle px-3 py-2 text-[13px]"
        >
          {vistaPrevia(body, valores, campos).map((t, i) =>
            t.tipo === "texto" ? (
              <span key={i}>{t.texto}</span>
            ) : t.tipo === "valor" ? (
              <strong key={i}>{t.texto}</strong>
            ) : (
              <span
                key={i}
                data-falta={t.n}
                className="rounded border border-dashed border-text-3 px-1 text-text-3"
              >
                {t.etiqueta}
              </span>
            )
          )}
        </div>
        <p className="text-xs text-text-3">
          Se muestra el texto del mensaje. Si la plantilla tiene encabezado, pie o botones en Meta,
          también le llegan.
        </p>
      </section>
    </div>
  );
}
