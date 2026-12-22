import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 072 — Guardarraíl: toda llamada a Meta hecha con `fetch(` directo lleva
 * `signal`, para que un Meta que no contesta no deje un candado tomado.
 * Si añades un `fetch(` en estos archivos sin límite, esta prueba falla.
 */

const ARCHIVOS = [
  "src/lib/meta/client.ts",
  "src/server/whatsapp/media.ts",
  "src/server/instagram/send.ts",
  "src/app/api/settings/instagram/route.ts",
];

describe("072 ninguna llamada a Meta con fetch va sin límite", () => {
  it.each(ARCHIVOS)("072 cada fetch( de %s lleva signal", (archivo) => {
    const texto = readFileSync(path.join(process.cwd(), archivo), "utf8");
    const usos = [...texto.matchAll(/\bfetch\(/g)];
    expect(usos.length, `${archivo}: no se encontró ningún fetch(`).toBeGreaterThan(0);
    for (const uso of usos) {
      expect(
        texto.slice(uso.index, uso.index + 600),
        `${archivo}, posición ${uso.index}: este fetch( no lleva signal`
      ).toContain("signal");
    }
  });
});
