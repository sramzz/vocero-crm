import { describe, expect, it } from "vitest";
import { instanteSchema } from "@/server/agenda/profesionales/validacion";

/**
 * 075 R04 — un «instante» que llega a una ruta de la agenda por profesional
 * es una fecha real con año de cuatro dígitos entre 2000 y 2100. Fuera de ahí
 * Postgres lo rechaza (`+010000-01-01…`) o la fecha ya no es una de verdad, y
 * antes eso terminaba en un 500.
 */
describe("instanteSchema", () => {
  it.each([
    "2026-12-21T15:00:00.000Z",
    "2026-12-21T10:00:00-05:00",
    "2026-12-21T15:00:00Z",
    "2000-01-01T00:00:00.000Z",
    "2100-12-31T23:59:59.999Z",
  ])("acepta %s y lo devuelve tal cual", (texto) => {
    const r = instanteSchema.safeParse(texto);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toBe(texto);
  });

  it.each([
    ["año 10000", "+010000-01-01T00:00:00.000Z"],
    ["el máximo de JavaScript", "+275760-09-13T00:00:00.000Z"],
    ["año negativo", "-000001-01-01T00:00:00.000Z"],
    ["año extendido aunque valga 2026", "+002026-12-21T15:00:00.000Z"],
    ["1999", "1999-12-31T23:59:59.999Z"],
    ["2101", "2101-01-01T00:00:00.000Z"],
    ["9999", "9999-12-31T23:00:00Z"],
    ["0001", "0001-01-01T00:00:00Z"],
    ["día que no existe", "2026-02-30T10:00:00Z"],
    ["mes 13", "2027-13-45T00:00:00Z"],
    ["texto", "mañana a las tres"],
    ["vacío", ""],
    ["demasiado largo", `2026-12-21T15:00:00Z${" ".repeat(60)}`],
  ])("rechaza %s", (_nombre, texto) => {
    expect(instanteSchema.safeParse(texto).success).toBe(false);
  });

  it("no acepta lo que no es texto", () => {
    for (const valor of [null, undefined, 0, 1_800_000_000_000, {}, []]) {
      expect(instanteSchema.safeParse(valor).success).toBe(false);
    }
  });

  it("el año se mide en UTC: 2100-12-31T23:00-05:00 ya es 2101 y no pasa", () => {
    expect(instanteSchema.safeParse("2100-12-31T23:00:00-05:00").success).toBe(false);
    expect(instanteSchema.safeParse("2000-01-01T00:00:00+05:00").success).toBe(false);
  });
});
