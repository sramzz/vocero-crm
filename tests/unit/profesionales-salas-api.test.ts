import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T10 — Salas: servidor y rutas (contrato § 2.5). La base es de mentira;
 * las banderas, la sesión y las sedes del actor se simulan (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({
  on: true,
  sesion: true,
  rol: "owner",
  sedes: [] as { id: string }[],
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.on,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/auth/session", async () => {
  class UnauthorizedError extends Error {}
  const { politicaDelRol } = await import("@/lib/auth/capacidades");
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!h.sesion) throw new UnauthorizedError("No autenticado");
      return {
        userId: "u_1", memberId: "mem_1", organizationId: "org_1",
        role: h.rol, politica: politicaDelRol(h.rol),
      };
    },
  };
});
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes }));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ bufferMinutes: 10 }) }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { GET, POST } from "@/app/api/agenda/salas/route";

const unica = Object.assign(new Error("duplicate key"), { code: "23505" });
const peticion = (metodo: string, cuerpo?: unknown, url = "http://localhost/api/agenda/salas") =>
  new Request(url, { method: metodo, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });

const salaFila = (id: string, sedeId: string, extra: Record<string, unknown> = {}) => ({
  id, sedeId, sedeNombre: sedeId === "sede_poblado" ? "Poblado" : "Laureles", nombre: `Sala ${id}`,
  orden: 0, equipamiento: [], limpiezaMinutos: null, activa: true, ...extra,
});
const sedeFila = (id: string, retiradaAt: Date | null = null) => ({ id, nombre: id === "sede_poblado" ? "Poblado" : "Laureles", retiradaAt });

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
  h.sedes = [];
});

describe("GET /api/agenda/salas", () => {
  it("sin sesión, 401; con la bandera apagada, 404", async () => {
    h.sesion = false;
    expect((await GET(peticion("GET"))).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await GET(peticion("GET"))).status).toBe(404);
    expect((await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }))).status).toBe(404);
  });

  it("cualquier sesión lee las activas con la limpieza por defecto del negocio", async () => {
    h.rol = "member";
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado", { equipamiento: ["Rayos X"], limpiezaMinutos: 5 })]);
    const res = await GET(peticion("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      salas: [{
        id: "sala_1", sedeId: "sede_poblado", sedeNombre: "Poblado", nombre: "Sala sala_1",
        orden: 0, equipamiento: ["Rayos X"], limpiezaMinutos: 5, activa: true,
      }],
      limpiezaPorDefecto: 10,
    });
  });

  it("?todas=1: el operador, 403; el supervisor solo ve las de su sede", async () => {
    const url = "http://localhost/api/agenda/salas?todas=1";
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado"), salaFila("sala_2", "sede_laureles", { activa: false })]);
    h.rol = "member";
    expect((await GET(peticion("GET", undefined, url))).status).toBe(403);

    h.rol = "supervisor";
    h.sedes = [{ id: "sede_poblado" }];
    const sup = await (await GET(peticion("GET", undefined, url))).json();
    expect(sup.salas.map((s: { id: string }) => s.id)).toEqual(["sala_1"]);

    h.rol = "owner";
    const dueno = await (await GET(peticion("GET", undefined, url))).json();
    expect(dueno.salas.map((s: { id: string }) => s.id)).toEqual(["sala_1", "sala_2"]);
  });
});

describe("POST /api/agenda/salas", () => {
  it("el operador no escribe (403) y no se toca la base", async () => {
    h.rol = "member";
    const res = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }));
    expect(res.status).toBe(403);
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("075 C2 el supervisor crea salas solo en su sede", async () => {
    h.rol = "supervisor";
    h.sedes = [{ id: "sede_poblado" }];
    falsa.con(schema.sede, [sedeFila("sede_poblado")]);
    const ok = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "Sala sup" }));
    expect(ok.status).toBe(201);
    expect((await ok.json()).sala).toMatchObject({ sedeId: "sede_poblado", nombre: "Sala sup", sedeNombre: "Poblado" });

    falsa.reset();
    const otra = await POST(peticion("POST", { sedeId: "sede_laureles", nombre: "Sala sup" }));
    expect(otra.status).toBe(403);
    expect((await otra.json()).error.code).toBe("forbidden");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("limpieza 121 → 422 y no se guarda nada", async () => {
    const res = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1", limpiezaMinutos: 121 }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("limpiezaMinutos: null se guarda como null, no como 0; el equipamiento se normaliza", async () => {
    falsa.con(schema.sede, [sedeFila("sede_poblado")]);
    const res = await POST(peticion("POST", {
      sedeId: "sede_poblado", nombre: "C1", limpiezaMinutos: null, equipamiento: ["Rayos X", " rayos  x "],
    }));
    expect(res.status).toBe(201);
    const [insercion] = falsa.de(schema.sala, "insert");
    expect(insercion?.valores).toMatchObject({
      organizationId: "org_1", sedeId: "sede_poblado", nombre: "C1",
      limpiezaMinutos: null, equipamiento: ["Rayos X"],
    });
    expect((insercion?.valores as { id: string }).id).toMatch(/^sala_/);
  });

  it("sin limpieza en el cuerpo se guarda null (usa la del negocio)", async () => {
    falsa.con(schema.sede, [sedeFila("sede_poblado")]);
    await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }));
    expect(falsa.de(schema.sala, "insert")[0]?.valores).toMatchObject({ limpiezaMinutos: null, equipamiento: [] });
  });

  it("sede_invalida: no existe o está retirada → 422", async () => {
    let res = await POST(peticion("POST", { sedeId: "sede_x", nombre: "C1" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("sede_invalida");

    falsa.con(schema.sede, [sedeFila("sede_poblado", new Date())]);
    res = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("sede_invalida");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("mismo nombre en la sede → 409 duplicada", async () => {
    falsa.con(schema.sede, [sedeFila("sede_poblado")]);
    falsa.fallos.insert.push(unica);
    const res = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicada");
  });

  it("ya hay 60 activas → 409 limite", async () => {
    falsa.con(schema.sede, [sedeFila("sede_poblado")]);
    falsa.con(schema.sala, [{ n: 60 }]);
    const res = await POST(peticion("POST", { sedeId: "sede_poblado", nombre: "C1" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("limite");
  });
});
