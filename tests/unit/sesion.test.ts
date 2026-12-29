import { readdirSync, readFileSync } from "node:fs";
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
  SESION_DURA_S,
  SESION_RENUEVA_CADA_S,
  SESION_REVISAR_CADA_S,
  TEXTO_SESION_EXPIRADA,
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

/** Lo que solo se ve con un navegador y la base lo prueba el guion; aquí, que el cableado siga puesto. */
const fuente = (ruta: string) => readFileSync(ruta, "utf8");

describe("cuánto dura y quién la renueva", () => {
  it("077 S1 la sesión dura 30 días y se renueva como mucho una vez al día", () => {
    expect(SESION_DURA_S).toBe(2_592_000);
    expect(SESION_RENUEVA_CADA_S).toBe(86_400);
    expect(SESION_REVISAR_CADA_S).toBe(3_600);
    const auth = fuente("src/lib/auth/index.ts");
    expect(auth).toContain("expiresIn: SESION_DURA_S");
    expect(auth).toContain("updateAge: SESION_RENUEVA_CADA_S");
    // Con `deferSessionRefresh` el navegador renueva con un POST sin cuerpo, y en Next eso es un 415.
    expect(auth).not.toContain("deferSessionRefresh");
  });

  it("077 S2 el servidor lee la sesión sin renovarla, y siempre por el mismo sitio", () => {
    expect(fuente("src/lib/auth/session.ts")).toContain("query: { disableRefresh: true }");
    const conLectura = (readdirSync("src", { recursive: true }) as string[]).filter(
      (ruta) => /\.tsx?$/.test(ruta) && fuente(`src/${ruta}`).includes("api.getSession(")
    );
    expect(conLectura).toEqual(["lib/auth/session.ts"]);
  });

  it("077 S2 el navegador pregunta por la sesión cada hora y al volver a la ventana", () => {
    const cliente = fuente("src/lib/auth/client.ts");
    expect(cliente).toContain("refetchInterval: SESION_REVISAR_CADA_S");
    expect(cliente).toContain("refetchOnWindowFocus: true");
    expect(fuente("src/components/app-shell.tsx")).toContain("<MantenerSesion />");
    const mantener = fuente("src/components/mantener-sesion.tsx");
    for (const uso of ["useSession()", "marcarSesionPrevia()", "salirPorSesionVencida()"]) {
      expect(mantener).toContain(uso);
    }
  });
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

describe("la pantalla de inicio", () => {
  it("077 S3 la pantalla de inicio muestra el aviso con lo que dice el servidor", () => {
    const pagina = fuente("src/app/(auth)/login/page.tsx");
    expect(pagina).toContain("getSessionOrNull()");
    expect(pagina).toContain("haySesion=");
    const formulario = fuente("src/app/(auth)/login/login-form.tsx");
    for (const uso of ["debeAvisarExpirada(", "huboSesionPrevia()", "TEXTO_SESION_EXPIRADA", 'role="status"']) {
      expect(formulario).toContain(uso);
    }
    expect(TEXTO_SESION_EXPIRADA).toBe("Tu sesión expiró, vuelve a iniciar sesión.");
  });
});

describe("cerrar sesión no es que venza", () => {
  it("077 S4 cerrar sesión olvida la marca", () => {
    expect(fuente("src/components/app-nav.tsx")).toContain("olvidarSesionPrevia()");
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

  it("077 X5 un 401 de la bandeja sale a iniciar sesión", () => {
    expect(fuente("src/components/inbox/inbox-client.tsx")).toContain("salirPorSesionVencida()");
  });
});
