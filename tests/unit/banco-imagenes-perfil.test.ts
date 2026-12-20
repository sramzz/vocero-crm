import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** Lo que devuelve cada `select`, en el orden en que el código los hace. Un `Error` hace fallar esa consulta. */
  lecturas: [] as (unknown[] | Error)[],
  /** Cada `insert`, `update` y `delete`, con su tabla y lo que se le pasó a `values` o `set`. */
  escrituras: [] as { op: "insert" | "update" | "delete"; tabla: unknown; valores?: unknown }[],
  /** Lo que devuelve cada escritura (`returning`), en orden. Si está vacía, devuelve `[valores]`. */
  devueltas: [] as unknown[][],
  /** La próxima escritura de ese tipo lanza este error (una sola vez). */
  fallaEscritura: null as null | { op: "insert" | "update" | "delete"; error: unknown },
  transacciones: 0,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  type Cadena = Record<string, unknown>;
  const cadena = (resultado: () => Promise<unknown[]>): Cadena => {
    const c: Cadena = {};
    for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "groupBy", "limit", "onConflictDoNothing", "returning"]) {
      c[m] = () => c;
    }
    c.then = (ok: (v: unknown[]) => unknown, ko?: (e: unknown) => unknown) => resultado().then(ok, ko);
    return c;
  };
  const escritura = (op: "insert" | "update" | "delete", tabla: unknown): Cadena => {
    const registro: { op: typeof op; tabla: unknown; valores?: unknown } = { op, tabla };
    h.escrituras.push(registro);
    const c = cadena(async () => {
      if (h.fallaEscritura?.op === op) {
        const { error } = h.fallaEscritura;
        h.fallaEscritura = null;
        throw error;
      }
      return h.devueltas.length > 0 ? h.devueltas.shift()! : [registro.valores ?? {}];
    });
    c.values = (v: unknown) => ((registro.valores = v), c);
    c.set = (v: unknown) => ((registro.valores = v), c);
    return c;
  };
  const db = {
    select: (_campos?: unknown) => {
      const filas = h.lecturas.shift() ?? [];
      return cadena(async () => {
        if (filas instanceof Error) throw filas;
        return filas;
      });
    },
    insert: (t: unknown) => escritura("insert", t),
    update: (t: unknown) => escritura("update", t),
    delete: (t: unknown) => escritura("delete", t),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      h.transacciones++;
      return fn(db);
    },
  };
  return { ...original, getDb: () => db };
});


import { imagenesParaPerfil } from "@/server/imagenes/perfil";

const FILAS = [
  { id: "alb_1", nombre: "A", cuando: "c", cantidad: "4" },
  { id: "alb_2", nombre: "B", cuando: null, cantidad: 1 },
];

beforeEach(() => {
  h.lecturas = [];
  h.escrituras = [];
  h.devueltas = [];
  h.fallaEscritura = null;
  h.transacciones = 0;
  vi.restoreAllMocks();
});

describe("076 los álbumes que ve el cerebro", () => {
  it("076 perfil: herramienta apagada → null sin consultar", async () => {
    for (const tools of [null, ["ficha"]]) {
      h.lecturas = [FILAS];
      expect(await imagenesParaPerfil("org_1", tools)).toBeNull();
      expect(h.lecturas.length).toBe(1);
    }
  });

  it("076 perfil: álbumes activos con imágenes, en orden", async () => {
    h.lecturas = [FILAS];
    const r = await imagenesParaPerfil("org_1", ["imagenes"]);
    expect(r).toEqual({
      maxPorEnvio: 3,
      albumes: [
        { id: "alb_1", nombre: "A", cuando: "c", cantidad: 4 },
        { id: "alb_2", nombre: "B", cuando: null, cantidad: 1 },
      ],
    });
    expect(Object.keys(r!).sort()).toEqual(["albumes", "maxPorEnvio"]);
    for (const a of r!.albumes) expect(Object.keys(a).sort()).toEqual(["cantidad", "cuando", "id", "nombre"]);
  });

  it("076 perfil: sin álbumes activos con imágenes → null", async () => {
    h.lecturas = [[]];
    expect(await imagenesParaPerfil("org_1", ["imagenes"])).toBeNull();
  });

  it("076 perfil: si la base falla → null y deja rastro", async () => {
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.lecturas = [new Error("caída")];
    expect(await imagenesParaPerfil("org_1", ["imagenes"])).toBeNull();
    expect(errores).toHaveBeenCalled();
    expect(String(errores.mock.calls[0]?.[0])).toMatch(/^\[076\]/);
  });

  it("076 perfil: sin enlaces ni rutas", async () => {
    h.lecturas = [FILAS];
    const r = await imagenesParaPerfil("org_1", ["imagenes"]);
    expect(JSON.stringify(r)).not.toMatch(/https?:|\/api\/|dev-media|data:/);
  });

  it("076 el contrato publica Perfil.imagenes como opcional", () => {
    const perfil = JSON.parse(readFileSync("docs/openapi.json", "utf8")).components.schemas.Perfil as {
      required?: string[];
      properties: {
        imagenes: {
          properties: { maxPorEnvio: unknown; albumes: { items: { properties: Record<string, unknown> } } };
        };
      };
    };
    const imagenes = perfil.properties.imagenes;
    expect(Object.keys(imagenes.properties)).toEqual(expect.arrayContaining(["maxPorEnvio", "albumes"]));
    expect(Object.keys(imagenes.properties.albumes.items.properties)).toEqual(
      expect.arrayContaining(["id", "nombre", "cuando", "cantidad"])
    );
    expect(perfil.required ?? []).not.toContain("imagenes");
  });
});
