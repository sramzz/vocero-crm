import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MetaApiError } from "@/lib/meta/client";

/**
 * 072 — Lo que ve la bandeja cuando Meta no contesta a tiempo (el mensaje
 * pudo haber salido) y el límite de 5 s de «escribiendo…».
 */

const h = vi.hoisted(() => ({
  graphRequest: vi.fn(),
  queue: [] as unknown[][],
}));

vi.mock("@/lib/meta/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/meta/client")>()),
  graphRequest: h.graphRequest,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "from", "where", "limit", "orderBy"]) {
    builder[m] = () => builder;
  }
  (builder as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(h.queue.shift() ?? []);
  return { ...actual, getDb: () => builder };
});

vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));

vi.mock("@/server/whatsapp/credentials", () => ({
  getCredentialsByOrg: async () => ({ phoneNumberId: "PN-1", token: "t" }),
}));

let callGraphSend: typeof import("@/server/inbox/send").callGraphSend;
let SendError: typeof import("@/server/inbox/send").SendError;
let MENSAJE_TIEMPO_AGOTADO: string;
let POST: typeof import("@/app/api/bot/typing/route").POST;

beforeAll(async () => {
  const send = await import("@/server/inbox/send");
  callGraphSend = send.callGraphSend;
  SendError = send.SendError;
  MENSAJE_TIEMPO_AGOTADO = send.MENSAJE_TIEMPO_AGOTADO;
  POST = (await import("@/app/api/bot/typing/route")).POST;
}, 60_000);

beforeEach(() => {
  h.graphRequest.mockReset();
  h.queue = [];
});

const credenciales = {
  organizationId: "org_1",
  phoneNumberId: "PN-1",
  token: "t",
} as never;

const tiempoAgotado = () =>
  new MetaApiError("Meta no respondió a tiempo", { status: 0, type: "timeout" });

const pedirTyping = () =>
  POST(
    new Request("http://x/api/bot/typing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "cv_1" }),
    })
  );

const colaDeTyping = () => [
  [{ id: "cv_1", isTest: false, aiEnabled: true, handoffAt: null }],
  [{ waMessageId: "wamid.1" }],
];

describe("072 la bandeja y Meta sin respuesta", () => {
  it("072 callGraphSend: tiempo agotado → meta_unavailable con MENSAJE_TIEMPO_AGOTADO", async () => {
    h.graphRequest.mockRejectedValue(tiempoAgotado());
    const err = await callGraphSend(credenciales, {}).catch((e) => e);
    expect(err).toBeInstanceOf(SendError);
    expect(err.code).toBe("meta_unavailable");
    expect(err.message).toBe(MENSAJE_TIEMPO_AGOTADO);
  });

  it("072 callGraphSend: sin red sigue siendo «Meta no está disponible ahora»", async () => {
    h.graphRequest.mockRejectedValue(
      new MetaApiError("No se pudo contactar la API de Meta", { status: 0 })
    );
    const err = await callGraphSend(credenciales, {}).catch((e) => e);
    expect(err).toBeInstanceOf(SendError);
    expect(err.code).toBe("meta_unavailable");
    expect(err.message).toBe("Meta no está disponible ahora");
  });

  it("072 MENSAJE_TIEMPO_AGOTADO", () => {
    expect(MENSAJE_TIEMPO_AGOTADO).toBe(
      "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar."
    );
  });

  it("072 /api/bot/typing pide a Meta con 5 s", async () => {
    h.queue = colaDeTyping();
    h.graphRequest.mockResolvedValue({});
    const res = await pedirTyping();
    expect(await res.json()).toEqual({ ok: true });
    expect(h.graphRequest).toHaveBeenCalledWith(
      "PN-1/messages",
      expect.objectContaining({ method: "POST", token: "t", timeoutMs: 5000 })
    );
  });

  it("072 /api/bot/typing con Meta colgado contesta ok:false", async () => {
    h.queue = colaDeTyping();
    h.graphRequest.mockRejectedValue(tiempoAgotado());
    const res = await pedirTyping();
    expect(await res.json()).toEqual({ ok: false, reason: "meta_error" });
  });
});
