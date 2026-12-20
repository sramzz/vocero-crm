import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T09 — Profesionales: servidor y rutas (contrato § 2.2). La base es de
 * mentira; las banderas y la sesión se simulan (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({ on: true, sesion: true, rol: "owner" }));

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

import { GET, POST } from "@/app/api/agenda/profesionales/route";

const unica = (restriccion: string) =>
  Object.assign(new Error("duplicate key"), { code: "23505", constraint_name: restriccion });
const peticion = (metodo: string, cuerpo?: unknown, url = "http://localhost/api/agenda/profesionales") =>
  new Request(url, {
    method: metodo,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

const fila = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, orden: 0, activo: true, memberId: null, ...extra,
});

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
});

describe("GET /api/agenda/profesionales", () => {
  it("sin sesión, 401; con sesión y la bandera apagada, 404", async () => {
    h.sesion = false;
    expect((await GET(peticion("GET"))).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await GET(peticion("GET"))).status).toBe(404);
    expect((await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [] }))).status).toBe(404);
  });

  it("cualquier sesión lee los activos, con sus especialidades y su cuenta", async () => {
    h.rol = "member";
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { memberId: "mem_9" })]);
    falsa.con(schema.profesionalEspecialidad, [{ profesionalId: "prof_1", id: "esp_1", nombre: "Ortodoncia" }]);
    falsa.con(schema.franjaProfesional, [{ profesionalId: "prof_1", id: "sede_1", nombre: "Poblado" }]);
    falsa.con(schema.member, [{ memberId: "mem_9", nombre: "Ana Ruiz" }]);
    falsa.con(schema.solicitudCambio, [{ profesionalId: "prof_1" }]);
    const res = await GET(peticion("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      profesionales: [{
        id: "prof_1", nombre: "Dra. Ruiz", orden: 0, activo: true,
        especialidades: [{ id: "esp_1", nombre: "Ortodoncia" }],
        sedes: [{ id: "sede_1", nombre: "Poblado" }],
        cuenta: { memberId: "mem_9", nombre: "Ana Ruiz" },
        solicitudPendiente: true,
      }],
    });
  });

  it("075 C1 ?todos=1 es solo para quien configura", async () => {
    const url = "http://localhost/api/agenda/profesionales?todos=1";
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz"), fila("prof_2", "Dr. Gómez", { activo: false })]);
    h.rol = "member";
    expect((await GET(peticion("GET", undefined, url))).status).toBe(403);
    h.rol = "supervisor";
    const res = await GET(peticion("GET", undefined, url));
    expect(res.status).toBe(200);
    expect((await res.json()).profesionales).toHaveLength(2);
  });

  it("sin profesionales responde una lista vacía", async () => {
    const res = await GET(peticion("GET"));
    expect(await res.json()).toEqual({ profesionales: [] });
  });
});

describe("POST /api/agenda/profesionales", () => {
  it("el operador no escribe (403) y no se toca la base", async () => {
    h.rol = "member";
    const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [] }));
    expect(res.status).toBe(403);
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("un doctor se crea sin memberId (201) y se guarda con su organización", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    const res = await POST(peticion("POST", { nombre: " Dra. Ruiz ", especialidadIds: [] }));
    expect(res.status).toBe(201);
    expect((await res.json()).profesional).toMatchObject({ nombre: "Dra. Ruiz", cuenta: null });
    const [insercion] = falsa.de(schema.profesional, "insert");
    expect(insercion?.valores).toMatchObject({ organizationId: "org_1", nombre: "Dra. Ruiz", memberId: null });
    expect((insercion?.valores as { id: string }).id).toMatch(/^prof_/);
  });

  it("guarda las especialidades en profesional_especialidad", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_1" }, { id: "esp_2" }]);
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: ["esp_1", "esp_2"] }));
    expect(res.status).toBe(201);
    const [vinculos] = falsa.de(schema.profesionalEspecialidad, "insert");
    expect(vinculos?.valores).toHaveLength(2);
  });

  it("una especialidad que no existe → 422 especialidad_invalida", async () => {
    falsa.con(schema.especialidad, [{ id: "esp_1" }]);
    const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: ["esp_1", "esp_x"] }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("especialidad_invalida");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("cuenta_invalida: un miembro de rol member y uno desactivado", async () => {
    for (const cuenta of [
      { role: "member", activo: true, retiradoAt: null },
      { role: "profesional", activo: false, retiradoAt: null },
      { role: "profesional", activo: true, retiradoAt: new Date() },
    ]) {
      falsa.reset();
      falsa.con(schema.member, [cuenta]);
      const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [], memberId: "mem_9" }));
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("cuenta_invalida");
      expect(falsa.escrituras).toHaveLength(0);
    }
  });

  it("cuenta_invalida: el miembro no existe en la organización", async () => {
    const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [], memberId: "mem_otra_org" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("cuenta_invalida");
  });

  it("vincular una cuenta válida: el propietario sí; el supervisor, 403", async () => {
    falsa.con(schema.member, [{ role: "profesional", activo: true, retiradoAt: null, memberId: "mem_9", nombre: "Ana" }]);
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { memberId: "mem_9" })]);
    const body = { nombre: "Dra. Ruiz", especialidadIds: [], memberId: "mem_9" };
    expect((await POST(peticion("POST", body))).status).toBe(201);
    h.rol = "supervisor";
    const res = await POST(peticion("POST", body));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
  });

  it("nombre repetido → 409 duplicado; cuenta ya vinculada → 409 cuenta_en_uso", async () => {
    falsa.fallos.insert.push(unica("profesional_org_nombre_uq"));
    let res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [] }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicado");

    falsa.con(schema.member, [{ role: "profesional", activo: true, retiradoAt: null }]);
    falsa.fallos.insert.push(unica("profesional_org_member_uq"));
    res = await POST(peticion("POST", { nombre: "Dr. Gómez", especialidadIds: [], memberId: "mem_9" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("cuenta_en_uso");
  });

  it("ya hay 60 activos → 409 limite", async () => {
    falsa.con(schema.profesional, [{ n: 60 }]);
    const res = await POST(peticion("POST", { nombre: "Dra. Ruiz", especialidadIds: [] }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("limite");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("cuerpo inválido → 422 invalid_body", async () => {
    const res = await POST(peticion("POST", { nombre: "", especialidadIds: [] }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
  });
});
