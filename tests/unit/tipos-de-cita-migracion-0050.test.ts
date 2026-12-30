import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 079 T03 — La migración 0050, leída como texto: solo añade, y lo único que
 * escribe en filas que ya existen es el orden de cada doctor en su
 * especialidad. Que se aplique de verdad y que no cambie a quién se ofrece
 * cada tipo lo prueba `scripts/e2e-tipos-de-cita-migracion.mjs`.
 */
const SQL = readFileSync(join(process.cwd(), "drizzle", "0050_tipos_de_cita_y_preferencia.sql"), "utf8");
/** Sin comentarios: lo que Postgres ejecuta. */
const SENTENCIAS = SQL.replace(/--.*$/gm, "");

describe("migración 0050", () => {
  it("079 RG1 la migración 0050 solo añade", () => {
    for (const prohibido of ["DROP ", "ALTER COLUMN", "RENAME"]) expect(SENTENCIAS).not.toContain(prohibido);
    expect(SENTENCIAS.match(/CREATE TABLE "/g)).toHaveLength(1);
    expect(SENTENCIAS).toContain('CREATE TABLE "profesional_servicio_excluido"');
    for (const columna of [
      '"profesional_especialidad" ADD COLUMN "orden" integer DEFAULT 0 NOT NULL',
      '"profesional_especialidad" ADD COLUMN "peso" integer DEFAULT 1 NOT NULL',
      '"servicio" ADD COLUMN "precio_centavos" bigint;',
      '"servicio" ADD COLUMN "sesiones" integer;',
      '"servicio" ADD COLUMN "sala_ids" jsonb;',
      '"servicio" ADD COLUMN "oculto_al_agente" boolean DEFAULT false NOT NULL',
    ]) {
      expect(SENTENCIAS).toContain(columna);
    }
    expect(SENTENCIAS.match(/ADD COLUMN/g)).toHaveLength(6);
    for (const restriccion of [
      "profesional_especialidad_orden_ck",
      "profesional_especialidad_peso_ck",
      "servicio_precio_ck",
      "servicio_sesiones_ck",
      "servicio_oculto_ck",
    ]) {
      expect(SENTENCIAS).toContain(`ADD CONSTRAINT "${restriccion}" CHECK`);
    }
    // El orden de cada enlace nace del orden de su doctor, y solo si nadie lo ordenó.
    expect(SENTENCIAS).toContain('SET "orden" = p."orden"');
    expect(SENTENCIAS).toContain('p."organization_id" = pe."organization_id"');
    expect(SENTENCIAS).toContain('pe."orden" = 0');
  });

  it("079 AN3 la migración no escribe en servicio.especialidad_id ni en la regla", () => {
    expect(SENTENCIAS).not.toContain('"especialidad_id" =');
    expect(SENTENCIAS).not.toContain("regla_profesional");
    expect(SENTENCIAS).not.toContain("INSERT INTO");
    // Una sola sentencia UPDATE (las llaves foráneas traen `ON UPDATE no action`, que no cuenta).
    expect(SENTENCIAS.match(/^UPDATE "/gm)).toHaveLength(1);
    expect(SENTENCIAS).toContain('UPDATE "profesional_especialidad" pe');
  });
});
