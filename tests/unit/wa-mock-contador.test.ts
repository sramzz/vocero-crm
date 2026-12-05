import { describe, expect, it, vi } from "vitest";

/**
 * Los ids del wa-mock no pueden repetirse entre arranques sobre la misma base:
 * el CRM confundiría una plantilla nueva con una vieja al sincronizar.
 */
describe("contador del wa-mock", () => {
  /** Como un `next dev` recién arrancado: sin estado en memoria. */
  const procesoNuevo = async () => {
    delete (globalThis as { __waMockState?: unknown }).__waMockState;
    vi.resetModules();
    return import("@/server/dev/wa-mock-state");
  };

  it("arranca en la hora aunque lo primero sea vaciar el mock", async () => {
    const antes = Date.now();
    const mock = await procesoNuevo();
    mock.resetWaMockState();
    expect(mock.nextN()).toBeGreaterThan(antes);
  });

  it("vaciarlo no lo devuelve atrás", async () => {
    const mock = await procesoNuevo();
    const usado = mock.nextN();
    mock.resetWaMockState();
    expect(mock.nextN()).toBe(usado + 1);
  });
});
