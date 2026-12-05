import { describe, expect, it } from "vitest";
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { clasificarFalloEnvio } from "@/server/recordatorios/fallos";
import { TemplateError } from "@/server/whatsapp/templates";

/**
 * 070 — Qué hacer con un envío que falló (plan §6). La pregunta que decide es
 * si el mensaje pudo haber salido: ante la duda no se repite.
 */

describe("070 clasificación de fallos de envío", () => {
  it.each([
    ["SendError not_connected", new SendError("not_connected", "x")],
    ["SendError reconnect_required", new SendError("reconnect_required", "x")],
    ["TemplateError not_connected", new TemplateError("not_connected", "x")],
    ["TemplateError reconnect_required", new TemplateError("reconnect_required", "x")],
  ])("no llegó a Meta y se arregla reconectando: %s ⇒ reintentar", (_caso, err) => {
    expect(clasificarFalloEnvio(err)).toBe("reintentar");
  });

  it.each([
    ["SendError meta_error", new SendError("meta_error", "x")],
    ["SendError sandbox_violation", new SendError("sandbox_violation", "x")],
    ["TemplateError invalid", new TemplateError("invalid", "x")],
    ["TemplateError not_found", new TemplateError("not_found", "x")],
    ["TemplateError meta_error", new TemplateError("meta_error", "x")],
    ["EscrituraHiloError", new EscrituraHiloError(403, "forbidden", "x")],
  ])("no salió y repetir no ayuda: %s ⇒ fallido", (_caso, err) => {
    expect(clasificarFalloEnvio(err)).toBe("fallido");
  });

  it.each([
    ["SendError meta_unavailable", new SendError("meta_unavailable", "x")],
    ["TemplateError meta_unavailable", new TemplateError("meta_unavailable", "x")],
    ["un código sin fila propia", new SendError("upload_failed", "x")],
    ["Error cualquiera", new Error("x")],
    ["un objeto que solo parece de envío", { code: "not_connected" }],
    ["undefined", undefined],
  ])("pudo haber salido: %s ⇒ incierto", (_caso, err) => {
    expect(clasificarFalloEnvio(err)).toBe("incierto");
  });
});
