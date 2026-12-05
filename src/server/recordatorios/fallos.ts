/**
 * 070 — Qué hacer cuando un recordatorio o aviso no se pudo enviar (plan §6) y
 * cómo se lee uno que Meta rechazó después. Puras.
 *
 * Una vez como máximo: se reintenta únicamente lo que seguro no llegó a Meta.
 */
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { TemplateError } from "@/server/whatsapp/templates";
import type { EstadoEnvio } from "./tipos";

export function clasificarFalloEnvio(err: unknown): "reintentar" | "fallido" | "incierto" {
  // Nuestro propio candado del hilo lo frenó antes de salir.
  if (err instanceof EscrituraHiloError) return "fallido";

  if (err instanceof SendError || err instanceof TemplateError) {
    switch (err.code) {
      // No llegó a Meta y se arregla reconectando.
      case "not_connected":
      case "reconnect_required":
        return "reintentar";
      // Meta lo rechazó o nuestra validación lo frenó: repetir no ayuda.
      case "meta_error":
      case "invalid":
      case "not_found":
      case "sandbox_violation":
        return "fallido";
    }
  }

  // Red, 5xx o algo que no conocemos: pudo haber salido.
  return "incierto";
}

/**
 * ADR-003: Meta puede rechazar un mensaje después de haberlo aceptado. La fila
 * no se reescribe ni se reintenta: se lee fallida. `estadoDelMensaje` es el de
 * su mensaje en el hilo, o `null` si no tiene.
 *
 * También se lee fallida una fila `enviado` con motivo `meta_error`: el
 * `failed` de Meta llegó (y la cerró `fallido`) antes de que el envío anotara
 * `enviado`, que no toca el motivo. Solo `meta_error`: `enviado` con
 * `sin_confirmacion` es legítimo (el lease la cerró y el envío terminó después).
 */
export function comoQuedo<E extends { estado: EstadoEnvio; motivo: string | null }>(
  envio: E,
  estadoDelMensaje: string | null
): E {
  if (envio.estado !== "enviado") return envio;
  if (estadoDelMensaje !== "failed" && envio.motivo !== "meta_error") return envio;
  return { ...envio, estado: "fallido", motivo: "meta_error" };
}
