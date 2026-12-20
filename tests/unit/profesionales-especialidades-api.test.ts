import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T08 — Especialidades: servidor y rutas (contrato § 2.1). La base es de
 * mentira; las banderas y la sesión se simulan (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({
  on: true,
  sesion: true,
  rol: "owner",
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
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { GET, POST } from "@/app/api/agenda/especialidades/route";

const unica = Object.assign(new Error("duplicate key"), { code: "23505" });
const json = (metodo: string, cuerpo?: unknown) =>
  new Request("http://localhost/api/agenda/especialidades", {
    method: metodo,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
});

describe("GET y POST /api/agenda/especialidades", () => {
  it("sin sesión, 401; con sesión y la bandera apagada, 404", async () => {
    h.sesion = false;
    expect((await GET()).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await GET()).status).toBe(404);
    expect((await POST(json("POST", { nombre: "Ortodoncia" }))).status).toBe(404);
  });

  it("GET lo puede leer cualquier sesión, también un operador", async () => {
    h.rol = "member";
    falsa.con(schema.especialidad, [{ id: "esp_1", nombre: "Ortodoncia" }]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ especialidades: [{ id: "esp_1", nombre: "Ortodoncia" }] });
  });

  it("POST: el operador no escribe (403) y no se toca la base", async () => {
    h.rol = "member";
    const res = await POST(json("POST", { nombre: "Ortodoncia" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("POST: el propietario crea (201) y el supervisor también", async () => {
    const res = await POST(json("POST", { nombre: "  Ortodoncia " }));
    expect(res.status).toBe(201);
    const cuerpo = await res.json();
    expect(cuerpo.especialidad).toMatchObject({ nombre: "Ortodoncia" });
    expect(cuerpo.especialidad.id).toMatch(/^esp_/);
    const [insercion] = falsa.de(schema.especialidad, "insert");
    expect(insercion?.valores).toMatchObject({ organizationId: "org_1", nombre: "Ortodoncia" });

    h.rol = "supervisor";
    expect((await POST(json("POST", { nombre: "Endodoncia" }))).status).toBe(201);
  });

  it("POST: nombre repetido → 409 duplicada", async () => {
    falsa.fallos.insert.push(unica);
    const res = await POST(json("POST", { nombre: "Ortodoncia" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicada");
  });

  it("POST: cuerpo inválido → 422", async () => {
    const res = await POST(json("POST", { nombre: "" }));
    expect(res.status).toBe(422);
  });
});
