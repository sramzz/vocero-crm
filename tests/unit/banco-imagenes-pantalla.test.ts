import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlbumCard, DialogoAlbum } from "@/components/agent/album-card";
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
