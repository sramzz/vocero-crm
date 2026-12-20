import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimit } from "@/lib/rate-limit";
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { MENSAJE_TIEMPO_AGOTADO } from "@/server/inbox/send";
// Estático a propósito: `vi.mock` se hoistea por encima de los imports.
import { POST } from "@/app/api/bot/images/route";

const h = vi.hoisted(() => ({
  enviar: vi.fn(),
  org: "org_1" as string | null,
}));

vi.mock("@/server/bot/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/bot/auth")>();
  return { ...actual, resolveInstanceOrg: async () => h.org };
});

vi.mock("@/server/imagenes/envio", () => ({ enviarImagenesPorElCerebro: h.enviar }));

const KEY = "clave-de-servicio-larga-0123456789abcdef";
const OK = { ok: true, enviadas: [], fallidas: 0, restantes: 0, motivo: null };

function req(body: unknown, key: string | null = KEY): Request {
  return new Request("http://localhost/api/bot/images", {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { "x-api-key": key } : {}) },
    body: JSON.stringify(body),
  });
}

const CUERPO = { conversationId: "cv_1", albumId: "alb_1", cantidad: 2 };

beforeEach(() => {
  vi.stubEnv("BOT_API_KEY", KEY);
  resetRateLimit();
  h.org = "org_1";
  h.enviar.mockReset();
  h.enviar.mockResolvedValue(OK);
});
afterEach(() => vi.unstubAllEnvs());

describe("076 POST /api/bot/images", () => {
  it("076 /api/bot/images sin llave → 401", async () => {
    const res = await POST(req(CUERPO, null));
    expect(res.status).toBe(401);
    expect(h.enviar).not.toHaveBeenCalled();
  });

  it("076 /api/bot/images cantidad 4 o 0 → 422 y no se envía nada", async () => {
    for (const cantidad of [4, 0]) {
      const res = await POST(req({ ...CUERPO, cantidad }));
      expect(res.status).toBe(422);
      const json = (await res.json()) as { error: { code: string } };
      expect(json.error.code).toBe("invalid_body");
    }
    expect(h.enviar).not.toHaveBeenCalled();
  });

  it("076 /api/bot/images sin albumId → 422", async () => {
    const res = await POST(req({ conversationId: "cv_1", cantidad: 1 }));
    expect(res.status).toBe(422);
    expect(h.enviar).not.toHaveBeenCalled();
  });

  it("076 /api/bot/images un 409 del envío pasa tal cual", async () => {
    h.enviar.mockResolvedValueOnce({ ok: false, status: 409, code: "limite_imagenes", message: "m" });
    const res = await POST(req(CUERPO));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "limite_imagenes", message: "m" } });
  });

  it("076 /api/bot/images un 502 del envío pasa tal cual", async () => {
    h.enviar.mockResolvedValueOnce({
      ok: false,
      status: 502,
      code: "meta_unavailable",
      message: MENSAJE_TIEMPO_AGOTADO,
    });
    const res = await POST(req(CUERPO));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: "meta_unavailable", message: MENSAJE_TIEMPO_AGOTADO } });
  });

  it("076 /api/bot/images éxito → solo las cuatro claves", async () => {
    h.enviar.mockResolvedValueOnce({
      ok: true,
      enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }],
      fallidas: 0,
      restantes: 2,
      motivo: null,
    });
    const res = await POST(req(CUERPO));
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(["enviadas", "fallidas", "motivo", "restantes"]);
    expect(json.enviadas).toEqual([{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }]);
  });

  it("076 /api/bot/images cantidad 1 por defecto y sin claves de más", async () => {
    const res = await POST(
      req({ conversationId: "cv_1", albumId: "alb_1", url: "https://x.test/a.png", archivo: "AAAA" })
    );
    expect(res.status).toBe(200);
    expect(h.enviar).toHaveBeenCalledTimes(1);
    expect(h.enviar).toHaveBeenCalledWith({
      organizationId: "org_1",
      conversationId: "cv_1",
      albumId: "alb_1",
      cantidad: 1,
    });
  });

  it("076 /api/bot/images si una persona tomó el chat antes de la primera → 409 ai_paused", async () => {
    h.enviar.mockRejectedValueOnce(new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación"));
    const res = await POST(req(CUERPO));
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("ai_paused");
  });

  it("076 /api/bot/images sin organización → 409 no_org", async () => {
    h.org = null;
    const res = await POST(req(CUERPO));
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("no_org");
    expect(h.enviar).not.toHaveBeenCalled();
  });

  it("076 el contrato documenta /api/bot/images", () => {
    const doc = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "..", "..", "docs", "openapi.json"), "utf8")) as {
      paths: Record<string, { post?: { responses: Record<string, unknown> } }>;
    };
    const respuestas = Object.keys(doc.paths["/api/bot/images"]?.post?.responses ?? {});
    for (const codigo of ["200", "401", "404", "409", "422", "502"]) {
      expect(respuestas).toContain(codigo);
    }
  });
});
