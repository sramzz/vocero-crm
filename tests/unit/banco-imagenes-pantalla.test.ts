import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlbumCard, DialogoAlbum, rechazoEnNavegador } from "@/components/agent/album-card";
import { avisoHerramienta, ImagenesSection } from "@/components/agent/imagenes-section";
import type { AlbumDto } from "@/lib/banco-imagenes";

/**
 * 076 — La pantalla del banco de imágenes, dibujada en el servidor (sin
 * efectos, sin navegador). Los textos y el marcado son los de plan § 8 y sus
 * anclas: el guion E2E de la pantalla los busca tal cual, por rol y nombre.
 */

const LIMITES = { imagenesPorAlbum: 30, maxBytes: 5242880 };

/** Un álbum «Diseño de sonrisa» con `n` imágenes: la primera con pie «Caso 1», las demás sin pie. */
function album(n: number, extra: Partial<AlbumDto> = {}): AlbumDto {
  return {
    id: "alb_1",
    nombre: "Diseño de sonrisa",
    cuando: "Cuando pregunten por resultados",
    activo: true,
    orden: 0,
    imagenes: Array.from({ length: n }, (_, i) => ({
      id: `img_${i + 1}`,
      pie: i === 0 ? "Caso 1" : null,
      mimeType: "image/png" as const,
      fileSize: 1000,
      orden: i,
      createdAt: "2026-12-20T12:00:00.000Z",
    })),
    ...extra,
  };
}

const tarjeta = (a: AlbumDto) =>
  renderToStaticMarkup(createElement(AlbumCard, { album: a, limites: LIMITES, onChanged: () => {} }));

describe("076 pantalla: la tarjeta de álbum", () => {
  it("076 AlbumCard: la región se llama como el álbum", () => {
    const html = tarjeta(album(2));
    expect(html).toContain("<section");
    expect(html).toContain('aria-label="Álbum Diseño de sonrisa"');
  });

  it("076 AlbumCard: contador, «Cuándo enviarlas» e interruptor «Enviar»", () => {
    const html = tarjeta(album(4, { cuando: "Cuando pregunten…" }));
    expect(html).toContain("4 imágenes");
    expect(html).toContain("Cuando pregunten…");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Enviar"');
    expect(html).toContain('aria-checked="true"');
    expect(tarjeta(album(4, { activo: false }))).toContain('aria-checked="false"');
  });

  it("076 AlbumCard: «Editar» y «Borrar álbum»", () => {
    const html = tarjeta(album(1));
    expect(html).toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Editar(?:(?!<\/button>)[\s\S])*<\/button>/);
    expect(html).toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Borrar álbum(?:(?!<\/button>)[\s\S])*<\/button>/);
  });

  it("076 DialogoAlbum: nombre, «Cuándo enviarlas» y sus botones", () => {
    const nuevo = renderToStaticMarkup(
      createElement(DialogoAlbum, { modo: "nuevo", abierto: false, onCerrar: () => {}, onGuardado: () => {} })
    );
    expect(nuevo).toContain("<dialog");
    expect(nuevo).toContain('aria-label="Nuevo álbum"');
    expect(nuevo).toContain("Nombre");
    expect(nuevo).toMatch(/maxlength="60"/i);
    expect(nuevo).toContain("Cuándo enviarlas");
    expect(nuevo).toContain("300");
    expect(nuevo).toContain("Guardar");
    expect(nuevo).toContain("Cancelar");
    const editar = renderToStaticMarkup(
      createElement(DialogoAlbum, { modo: "editar", album: album(1), abierto: false, onCerrar: () => {}, onGuardado: () => {} })
    );
    expect(editar).toContain('aria-label="Editar álbum"');
  });
});

describe("076 pantalla: la sección «Imágenes»", () => {
  it("076 ImagenesSection: sin permiso no pinta nada", () => {
    expect(
      renderToStaticMarkup(createElement(ImagenesSection, { puedeEditar: false, herramientaEncendida: true }))
    ).toBe("");
  });

  it("076 ImagenesSection: título, ayuda y «Nuevo álbum»", () => {
    const html = renderToStaticMarkup(
      createElement(ImagenesSection, { puedeEditar: true, herramientaEncendida: true })
    );
    expect(html).toContain('aria-label="Imágenes"');
    expect(html).toContain("Fotos que el agente puede enviar cuando un cliente las pide. Agrúpalas por servicio.");
    expect(html).toContain("Nuevo álbum");
  });

  it("076 avisoHerramienta: solo apagada y con alguna imagen", () => {
    expect(avisoHerramienta(false, [album(1)])).toBe(
      "El agente no las enviará hasta que enciendas «Enviar imágenes» en las herramientas de arriba."
    );
    expect(avisoHerramienta(true, [album(1)])).toBeNull();
    expect(avisoHerramienta(false, [album(0)])).toBeNull();
    expect(avisoHerramienta(false, [])).toBeNull();
  });

  it("076 agent-client monta la sección tras el conocimiento", () => {
    const fuente = readFileSync("src/components/agent/agent-client.tsx", "utf8");
    expect(fuente).toContain('herramientaEncendida={profile.tools.includes("imagenes")}');
    expect(fuente.indexOf("<ImagenesSection")).toBeGreaterThan(fuente.indexOf("<KbSection"));
  });
});

