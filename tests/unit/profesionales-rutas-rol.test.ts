import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { RUTAS_ROL_PROFESIONAL } from "../../scripts/lib/profesionales-rutas.mjs";

/**
 * 075 · T79 — Cada ruta `GET` de la API está clasificada para la cuenta del
 * doctor. La prueba lee el disco (el `cwd` de vitest es la raíz del
 * repositorio): una ruta nueva sin clasificar, o una clasificada que ya no
 * existe, la pone en rojo.
 */

const RAIZ_API = join(process.cwd(), "src", "app", "api");
/** Los de nivel superior que no son de sesión: pruebas, cerebro, webhooks y Better Auth. */
const FUERA = new Set(["dev", "bot", "webhooks", "auth"]);
const EXPORTA_GET = /export (const|async function) GET\b|\bGET =/;

function rutasDeLaApi(): string[] {
  const rutas: string[] = [];
  const recorrer = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) {
        if (dir === RAIZ_API && FUERA.has(e.name)) continue;
        recorrer(ruta);
      } else if (e.name === "route.ts") {
        rutas.push(ruta);
      }
    }
  };
  recorrer(RAIZ_API);
  return rutas;
}

function getsDelDisco(): string[] {
  return rutasDeLaApi()
    .filter((f) => EXPORTA_GET.test(readFileSync(f, "utf8")))
    .map((f) => "/api/" + relative(RAIZ_API, join(f, "..")).split(sep).join("/"))
    .sort();
}

const clasificadas = RUTAS_ROL_PROFESIONAL as Record<string, string>;

describe("075 P1 las rutas GET y la cuenta profesional", () => {
  it("075 P1 cada ruta GET está clasificada para el rol", () => {
    const disco = getsDelDisco();
    expect(disco.length).toBeGreaterThan(50);
    const lista = Object.keys(clasificadas).sort();
    // Ni falta ni sobra ninguna.
    expect(disco.filter((r) => !lista.includes(r))).toEqual([]);
    expect(lista.filter((r) => !disco.includes(r))).toEqual([]);
    expect(lista).toEqual(disco);
  });

  it("cada ruta lleva uno de los cuatro valores", () => {
    for (const [ruta, valor] of Object.entries(clasificadas)) {
      expect(["libre", "403", "sin-datos", "sse"], ruta).toContain(valor);
    }
  });

  it("075 P1 las rutas que el plan cierra son 403", () => {
    // Plan § 7: las cinco que solo exigían una política (la del rol es `{}`).
    for (const ruta of [
      "/api/quick-replies",
      "/api/presencia",
      "/api/pipeline/stages",
      "/api/templates",
      "/api/analytics/equipo",
    ]) {
      expect(clasificadas[ruta], ruta).toBe("403");
    }
  });

  it("solo /api/events es «sse» y las rutas de chats no son «libre»", () => {
    expect(Object.entries(clasificadas).filter(([, v]) => v === "sse").map(([r]) => r)).toEqual([
      "/api/events",
    ]);
    for (const ruta of Object.keys(clasificadas)) {
      if (/\/(conversations|contacts|pipeline\/board|media)\b/.test(ruta)) {
        expect(clasificadas[ruta], ruta).not.toBe("libre");
      }
    }
  });

  it("la lectura del disco detecta un GET que aún no existía (control de la prueba)", () => {
    // `analytics/bot` vive bajo un directorio que se llama `bot`, pero no es el
    // `bot/` de nivel superior: cuenta.
    expect(getsDelDisco()).toContain("/api/analytics/bot");
    // Y las del cerebro quedan fuera.
    expect(getsDelDisco().some((r) => r.startsWith("/api/bot/"))).toBe(false);
  });
});
