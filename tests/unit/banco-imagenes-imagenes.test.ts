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
  /** La condición (`where`) de cada `select`, tal como la recibió la base. */
  condiciones: [] as unknown[],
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
      const c = cadena(async () => {
        if (filas instanceof Error) throw filas;
        return filas;
      });
      c.where = (condicion: unknown) => (h.condiciones.push(condicion), c);
      return c;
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

import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { schema } from "@/lib/db";

const h2 = vi.hoisted(() => ({
  /** Cada llamada a un archivo, con cuántas escrituras a la base había antes. */
  llamadas: [] as { nombre: string; antes: number }[],
  saveMediaFile: vi.fn(),
  readMediaFile: vi.fn(),
  deleteMediaFile: vi.fn(),
}));

vi.mock("@/server/whatsapp/media", () => ({
  saveMediaFile: h2.saveMediaFile,
  readMediaFile: h2.readMediaFile,
  deleteMediaFile: h2.deleteMediaFile,
}));

import { borrarImagen, editarImagen, ErrorLecturaImagen, leerImagen, subirImagen } from "@/server/imagenes/banco";

// El PNG de 1×1 (70 bytes) y un JPEG mínimo, como en banco-imagenes-lib.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8)]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>");

/** El orden en que pasó todo: cada escritura a la base y cada llamada a un archivo. */
function orden(): string[] {
  const entradas = [
    ...h.escrituras.map((e, i) => ({ pos: i, nombre: e.op as string })),
    ...h2.llamadas.map((c) => ({ pos: c.antes - 0.5, nombre: c.nombre })),
  ];
  return entradas.sort((a, b) => a.pos - b.pos).map((e) => e.nombre);
}

beforeEach(() => {
  h.lecturas = [];
  h.escrituras = [];
  h.devueltas = [];
  h.fallaEscritura = null;
  h.transacciones = 0;
  h.condiciones = [];
  h2.llamadas = [];
  for (const nombre of ["saveMediaFile", "readMediaFile", "deleteMediaFile"] as const) {
    h2[nombre].mockReset();
    h2[nombre].mockImplementation(async () => {
      h2.llamadas.push({ nombre, antes: h.escrituras.length });
      return undefined;
    });
  }
});

