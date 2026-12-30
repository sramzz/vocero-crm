import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MUTACIONES_ROL_PROFESIONAL,
  RUTAS_ROL_PROFESIONAL,
} from "../../scripts/lib/profesionales-rutas.mjs";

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
const METODOS_QUE_ESCRIBEN = ["POST", "PUT", "PATCH", "DELETE"];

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

/** `"METODO /api/ruta"` de cada `POST`, `PUT`, `PATCH` o `DELETE` que exporta una ruta. */
function mutacionesDelDisco(): string[] {
  const nombres: string[] = [];
  for (const f of rutasDeLaApi()) {
    const codigo = readFileSync(f, "utf8");
    const ruta = "/api/" + relative(RAIZ_API, join(f, "..")).split(sep).join("/");
    for (const metodo of METODOS_QUE_ESCRIBEN) {
      const exporta = new RegExp(`export (const|async function) ${metodo}\\b|\\b${metodo} =`);
      if (exporta.test(codigo)) nombres.push(`${metodo} ${ruta}`);
    }
  }
  return nombres.sort();
}

const clasificadas = RUTAS_ROL_PROFESIONAL as Record<string, string>;
const mutaciones = MUTACIONES_ROL_PROFESIONAL as Record<string, string>;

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

describe("075 P1 las mutaciones y la cuenta profesional", () => {
  it("075 P1 cada mutación está clasificada para el rol", () => {
    const disco = mutacionesDelDisco();
    expect(disco.length).toBeGreaterThan(60);
    const lista = Object.keys(mutaciones).sort();
    // Ni falta ni sobra ninguna.
    expect(disco.filter((r) => !lista.includes(r))).toEqual([]);
    expect(lista.filter((r) => !disco.includes(r))).toEqual([]);
    expect(lista).toEqual(disco);
  });

  it("cada mutación es «propia» o «403»", () => {
    for (const [ruta, valor] of Object.entries(mutaciones)) {
      expect(["propia", "403"], ruta).toContain(valor);
    }
  });

  it("solo son «propias» el resultado de sus citas, su disponibilidad y retirar su solicitud", () => {
    expect(
      Object.entries(mutaciones)
        .filter(([, v]) => v === "propia")
        .map(([r]) => r)
        .sort()
    ).toEqual([
      "DELETE /api/agenda/ausencias/[id]",
      "PATCH /api/agenda/solicitudes/[id]",
      "PATCH /api/bookings/[id]",
      "POST /api/agenda/ausencias",
      "POST /api/agenda/disponibilidad/fechas",
      "POST /api/agenda/disponibilidad/fechas/quitar",
      "PUT /api/agenda/profesionales/[id]/franjas",
    ]);
  });

  it("nada de chats, contactos, pipeline, plantillas ni ajustes es «propia»", () => {
    for (const [ruta, valor] of Object.entries(mutaciones)) {
      if (/\/api\/(conversations|contacts|pipeline|templates|quick-replies|settings|presencia|kb|lab|agent|calendar|seed)\b/.test(ruta)) {
        expect(valor, ruta).toBe("403");
      }
    }
  });

  it("las que el audit cerró con una guarda del rol son «403»", () => {
    for (const ruta of [
      "PUT /api/presencia",
      "POST /api/presencia/finalizar",
      "POST /api/pipeline/stages",
      "PATCH /api/pipeline/stages/[id]",
      "DELETE /api/pipeline/stages/[id]",
      "POST /api/seed/demo",
    ]) {
      expect(mutaciones[ruta], ruta).toBe("403");
    }
  });

  it("la lectura del disco ve las mutaciones de rutas que también tienen GET (control de la prueba)", () => {
    const disco = mutacionesDelDisco();
    expect(disco).toContain("PUT /api/presencia");
    expect(disco).toContain("POST /api/presencia/finalizar");
    expect(disco.some((r) => r.startsWith("GET "))).toBe(false);
  });
});
