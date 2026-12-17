import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContactPanel } from "@/components/inbox/contact-panel";
import type { ConversationDto } from "@/lib/types";

/**
 * 070 R06 — «No enviar recordatorios» en el panel del contacto: solo existe con
 * la agenda encendida, y no se deja tocar antes de saber cómo está guardado.
 * Lo que pasa al tocarlo lo prueba el guion E2E (`seccionContactoSinRecordatorios`).
 */

const HILO = {
  id: "cv_1",
  contact: { id: "ct_1", name: "Ana Pérez", phone: "573000000001", notes: null, stageName: null, archivedAt: null },
  aiEnabled: true,
  handoffAt: null,
  handoffReason: null,
} as unknown as ConversationDto;

const dibujar = (agendaActiva: boolean) =>
  renderToStaticMarkup(
    createElement(ContactPanel, {
      conversation: HILO,
      agendaActiva,
      onPatchConversation: async () => null,
      onClose: () => {},
    })
  );

const interruptor = (html: string) =>
  /<button[^>]*aria-label="No enviar recordatorios"[^>]*>/.exec(html)?.[0] ?? null;

describe("070 R06 panel del contacto: «No enviar recordatorios»", () => {
  it("con la agenda encendida hay un interruptor, sin poder tocarlo hasta cargar el contacto", () => {
    const boton = interruptor(dibujar(true));

    expect(boton).toContain('role="switch"');
    expect(boton).toContain('aria-checked="false"');
    // El atributo, no las clases: las del interruptor ya traen «disabled:…».
    expect(boton).toMatch(/\sdisabled=""/);
  });

  it("lo que aún no se ha leído no se muestra como si recibiera recordatorios", () => {
    const html = dibujar(true);

    expect(html).toContain("Cargando…");
    expect(html).not.toContain("Recibe los que tengas configurados");
  });

  it("junto al de la IA de la conversación", () => {
    const html = dibujar(true);

    expect(html.indexOf('aria-label="IA en esta conversación"')).toBeGreaterThan(-1);
    expect(html.indexOf('aria-label="No enviar recordatorios"')).toBeGreaterThan(
      html.indexOf('aria-label="IA en esta conversación"')
    );
  });

  it("con la agenda apagada no aparece", () => {
    expect(dibujar(false)).not.toContain("recordatorios");
  });
});