describe("banco de imágenes: subir, leer y borrar", () => {
  it("076 subirImagen: vacía → vacio, sin tocar nada", async () => {
    expect(await subirImagen("org_1", "alb_1", { data: new Uint8Array(0), userId: "usr_1" })).toBe("vacio");
    expect(h.escrituras).toEqual([]);
    expect(h2.saveMediaFile).not.toHaveBeenCalled();
  });

  it("076 subirImagen: más de 5 MB → tamano", async () => {
    const grande = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)]);
    expect(await subirImagen("org_1", "alb_1", { data: grande, userId: "usr_1" })).toBe("tamano");
    expect(h.escrituras).toEqual([]);
    expect(h2.saveMediaFile).not.toHaveBeenCalled();
  });

  it("076 subirImagen: un HTML → formato", async () => {
    expect(await subirImagen("org_1", "alb_1", { data: HTML, userId: "usr_1" })).toBe("formato");
    expect(h.escrituras).toEqual([]);
    expect(h2.saveMediaFile).not.toHaveBeenCalled();
  });

  it("076 subirImagen: álbum inexistente o de otra organización → album_no_encontrado", async () => {
    h.lecturas = [[]];
    expect(await subirImagen("org_1", "alb_x", { data: PNG, userId: "usr_1" })).toBe("album_no_encontrado");
    expect(h2.saveMediaFile).not.toHaveBeenCalled();
    expect(h.escrituras).toEqual([]);
  });

  it("076 subirImagen: con 30 → limite", async () => {
    h.lecturas = [[{ id: "alb_1" }], [{ n: 30, max: 29 }]];
    expect(await subirImagen("org_1", "alb_1", { data: PNG, userId: "usr_1" })).toBe("limite");
    expect(h2.saveMediaFile).not.toHaveBeenCalled();
    expect(h.escrituras).toEqual([]);
  });

  it("076 subirImagen: guarda el archivo y después la fila", async () => {
    h.lecturas = [[{ id: "alb_1" }], [{ n: 2, max: 1 }]];
    const r = await subirImagen("org_1", "alb_1", { data: PNG, userId: "usr_1" });
    expect(h2.saveMediaFile).toHaveBeenCalledTimes(1);
    const [org, id, bytes, mime] = h2.saveMediaFile.mock.calls[0]!;
    expect(org).toBe("org_1");
    expect((id as string).startsWith("img_")).toBe(true);
    expect(Buffer.compare(Buffer.from(bytes as Uint8Array), PNG)).toBe(0);
    expect(mime).toBe("image/png");

    const inserts = h.escrituras.filter((e) => e.op === "insert" && e.tabla === schema.imagenBanco);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.valores).toMatchObject({
      id,
      organizationId: "org_1",
      albumId: "alb_1",
      mimeType: "image/png",
      fileSize: 70,
      orden: 2,
      autorizadaPorUserId: "usr_1",
    });
    expect(orden()).toEqual(["saveMediaFile", "insert"]);
    expect(r).toMatchObject({ imagen: { id, pie: null, mimeType: "image/png", fileSize: 70, orden: 2 } });
    expect(typeof (r as { imagen: { createdAt: string } }).imagen.createdAt).toBe("string");
  });

  it("076 subirImagen: si la fila falla, se borra el archivo", async () => {
    h.lecturas = [[{ id: "alb_1" }], [{ n: 0, max: null }]];
    h.fallaEscritura = { op: "insert", error: new Error("x") };
    await expect(subirImagen("org_1", "alb_1", { data: PNG, userId: "usr_1" })).rejects.toThrow("x");
    const id = h2.saveMediaFile.mock.calls[0]![1];
    expect(h2.deleteMediaFile).toHaveBeenCalledWith("org_1", id);
  });

  it("076 subirImagen: el tipo sale de los bytes", async () => {
    h.lecturas = [[{ id: "alb_1" }], [{ n: 0, max: null }]];
    await subirImagen("org_1", "alb_1", { data: JPEG, userId: "usr_1" });
    const insert = h.escrituras.find((e) => e.op === "insert" && e.tabla === schema.imagenBanco);
    expect(insert!.valores).toMatchObject({ mimeType: "image/jpeg", orden: 0 });
  });

  it("076 borrarImagen: fila primero, archivo después", async () => {
    h.devueltas = [[{ id: "img_1" }]];
    expect(await borrarImagen("org_1", "img_1")).toBe("ok");
    expect(orden()).toEqual(["delete", "deleteMediaFile"]);
    expect(h2.deleteMediaFile).toHaveBeenCalledWith("org_1", "img_1");
  });

  it("076 borrarImagen: no existe → no_encontrada y no toca el archivo", async () => {
    h.devueltas = [[]];
    expect(await borrarImagen("org_1", "img_x")).toBe("no_encontrada");
    expect(h2.deleteMediaFile).not.toHaveBeenCalled();
  });

  it("076 leerImagen: devuelve los bytes y el tipo guardado", async () => {
    h.lecturas = [[{ mimeType: "image/png" }]];
    h2.readMediaFile.mockResolvedValue(PNG);
    expect(await leerImagen("org_1", "img_1")).toEqual({ data: PNG, mimeType: "image/png" });
    expect(h2.readMediaFile).toHaveBeenCalledWith("org_1", "img_1");
  });

  it("076 leerImagen: la lectura de la fila lleva la organización en su condición", async () => {
    h.lecturas = [[{ mimeType: "image/png" }]];
    h2.readMediaFile.mockResolvedValue(PNG);
    await leerImagen("org_1", "img_1");
    expect(h.condiciones).toHaveLength(1);
    // La condición tal como la mandaría Postgres: sin la organización, otra podría leer esta imagen.
    const { sql, params } = new PgDialect().sqlToQuery(h.condiciones[0] as SQL);
    expect(sql).toContain('"imagen_banco"."organization_id" = $');
    expect(sql).toContain('"imagen_banco"."id" = $');
    expect(params).toEqual(["org_1", "img_1"]);
  });

  it("076 leerImagen: sin fila → null, sin leer el disco", async () => {
    h.lecturas = [[]];
    expect(await leerImagen("org_1", "img_x")).toBeNull();
    expect(h2.readMediaFile).not.toHaveBeenCalled();
  });

  it("076 leerImagen: el archivo no está → null", async () => {
    h.lecturas = [[{ mimeType: "image/png" }]];
    // Como lo lanza el sistema de archivos: `code: "ENOENT"`.
    h2.readMediaFile.mockRejectedValue(Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" }));
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await leerImagen("org_1", "img_1")).toBeNull();
      expect(errores).not.toHaveBeenCalled();
    } finally {
      errores.mockRestore();
    }
  });

  it("076 leerImagen: otro error del almacenamiento → lanza ErrorLecturaImagen y lo registra con su causa", async () => {
    h.lecturas = [[{ mimeType: "image/png" }], [{ mimeType: "image/png" }]];
    const causa = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    h2.readMediaFile.mockRejectedValue(causa);
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(leerImagen("org_1", "img_1")).rejects.toMatchObject({
        name: "ErrorLecturaImagen",
        imagenId: "img_1",
        cause: causa,
      });
      await expect(leerImagen("org_1", "img_1")).rejects.toBeInstanceOf(ErrorLecturaImagen);
      // Una línea con el id y la causa; nunca los bytes ni el error entero.
      expect(errores).toHaveBeenCalledWith("[076] no se pudo leer el archivo de la imagen", "img_1", "EACCES: permission denied");
    } finally {
      errores.mockRestore();
    }
  });
});

