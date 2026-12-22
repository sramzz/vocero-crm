import { describe, expect, it } from "vitest";
import { resolverPreferido } from "@/server/agenda/profesionales/disponibilidad";

/**
 * 075 T28 — Quién es el preferido (M2): el que la persona pidió, su habitual o
 * nadie. Puro. Las cinco filas de la tabla del plan § 5 y sus bordes.
 */

const APTOS = ["pr_ruiz", "pr_gomez"];
const sin = { preferidoId: null, motivo: null, solo: false, pedidoNoApto: false } as const;

describe("resolverPreferido — las cinco filas de la tabla", () => {
  it("1. pedido y apto → el pedido, motivo «pedido», solo él (aunque «cualquiera» sea true)", () => {
    for (const cualquiera of [false, true]) {
      expect(resolverPreferido({ pedidoId: "pr_gomez", habitualId: null, aptos: APTOS, cualquiera })).toEqual({
        preferidoId: "pr_gomez", motivo: "pedido", solo: true, pedidoNoApto: false,
      });
    }
  });

  it("2. pedido que no hace el servicio → pedidoNoApto, sin preferido (quien llama responde sin horas)", () => {
    expect(resolverPreferido({ pedidoId: "pr_perez", habitualId: null, aptos: APTOS, cualquiera: false })).toEqual({
      preferidoId: null, motivo: null, solo: false, pedidoNoApto: true,
    });
  });

  it("3. sin pedido, habitual apto, «cualquiera» false → el habitual, motivo «habitual», solo él", () => {
    expect(resolverPreferido({ pedidoId: null, habitualId: "pr_ruiz", aptos: APTOS, cualquiera: false })).toEqual({
      preferidoId: "pr_ruiz", motivo: "habitual", solo: true, pedidoNoApto: false,
    });
  });

  it("4. sin pedido, habitual apto, «cualquiera» true → el habitual gana los empates pero se abren los demás", () => {
    expect(resolverPreferido({ pedidoId: null, habitualId: "pr_ruiz", aptos: APTOS, cualquiera: true })).toEqual({
      preferidoId: "pr_ruiz", motivo: "habitual", solo: false, pedidoNoApto: false,
    });
  });

  it("5. lo demás: sin pedido ni habitual → sin preferido", () => {
    expect(resolverPreferido({ pedidoId: null, habitualId: null, aptos: APTOS, cualquiera: false })).toEqual(sin);
    expect(resolverPreferido({ pedidoId: null, habitualId: null, aptos: APTOS, cualquiera: true })).toEqual(sin);
  });
});

describe("resolverPreferido — bordes", () => {
  it("un habitual que no hace el servicio (o está inactivo, así que no está en la lista) no cuenta", () => {
    expect(resolverPreferido({ pedidoId: null, habitualId: "pr_perez", aptos: APTOS, cualquiera: false })).toEqual(sin);
    expect(resolverPreferido({ pedidoId: null, habitualId: "pr_perez", aptos: APTOS, cualquiera: true })).toEqual(sin);
  });

  it("el pedido pesa más que el habitual", () => {
    const r = resolverPreferido({ pedidoId: "pr_gomez", habitualId: "pr_ruiz", aptos: APTOS, cualquiera: false });
    expect(r).toMatchObject({ preferidoId: "pr_gomez", motivo: "pedido", solo: true });
  });

  it("un pedido que no hace el servicio no se cambia en silencio por el habitual", () => {
    const r = resolverPreferido({ pedidoId: "pr_perez", habitualId: "pr_ruiz", aptos: APTOS, cualquiera: false });
    expect(r.pedidoNoApto).toBe(true);
    expect(r.preferidoId).toBeNull();
  });

  it("sin aptos, un pedido siempre es no apto y un habitual no cuenta", () => {
    expect(resolverPreferido({ pedidoId: "pr_ruiz", habitualId: null, aptos: [], cualquiera: false }).pedidoNoApto).toBe(true);
    expect(resolverPreferido({ pedidoId: null, habitualId: "pr_ruiz", aptos: [], cualquiera: false })).toEqual(sin);
  });

  it("un pedido vacío no es un pedido", () => {
    expect(resolverPreferido({ pedidoId: "", habitualId: "pr_ruiz", aptos: APTOS, cualquiera: false })).toMatchObject({
      preferidoId: "pr_ruiz", motivo: "habitual", pedidoNoApto: false,
    });
  });
});
