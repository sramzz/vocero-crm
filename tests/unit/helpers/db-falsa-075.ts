/**
 * Base de mentira para las pruebas del catálogo de la 075 (regla 4: sin
 * Postgres). Los `select` devuelven las filas registradas para la tabla de su
 * `from`; los `insert`, `update` y `delete` se anotan en `escrituras` y
 * esperan o fallan según `fallos`. No interpreta SQL: lo que prueba es la
 * decisión del servidor, no la consulta.
 */
export type Escritura = {
  op: "insert" | "update" | "delete";
  tabla: unknown;
  valores?: unknown;
};

export const falsa = {
  filas: new Map<unknown, unknown[]>(),
  /** Respuestas por consulta, en orden, para una tabla leída varias veces (se consumen; luego vale `filas`). */
  enOrden: new Map<unknown, unknown[][]>(),
  escrituras: [] as Escritura[],
  /** Errores a lanzar en la próxima escritura de ese tipo (se consumen). */
  fallos: { insert: [] as unknown[], update: [] as unknown[], delete: [] as unknown[] },
  /** Filas que devuelve `.returning()` de un update, en orden. */
  retornosUpdate: [] as unknown[][],
  /** Lo mismo, de un delete. */
  retornosDelete: [] as unknown[][],
  reset() {
    this.filas.clear();
    this.enOrden.clear();
    this.escrituras = [];
    this.fallos = { insert: [], update: [], delete: [] };
    this.retornosUpdate = [];
    this.retornosDelete = [];
  },
  /** Filas que devolverá cualquier `select ... from <tabla>`. */
  con(tabla: unknown, filas: unknown[]) {
    this.filas.set(tabla, filas);
  },
  /** Cada `select` de esa tabla recibe la siguiente lista; agotadas, vuelve a `con`. */
  conEnOrden(tabla: unknown, listas: unknown[][]) {
    this.enOrden.set(tabla, [...listas]);
  },
  de(tabla: unknown, op?: Escritura["op"]) {
    return this.escrituras.filter((e) => e.tabla === tabla && (!op || e.op === op));
  },
};

function selectFalso() {
  let tabla: unknown;
  const c: Record<string, unknown> = {};
  c.from = (t: unknown) => {
    tabla = t;
    return c;
  };
  for (const paso of ["where", "innerJoin", "leftJoin", "orderBy", "limit", "groupBy", "for"]) {
    c[paso] = () => c;
  }
  c.then = (resuelve: (v: unknown[]) => unknown, rechaza?: (e: unknown) => unknown) =>
    Promise.resolve(falsa.enOrden.get(tabla)?.shift() ?? falsa.filas.get(tabla) ?? []).then(resuelve, rechaza);
  return c;
}

function escrituraFalsa(op: Escritura["op"], tabla: unknown, valores?: unknown, retorno?: () => unknown[]) {
  const ejecutar = () => {
    falsa.escrituras.push({ op, tabla, valores });
    const fallo = falsa.fallos[op].shift();
    if (fallo !== undefined) return Promise.reject(fallo);
    return Promise.resolve(retorno ? retorno() : []);
  };
  const c: Record<string, unknown> = {};
  c.where = () => c;
  c.onConflictDoNothing = () => c;
  c.onConflictDoUpdate = () => c;
  c.returning = () => ejecutar();
  c.then = (resuelve: (v: unknown) => unknown, rechaza?: (e: unknown) => unknown) =>
    ejecutar().then(resuelve, rechaza);
  return c;
}

export function dbFalsa() {
  const db: Record<string, unknown> = {
    select: () => selectFalso(),
    selectDistinct: () => selectFalso(),
    insert: (tabla: unknown) => ({
      values: (v: unknown) =>
        escrituraFalsa("insert", tabla, v, () => (Array.isArray(v) ? v : [v])),
    }),
    update: (tabla: unknown) => ({
      set: (v: unknown) =>
        escrituraFalsa("update", tabla, v, () => falsa.retornosUpdate.shift() ?? []),
    }),
    delete: (tabla: unknown) => escrituraFalsa("delete", tabla, undefined, () => falsa.retornosDelete.shift() ?? []),
  };
  db.transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(db);
  return db;
}
