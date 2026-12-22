import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 075 R10 — Las dos restricciones de exclusión de la migración 0047 son SQL
 * escrito a mano que ninguna prueba con base de mentira toca. Se lee el archivo
 * y se comprueba lo que cada una promete:
 *  - la del profesional no cuenta las citas de prueba (`is_test = false`), solo
 *    las activas, y mide la cita con su duración;
 *  - la de la sala mide la cita CON su limpieza, y tampoco cuenta las de prueba.
 * Si alguien quita la limpieza del rango o el filtro de pruebas, falla aquí.
 */

const SQL = readFileSync(join(process.cwd(), "drizzle", "0047_agenda_por_profesional.sql"), "utf8");

/** El bloque `IF NOT EXISTS … END IF;` de una restricción, sin comentarios. */
function bloque(nombre: string): string {
  const inicio = SQL.indexOf(`conname = '${nombre}'`);
  expect(inicio, `la restricción ${nombre} existe en la migración`).toBeGreaterThan(-1);
  const fin = SQL.indexOf("END IF;", inicio);
  expect(fin).toBeGreaterThan(inicio);
  return SQL.slice(inicio, fin).replace(/--.*$/gm, "").replace(/\s+/g, " ");
}

describe("075 R10 migración 0047: restricciones de exclusión", () => {
  it("la del profesional: por organización y profesional, sobre su duración, solo activas y sin citas de prueba", () => {
    const b = bloque("booking_profesional_sin_cruce_ex");
    expect(b).toContain('EXCLUDE USING gist ( "organization_id" WITH =, "profesional_id" WITH =,');
    expect(b).toContain(`make_interval(mins => "duration_minutes")`);
    expect(b).not.toContain("limpieza_minutos");
    expect(b).toContain(`"profesional_id" IS NOT NULL`);
    expect(b).toContain(`"status" IN ('agendada','realizada')`);
    expect(b).toContain(`"is_test" = false`);
  });

  it("la de la sala: por organización y sala, la cita MÁS su limpieza, solo activas y sin citas de prueba", () => {
    const b = bloque("booking_sala_sin_cruce_ex");
    expect(b).toContain('EXCLUDE USING gist ( "organization_id" WITH =, "sala_id" WITH =,');
    expect(b).toContain(`make_interval(mins => "duration_minutes" + "limpieza_minutos")`);
    expect(b).toContain(`"sala_id" IS NOT NULL`);
    expect(b).toContain(`"status" IN ('agendada','realizada')`);
    expect(b).toContain(`"is_test" = false`);
  });

  it("las dos se crean tolerando una base sin btree_gist (la migración no tumba el arranque)", () => {
    expect(SQL).toContain("CREATE EXTENSION IF NOT EXISTS btree_gist");
    expect(SQL).toMatch(/EXCEPTION\s+WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN/);
  });
});
