import { describe, expect, it } from "vitest";
import { avisoDeBorrarAlbum, cuentaDeImagenes } from "@/lib/banco-imagenes";

/** 076 — Los textos que cuentan imágenes dicen bien el singular. */
describe("076 textos que cuentan imágenes", () => {
  it("076 cuentaDeImagenes: 1 imagen, 0 o varias imágenes", () => {
    expect(cuentaDeImagenes(0)).toBe("0 imágenes");
    expect(cuentaDeImagenes(1)).toBe("1 imagen");
    expect(cuentaDeImagenes(4)).toBe("4 imágenes");
  });

  it("076 avisoDeBorrarAlbum: vacío, una y varias", () => {
    expect(avisoDeBorrarAlbum(0)).toBe("Se borra el álbum. No tiene imágenes.");
    expect(avisoDeBorrarAlbum(1)).toBe("Se borra su imagen. Las ya enviadas siguen en sus chats.");
    expect(avisoDeBorrarAlbum(2)).toBe("Se borran sus 2 imágenes. Las ya enviadas siguen en sus chats.");
  });
});
