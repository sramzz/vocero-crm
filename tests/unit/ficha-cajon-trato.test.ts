import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LeadDrawer } from "@/components/pipeline/lead-drawer";
import type { BoardLead } from "@/components/pipeline/pipeline-client";

/**
 * 072 — El cajón del trato no enseña ni deja guardar la ficha hasta haber leído
 * el contacto a la vista. Que el cambio de trato de verdad no arrastre la ficha
 * del anterior lo prueba el guion E2E del panel.
 */

const LEAD = {
  id: "ld_1",
  stageId: "st_1",
  position: 0,
  lastActivityAt: "2026-12-19T12:00:00.000Z",
  contact: { id: "ct_1", name: "Ana Pérez", phone: "573000000001" },
  conversationId: "cv_1",
  amountCents: null,
  currency: null,
  priority: null,
} as unknown as BoardLead;

describe("072 cajón del trato: la ficha", () => {
  it("072 el cajón dice «Cargando la ficha…» hasta leer el contacto", () => {
    // Dibujado en el servidor no corren efectos: el cajón no ha leído nada.
    const html = renderToStaticMarkup(
      createElement(LeadDrawer, {
        lead: LEAD,
        stages: [],
        currency: "MXN",
        onClose: () => {},
        onMoveStage: () => {},
        onAmount: () => {},
        onPriority: () => {},
        onFallo: () => {},
      })
    );

    expect(html).toContain("Trato de Ana Pérez");
    expect(html).toContain("Cargando la ficha…");
    expect(html).not.toContain("Todavía vacía");
  });

  it("072 el tablero monta un cajón por contacto", () => {
    const tablero = readFileSync("src/components/pipeline/pipeline-client.tsx", "utf8");

    expect(tablero).toMatch(/<LeadDrawer\s+key=\{abierto\.contact\.id\}/);
  });
});
