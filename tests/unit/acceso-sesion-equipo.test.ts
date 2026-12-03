import { describe, expect, it } from "vitest";
import { accesoDeSesion } from "@/server/auth/on-signup";

describe("acceso de sesión después de un cambio de estado del miembro", () => {
  const corte = new Date("2026-12-02T12:00:00.000Z");
  const anterior = new Date(corte.getTime() - 1);
  const posterior = new Date(corte.getTime() + 1);

  it("conserva el acceso de una membresía activa existente sin revocación", () => {
    expect(accesoDeSesion({ activo: true, accesoRevocadoAt: null }, anterior)).toBe(true);
  });

  it("rechaza una sesión posterior al corte si la membresía sigue desactivada", () => {
    expect(accesoDeSesion({ activo: false, accesoRevocadoAt: corte }, posterior)).toBe(false);
  });

  it("tras reactivar exige una sesión estrictamente posterior a la revocación", () => {
    const reactivada = { activo: true, accesoRevocadoAt: corte };
    expect(accesoDeSesion(reactivada, anterior)).toBe(false);
    expect(accesoDeSesion(reactivada, corte)).toBe(false);
    expect(accesoDeSesion(reactivada, posterior)).toBe(true);
  });
});
