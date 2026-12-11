import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 074 — `graphRequest` con `timeoutMs`: un Meta que se cuelga (en las
 * cabeceras o en el cuerpo) acaba en un `MetaApiError` con `status: 0`, y sin
 * `timeoutMs` el `fetch` recibe el mismo `init` de siempre.
 */

const env = vi.hoisted(() => ({
  APP_BASE_URL: "https://crm.ejemplo.test",
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-xyz",
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

import { MetaApiError, graphRequest } from "@/lib/meta/client";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("graphRequest · timeoutMs", () => {
  it("con timeoutMs, un fetch que nunca contesta acaba en MetaApiError con status 0", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
        })
    );
    const err = await graphRequest("123", { token: "t", timeoutMs: 50 }).catch((e) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect((err as MetaApiError).status).toBe(0);
  });

  it("sin timeoutMs, el init de fetch no lleva la clave signal", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await graphRequest("123", { token: "t" });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect("signal" in init).toBe(false);
  });

  it("con timeoutMs, un cuerpo que se cuelga acaba en MetaApiError con status 0", async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      return new Response(
        new ReadableStream({
          start(c) {
            init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
          },
        })
      );
    });
    const err = await graphRequest("123", { token: "t", timeoutMs: 50 }).catch((e) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect((err as MetaApiError).status).toBe(0);
  });
});
