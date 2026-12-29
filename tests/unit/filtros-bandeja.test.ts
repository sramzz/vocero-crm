import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enColaSinAsignar, etiquetaVence, POR_VENCER_MS, porVencer } from "@/lib/filtros-bandeja";

/** 052 — El filtro «Por vencer» y el aviso «Vence en…» de la fila. */

const H = 3_600_000;
const c = (windowOpen: boolean, windowRemainingMs: number) => ({ windowOpen, windowRemainingMs });

describe("por vencer", () => {
  it("ventana abierta con 2 h o menos", () => {
    expect(porVencer(c(true, 90 * 60_000))).toBe(true);
    expect(porVencer(c(true, POR_VENCER_MS))).toBe(true);
    expect(porVencer(c(true, POR_VENCER_MS + 1))).toBe(false);
    expect(porVencer(c(true, 23 * H))).toBe(false);
  });

  it("una ventana ya cerrada no está «por vencer»", () => {
    expect(porVencer(c(false, 0))).toBe(false);
    expect(porVencer(c(true, 0))).toBe(false);
  });
});

describe("el chip «Vence en…»", () => {
  it("horas y minutos, sin ceros de más", () => {
    expect(etiquetaVence(80 * 60_000)).toBe("Vence en 1 h 20 min");
    expect(etiquetaVence(2 * H)).toBe("Vence en 2 h");
    expect(etiquetaVence(45 * 60_000 + 30_000)).toBe("Vence en 45 min");
    expect(etiquetaVence(20_000)).toBe("Vence en menos de 1 min");
  });
});

/** 068/077 — «Sin asignar»: la regla de hoy, caso por caso. Si algún día cambia, que sea queriendo. */
describe("«Sin asignar»", () => {
  type Hilo = Parameters<typeof enColaSinAsignar>[0];
  const base: Hilo = {
    tramo: { sedeId: "sd_1", phoneNumberId: null },
    soloHistorial: false,
    trabajo: null,
    aiEnabled: true,
    handoffAt: null,
    lastMessageAt: "2026-12-28T10:00:00.000Z",
  };
  const enRecepcion: Partial<Hilo> = { tramo: { sedeId: null, phoneNumberId: "pn_1" } };

  it.each<[caso: string, cambia: Partial<Hilo>, entra: boolean, puedeRecepcion?: boolean]>([
    ["la atiende la IA", {}, true],
    ["en cola sin persona", { trabajo: { estado: "cola", propio: false } }, true],
    ["en espera sin persona", { trabajo: { estado: "espera", propio: false } }, true],
    ["en atención", { trabajo: { estado: "atencion", propio: false } }, false],
    ["con responsable", { trabajo: { estado: "cola", propio: false, responsable: "u_1" } }, false],
    ["propia", { trabajo: { estado: "cola", propio: true } }, false],
    ["finalizada, IA apagada", { trabajo: { estado: "finalizado", propio: false }, aiEnabled: false }, false],
    [
      "finalizada y traspasada",
      { trabajo: { estado: "finalizado", propio: false }, handoffAt: "2026-12-28T09:00:00.000Z" },
      false,
    ],
    ["finalizada, la IA la retomó", { trabajo: { estado: "finalizado", propio: false } }, true],
    ["sin tramo", { tramo: null }, false],
    ["solo historial", { soloHistorial: true }, false],
    ["sin mensajes", { lastMessageAt: null }, false],
    ["en Recepción sin permiso", enRecepcion, false],
    ["en Recepción con permiso", enRecepcion, true, true],
  ])("077 B2 qué entra en «Sin asignar»: %s", (_caso, cambia, entra, puedeRecepcion = false) => {
    expect(enColaSinAsignar({ ...base, ...cambia }, puedeRecepcion)).toBe(entra);
  });

  it("077 B1 el texto bajo «Sin asignar» dice qué muestra", () => {
    const fuente = readFileSync("src/components/inbox/conversation-list.tsx", "utf8");
    expect(fuente).toContain(
      "Conversaciones abiertas sin una persona asignada. Incluye las que atiende la IA; no las finalizadas."
    );
    expect(fuente).toContain("No hay conversaciones abiertas sin una persona asignada.");
    expect(fuente).not.toContain("sin responsable humano");
    expect(fuente).not.toContain("function sinResponsable");
  });
});
