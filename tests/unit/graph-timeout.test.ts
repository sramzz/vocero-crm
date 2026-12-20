import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 074 — `graphRequest` con `timeoutMs`: un Meta que se cuelga (en las
 * cabeceras o en el cuerpo) acaba en un `MetaApiError` con `status: 0`, y sin
 * `timeoutMs` el límite es `META_TIEMPO_LIMITE_MS` (072).
 */

const env = vi.hoisted(() => ({
  APP_BASE_URL: "https://crm.ejemplo.test",
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-xyz",
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

import {
  META_TIEMPO_LIMITE_ARCHIVOS_MS,
  META_TIEMPO_LIMITE_MS,
  MetaApiError,
  TIEMPO_LIMITE_ESCRIBIENDO_MS,
  errorSinRespuesta,
  esTiempoAgotado,
  graphRequest,
} from "@/lib/meta/client";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Un `fetch` que nunca devuelve cabeceras: solo el aborto lo rompe. */
const colgadoEnCabeceras = (_url: string, init: RequestInit) =>
  new Promise((_resolve, reject) => {
    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
  });

/** Un `fetch` con cabeceras pero cuyo cuerpo nunca termina. */
const colgadoEnCuerpo = async (_url: string, init: RequestInit) =>
  new Response(
    new ReadableStream({
      start(c) {
        init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
      },
    })
  );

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

  it("072 sin timeoutMs, el límite es META_TIEMPO_LIMITE_MS", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await graphRequest("123", { token: "t" });
    expect(timeout).toHaveBeenCalledWith(15000);
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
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

describe("072 tiempo límite de Meta", () => {
  it("072 con timeoutMs, manda el que se pide", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await graphRequest("123", { token: "t", timeoutMs: 8000 });
    expect(timeout).toHaveBeenCalledWith(8000);
  });

  it("072 un fetch colgado agota el tiempo y se reconoce", async () => {
    fetchMock.mockImplementation(colgadoEnCabeceras);
    const err = (await graphRequest("123", { token: "t", timeoutMs: 50 }).catch(
      (e) => e
    )) as MetaApiError;
    expect(err).toBeInstanceOf(MetaApiError);
    expect(err.status).toBe(0);
    expect(err.type).toBe("timeout");
    expect(err.tiempoAgotado).toBe(true);
    expect(err.message).toBe("Meta no respondió a tiempo");
  });

  it("072 un cuerpo colgado también se reconoce", async () => {
    fetchMock.mockImplementation(colgadoEnCuerpo);
    const err = (await graphRequest("123", { token: "t", timeoutMs: 50 }).catch(
      (e) => e
    )) as MetaApiError;
    expect(err).toBeInstanceOf(MetaApiError);
    expect(err.tiempoAgotado).toBe(true);
  });

  it("072 un error de red no es tiempo agotado", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = (await graphRequest("123", { token: "t" }).catch(
      (e) => e
    )) as MetaApiError;
    expect(err.status).toBe(0);
    expect(err.tiempoAgotado).toBe(false);
    expect(err.message).toBe("No se pudo contactar la API de Meta");
  });

  it("072 sin timeoutMs, un Meta colgado también termina", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20));
    fetchMock.mockImplementation(colgadoEnCabeceras);
    const err = (await graphRequest("123", { token: "t" }).catch(
      (e) => e
    )) as MetaApiError;
    expect(err.tiempoAgotado).toBe(true);
  });

  it("072 esTiempoAgotado", () => {
    expect(esTiempoAgotado(new DOMException("x", "TimeoutError"))).toBe(true);
    expect(esTiempoAgotado({ cause: new DOMException("x", "TimeoutError") })).toBe(true);
    expect(esTiempoAgotado(new DOMException("x", "AbortError"))).toBe(false);
    expect(esTiempoAgotado(null)).toBe(false);
    expect(esTiempoAgotado("texto")).toBe(false);
  });

  it("072 errorSinRespuesta conserva el mensaje del llamador", () => {
    const err = errorSinRespuesta(
      new TypeError("x"),
      "No se pudo contactar la API de Instagram"
    );
    expect(err.message).toBe("No se pudo contactar la API de Instagram");
    expect(err.tiempoAgotado).toBe(false);
    expect(err.status).toBe(0);
  });

  it("072 los límites", () => {
    expect(META_TIEMPO_LIMITE_MS).toBe(15000);
    expect(META_TIEMPO_LIMITE_ARCHIVOS_MS).toBe(60000);
    expect(TIEMPO_LIMITE_ESCRIBIENDO_MS).toBe(5000);
  });
});