/** Cada `<button …>…</button>` del marcado: su etiqueta de apertura y lo de dentro. */
function botones(html: string): { abre: string; dentro: string }[] {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
    abre: m[1] ?? "",
    dentro: m[2] ?? "",
  }));
}
// Las clases de `Button` traen `disabled:opacity-50`: se busca el atributo, no la palabra.
const deshabilitado = (abre: string) => /\sdisabled=""/.test(abre);

describe("076 pantalla: subir imágenes", () => {
  it("076 AlbumCard: casilla de permiso y «Subir imágenes» deshabilitado sin ella", () => {
    const html = tarjeta(album(2));
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("Tengo permiso para compartir estas imágenes con clientes");
    const subir = botones(html).find((b) => b.dentro.includes("Subir imágenes"));
    expect(subir).toBeDefined();
    expect(deshabilitado(subir!.abre)).toBe(true);
    const archivo = html.match(/<input[^>]*type="file"[^>]*>/)?.[0] ?? "";
    expect(archivo).toContain('multiple=""');
    expect(archivo).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(archivo).toContain("sr-only");
  });

  it("076 AlbumCard: con 30 imágenes dice «Llegaste a 30»", () => {
    const lleno = tarjeta(album(30));
    expect(lleno).toContain("Llegaste a 30");
    // El botón conserva su nombre: el guion lo busca por él.
    expect(botones(lleno).some((b) => b.dentro.includes("Subir imágenes"))).toBe(true);
    // El aviso es un texto aparte, no parte del botón.
    expect(botones(lleno).some((b) => b.dentro.includes("Llegaste a 30"))).toBe(false);
    expect(tarjeta(album(29))).not.toContain("Llegaste a 30");
  });

  it("076 AlbumCard: la ayuda de formatos", () => {
    expect(tarjeta(album(1))).toContain("JPEG, PNG o WebP, hasta 5 MB. Mejor si pesan menos de 500 KB.");
  });

  it("076 rechazoEnNavegador: tamaño y formato como el servidor", () => {
    const max = 5242880;
    expect(rechazoEnNavegador({ type: "image/heic", size: 10 }, max)).toBe("Formato no admitido. Usa JPEG, PNG o WebP");
    expect(rechazoEnNavegador({ type: "image/png", size: 5242881 }, max)).toBe("La imagen pasa del límite de 5 MB de WhatsApp");
    expect(rechazoEnNavegador({ type: "image/png", size: 100 }, max)).toBeNull();
  });

  it("076 rechazoEnNavegador: un tipo vacío lo decide el servidor, uno declarado no admitido se rechaza", () => {
    const max = 5242880;
    // Algunos navegadores no dan `type` a una imagen válida: el servidor decide por los bytes.
    expect(rechazoEnNavegador({ type: "", size: 100 }, max)).toBeNull();
    // El tamaño se sigue mirando aunque el tipo venga vacío.
    expect(rechazoEnNavegador({ type: "", size: 5242881 }, max)).toBe("La imagen pasa del límite de 5 MB de WhatsApp");
    // Un tipo presente y no admitido se rechaza como antes.
    expect(rechazoEnNavegador({ type: "text/plain", size: 100 }, max)).toBe("Formato no admitido. Usa JPEG, PNG o WebP");
    expect(rechazoEnNavegador({ type: "image/gif", size: 100 }, max)).toBe("Formato no admitido. Usa JPEG, PNG o WebP");
  });
});

describe("076 pantalla: la rejilla de imágenes", () => {
  it("076 AlbumCard: una miniatura por imagen, desde el CRM", () => {
    const html = tarjeta(album(3));
    expect(html).toContain('aria-label="Imágenes del álbum"');
    // `<li` a secas también casa con `<line` de los iconos: se busca la etiqueta entera.
    expect(html.match(/<li[\s>]/g)?.length).toBe(3);
    expect(html).toContain('src="/api/agent/imagenes/img_1/archivo"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt="Caso 1"');
    expect(html).toContain('alt="Imagen 2"');
  });

  it("076 AlbumCard: el pie se edita con su nombre", () => {
    const entrada = tarjeta(album(3)).match(/<input[^>]*aria-label="Pie de la imagen 1"[^>]*>/)?.[0] ?? "";
    expect(entrada).toContain('value="Caso 1"');
    expect(entrada).toMatch(/maxlength="300"/i);
  });

  it("076 AlbumCard: botones de icono con nombre; los extremos deshabilitados", () => {
    const todos = botones(tarjeta(album(3)));
    const de = (nombre: string) => todos.filter((b) => b.abre.includes(`aria-label="${nombre}"`));
    const subir = de("Subir en el orden");
    const bajar = de("Bajar en el orden");
    expect(subir.map((b) => deshabilitado(b.abre))).toEqual([true, false, false]);
    expect(bajar.map((b) => deshabilitado(b.abre))).toEqual([false, false, true]);
    expect(de("Borrar imagen")).toHaveLength(3);
  });
});
