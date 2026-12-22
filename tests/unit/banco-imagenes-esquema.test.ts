import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

/** 076 — Las tres tablas del banco de imágenes: prefijos, índices y claves foráneas. */
describe("esquema del banco de imágenes", () => {
  it("076 prefijos del banco", () => {
    expect(newId("albumImagenes")).toMatch(/^alb_/);
    expect(newId("imagenBanco")).toMatch(/^img_/);
    expect(newId("imagenEnvio")).toMatch(/^ienv_/);
  });

  it("076 índices y claves foráneas", () => {
    const indices = (t: Parameters<typeof getTableConfig>[0]) =>
      getTableConfig(t).indexes.map((i) => i.config.name);
    const claves = (t: Parameters<typeof getTableConfig>[0]) =>
      getTableConfig(t).foreignKeys.map((f) => f.getName());

    expect(indices(schema.albumImagenes)).toEqual(
      expect.arrayContaining(["album_imagenes_org_id_uq", "album_imagenes_org_nombre_uq"]),
    );
    expect(indices(schema.imagenBanco)).toEqual(
      expect.arrayContaining(["imagen_banco_org_id_uq", "imagen_banco_org_album_idx"]),
    );
    expect(indices(schema.imagenEnvio)).toEqual(
      expect.arrayContaining(["imagen_envio_org_conv_idx"]),
    );
    expect(claves(schema.imagenBanco)).toContain("imagen_banco_album_fk");
    expect(claves(schema.imagenEnvio)).toContain("imagen_envio_imagen_fk");
  });

  it("076 organization_id NOT NULL en las tres", () => {
    expect(schema.albumImagenes.organizationId.notNull).toBe(true);
    expect(schema.imagenBanco.organizationId.notNull).toBe(true);
    expect(schema.imagenEnvio.organizationId.notNull).toBe(true);
  });

  it("076 tipos de imagen admitidos", () => {
    expect(schema.imagenBanco.mimeType.enumValues).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });
});
