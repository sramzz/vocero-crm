import { describe, expect, it } from "vitest";
import {
  LIMITES_BANCO,
  MIMES_BANCO,
  elegirImagenes,
  extensionDe,
  sniffImagenMime,
  textoDePrueba,
} from "@/lib/banco-imagenes";
import { MEDIA_LIMITS } from "@/server/whatsapp/media";

// El PNG de 1×1 (70 bytes) que ya usa el quickstart.
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = Buffer.from(PNG_B64, "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
const IMGS = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

describe("banco de imágenes: reglas puras", () => {
  it("076 sniffImagenMime reconoce PNG, JPEG y WebP por sus bytes", () => {
    expect(sniffImagenMime(PNG)).toBe("image/png");
    expect(sniffImagenMime(JPEG)).toBe("image/jpeg");
    expect(sniffImagenMime(WEBP)).toBe("image/webp");
  });

  it("076 sniffImagenMime rechaza lo demás", () => {
    expect(sniffImagenMime(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(sniffImagenMime(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(6)]))).toBeNull();
    expect(sniffImagenMime(PNG.subarray(0, 3))).toBeNull();
    expect(sniffImagenMime(new Uint8Array(0))).toBeNull();
  });

  it("076 elegirImagenes: las primeras que no se enviaron", () => {
    expect(elegirImagenes({ imagenes: IMGS, yaEnviadas: new Set(), cantidad: 2 })).toEqual({
      elegidas: ["a", "b"],
      restantes: 2,
      motivo: null,
    });
    expect(elegirImagenes({ imagenes: IMGS, yaEnviadas: new Set(["a", "b"]), cantidad: 3 })).toEqual({
      elegidas: ["c", "d"],
      restantes: 0,
      motivo: null,
    });
    expect(elegirImagenes({ imagenes: IMGS, yaEnviadas: new Set(["b"]), cantidad: 2 })).toEqual({
      elegidas: ["a", "c"],
      restantes: 1,
      motivo: null,
    });
  });

  it("076 elegirImagenes: sin nuevas", () => {
    const vacio = { elegidas: [], restantes: 0, motivo: "sin_nuevas" };
    expect(
      elegirImagenes({ imagenes: IMGS, yaEnviadas: new Set(["a", "b", "c", "d"]), cantidad: 3 }),
    ).toEqual(vacio);
    expect(elegirImagenes({ imagenes: [], yaEnviadas: new Set(), cantidad: 3 })).toEqual(vacio);
  });

  it("076 textoDePrueba con y sin pie", () => {
    expect(textoDePrueba("Diseño de sonrisa", "Caso 1")).toBe(
      "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1",
    );
    expect(textoDePrueba("Diseño de sonrisa", null)).toBe("🖼 Imagen del álbum «Diseño de sonrisa»");
  });

  it("076 extensionDe", () => {
    expect(extensionDe("image/jpeg")).toBe("jpg");
    expect(extensionDe("image/png")).toBe("png");
    expect(extensionDe("image/webp")).toBe("webp");
  });

  it("076 límites del banco", () => {
    expect(LIMITES_BANCO).toEqual({
      albumes: 20,
      imagenesPorAlbum: 30,
      nombre: 60,
      cuando: 300,
      pie: 300,
      maxBytes: 5242880,
      porEnvio: 3,
      porConversacionEn24h: 10,
      memoriaDias: 30,
    });
    expect(LIMITES_BANCO.maxBytes).toBe(MEDIA_LIMITS.image.maxBytes);
    expect([...MIMES_BANCO]).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });
});
