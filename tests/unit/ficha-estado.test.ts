import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FichaPanel } from "@/components/ficha-panel";
import { conParche, estadoDeFicha } from "@/lib/ficha";
import type { EstadoDeFicha } from "@/lib/ficha";
import type { FichaDto } from "@/lib/types";

function dibujar(
  ficha: FichaDto,
  estado?: EstadoDeFicha,
  aviso?: ReturnType<typeof createElement>
): string {
  return renderToStaticMarkup(
    createElement(FichaPanel, { ficha, onSave: async () => {}, estado, aviso })
  );
}

describe("072 estadoDeFicha", () => {
  it("sin ficha y sin fallo está cargando", () => {
    expect(estadoDeFicha(null, false)).toBe("cargando");
  });

  it("sin ficha y con fallo, fallo", () => {
    expect(estadoDeFicha(null, true)).toBe("fallo");
  });

  it("con ficha, lista", () => {
    expect(estadoDeFicha({}, false)).toBe("lista");
  });

  it("con ficha ya leída, un fallo posterior no la quita", () => {
    expect(estadoDeFicha({ alergia: "x" }, true)).toBe("lista");
  });
});

describe("072 conParche", () => {
  it("null borra la clave, lo demás la pone, y no muta el original", () => {
    const original: FichaDto = { a: "1", b: 2 };
    const r = conParche(original, { a: null, c: true });
    expect(r).toEqual({ b: 2, c: true });
    expect(original).toEqual({ a: "1", b: 2 });
  });
});

describe("072 FichaPanel", () => {
  it("072 FichaPanel cargando no muestra datos ni deja agregar", () => {
    const html = dibujar({ alergia: "penicilina" }, "cargando");
    expect(html).toContain("Cargando la ficha…");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Ficha"');
    expect(html).not.toContain("penicilina");
    expect(html).not.toContain("Agregar");
    expect(html).not.toContain("Todavía vacía");
  });

  it("072 FichaPanel fallo lo dice", () => {
    const html = dibujar({}, "fallo");
    expect(html).toContain(
      "No pudimos leer la ficha. Recarga la página para verla y editarla."
    );
    expect(html).not.toContain("Agregar");
    expect(html).not.toContain("Todavía vacía");
  });

  it("072 FichaPanel sin estado sigue como hoy", () => {
    const html = dibujar({});
    expect(html).toContain("Todavía vacía");
    expect(html).toContain("Agregar");
  });

  it("072 FichaPanel conserva el aviso mientras carga", () => {
    const html = dibujar(
      {},
      "cargando",
      createElement("p", { role: "alert" }, "motivo x")
    );
    expect(html).toContain("motivo x");
  });
});
