import { describe, expect, it } from "vitest";
import { fraccionDeSemilla, rangoPorReparto, semillaDeReparto } from "@/server/agenda/profesionales/reparto";

/** 079 — El reparto entre profesionales, puro (valores fijos del plan § 5.3). */

const A = "prof_a";
const B = "prof_b";
const C = "prof_c";
const doctores = (...pesos: number[]) => [A, B, C].slice(0, pesos.length).map((id, i) => ({ id, peso: pesos[i]! }));
const PERSONAS = 10_000;

/** Cuántas de las 10.000 personas ven a cada uno en cada puesto. */
function repartir(profesionales: { id: string; peso: number }[], regla: "azar" | "reparto") {
  const puestos: Record<string, number[]> = Object.fromEntries(profesionales.map((p) => [p.id, profesionales.map(() => 0)]));
  for (let i = 0; i < PERSONAS; i++) {
    for (const [id, puesto] of Object.entries(rangoPorReparto({ profesionales, semilla: `ct_${i}|esp_1`, regla }))) puestos[id]![puesto]!++;
  }
  return { primero: (id: string) => puestos[id]![0]!, ultimo: (id: string) => puestos[id]!.at(-1)! };
}

describe("fraccionDeSemilla", () => {
  it("079 RG5 fraccionDeSemilla da los valores fijados", () => {
    expect(fraccionDeSemilla("a")).toBe(0.10352621681522578);
    expect(fraccionDeSemilla("ct_1|esp_1|prof_a")).toBe(0.7985344644403085);
    expect(fraccionDeSemilla("")).toBe(0.6689221885753796);
  });
});

describe("rangoPorReparto", () => {
  it("079 RG5 el reparto no depende del orden de la entrada", () => {
    const profesionales = doctores(70, 30);
    const base = { semilla: "ct_1|esp_1", regla: "reparto" as const };
    expect(rangoPorReparto({ ...base, profesionales })).toEqual({ [A]: 0, [B]: 1 });
    expect(rangoPorReparto({ ...base, profesionales: [...profesionales].reverse() })).toEqual({ [A]: 0, [B]: 1 });
  });

  it("079 PF4 la misma persona recibe siempre el mismo orden", () => {
    const orden = (persona: number) =>
      rangoPorReparto({ profesionales: doctores(1, 1), semilla: `ct_${persona}|esp_1`, regla: "azar" });
    const primeros = [1, 2, 3, 4, 5, 6].map((n) => (orden(n)[A] === 0 ? "a" : "b"));
    expect(primeros).toEqual(["a", "a", "b", "a", "b", "b"]);
    expect(orden(3)).toEqual(orden(3));
  });

  it("079 PF4 al azar entre dos, cada uno recibe entre 45 y 55 de cada 100 personas", () => {
    // Al azar los pesos guardados no cuentan.
    const { primero } = repartir(doctores(90, 0), "azar");
    expect(primero(A)).toBeGreaterThan(4_500);
    expect(primero(A)).toBeLessThan(5_500);
  });

  it("079 PF5 con pesos 70 y 30 el primero recibe entre 67 y 73 de cada 100 personas", () => {
    const { primero } = repartir(doctores(70, 30), "reparto");
    expect(primero(A)).toBeGreaterThan(6_700);
    expect(primero(A)).toBeLessThan(7_300);
  });

  it("con tres, cada uno recibe su parte", () => {
    const { primero } = repartir(doctores(50, 30, 20), "reparto");
    for (const [id, parte] of [[A, 5_000], [B, 3_000], [C, 2_000]] as const) {
      expect(Math.abs(primero(id) - parte)).toBeLessThan(300);
    }
  });

  it("079 PF5 un doctor con peso 0 queda siempre el último", () => {
    const { primero, ultimo } = repartir(doctores(0, 1, 1), "reparto");
    expect(primero(A)).toBe(0);
    expect(ultimo(A)).toBe(PERSONAS);
  });
});

describe("semillaDeReparto", () => {
  it("079 PF4 la semilla es la persona y la especialidad", () => {
    expect(semillaDeReparto("ct_1", "esp_1")).toBe("ct_1|esp_1");
    expect(semillaDeReparto("ct_1", null)).toBe("ct_1|sin");
    expect(semillaDeReparto(null, "esp_1")).toBeNull();
    expect(semillaDeReparto(undefined, null)).toBeNull();
  });
});
