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
import { DELETE, PATCH } from "@/app/api/agenda/especialidades/[id]/route";

const unica = Object.assign(new Error("duplicate key"), { code: "23505" });
const json = (metodo: string, cuerpo?: unknown) =>
  new Request("http://localhost/api/agenda/especialidades", {
    method: metodo,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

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

describe("PATCH y DELETE /api/agenda/especialidades/{id}", () => {
  it("PATCH renombra (200)", async () => {
    falsa.retornosUpdate.push([{ id: "esp_1", nombre: "Endodoncia" }]);
    const res = await PATCH(json("PATCH", { nombre: "Endodoncia" }), ctx("esp_1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ especialidad: { id: "esp_1", nombre: "Endodoncia" } });
  });

  it("PATCH con un nombre repetido → 409 duplicada", async () => {
    falsa.fallos.update.push(unica);
    const res = await PATCH(json("PATCH", { nombre: "Ortodoncia" }), ctx("esp_1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicada");
  });

  it("PATCH de una que no existe o no es de la organización → 404", async () => {
    const res = await PATCH(json("PATCH", { nombre: "Otra" }), ctx("esp_x"));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("DELETE: 409 en_uso si un profesional la tiene", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_1" }]);
    falsa.con(schema.profesionalEspecialidad, [{ id: 1 }]);
    const res = await DELETE(json("DELETE"), ctx("esp_1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("en_uso");
    expect(falsa.de(schema.especialidad, "delete")).toHaveLength(0);
  });

  it("DELETE: 409 en_uso si un servicio la usa", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_1" }]);
    falsa.con(schema.servicio, [{ id: "srv_1" }]);
    const res = await DELETE(json("DELETE"), ctx("esp_1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("en_uso");
  });

  it("DELETE: sin uso la borra (200 ok)", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_1" }]);
    const res = await DELETE(json("DELETE"), ctx("esp_1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(falsa.de(schema.especialidad, "delete")).toHaveLength(1);
  });

  it("DELETE: el operador no borra (403); la bandera apagada responde 404", async () => {
    h.rol = "member";
    expect((await DELETE(json("DELETE"), ctx("esp_1"))).status).toBe(403);
    h.rol = "owner";
    h.on = false;
    expect((await DELETE(json("DELETE"), ctx("esp_1"))).status).toBe(404);
    expect((await PATCH(json("PATCH", { nombre: "A" }), ctx("esp_1"))).status).toBe(404);
  });
});
