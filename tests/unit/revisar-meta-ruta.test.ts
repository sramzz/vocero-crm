import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 074 — La ruta de «Revisar la conexión con Meta»: quién puede, qué pasa sin
 * conexión o con el token vencido, el ID de la otra cuenta y el límite de 6 por
 * minuto. El diagnóstico en sí se prueba en revisar-meta-servidor.test.ts.
 */

const state = vi.hoisted(() => ({
  actor: {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "owner",
    politica: { "canales.leer": "organizacion" } as Record<string, string>,
  },
  creds: null as null | { status: "connected" | "reconnect_required" },
  revisadas: [] as { organizationId: string; cuentaExtra: string | null }[],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => state.actor,
  getSessionOrNull: async () => state.actor,
}));
vi.mock("@/server/whatsapp/credentials", () => ({
  getCredentialsByOrg: async () => state.creds,
}));
vi.mock("@/server/whatsapp/revisar-meta", () => ({
  revisarConexionMeta: async (o: { organizationId: string; cuentaExtra: string | null }) => {
    state.revisadas.push({ organizationId: o.organizationId, cuentaExtra: o.cuentaExtra });
    return { revisadoEn: "2026-12-11T15:30:00.000Z", ok: true };
  },
}));

import { resetRateLimit } from "@/lib/rate-limit";
import { GET } from "@/app/api/settings/whatsapp/revisar/route";

const pedir = (consulta = "") =>
  GET(new Request(`http://localhost/api/settings/whatsapp/revisar${consulta}`));

beforeEach(() => {
  resetRateLimit();
  state.actor.politica = { "canales.leer": "organizacion" };
  state.creds = { status: "connected" };
  state.revisadas = [];
});

describe("GET /api/settings/whatsapp/revisar", () => {
  it("403 sin canales.leer = organizacion, y no revisa nada", async () => {
    state.actor.politica = { "canales.leer": "propios" };
    const res = await pedir();
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(state.revisadas).toHaveLength(0);
  });

  it("422 con ?cuenta=abc, y con más de 32 dígitos", async () => {
    const res = await pedir("?cuenta=abc");
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toBe("El ID de la cuenta son solo números");
    expect((await pedir(`?cuenta=${"1".repeat(33)}`)).status).toBe(422);
    expect(state.revisadas).toHaveLength(0);
  });

  it("409 sin conexión guardada", async () => {
    state.creds = null;
    const res = await pedir();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("sin_conexion");
  });

  it("409 con reconnect_required", async () => {
    state.creds = { status: "reconnect_required" };
    const res = await pedir();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("reconnect_required");
  });

  it("200 con Cache-Control: no-store, y pasa la cuenta de ?cuenta=", async () => {
    const res = await pedir("?cuenta=123");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(state.revisadas).toEqual([{ organizationId: "org_a", cuentaExtra: "123" }]);
  });

  it("un ?cuenta= vacío cuenta como ausente", async () => {
    expect((await pedir("?cuenta=")).status).toBe(200);
    expect(state.revisadas).toEqual([{ organizationId: "org_a", cuentaExtra: null }]);
  });

  it("el orden: 403 antes que 422, y 422 antes que 409", async () => {
    state.creds = null;
    expect((await pedir("?cuenta=abc")).status).toBe(422);
    state.actor.politica = {};
    expect((await pedir("?cuenta=abc")).status).toBe(403);
  });

  it("seis seguidas dan 200 y la 7.ª, 429", async () => {
    for (let i = 0; i < 6; i += 1) expect((await pedir()).status).toBe(200);
    const res = await pedir();
    expect(res.status).toBe(429);
    expect((await res.json()).error.message).toBe("Espera un minuto antes de volver a revisar");
    expect(state.revisadas).toHaveLength(6);
  });

  it("el límite es por organización", async () => {
    for (let i = 0; i < 6; i += 1) await pedir();
    expect((await pedir()).status).toBe(429);
    state.actor = { ...state.actor, organizationId: "org_b" };
    expect((await pedir()).status).toBe(200);
    state.actor = { ...state.actor, organizationId: "org_a" };
  });
});
