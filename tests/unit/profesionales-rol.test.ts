import { beforeAll, describe, expect, it, vi } from "vitest";
import { appNavGroups, pantallasDeLaBarra, SETTINGS_ITEM, settingsSections } from "@/lib/nav";
import { esSoloProfesional } from "@/lib/auth/roles";
import { politicaDelRol } from "@/lib/auth/capacidades";

const sesion = vi.hoisted(() => ({
  role: "profesional",
  lecturas: 0,
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: sesion.role,
    // La política real del rol: la guarda no puede apoyarse en una inventada.
    politica: (await import("@/lib/auth/capacidades")).politicaDelRol(sesion.role) ?? {},
  }),
  getSessionOrNull: async () => null,
}));
// Cualquier lectura de datos antes de la guarda se cuenta y revienta: la
// respuesta sería 500, no 403, y la prueba lo vería.
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...original,
    getDb: () => {
      sesion.lecturas += 1;
      throw new Error("se leyeron datos antes de la guarda");
    },
  };
});
// Las dos banderas se simulan, no se leen (regla 5 de las tareas).
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));

/**
 * 075 · T49 — La cuenta del doctor no ve nada que no sea suyo.
 *
 * El menú se afirma sobre el modelo (`appNavGroups`), sin dibujar nada. Las
 * rutas cerradas (T49d) se agregan al final de este archivo.
 */

const hrefs = (groups: { items: { href: string }[] }[]) =>
  groups.flatMap((g) => g.items.map((i) => i.href));
const labels = (groups: { items: { label: string }[] }[]) =>
  groups.flatMap((g) => g.items.map((i) => i.label));

describe("075 P1 el menú de la cuenta profesional", () => {
  it("con la bandera: exactamente Mis citas y Mi disponibilidad, en un solo grupo", () => {
    const groups = appNavGroups({ agenda: true, profesionales: true, role: "profesional" });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.items.map((i) => [i.label, i.href])).toEqual([
      ["Mis citas", "/bookings"],
      ["Mi disponibilidad", "/bookings/disponibilidad"],
    ]);
    for (const item of groups[0]!.items) {
      expect(item.icon).toBeDefined();
      expect(item.badge).toBeUndefined();
    }
  });

  it("no lleva Bandeja, Pipeline, Contactos, Resultados, Agente, Laboratorio ni la guía", () => {
    const todos = hrefs(
      appNavGroups({ agenda: true, profesionales: true, role: "profesional" })
    );
    for (const cerrada of [
      "/inbox",
      "/pipeline",
      "/contacts",
      "/results",
      "/agent",
      "/lab",
      "/onboarding",
      "/settings",
      "/settings/team",
    ]) {
      expect(todos).not.toContain(cerrada);
    }
  });

  it("sin la bandera de profesionales: ninguna entrada (ni con la agenda encendida)", () => {
    expect(appNavGroups({ agenda: true, profesionales: false, role: "profesional" })).toEqual([]);
    expect(appNavGroups({ agenda: true, role: "profesional" })).toEqual([]);
    expect(appNavGroups({ role: "profesional" })).toEqual([]);
  });

  it("la bandera de profesionales basta: `profesionalesEnabled()` ya exige la agenda", () => {
    expect(labels(appNavGroups({ profesionales: true, role: "profesional" }))).toEqual([
      "Mis citas",
      "Mi disponibilidad",
    ]);
  });

  it("settingsSections con el rol: []", () => {
    expect(settingsSections({ role: "profesional" })).toEqual([]);
    expect(
      settingsSections({
        agenda: true,
        profesionales: true,
        sedes: true,
        atribucion: true,
        instagram: true,
        messenger: true,
        tiktok: true,
        role: "profesional",
      })
    ).toEqual([]);
  });

  it("ningún otro rol cambia: la opción nueva no los toca", () => {
    for (const role of ["owner", "admin", "member", "supervisor", null, undefined]) {
      for (const agenda of [false, true]) {
        const sin = appNavGroups({ agenda, role });
        const con = appNavGroups({ agenda, profesionales: true, role });
        expect(labels(con)).toEqual(labels(sin));
        expect(hrefs(con)).toEqual(hrefs(sin));
      }
    }
    // Y el menú de un operador sigue siendo el de hoy.
    expect(labels(appNavGroups({ agenda: true, profesionales: true, role: "member" }))).toEqual([
      "Bandeja",
      "Pipeline",
      "Contactos",
      "Citas",
      "Resultados",
    ]);
  });

  it("settingsSections de otro rol no cambia: un operador sigue viendo Apariencia", () => {
    const secciones = settingsSections({ role: "member" });
    expect(secciones.flatMap((s) => s.links.map((l) => l.label))).toContain("Apariencia");
  });
});

