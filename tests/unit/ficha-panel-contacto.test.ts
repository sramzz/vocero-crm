import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContactPanel } from "@/components/inbox/contact-panel";
import type { ConversationDto } from "@/lib/types";

/**
 * 072 — La ficha del panel del contacto no enseña ni deja guardar nada hasta
 * haber leído el contacto a la vista. Que el cambio de contacto de verdad no
 * arrastre la ficha del anterior lo prueba el guion E2E del panel.
 */

const HILO = {
  id: "cv_1",
  contact: { id: "ct_1", name: "Ana Pérez", phone: "573000000001", notes: null, stageName: null, archivedAt: null },
  aiEnabled: true,
  handoffAt: null,
  handoffReason: null,
} as unknown as ConversationDto;

/** Dibujado en el servidor no corren efectos: el panel se queda sin haber leído el contacto. */
function laFicha(): string {
  const html = renderToStaticMarkup(
    createElement(ContactPanel, {
      conversation: HILO,
      agendaActiva: false,
      onPatchConversation: async () => null,
      onClose: () => {},
    })
  );
  return /<section[^>]*aria-label="Ficha"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
}

describe("072 panel del contacto: la ficha", () => {
  it("072 mientras no se ha leído el contacto, la ficha dice «Cargando la ficha…»", () => {
    const ficha = laFicha();

    expect(ficha).toContain("Cargando la ficha…");
    expect(ficha).not.toContain("Todavía vacía");
  });

  it("072 la ficha no ofrece «Agregar» mientras carga", () => {
    expect(laFicha()).not.toContain("Agregar");
  });

  it("072 la bandeja monta un panel por contacto", () => {
    const cliente = readFileSync("src/components/inbox/inbox-client.tsx", "utf8");

    expect(cliente).toMatch(/<ContactPanel\s+key=\{selected\.contact\.id\}/);
  });
});
