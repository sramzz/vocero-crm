/**
 * 070 — Qué hacer cuando un recordatorio o aviso no se pudo enviar (plan §6).
 * Pura: solo mira el error.
 *
 * Una vez como máximo: se reintenta únicamente lo que seguro no llegó a Meta.
 */
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { TemplateError } from "@/server/whatsapp/templates";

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
