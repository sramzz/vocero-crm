import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T21 — Leer y reemplazar franjas, ausencias como bloqueos, proponer un
 * cambio de horario y las rutas del horario y de las ausencias. La base es de
 * mentira (regla 4); banderas y sesión, simuladas (regla 5).
 */

const h = vi.hoisted(() => ({
  publicados: [] as { organizationId: string; event: unknown }[],
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (organizationId: string, event: unknown) => {
    h.publicados.push({ organizationId, event });
  },
}));

import { BookingError, createBlock } from "@/server/agenda/service";
import { leerFranjas, reemplazarFranjas } from "@/server/agenda/profesionales/franjas";
import { dbFalsa } from "./helpers/db-falsa-075";

beforeEach(() => {
  falsa.reset();
  h.publicados = [];
});

const franja = (
  dia: FranjaDto["dia"], inicio: string, fin: string, sedeId = "sede_p", servicioIds: string[] | null = null
): FranjaDto => ({ dia, inicio, fin, sedeId, servicioIds });

describe("leerFranjas y reemplazarFranjas", () => {
  it("leerFranjas devuelve las franjas en orden de semana y de hora", async () => {
    falsa.con(schema.franjaProfesional, [
      { id: "fr_3", dia: "tue", inicio: "08:00", fin: "12:00", sedeId: "sede_l", servicioIds: ["svc_a"] },
      { id: "fr_2", dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sede_p", servicioIds: null },
      { id: "fr_1", dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds: null },
      { id: "fr_4", dia: "sun", inicio: "09:00", fin: "10:00", sedeId: "sede_p", servicioIds: null },
    ]);
    expect(await leerFranjas("org_1", "prof_1")).toEqual([
      franja("mon", "08:00", "12:00"),
      franja("mon", "14:00", "18:00"),
      franja("tue", "08:00", "12:00", "sede_l", ["svc_a"]),
      franja("sun", "09:00", "10:00"),
    ]);
  });

  it("leerFranjas sin filas devuelve una lista vacía", async () => {
    expect(await leerFranjas("org_1", "prof_1")).toEqual([]);
  });

  it("reemplazarFranjas borra las del profesional y escribe las nuevas con su prefijo", async () => {
    const tx = dbFalsa() as unknown as Parameters<typeof reemplazarFranjas>[0];
    await reemplazarFranjas(tx, "org_1", "prof_1", [
      franja("mon", "08:00", "12:00"),
      franja("mon", "14:00", "18:00", "sede_p", ["svc_a"]),
    ]);
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
    const valores = falsa.de(schema.franjaProfesional, "insert")[0]!.valores as Record<string, unknown>[];
    expect(valores).toHaveLength(2);
    expect(valores[0]).toMatchObject({
      organizationId: "org_1", profesionalId: "prof_1", sedeId: "sede_p", dia: "mon",
      inicio: "08:00", fin: "12:00", servicioIds: null,
    });
    expect(valores[1]).toMatchObject({ inicio: "14:00", servicioIds: ["svc_a"] });
    expect(String(valores[0]!.id)).toMatch(/^fr_/);
    expect(valores[0]!.id).not.toBe(valores[1]!.id);
  });

  it("reemplazarFranjas con una lista vacía solo borra (el doctor deja de atender)", async () => {
    const tx = dbFalsa() as unknown as Parameters<typeof reemplazarFranjas>[0];
    await reemplazarFranjas(tx, "org_1", "prof_1", []);
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete"]);
  });
});

describe("createBlock con profesional", () => {
  const entrada = { organizationId: "org_1", startUtc: "2026-12-22T14:00:00.000Z", durationMinutes: 480 };

  it("escribe profesionalId y salaId en la fila del bloqueo", async () => {
    const bloqueo = await createBlock({ ...entrada, notes: "Congreso", profesionalId: "prof_1", salaId: "sala_1" });
    const [escritura] = falsa.de(schema.booking, "insert");
    expect(escritura?.valores).toMatchObject({
      kind: "block", profesionalId: "prof_1", salaId: "sala_1", notes: "Congreso", durationMinutes: 480,
    });
    expect(bloqueo).toMatchObject({ profesionalId: "prof_1" });
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).toEqual(["booking.updated"]);
  });

  it("sin profesional ni sala escribe null (el bloqueo de hoy no cambia)", async () => {
    await createBlock(entrada);
    const [escritura] = falsa.de(schema.booking, "insert");
    expect(escritura?.valores).toMatchObject({ profesionalId: null, salaId: null });
  });

  it("23P01 (restricción de exclusión) se traduce a slot_taken", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    await expect(createBlock({ ...entrada, profesionalId: "prof_1" })).rejects.toMatchObject({
      name: "BookingError", code: "slot_taken",
    });
    expect(h.publicados).toEqual([]);
  });

  it("23P01 envuelto en `cause` también", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("envuelto"), { cause: { code: "23P01" } }));
    await expect(createBlock({ ...entrada, profesionalId: "prof_1" })).rejects.toBeInstanceOf(BookingError);
  });

  it("23505 sigue siendo slot_taken", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("único"), { code: "23505" }));
    await expect(createBlock(entrada)).rejects.toMatchObject({ code: "slot_taken" });
  });

  it("cualquier otro error se propaga sin tocarlo", async () => {
    const raro = Object.assign(new Error("caído"), { code: "57P01" });
    falsa.fallos.insert.push(raro);
    await expect(createBlock(entrada)).rejects.toBe(raro);
  });

  it("un instante inválido es BookingError invalid y no escribe", async () => {
    await expect(createBlock({ ...entrada, startUtc: "no-es-fecha" })).rejects.toMatchObject({ code: "invalid" });
    expect(falsa.de(schema.booking)).toEqual([]);
  });
});
