import { describe, expect, it } from "vitest";
import { avisoDeCuentaDeInactivo } from "@/lib/agenda-profesionales";

/**
 * 075 (T62c) — La fila de un profesional que ya no atiende: si todavía tiene
 * cuenta, se dice que esa cuenta ya no ve citas y quién la desactiva. Sin
 * cuenta, la fila dice «Sin cuenta» y no hay nada más que avisar.
 */
describe("075 C6 la cuenta de un profesional inactivo", () => {
  it("un inactivo con cuenta: dice que ya no ve citas y que el propietario la desactiva en Equipo", () => {
    expect(avisoDeCuentaDeInactivo({ activo: false, cuenta: { memberId: "m_1", nombre: "Dra. Ruiz" } })).toBe(
      "Su cuenta (Dra. Ruiz) ya no ve citas. Para que no pueda entrar, el propietario la desactiva en Ajustes → Equipo."
    );
  });

  it("un activo, o un inactivo sin cuenta, no lleva aviso", () => {
    expect(avisoDeCuentaDeInactivo({ activo: true, cuenta: { memberId: "m_1", nombre: "Dra. Ruiz" } })).toBeNull();
    expect(avisoDeCuentaDeInactivo({ activo: false, cuenta: null })).toBeNull();
    expect(avisoDeCuentaDeInactivo({ activo: true, cuenta: null })).toBeNull();
  });
});
