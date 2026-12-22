import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 072 — Instagram (Meta directo y Zernio comparten `fetchJson`): el envío lleva
 * el límite de `META_TIEMPO_LIMITE_MS`, un Meta colgado acaba en el
 * `MetaApiError` con `tiempoAgotado`, y un fallo de red conserva su mensaje.
 * La verificación de la ruta de ajustes la vigila `meta-sin-cuelgues.test.ts`.
 */

const env = vi.hoisted(() => ({
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", async (o) => ({
  ...(await o<typeof import("@/lib/env")>()),
  getEnv: () => env,
}));

import { MetaApiError } from "@/lib/meta/client";
import { sendInstagramText } from "@/server/instagram/send";

const fetchMock = vi.fn();
const entrada = {
  credentials: { source: "meta", igUserId: "1", token: "t" } as never,
  recipient: "2",
  threadRef: null,
  text: "hola",
};

/** Un `fetch` que nunca devuelve cabeceras: solo el aborto lo rompe. */
const colgadoEnCabeceras = (_url: string, init: RequestInit) =>
  new Promise((_resolve, reject) => {
    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
  });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("072 Instagram con límite", () => {
  it("072 enviar por Instagram lleva el límite de 15 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message_id: "m1" })));
    await expect(sendInstagramText(entrada)).resolves.toEqual({ platformMessageId: "m1" });
    expect(timeout).toHaveBeenCalledWith(15000);
  });

  it("072 Instagram colgado agota el tiempo", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20));
    fetchMock.mockImplementation(colgadoEnCabeceras);
    const err = await sendInstagramText(entrada).catch((e) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect((err as MetaApiError).tiempoAgotado).toBe(true);
  });

  it("072 Instagram sin red conserva su mensaje", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = (await sendInstagramText(entrada).catch((e) => e)) as MetaApiError;
    expect(err.message).toBe("No se pudo contactar la API de Instagram");
    expect(err.tiempoAgotado).toBe(false);
  });
});