const fila = (id: string, orden: number, pie: string | null = null) => ({
  id,
  organizationId: "org_1",
  albumId: "alb_1",
  pie,
  mimeType: "image/png",
  fileSize: 70,
  orden,
  autorizadaPorUserId: "usr_1",
  createdAt: new Date("2026-12-01T00:00:00Z"),
});

/** Los `update` de `imagen_banco`, en el orden en que se hicieron. */
const updatesDeImagen = () =>
  h.escrituras.filter((e) => e.op === "update" && e.tabla === schema.imagenBanco);

describe("banco de imágenes: pie y orden", () => {
  it("076 editarImagen: guarda el pie", async () => {
    h.devueltas = [[fila("img_1", 0, "Caso 1")]];
    const r = await editarImagen("org_1", "img_1", { pie: "Caso 1" });
    if (typeof r === "string") throw new Error("se esperaba una imagen");
    expect(r.imagen.pie).toBe("Caso 1");
    const updates = updatesDeImagen();
    expect(updates).toHaveLength(1);
    expect(Object.keys(updates[0]!.valores as object)).toEqual(["pie"]);
  });

  it("076 editarImagen: no existe → no_encontrada", async () => {
    h.devueltas = [[]];
    expect(await editarImagen("org_1", "img_x", { pie: "Algo" })).toBe("no_encontrada");

    h.lecturas = [[]];
    expect(await editarImagen("org_1", "img_x", { mover: "abajo" })).toBe("no_encontrada");
    expect(updatesDeImagen()).toHaveLength(1);
  });

  it("076 mover abajo intercambia el orden con la siguiente", async () => {
    h.lecturas = [
      [fila("b", 1)],
      [
        { id: "a", orden: 0 },
        { id: "b", orden: 1 },
        { id: "c", orden: 2 },
      ],
    ];
    const r = await editarImagen("org_1", "b", { mover: "abajo" });
    const updates = updatesDeImagen();
    expect(updates.map((u) => u.valores)).toEqual([{ orden: 2 }, { orden: 1 }]);
    expect(h.transacciones).toBe(1);
    if (typeof r === "string") throw new Error("se esperaba una imagen");
    expect(r.imagen.orden).toBe(2);
  });

  it("076 mover arriba en la primera no hace nada", async () => {
    h.lecturas = [
      [fila("a", 0)],
      [
        { id: "a", orden: 0 },
        { id: "b", orden: 1 },
      ],
    ];
    const r = await editarImagen("org_1", "a", { mover: "arriba" });
    expect(updatesDeImagen()).toHaveLength(0);
    if (typeof r === "string") throw new Error("se esperaba una imagen");
    expect(r.imagen.orden).toBe(0);
  });

  it("076 mover con órdenes repetidos los renumera antes", async () => {
    h.lecturas = [
      [fila("c", 0)],
      [
        { id: "a", orden: 0 },
        { id: "b", orden: 0 },
        { id: "c", orden: 0 },
      ],
    ];
    const r = await editarImagen("org_1", "c", { mover: "arriba" });
    const escritos = updatesDeImagen().map((u) => (u.valores as { orden: number }).orden);
    // Renumerar va en el orden de la lista (a, b, c); intercambiar escribe
    // primero la que se mueve (c) y después su vecina (b).
    expect(escritos).toEqual([0, 1, 2, 1, 2]);
    const final: Record<string, number> = { a: escritos[0]!, b: escritos[1]!, c: escritos[2]! };
    final.c = escritos[3]!;
    final.b = escritos[4]!;
    expect(final).toEqual({ a: 0, c: 1, b: 2 });
    if (typeof r === "string") throw new Error("se esperaba una imagen");
    expect(r.imagen.orden).toBe(1);
  });
});
