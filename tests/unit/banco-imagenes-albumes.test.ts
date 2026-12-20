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

import { schema } from "@/lib/db";

const h2 = vi.hoisted(() => ({
  deleteMediaFile: vi.fn(),
}));

vi.mock("@/server/whatsapp/media", () => ({ deleteMediaFile: h2.deleteMediaFile }));

import { borrarAlbum, crearAlbum, editarAlbum, listarAlbumes } from "@/server/imagenes/banco";

const FECHA = new Date("2026-12-01T10:00:00Z");
const album = (id: string, orden: number, extra: Record<string, unknown> = {}) => ({
  id,
  organizationId: "org_1",
  nombre: `Álbum ${id}`,
  cuando: null,
  activo: true,
  orden,
  createdAt: FECHA,
  updatedAt: FECHA,
  ...extra,
});
const imagen = (id: string, albumId: string, orden: number) => ({
  id,
  organizationId: "org_1",
  albumId,
  pie: null,
  mimeType: "image/png",
  fileSize: 70,
  orden,
  autorizadaPorUserId: "usr_1",
  createdAt: FECHA,
});

beforeEach(() => {
  h.lecturas = [];
  h.escrituras = [];
  h.devueltas = [];
  h.fallaEscritura = null;
  h.transacciones = 0;
  h2.deleteMediaFile.mockReset();
  h2.deleteMediaFile.mockResolvedValue(undefined);
});

describe("banco de imágenes: álbumes en el servidor", () => {
  it("076 listarAlbumes arma cada álbum con sus imágenes en orden", async () => {
    h.lecturas = [
      [album("alb_1", 0), album("alb_2", 1)],
      [imagen("img_2", "alb_1", 0), imagen("img_1", "alb_1", 1)],
    ];
    const r = await listarAlbumes("org_1");
    expect(r.map((a) => a.id)).toEqual(["alb_1", "alb_2"]);
    expect(r[0]!.imagenes.map((i) => i.id)).toEqual(["img_2", "img_1"]);
    expect(r[1]!.imagenes).toEqual([]);
    expect(r[0]!.imagenes[0]!.createdAt).toBe("2026-12-01T10:00:00.000Z");
    expect(r[0]).toMatchObject({ nombre: "Álbum alb_1", cuando: null, activo: true, orden: 0 });
  });

  it("076 crearAlbum: con 20 álbumes → limite", async () => {
    h.lecturas = [[{ n: 20, max: 19 }]];
    expect(await crearAlbum("org_1", { nombre: "Otro", cuando: null })).toBe("limite");
    expect(h.escrituras).toEqual([]);
  });

  it("076 crearAlbum: orden siguiente y lo que llega", async () => {
    h.lecturas = [[{ n: 3, max: 2 }]];
    const r = await crearAlbum("org_1", { nombre: "Diseño", cuando: null });
    const inserts = h.escrituras.filter((e) => e.op === "insert" && e.tabla === schema.albumImagenes);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.valores).toMatchObject({
      organizationId: "org_1",
      nombre: "Diseño",
      cuando: null,
      orden: 3,
    });
    expect((inserts[0]!.valores as { id: string }).id.startsWith("alb_")).toBe(true);
    if (typeof r === "string") throw new Error("se esperaba un álbum");
    expect(r.album.activo).toBe(true);
    expect(r.album.imagenes).toEqual([]);

    h.escrituras = [];
    h.lecturas = [[{ n: 0, max: null }]];
    await crearAlbum("org_1", { nombre: "Primero", cuando: null });
    expect(h.escrituras[0]!.valores).toMatchObject({ orden: 0 });
  });

  it("076 crearAlbum: nombre repetido → duplicado", async () => {
    h.lecturas = [[{ n: 1, max: 0 }]];
    h.fallaEscritura = { op: "insert", error: { code: "23505" } };
    expect(await crearAlbum("org_1", { nombre: "Igual", cuando: null })).toBe("duplicado");

    h.lecturas = [[{ n: 1, max: 0 }]];
    h.fallaEscritura = { op: "insert", error: { cause: { code: "23505" } } };
    expect(await crearAlbum("org_1", { nombre: "Igual", cuando: null })).toBe("duplicado");

    h.lecturas = [[{ n: 1, max: 0 }]];
    h.fallaEscritura = { op: "insert", error: new Error("otra") };
    await expect(crearAlbum("org_1", { nombre: "Igual", cuando: null })).rejects.toThrow("otra");
  });

  it("076 editarAlbum: solo cambia lo que llega", async () => {
    h.devueltas = [[album("alb_1", 0, { activo: false })]];
    h.lecturas = [[]];
    const r = await editarAlbum("org_1", "alb_1", { activo: false });
    const updates = h.escrituras.filter((e) => e.op === "update" && e.tabla === schema.albumImagenes);
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0]!.valores as object).sort()).toEqual(["activo", "updatedAt"]);
    if (typeof r === "string") throw new Error("se esperaba un álbum");
    expect(r.album.activo).toBe(false);
    expect(r.album.imagenes).toEqual([]);
  });

  it("076 editarAlbum: no existe → no_encontrado", async () => {
    h.devueltas = [[]];
    expect(await editarAlbum("org_1", "alb_x", { nombre: "Nuevo" })).toBe("no_encontrado");
  });

  it("076 editarAlbum: nombre repetido → duplicado", async () => {
    h.fallaEscritura = { op: "update", error: { code: "23505" } };
    expect(await editarAlbum("org_1", "alb_1", { nombre: "Igual" })).toBe("duplicado");
  });

  it("076 borrarAlbum: borra la fila y después los archivos de sus imágenes", async () => {
    h.lecturas = [[{ id: "img_1" }, { id: "img_2" }]];
    h.devueltas = [[{ id: "alb_1" }]];
    h2.deleteMediaFile.mockRejectedValueOnce(new Error("disco"));
    expect(await borrarAlbum("org_1", "alb_1")).toBe("ok");
    expect(h.escrituras.filter((e) => e.op === "delete" && e.tabla === schema.albumImagenes)).toHaveLength(1);
    expect(h2.deleteMediaFile).toHaveBeenCalledWith("org_1", "img_1");
    expect(h2.deleteMediaFile).toHaveBeenCalledWith("org_1", "img_2");
  });

  it("076 borrarAlbum: no existe → no_encontrado y no toca archivos", async () => {
    h.lecturas = [[]];
    h.devueltas = [[]];
    expect(await borrarAlbum("org_1", "alb_x")).toBe("no_encontrado");
    expect(h2.deleteMediaFile).not.toHaveBeenCalled();
  });
});
