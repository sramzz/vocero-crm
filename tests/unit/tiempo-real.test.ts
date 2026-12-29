import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  canalMudo,
  estadoDelCanal,
  LATIDO_MS,
  REVISAR_CADA_MS,
  SILENCIO_MAX_MS,
  TRAMA_LATIDO,
} from "@/lib/tiempo-real";

/** 077 — El latido del tiempo real, cuándo se da por muda una conexión y la sonda del 401. */

describe("lo puro", () => {
  it("077 X4 canalMudo: 70 s sin señal, ni uno menos", () => {
    expect(canalMudo(0, 69_999)).toBe(false);
    expect(canalMudo(0, 70_000)).toBe(true);
    expect(canalMudo(1000, 5000, 3000)).toBe(true);
  });

  it("077 X4 el latido es comentario y evento a la vez", () => {
    expect(TRAMA_LATIDO).toBe(": ping\nevent: ping\ndata: {}\n\n");
    expect(LATIDO_MS).toBe(25_000);
    // Perder un latido no basta para darla por muda.
    expect(LATIDO_MS * 2).toBeLessThan(SILENCIO_MAX_MS);
    expect(REVISAR_CADA_MS).toBeLessThanOrEqual(10_000);
  });

  it("077 X5 estadoDelCanal: devuelve el estado y cierra; sin respuesta, null", async () => {
    let senal: AbortSignal | null | undefined;
    const pedir = vi.fn(async (_url: unknown, init?: RequestInit) => {
      senal = init?.signal;
      expect(senal?.aborted).toBe(false);
      return { status: 401 } as Response;
    });
    expect(await estadoDelCanal(pedir as unknown as typeof fetch)).toBe(401);
    expect(pedir.mock.calls[0]?.[0]).toBe("/api/events");
    expect(senal?.aborted).toBe(true);

    const sinRed = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await estadoDelCanal(sinRed)).toBeNull();
  });
});

describe("el cableado", () => {
  it("077 X3 X4 el servidor manda TRAMA_LATIDO", () => {
    const canal = readFileSync("src/app/api/events/route.ts", "utf8");
    expect(canal).toContain("send(TRAMA_LATIDO)");
    expect(canal).toContain("LATIDO_MS");
    expect(canal).not.toContain("HEARTBEAT_MS");
    expect(canal).not.toContain("`: ping\\n\\n`");
  });

  it("077 X4 X5 useEvents vigila el silencio y sondea el 401", () => {
    const gancho = readFileSync("src/components/use-events.ts", "utf8");
    for (const uso of [
      "canalMudo(",
      "estadoDelCanal(",
      "salirPorSesionVencida(",
      'addEventListener("ping"',
      "REVISAR_CADA_MS",
      "clearInterval(vigia)",
    ]) {
      expect(gancho).toContain(uso);
    }
  });
});
