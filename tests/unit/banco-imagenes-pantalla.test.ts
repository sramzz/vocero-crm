import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlbumCard, DialogoAlbum } from "@/components/agent/album-card";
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
