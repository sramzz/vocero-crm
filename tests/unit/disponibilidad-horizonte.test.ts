/**
 * 078 — La agenda se abre hasta 120 días (T01). El tope vive en `LIMITS`; la
 * ventana por defecto de una consulta llega hasta él.
 */
import { describe, expect, it } from "vitest";
import { addDaysISO, normalizarVentana } from "@/lib/time/slots";
import { LIMITS } from "@/server/agenda/settings";

const HOY = "2026-12-29";

describe("el horizonte de la agenda", () => {
  it("078 H1 el tope de la agenda abierta es 120", () => {
    expect(LIMITS.maxDaysAhead).toEqual({ min: 1, max: 120 });
  });

  it("sin extremos, la ventana llega a 120 días", () => {
    expect(normalizarVentana({ hoyISO: HOY, maxDaysAhead: 120 })).toEqual({
      fromISO: HOY,
      toISO: addDaysISO(HOY, 120),
    });
  });

  it("un `to` explícito no se recorta al horizonte", () => {
    const to = addDaysISO(HOY, 200);
    expect(normalizarVentana({ toISO: to, hoyISO: HOY, maxDaysAhead: 120 }).toISO).toBe(to);
  });
});