describe("075 P1 la barra de comandos y el riel no llevan a pantallas cerradas", () => {
  it("la cuenta profesional solo busca sus dos pantallas: ni Ajustes ni la Bandeja", () => {
    const pantallas = pantallasDeLaBarra({ agenda: true, profesionales: true, role: "profesional" });
    expect(pantallas.map((p) => p.href)).toEqual(["/bookings", "/bookings/disponibilidad"]);
    expect(pantallas.map((p) => p.href)).not.toContain(SETTINGS_ITEM.href);
  });

  it("sin la bandera la cuenta profesional no tiene a dónde ir desde la barra", () => {
    expect(pantallasDeLaBarra({ agenda: true, profesionales: false, role: "profesional" })).toEqual([]);
  });

  it("los demás roles: las mismas pantallas de hoy, con Ajustes al final", () => {
    for (const role of ["owner", "member", "supervisor"]) {
      const hoy = [...appNavGroups({ agenda: true, role }).flatMap((g) => g.items), SETTINGS_ITEM];
      expect(pantallasDeLaBarra({ agenda: true, profesionales: true, role })).toEqual(hoy);
      expect(pantallasDeLaBarra({ agenda: true, role })).toEqual(hoy);
    }
  });
});

describe("075 P1 esSoloProfesional", () => {
  it("solo el rol `profesional`", () => {
    expect(esSoloProfesional("profesional")).toBe(true);
    for (const role of ["owner", "admin", "member", "supervisor", "", null, undefined]) {
      expect(esSoloProfesional(role)).toBe(false);
    }
  });
});

/**
 * T49d — Las rutas que NO miraban el rol y que la política vacía del doctor
 * dejaba pasar. Cada una responde 403 ANTES de leer nada: `getDb` revienta si
 * se llama, y la respuesta sería 500.
 */
type Manejador = (req: Request, ctx?: unknown) => Promise<Response>;
type Ruta = { nombre: string; metodo: string; cargar: () => Promise<Record<string, Manejador>>; url: string; cuerpo?: unknown };

