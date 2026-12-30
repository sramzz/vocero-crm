import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 078 — La migración 0049 se reordena a mano (drizzle-kit pone las claves
 * foráneas antes de los índices únicos que usan). Se lee el archivo y se
 * comprueba lo que una regeneración descuidada rompería.
 */
const SQL = readFileSync(join(process.cwd(), "drizzle", "0049_disponibilidad_por_fecha.sql"), "utf8");

/** El cuerpo de un `CREATE TABLE`. */
function tabla(nombre: string): string {
  const inicio = SQL.indexOf(`CREATE TABLE "${nombre}"`);
  expect(inicio, `la tabla ${nombre} se crea en la migración`).toBeGreaterThan(-1);
  return SQL.slice(inicio, SQL.indexOf("\n);", inicio));
}

/** Dónde empieza un texto que tiene que estar. */
function posicion(texto: string): number {
  const p = SQL.indexOf(texto);
  expect(p, `falta «${texto}»`).toBeGreaterThan(-1);
  return p;
}

describe("migración 0049", () => {
  it("078 RG4 las tres tablas llevan organization_id NOT NULL", () => {
    for (const nombre of ["serie_fecha", "franja_fecha", "festivo"]) {
      expect(tabla(nombre)).toContain('"organization_id" text NOT NULL');
      expect(SQL).toMatch(new RegExp(`ALTER TABLE "${nombre}"[^;]*REFERENCES "public"."organization"\\("id"\\) ON DELETE cascade`));
    }
  });

  it("078 RG4 los índices únicos van antes de las claves compuestas", () => {
    const serie = posicion('CREATE UNIQUE INDEX "serie_fecha_org_id_uq"');
    expect(serie).toBeLessThan(posicion('ADD CONSTRAINT "franja_fecha_serie_fk"'));
    expect(serie).toBeLessThan(posicion('ADD CONSTRAINT "booking_serie_fecha_fk"'));
  });

  it("la solicitud única por doctor deja fuera las de fechas", () => {
    expect(posicion('DROP INDEX IF EXISTS "solicitud_cambio_abierta_uq"'))
      .toBeLessThan(posicion('CREATE UNIQUE INDEX "solicitud_cambio_abierta_uq"'));
    expect(SQL).toContain("in ('horario', 'ausencia')");
  });

  it("no depende de btree_gist", () => {
    expect(SQL).not.toContain("btree_gist");
  });
});
