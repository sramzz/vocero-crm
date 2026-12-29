import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLAVE_SESION_PREVIA,
  debeAvisarExpirada,
  huboEn,
  huboSesionPrevia,
  marcarEn,
  marcarSesionPrevia,
  olvidarEn,
  olvidarSesionPrevia,
  type AlmacenSesion,
} from "@/lib/sesion";

/** 077 — La sesión: cuánto dura, si hubo una en este navegador y cómo se sale cuando vence. */

function memoria(): AlmacenSesion & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => void datos.set(k, v),
    removeItem: (k) => void datos.delete(k),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("hubo una sesión en este navegador", () => {
  it("077 S3 marcar, saber y olvidar que hubo una sesión", () => {
    const a = memoria();
    expect(huboEn(a)).toBe(false);
    marcarEn(a);
    expect(huboEn(a)).toBe(true);
    expect([...a.datos.keys()]).toEqual([CLAVE_SESION_PREVIA]);
    olvidarEn(a);
    expect(huboEn(a)).toBe(false);
    expect(a.datos.size).toBe(0);
  });

  it("077 S3 S4 el aviso sale solo si hubo sesión y ya no hay", () => {
    expect(debeAvisarExpirada({ hubo: true, haySesion: false })).toBe(true);
    expect(debeAvisarExpirada({ hubo: true, haySesion: true })).toBe(false);
    expect(debeAvisarExpirada({ hubo: false, haySesion: false })).toBe(false);
    expect(debeAvisarExpirada({ hubo: false, haySesion: true })).toBe(false);
  });

  it("077 S4 un almacén que lanza no rompe nada", () => {
    const lanza = () => {
      throw new Error("almacenamiento bloqueado");
    };
    const roto: AlmacenSesion = { getItem: lanza, setItem: lanza, removeItem: lanza };
    expect(() => marcarEn(roto)).not.toThrow();
    expect(() => olvidarEn(roto)).not.toThrow();
    expect(huboEn(roto)).toBe(false);

    vi.stubGlobal("localStorage", undefined);
    expect(huboSesionPrevia()).toBe(false);
    expect(() => marcarSesionPrevia()).not.toThrow();
    expect(() => olvidarSesionPrevia()).not.toThrow();
  });
});

describe("salir cuando la sesión venció", () => {
  beforeEach(() => {
    // «Una vez por página» vive en el módulo: cada caso estrena uno.
    vi.resetModules();
  });

  it("077 X5 salirPorSesionVencida navega a /login una sola vez, y nunca desde /login", async () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { pathname: "/pipeline", assign } });
    const pipeline = await import("@/lib/sesion");
    pipeline.salirPorSesionVencida();
    pipeline.salirPorSesionVencida();
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("/login");

    vi.resetModules();
    const enLogin = vi.fn();
    vi.stubGlobal("window", { location: { pathname: "/login", assign: enLogin } });
    (await import("@/lib/sesion")).salirPorSesionVencida();
    expect(enLogin).not.toHaveBeenCalled();
  });
});
