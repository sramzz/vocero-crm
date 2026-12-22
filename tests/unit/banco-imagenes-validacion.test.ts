import { describe, expect, it } from "vitest";
import {
  albumCrearSchema,
  albumEditarSchema,
  envioSchema,
  imagenEditarSchema,
} from "@/server/imagenes/validacion";

describe("banco de imágenes: validación", () => {
  it("076 albumCrearSchema recorta y limita el nombre", () => {
    const recortado = albumCrearSchema.safeParse({ nombre: "  Espacios  " });
    expect(recortado.success).toBe(true);
    if (recortado.success) expect(recortado.data.nombre).toBe("Espacios");
    expect(albumCrearSchema.safeParse({ nombre: "x".repeat(60) }).success).toBe(true);
    expect(albumCrearSchema.safeParse({ nombre: "x".repeat(61) }).success).toBe(false);
    expect(albumCrearSchema.safeParse({ nombre: "   " }).success).toBe(false);
  });

  it("076 cuando y pie: vacío es null, 301 es error", () => {
    const cuando = (v: unknown) => albumCrearSchema.safeParse({ nombre: "A", cuando: v });
    const vacio = cuando("   ");
    expect(vacio.success && vacio.data.cuando).toBeNull();
    const nulo = cuando(null);
    expect(nulo.success && nulo.data.cuando).toBeNull();
    expect(cuando("x".repeat(300)).success).toBe(true);
    expect(cuando("x".repeat(301)).success).toBe(false);

    const pie = (v: unknown) => imagenEditarSchema.safeParse({ pie: v });
    const pieVacio = pie("   ");
    expect(pieVacio.success && pieVacio.data.pie).toBeNull();
    const pieNulo = pie(null);
    expect(pieNulo.success && pieNulo.data.pie).toBeNull();
    expect(pie("x".repeat(300)).success).toBe(true);
    expect(pie("x".repeat(301)).success).toBe(false);
  });

  it("076 albumEditarSchema no inventa claves", () => {
    const r = albumEditarSchema.safeParse({ activo: false });
    expect(r.success).toBe(true);
    if (r.success) {
      const definidas = Object.entries(r.data)
        .filter(([, v]) => v !== undefined)
        .map(([k]) => k);
      expect(definidas).toEqual(["activo"]);
    }
    expect(albumEditarSchema.safeParse({}).success).toBe(false);
  });

  it("076 imagenEditarSchema: pie o mover, al menos uno", () => {
    expect(imagenEditarSchema.safeParse({ mover: "arriba" }).success).toBe(true);
    expect(imagenEditarSchema.safeParse({ mover: "lado" }).success).toBe(false);
    expect(imagenEditarSchema.safeParse({}).success).toBe(false);
  });

  it("076 envioSchema: cantidad de 1 a 3, 1 por defecto", () => {
    const base = { conversationId: "cv_1", albumId: "alb_1" };
    const sin = envioSchema.safeParse(base);
    expect(sin.success && sin.data.cantidad).toBe(1);
    expect(envioSchema.safeParse({ ...base, cantidad: 3 }).success).toBe(true);
    expect(envioSchema.safeParse({ ...base, cantidad: 4 }).success).toBe(false);
    expect(envioSchema.safeParse({ ...base, cantidad: 0 }).success).toBe(false);
    expect(envioSchema.safeParse({ ...base, cantidad: 1.5 }).success).toBe(false);
    expect(envioSchema.safeParse({ conversationId: "cv_1" }).success).toBe(false);
  });

  it("076 envioSchema solo conoce conversationId, albumId y cantidad", () => {
    const r = envioSchema.safeParse({
      conversationId: "cv_1",
      albumId: "alb_1",
      url: "https://x.test/a.png",
      archivo: "/tmp/a",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(Object.keys(r.data).sort()).toEqual(["albumId", "cantidad", "conversationId"]);
    }
  });
});
