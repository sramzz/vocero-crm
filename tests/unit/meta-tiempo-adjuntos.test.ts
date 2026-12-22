import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 072 — Subir y bajar un adjunto de Meta lleva el límite de archivos
 * (`META_TIEMPO_LIMITE_ARCHIVOS_MS`), y un Meta que se cuelga en las cabeceras
 * o en el cuerpo acaba en el error que el llamador ya entiende.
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
import {
  MediaFetchError,
  downloadGraphMedia,
  uploadGraphMedia,
} from "@/server/whatsapp/media";

const fetchMock = vi.fn();
const credenciales = { phoneNumberId: "PN", token: "t" } as never;

/** Un `fetch` con cabeceras pero cuyo cuerpo nunca termina. */
const colgadoEnCuerpo = async (_url: string, init: RequestInit) =>
  new Response(
    new ReadableStream({
      start(c) {
        init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
      },
    })
  );

const metadatos = () =>
  new Response(
    JSON.stringify({ url: "https://lookaside.fbsbx.com/x", mime_type: "image/png" })
  );

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("072 adjuntos con límite", () => {
  it("072 subir un adjunto lleva el límite de archivos", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "media-1" })));
    const id = await uploadGraphMedia(credenciales, {
      data: Buffer.from("x"),
      mimeType: "image/png",
    });
    expect(id).toBe("media-1");
    expect(timeout).toHaveBeenCalledWith(60000);
  });

  it("072 subir con la respuesta colgada agota el tiempo", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20));
    fetchMock.mockImplementation(colgadoEnCuerpo);
    const err = await uploadGraphMedia(credenciales, {
      data: Buffer.from("x"),
      mimeType: "image/png",
    }).catch((e) => e);
    expect(err).toBeInstanceOf(MetaApiError);
    expect((err as MetaApiError).tiempoAgotado).toBe(true);
  });

  it("072 bajar un adjunto lleva el límite de archivos", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock
      .mockResolvedValueOnce(metadatos())
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    const bajado = await downloadGraphMedia("t", "MID", 1000);
    expect(bajado.fileSize).toBe(3);
    const init = fetchMock.mock.calls[1]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(60000);
  });

  it("072 bajar con el cuerpo colgado es MediaFetchError", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20));
    fetchMock
      .mockResolvedValueOnce(metadatos())
      .mockImplementationOnce(colgadoEnCuerpo);
    const err = await downloadGraphMedia("t", "MID", 1000).catch((e) => e);
    expect(err).toBeInstanceOf(MediaFetchError);
    expect((err as MediaFetchError).message).toBe("No se pudo descargar el adjunto");
  });
});
