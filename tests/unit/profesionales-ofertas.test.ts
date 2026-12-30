import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T29 — La oferta recuerda con quién, qué y dónde se ofreció cada hora.
 * La base es de mentira (regla 4). `tests/unit/offers.test.ts` sigue cubriendo
 * `findOffered` y `sameInstant` con ofertas de siempre.
 */

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import {
  esDeOtroServicio,
  findOffered,
  getOffers,
  leerServicioEsperado,
  replaceOffers,
  type OfferedSlot,
} from "@/server/agenda/offers";

const diez = "2026-12-21T15:00:00.000Z"; // 10:00 en Bogotá
const once = "2026-12-21T16:00:00.000Z";

beforeEach(() => {
  falsa.reset();
});

describe("replaceOffers", () => {
  it("guarda el profesional, el servicio y la sede de cada hora ofrecida", async () => {
    await replaceOffers("org_1", "cv_1", [
      { startUtc: diez, label: "lun 21 dic, 10:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" },
    ]);
    const insertado = falsa.de(schema.offeredSlot, "insert")[0]!.valores as Record<string, unknown>[];
    expect(insertado).toHaveLength(1);
    expect(insertado[0]).toMatchObject({
      organizationId: "org_1", conversationId: "cv_1", label: "lun 21 dic, 10:00",
      profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado",
    });
    expect(insertado[0]!.startUtc).toEqual(new Date(diez));
  });

  it("una oferta de siempre (sin los tres campos) los guarda como null", async () => {
    await replaceOffers("org_1", "cv_1", [{ startUtc: diez, label: "lun 21 dic, 10:00" }]);
    const insertado = falsa.de(schema.offeredSlot, "insert")[0]!.valores as Record<string, unknown>[];
    expect(insertado[0]).toMatchObject({ profesionalId: null, servicioId: null, sedeId: null });
  });

  it("un campo en null o ausente da null, y uno presente se conserva: cada campo por su cuenta", async () => {
    await replaceOffers("org_1", "cv_1", [
      { startUtc: diez, label: "a", profesionalId: null, servicioId: "sv_val" },
      { startUtc: once, label: "b", sedeId: "sd_laureles" },
    ]);
    const insertado = falsa.de(schema.offeredSlot, "insert")[0]!.valores as Record<string, unknown>[];
    expect(insertado[0]).toMatchObject({ profesionalId: null, servicioId: "sv_val", sedeId: null });
    expect(insertado[1]).toMatchObject({ profesionalId: null, servicioId: null, sedeId: "sd_laureles" });
  });

  it("reemplaza TODA la oferta: borra primero, y con una lista vacía solo borra", async () => {
    await replaceOffers("org_1", "cv_1", [{ startUtc: diez, label: "a" }, { startUtc: once, label: "b" }]);
    expect(falsa.escrituras.map((e) => e.op)).toEqual(["delete", "insert"]);
    expect((falsa.de(schema.offeredSlot, "insert")[0]!.valores as unknown[]).length).toBe(2);

    falsa.reset();
    await replaceOffers("org_1", "cv_1", []);
    expect(falsa.escrituras.map((e) => e.op)).toEqual(["delete"]);
  });
});

describe("getOffers", () => {
  it("devuelve el profesional, el servicio y la sede de cada hora, con el instante en ISO", async () => {
    falsa.con(schema.offeredSlot, [
      { startUtc: new Date(diez), label: "lun 21 dic, 10:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" },
      { startUtc: new Date(once), label: "lun 21 dic, 11:00", profesionalId: null, servicioId: null, sedeId: null },
    ]);
    expect(await getOffers("org_1", "cv_1")).toEqual([
      { startUtc: diez, label: "lun 21 dic, 10:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" },
      { startUtc: once, label: "lun 21 dic, 11:00", profesionalId: null, servicioId: null, sedeId: null },
    ]);
  });

  it("sin oferta, una lista vacía", async () => {
    expect(await getOffers("org_1", "cv_1")).toEqual([]);
  });
});

describe("077 — el servicio que el cerebro dice reservar", () => {
  it("077 A3 esDeOtroServicio: solo con los dos ids y distintos", () => {
    expect(esDeOtroServicio({ servicioId: "sv_a" }, "sv_b")).toBe(true);
    expect(esDeOtroServicio({ servicioId: "sv_a" }, "sv_a")).toBe(false);
    expect(esDeOtroServicio({ servicioId: "sv_a" }, null)).toBe(false);
    expect(esDeOtroServicio({ servicioId: null }, "sv_b")).toBe(false);
    expect(esDeOtroServicio({}, "sv_b")).toBe(false);
  });

  it("077 A4 leerServicioEsperado: vacío, espacios o lo que no es texto cuenta como ausente", () => {
    expect(leerServicioEsperado("sv_a")).toBe("sv_a");
    expect(leerServicioEsperado("  sv_a ")).toBe("sv_a");
    for (const ausente of ["", "   ", null, undefined, 42, {}, ["sv_a"]]) {
      expect(leerServicioEsperado(ausente), JSON.stringify(ausente)).toBeNull();
    }
  });
});

describe("findOffered", () => {
  const ofertas: OfferedSlot[] = [
    { startUtc: diez, label: "lun 21 dic, 10:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado" },
    { startUtc: once, label: "lun 21 dic, 11:00" },
  ];

  it("devuelve el elemento de la oferta con sus tres campos", () => {
    expect(findOffered(ofertas, diez)).toEqual({
      startUtc: diez, label: "lun 21 dic, 10:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sd_poblado",
    });
  });

  it("compara por instante exacto: otro offset del mismo instante vale, un minuto de diferencia no", () => {
    expect(findOffered(ofertas, "2026-12-21T10:00:00-05:00")?.profesionalId).toBe("pr_ruiz");
    expect(findOffered(ofertas, "2026-12-21T10:01:00-05:00")).toBeNull();
  });

  it("una hora ofrecida sin los campos nuevos se encuentra igual", () => {
    expect(findOffered(ofertas, once)).toEqual({ startUtc: once, label: "lun 21 dic, 11:00" });
  });

  it("un texto que no es fecha no encuentra nada", () => {
    expect(findOffered(ofertas, "mañana")).toBeNull();
  });
});
