import { afterEach, describe, expect, it, vi } from "vitest";
import { tomarTurnoDeAgenda, turnosEnCola } from "@/server/agenda/profesionales/turno";

/**
 * 075 M5 — El turno de la agenda por profesional: dentro del proceso, las
 * escrituras de una misma organización pasan de una en una. Es orden, no
 * seguridad: quien cierra la carrera de verdad son las restricciones de la
 * base; por eso un turno que no se suelta no detiene a nadie para siempre.
 */

/** Deja correr todo lo que ya está listo, sin adelantar relojes. */
const asentar = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** Pide un turno y anota cuándo lo recibe. */
function pedir(org: string, orden: string[], nombre: string, esperaMaximaMs?: number) {
  let soltar: (() => void) | null = null;
  const listo = tomarTurnoDeAgenda(org, esperaMaximaMs).then((s) => {
    soltar = s;
    orden.push(nombre);
  });
  return { listo, soltar: () => soltar?.(), tiene: () => soltar !== null };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("tomarTurnoDeAgenda", () => {
  it("075 M5 dos reservas de la misma organización pasan de una en una", async () => {
    const orden: string[] = [];
    const a = pedir("org_turno_1", orden, "a");
    const b = pedir("org_turno_1", orden, "b");
    await asentar();
    expect(orden).toEqual(["a"]);
    expect(b.tiene()).toBe(false);

    a.soltar();
    await b.listo;
    expect(orden).toEqual(["a", "b"]);
    b.soltar();
  });

  it("075 M5 el turno se da en el orden de llegada", async () => {
    const orden: string[] = [];
    const turnos = ["a", "b", "c", "d"].map((n) => pedir("org_turno_2", orden, n));
    for (const t of turnos) {
      await asentar();
      t.soltar();
      await asentar();
    }
    expect(orden).toEqual(["a", "b", "c", "d"]);
  });

  it("075 M5 otra organización no espera", async () => {
    const orden: string[] = [];
    const a = pedir("org_turno_3", orden, "a");
    const otra = pedir("org_turno_3_bis", orden, "otra");
    await asentar();
    expect(orden).toEqual(["a", "otra"]);
    a.soltar();
    otra.soltar();
  });

  it("075 M5 soltar dos veces no deja pasar a dos", async () => {
    const orden: string[] = [];
    const a = pedir("org_turno_4", orden, "a");
    const b = pedir("org_turno_4", orden, "b");
    const c = pedir("org_turno_4", orden, "c");
    await asentar();
    a.soltar();
    a.soltar();
    await asentar();
    expect(orden).toEqual(["a", "b"]);
    expect(c.tiene()).toBe(false);
    b.soltar();
    await c.listo;
    c.soltar();
  });

  it("075 M5 un turno que nunca se suelta no detiene a nadie para siempre", async () => {
    vi.useFakeTimers();
    const orden: string[] = [];
    pedir("org_turno_5", orden, "colgado"); // nunca suelta
    const b = pedir("org_turno_5", orden, "b", 500);
    await vi.advanceTimersByTimeAsync(499);
    expect(b.tiene()).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(orden).toEqual(["colgado", "b"]);

    // Quien llega después ya no depende del colgado: solo de `b`.
    const c = pedir("org_turno_5", orden, "c", 60_000);
    await vi.advanceTimersByTimeAsync(10);
    expect(c.tiene()).toBe(false);
    b.soltar();
    await vi.advanceTimersByTimeAsync(1);
    expect(orden).toEqual(["colgado", "b", "c"]);
    c.soltar();
  });

  it("075 M5 al soltar el último no queda nada en cola", async () => {
    const orden: string[] = [];
    const a = pedir("org_turno_6", orden, "a");
    const b = pedir("org_turno_6", orden, "b");
    await asentar();
    expect(turnosEnCola("org_turno_6")).toBe(true);
    a.soltar();
    await b.listo;
    b.soltar();
    await asentar();
    expect(turnosEnCola("org_turno_6")).toBe(false);
  });
});
