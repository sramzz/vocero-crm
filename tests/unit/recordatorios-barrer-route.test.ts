import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R04 — `POST /api/dev/recordatorios/barrer`: solo existe con los mocks,
 * fuera de producción y con la agenda encendida.
 */
const barrido = vi.hoisted(() => ({ barrer: vi.fn() }));
vi.mock("@/server/recordatorios/barrido", () => ({ barrerRecordatorios: barrido.barrer }));

import { POST } from "@/app/api/dev/recordatorios/barrer/route";

const RESUMEN = { organizaciones: 1, enviados: 1, omitidos: 0, fallidos: 0, inciertos: 0, reintentar: 0 };

const pedir = (body: unknown) =>
  POST(
    new Request("http://localhost/api/dev/recordatorios/barrer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  barrido.barrer.mockResolvedValue(RESUMEN);
  vi.stubEnv("WA_MOCK_ENABLED", "true");
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("AGENDA", "on");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("070 R04 POST /api/dev/recordatorios/barrer", () => {
  it("barre a la hora que le piden y devuelve el resumen", async () => {
    const res = await pedir({ ahora: "2026-12-10T10:00:00-05:00" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(RESUMEN);
    expect(barrido.barrer).toHaveBeenCalledWith(new Date("2026-12-10T15:00:00.000Z"));
  });

  it("sin `ahora` barre con el reloj", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-05T12:00:00.000Z") });

    expect((await pedir({})).status).toBe(200);

    expect(barrido.barrer).toHaveBeenCalledWith(new Date("2026-12-05T12:00:00.000Z"));
  });

  it.each(["mañana", "2026-12-10", "", 1765378800000, null])("`ahora: %j` ⇒ 422 sin barrer", async (ahora) => {
    const res = await pedir({ ahora });

    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(barrido.barrer).not.toHaveBeenCalled();
  });

  it.each([
    ["en producción, aunque los mocks estén pedidos", "NODE_ENV", "production"],
    ["sin los mocks", "WA_MOCK_ENABLED", ""],
    ["con la agenda apagada", "AGENDA", ""],
  ])("%s ⇒ 404 y no barre", async (_caso, variable, valor) => {
    vi.stubEnv(variable, valor);

    const res = await pedir({});

    expect(res.status).toBe(404);
    expect(barrido.barrer).not.toHaveBeenCalled();
  });
});
