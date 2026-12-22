import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 075 · e2e — La biblioteca de los guiones sobrevive a un reinicio de `next
 * dev`: ante un corte de CONEXIÓN espera a `/api/health` y repite UNA vez; una
 * respuesta HTTP (la que sea) y cualquier otro error no se repiten.
 */

import { conReintento, reiniciosDeNextDev } from "../../scripts/lib/profesionales-e2e.mjs";

const corte = (mensaje: string) => Object.assign(new Error(mensaje), {});

describe("conReintento (scripts/lib/profesionales-e2e.mjs)", () => {
  let salud: ReturnType<typeof vi.fn>;
  let registro: string[];

  beforeEach(() => {
    registro = [];
    vi.spyOn(console, "log").mockImplementation((...partes: unknown[]) => {
      registro.push(partes.join(" "));
    });
    salud = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", salud);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("un corte de conexión espera a /api/health, lo anota y repite una vez", async () => {
    const antes = reiniciosDeNextDev();
    const llamada = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(corte("PUT /api/x: apiRequestContext.fetch: socket hang up"))
      .mockResolvedValueOnce("listo");

    expect(await conReintento(llamada, "PUT /api/x")).toBe("listo");

    expect(llamada).toHaveBeenCalledTimes(2);
    expect(salud).toHaveBeenCalledTimes(1);
    expect(String(salud.mock.calls[0]?.[0])).toMatch(/\/api\/health$/);
    expect(registro).toContain("  (reinicio de next dev: se repite PUT /api/x)");
    expect(reiniciosDeNextDev()).toBe(antes + 1);
  });

  it.each(["socket hang up", "read ECONNRESET", "connect ECONNREFUSED 127.0.0.1:3260", "fetch failed"])(
    "%s es un corte de conexión",
    async (mensaje) => {
      const llamada = vi.fn<() => Promise<number>>().mockRejectedValueOnce(corte(mensaje)).mockResolvedValueOnce(1);
      expect(await conReintento(llamada, "GET /api/y")).toBe(1);
      expect(llamada).toHaveBeenCalledTimes(2);
    }
  );

  it("una respuesta HTTP, cualquiera que sea su estado, no se repite", async () => {
    for (const status of [200, 404, 409, 500, 503]) {
      const llamada = vi.fn(async () => ({ status, json: null }));
      expect(await conReintento(llamada, "GET /api/z")).toEqual({ status, json: null });
      expect(llamada).toHaveBeenCalledTimes(1);
    }
    expect(salud).not.toHaveBeenCalled();
  });

  it("un error que no es de conexión (un tiempo agotado, un fallo de lógica) se propaga sin repetir", async () => {
    for (const mensaje of ["Timeout 60000ms exceeded", "no está Dr. Nadie"]) {
      const llamada = vi.fn(async () => {
        throw corte(mensaje);
      });
      await expect(conReintento(llamada, "GET /api/z")).rejects.toThrow(mensaje);
      expect(llamada).toHaveBeenCalledTimes(1);
    }
    expect(salud).not.toHaveBeenCalled();
  });

  it("solo repite UNA vez: si la segunda también se corta, el error sale", async () => {
    const llamada = vi.fn(async () => {
      throw corte("socket hang up");
    });
    await expect(conReintento(llamada, "POST /api/w")).rejects.toThrow("socket hang up");
    expect(llamada).toHaveBeenCalledTimes(2);
  });

  it("la causa del error (fetch de Node) también cuenta: «fetch failed» con ECONNRESET dentro", async () => {
    const error = Object.assign(new Error("terminated"), { cause: { code: "ECONNRESET" } });
    const llamada = vi.fn<() => Promise<string>>().mockRejectedValueOnce(error).mockResolvedValueOnce("ok");
    expect(await conReintento(llamada, "GET /api/v")).toBe("ok");
  });
});
