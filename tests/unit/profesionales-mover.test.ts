import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T31 — Mover, asistencia y profesional habitual. T31a: `habitual.ts`
 * (`fijarHabitualAlAsistir` y `cambiarHabitual`), con la base simulada
 * (regla 4). T31b añade abajo lo que `service.ts` hace al mover y al marcar.
 */

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { cambiarHabitual, fijarHabitualAlAsistir } from "@/server/agenda/profesionales/habitual";

const ORG = "org_1";

const cita = (extra: Record<string, unknown> = {}) => ({
  kind: "session", isTest: false, contactId: "ct_1", profesionalId: "pr_ruiz", ...extra,
});

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.booking, [cita()]);
  falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: true }]);
});

const habitualEscrito = () => falsa.de(schema.contact, "update");

describe("fijarHabitualAlAsistir", () => {
  it("075 A5 marcar realizada fija el habitual", async () => {
    await fijarHabitualAlAsistir(ORG, "bk_1");
    const escrituras = habitualEscrito();
    expect(escrituras).toHaveLength(1);
    expect(escrituras[0]?.valores).toMatchObject({ profesionalHabitualId: "pr_ruiz" });
  });

  it("una cita sin profesional (la agenda de hoy) no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ profesionalId: null })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita del Laboratorio no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ isTest: true })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un bloqueo (kind distinto de session) no cambia nada", async () => {
    // Con contacto y profesional, para que solo el `kind` lo detenga.
    falsa.con(schema.booking, [cita({ kind: "block" })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita que no existe no cambia nada ni lanza", async () => {
    falsa.con(schema.booking, []);
    await expect(fijarHabitualAlAsistir(ORG, "bk_fantasma")).resolves.toBeUndefined();
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("una cita sin contacto no cambia nada", async () => {
    falsa.con(schema.booking, [cita({ contactId: null })]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un profesional que ya no atiende no se vuelve habitual", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    await fijarHabitualAlAsistir(ORG, "bk_1");
    expect(habitualEscrito()).toHaveLength(0);
  });
});

describe("cambiarHabitual", () => {
  it("un profesional activo se guarda", async () => {
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ruiz")).resolves.toBe("ok");
    expect(habitualEscrito()[0]?.valores).toMatchObject({ profesionalHabitualId: "pr_ruiz" });
  });

  it("null lo quita, sin consultar al profesional", async () => {
    falsa.con(schema.profesional, []);
    await expect(cambiarHabitual(ORG, "ct_1", null)).resolves.toBe("ok");
    expect(habitualEscrito()[0]?.valores).toMatchObject({ profesionalHabitualId: null });
  });

  it("un profesional inactivo es profesional_invalido y no escribe", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", activo: false }]);
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ruiz")).resolves.toBe("profesional_invalido");
    expect(habitualEscrito()).toHaveLength(0);
  });

  it("un profesional que no existe (o de otra organización) es profesional_invalido", async () => {
    falsa.con(schema.profesional, []);
    await expect(cambiarHabitual(ORG, "ct_1", "pr_ajeno")).resolves.toBe("profesional_invalido");
    expect(habitualEscrito()).toHaveLength(0);
  });
});
