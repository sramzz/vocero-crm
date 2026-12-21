import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * R05 — un byte nulo (`\u0000`) en una petición. Zod lo acepta como texto y
 * Postgres lo rechaza con el código `22021`: antes terminaba en un 500. Ahora
 * es un 422 `invalid_body` con un texto fijo, sin registrar el valor (el
 * mensaje de Drizzle trae la consulta CON sus parámetros). Lo demás no cambia:
 * cualquier otro error sigue siendo un 500 `internal`.
 */

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({ userId: "usr_1", organizationId: "org_1", role: "owner", politica: {} }),
}));

const { withAuth } = await import("@/lib/api");
const { conErroresDelCerebro } = await import("@/server/bot/errores");

const MENSAJE = "Hay un carácter no válido en lo que enviaste.";
const VALOR_SECRETO = "valor-con-nul-\u0000-que-no-debe-aparecer-en-el-log";

/** Lo que lanza el driver (`postgres`): el código va en el propio error. */
const errorDelDriver = () => Object.assign(new Error(`invalid byte sequence for encoding "UTF8": 0x00 ${VALOR_SECRETO}`), { code: "22021" });
/** Lo que lanza Drizzle: envuelve el del driver en `cause` y su mensaje trae la consulta con sus parámetros. */
const errorDeDrizzle = () => Object.assign(new Error(`Failed query: select 1 params: ${VALOR_SECRETO}`), { cause: errorDelDriver() });

let registro: string[];
beforeEach(() => {
  registro = [];
  for (const nivel of ["error", "warn", "log"] as const) {
    vi.spyOn(console, nivel).mockImplementation((...partes: unknown[]) => {
      registro.push(partes.map((p) => (p instanceof Error ? `${p.message} ${JSON.stringify(p.cause ?? "")}` : String(p))).join(" "));
    });
  }
});
afterEach(() => vi.restoreAllMocks());

const cuerpo = async (r: Response) => (await r.json()) as { error: { code: string; message: string } };

describe("withAuth", () => {
  it("un error 22021 del driver es 422 invalid_body con el texto fijo", async () => {
    const ruta = withAuth(async () => { throw errorDelDriver(); });
    const r = await ruta();
    expect(r.status).toBe(422);
    expect(await cuerpo(r)).toEqual({ error: { code: "invalid_body", message: MENSAJE } });
  });

  it("también cuando Drizzle lo envuelve en `cause`", async () => {
    const r = await withAuth(async () => { throw errorDeDrizzle(); })();
    expect(r.status).toBe(422);
    expect((await cuerpo(r)).error.message).toBe(MENSAJE);
  });

  it("un \\u0000 dentro de un jsonb (22P05, p. ej. el equipamiento de una sala) es lo mismo", async () => {
    const jsonb = Object.assign(new Error(`unsupported Unicode escape sequence ${VALOR_SECRETO}`), { code: "22P05" });
    for (const err of [jsonb, Object.assign(new Error(`Failed query params: ${VALOR_SECRETO}`), { cause: jsonb })]) {
      const r = await withAuth(async () => { throw err; })();
      expect(r.status).toBe(422);
      expect(await cuerpo(r)).toEqual({ error: { code: "invalid_body", message: MENSAJE } });
    }
    expect(registro.join("\n")).not.toContain("valor-con-nul");
  });

  it("no registra el valor que lo causó", async () => {
    await withAuth(async () => { throw errorDeDrizzle(); })();
    await withAuth(async () => { throw errorDelDriver(); })();
    expect(registro.join("\n")).not.toContain("valor-con-nul");
    expect(registro.join("\n")).not.toContain("\u0000");
  });

  it("cualquier otro error de Postgres sigue siendo 500 internal (y se registra)", async () => {
    const r = await withAuth(async () => { throw Object.assign(new Error("boom"), { code: "23505" }); })();
    expect(r.status).toBe(500);
    expect(await cuerpo(r)).toEqual({ error: { code: "internal", message: "Error interno" } });
    expect(registro.some((l) => l.includes("boom"))).toBe(true);
  });

  it("un error sin código sigue siendo 500", async () => {
    expect((await withAuth(async () => { throw new Error("x"); })()).status).toBe(500);
    expect((await withAuth(async () => { throw "texto"; })()).status).toBe(500);
    expect((await withAuth(async () => { throw null; })()).status).toBe(500);
  });

  it("una respuesta normal pasa tal cual", async () => {
    const r = await withAuth(async () => Response.json({ ok: true }))();
    expect(r.status).toBe(200);
  });
});

describe("conErroresDelCerebro (las rutas de /api/bot/*)", () => {
  it("un 22021 es 422 invalid_body con el texto fijo, y no se registra el valor", async () => {
    const r = await conErroresDelCerebro(async () => { throw errorDeDrizzle(); })(new Request("http://localhost/api/bot/context"));
    expect(r.status).toBe(422);
    expect(await cuerpo(r)).toEqual({ error: { code: "invalid_body", message: MENSAJE } });
    expect(registro.join("\n")).not.toContain("valor-con-nul");
  });

  it("cualquier otro error se relanza tal cual: nada más cambia", async () => {
    const otro = new Error("otro");
    await expect(conErroresDelCerebro(async () => { throw otro; })(new Request("http://localhost/api/bot/context"))).rejects.toBe(otro);
  });

  it("una respuesta normal y los argumentos extra pasan intactos", async () => {
    const ruta = conErroresDelCerebro(async (_req: Request, ctx: { params: string }) => Response.json({ ctx }));
    const r = await ruta(new Request("http://localhost/x"), { params: "p" });
    expect(await r.json()).toEqual({ ctx: { params: "p" } });
  });
});
