import { afterEach, describe, expect, it, vi } from "vitest";
import { guardarCambio } from "@/lib/guardar-cambio";

/** 068 — Un cambio rechazado se dice: antes la pantalla lo deshacía en silencio. */

const responder = (respuesta: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(respuesta));

afterEach(() => vi.unstubAllGlobals());

describe("068 guardarCambio", () => {
  it("guardado: sin nada que decir, y manda el cuerpo como JSON", async () => {
    responder(async () => Response.json({ ok: true }));
    expect(await guardarCambio("/api/x", { stageId: "st_1" })).toBeNull();
    expect(fetch).toHaveBeenCalledWith("/api/x", expect.objectContaining({
      method: "PATCH", body: JSON.stringify({ stageId: "st_1" }),
    }));
  });

  it("rechazado: el motivo que dio el servidor", async () => {
    responder(async () => Response.json({ error: { code: "forbidden", message: "Pídeselo a quien la lleva." } }, { status: 403 }));
    expect(await guardarCambio("/api/x", {})).toBe("Pídeselo a quien la lleva.");
  });

  it("un error sin motivo, o que ni es JSON, también se dice", async () => {
    responder(async () => new Response("<html>502</html>", { status: 502 }));
    expect(await guardarCambio("/api/x", {})).toBe("No se guardó. Inténtalo de nuevo.");
  });

  it("sin conexión", async () => {
    responder(async () => { throw new TypeError("fetch failed"); });
    expect(await guardarCambio("/api/x", {})).toBe("No se guardó: no hay conexión con el servidor.");
  });
});