const RUTAS_CERRADAS: Ruta[] = [
  { nombre: "GET /api/analytics/equipo", metodo: "GET", url: "/api/analytics/equipo", cargar: () => import("@/app/api/analytics/equipo/route") as never },
  { nombre: "GET /api/quick-replies", metodo: "GET", url: "/api/quick-replies", cargar: () => import("@/app/api/quick-replies/route") as never },
  { nombre: "GET /api/presencia", metodo: "GET", url: "/api/presencia", cargar: () => import("@/app/api/presencia/route") as never },
  {
    nombre: "PUT /api/presencia",
    metodo: "PUT",
    url: "/api/presencia",
    cuerpo: { sessionId: "6f9619ff-8b86-4011-b42d-00c04fc964ff", accion: "conectar" },
    cargar: () => import("@/app/api/presencia/route") as never,
  },
  { nombre: "GET /api/pipeline/stages", metodo: "GET", url: "/api/pipeline/stages", cargar: () => import("@/app/api/pipeline/stages/route") as never },
  { nombre: "GET /api/templates", metodo: "GET", url: "/api/templates", cargar: () => import("@/app/api/templates/route") as never },
  { nombre: "GET /api/presencia/finalizar", metodo: "GET", url: "/api/presencia/finalizar", cargar: () => import("@/app/api/presencia/finalizar/route") as never },
  { nombre: "GET /api/settings/team", metodo: "GET", url: "/api/settings/team", cargar: () => import("@/app/api/settings/team/route") as never },
  // Las mutaciones que no miraban el rol (ni una capacidad, ni la visibilidad de un hilo).
  { nombre: "POST /api/pipeline/stages", metodo: "POST", url: "/api/pipeline/stages", cuerpo: { name: "Etapa nueva" }, cargar: () => import("@/app/api/pipeline/stages/route") as never },
  { nombre: "PATCH /api/pipeline/stages/[id]", metodo: "PATCH", url: "/api/pipeline/stages/stage_1", cuerpo: { name: "Otro nombre" }, cargar: () => import("@/app/api/pipeline/stages/[id]/route") as never },
  { nombre: "DELETE /api/pipeline/stages/[id]", metodo: "DELETE", url: "/api/pipeline/stages/stage_1", cargar: () => import("@/app/api/pipeline/stages/[id]/route") as never },
  {
    nombre: "POST /api/presencia/finalizar",
    metodo: "POST",
    url: "/api/presencia/finalizar",
    cuerpo: { version: "a".repeat(64), nuevoResponsable: null },
    cargar: () => import("@/app/api/presencia/finalizar/route") as never,
  },
  { nombre: "POST /api/seed/demo", metodo: "POST", url: "/api/seed/demo", cargar: () => import("@/app/api/seed/demo/route") as never },
];

function pedir(ruta: Ruta): Request {
  return new Request(`http://localhost${ruta.url}`, {
    method: ruta.metodo,
    ...(ruta.cuerpo ? { body: JSON.stringify(ruta.cuerpo), headers: { "content-type": "application/json" } } : {}),
  });
}

describe("075 P1 rutas cerradas a la cuenta profesional", () => {
  beforeAll(async () => {
    // Las rutas registran sus errores con `console.error`: aquí son esperados.
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Importa todas una vez: la primera carga de los módulos del servidor es lenta.
    for (const ruta of RUTAS_CERRADAS) await ruta.cargar();
  }, 60_000);

  it("la política del rol es vacía: sin esta guarda, cada una de estas rutas lo dejaría pasar", () => {
    expect(politicaDelRol("profesional")).toEqual({});
  });

  it.each(RUTAS_CERRADAS)("075 P1 las rutas cerradas responden 403 al rol — $nombre", async (ruta) => {
    sesion.role = "profesional";
    sesion.lecturas = 0;
    const modulo = await ruta.cargar();
    const respuesta = await modulo[ruta.metodo]!(pedir(ruta), { params: Promise.resolve({}) });
    expect(respuesta.status).toBe(403);
    expect(((await respuesta.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    expect(sesion.lecturas).toBe(0);
  });

  it.each(RUTAS_CERRADAS)("la guarda no cambia la respuesta de otro rol — $nombre", async (ruta) => {
    // Con el propietario, el operador y el supervisor la ruta sigue su camino:
    // aquí revienta en `getDb` (500), pero nunca en la guarda del rol.
    for (const role of ["owner", "member", "supervisor"]) {
      sesion.role = role;
      sesion.lecturas = 0;
      const modulo = await ruta.cargar();
      const respuesta = await modulo[ruta.metodo]!(pedir(ruta), { params: Promise.resolve({}) });
      const cuerpo = (await respuesta.clone().json().catch(() => null)) as { error?: { message?: string } } | null;
      expect(cuerpo?.error?.message).not.toBe("No disponible para esta cuenta");
    }
    sesion.role = "profesional";
  });
});
