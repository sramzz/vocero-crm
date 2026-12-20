import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/dev/wa-mock/graph/[...path]/route";
import {
  DEMORA_COLGADA_MS,
  getWaMockState,
  resetWaMockState,
} from "@/server/dev/wa-mock-state";

/**
 * 072 — Un número sembrado en `colgadas` tarda en contestar tanto las lecturas
 * como los envíos y el «escribiendo…»: así el guion E2E reproduce un Meta que
 * no responde, más allá del límite de 15 s del CRM.
 */
vi.stubEnv("WA_MOCK_ENABLED", "true");

function peticionDeEnvio(cuerpo: unknown) {
  return new Request("http://localhost/api/dev/wa-mock/graph/v25.0/PN-1/messages", {
    method: "POST",
    headers: { authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

const ctxEnvio = { params: Promise.resolve({ path: ["v25.0", "PN-1", "messages"] }) };

const CUERPO_TEXTO = {
  messaging_product: "whatsapp",
  to: "573000000001",
  type: "text",
  text: { body: "hola" },
};

const CUERPO_ESCRIBIENDO = {
  messaging_product: "whatsapp",
  status: "read",
  message_id: "wamid.1",
  typing_indicator: { type: "text" },
};

describe("wa-mock · colgadas (072)", () => {
  beforeEach(() => {
    resetWaMockState();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("072 un envío desde un número colgado se anota y tarda DEMORA_COLGADA_MS", async () => {
    getWaMockState().colgadas = ["PN-1"];
    let listo = false;
    const p = POST(peticionDeEnvio(CUERPO_TEXTO), ctxEnvio).then((r) => {
      listo = true;
      return r;
    });

    await vi.advanceTimersByTimeAsync(DEMORA_COLGADA_MS - 1);
    expect(listo).toBe(false);
    expect(getWaMockState().outbox.length).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(listo).toBe(true);
    expect((await p).status).toBe(200);
  });

  it("072 «escribiendo…» desde un número colgado tarda y no toca el outbox", async () => {
    getWaMockState().colgadas = ["PN-1"];
    let listo = false;
    const p = POST(peticionDeEnvio(CUERPO_ESCRIBIENDO), ctxEnvio).then((r) => {
      listo = true;
      return r;
    });

    await vi.advanceTimersByTimeAsync(DEMORA_COLGADA_MS - 1);
    expect(listo).toBe(false);
    expect(getWaMockState().outbox.length).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(listo).toBe(true);
    const res = await p;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(getWaMockState().outbox.length).toBe(0);
  });

  it("072 sin sembrar, el envío responde enseguida", async () => {
    let listo = false;
    const p = POST(peticionDeEnvio(CUERPO_TEXTO), ctxEnvio).then((r) => {
      listo = true;
      return r;
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(listo).toBe(true);
    expect((await p).status).toBe(200);
  });

  it("072 una lectura colgada también usa DEMORA_COLGADA_MS", async () => {
    getWaMockState().colgadas = ["PN-1"];
    let listo = false;
    const p = GET(new Request("http://localhost/api/dev/wa-mock/graph/v25.0/PN-1"), {
      params: Promise.resolve({ path: ["v25.0", "PN-1"] }),
    }).then((r) => {
      listo = true;
      return r;
    });

    await vi.advanceTimersByTimeAsync(DEMORA_COLGADA_MS - 1);
    expect(listo).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(listo).toBe(true);
    expect((await p).status).toBe(200);
  });

  it("072 la demora pasa del límite del CRM", () => {
    // 15 000 ms es META_TIEMPO_LIMITE_MS: un mock que tarda menos no se notaría.
    expect(DEMORA_COLGADA_MS).toBeGreaterThan(15_000);
  });
});
