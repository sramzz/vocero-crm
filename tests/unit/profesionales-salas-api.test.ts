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
import { PATCH } from "@/app/api/agenda/salas/[id]/route";

const unica = Object.assign(new Error("duplicate key"), { code: "23505" });
const peticion = (metodo: string, cuerpo?: unknown, url = "http://localhost/api/agenda/salas") =>
  new Request(url, { method: metodo, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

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

describe("PATCH /api/agenda/salas/{id}", () => {
  const patch = (cuerpo: unknown, id = "sala_1") =>
    PATCH(peticion("PATCH", cuerpo, `http://localhost/api/agenda/salas/${id}`), ctx(id));

  it("sin sesión, 401; la bandera apagada, 404; el operador, 403", async () => {
    h.sesion = false;
    expect((await patch({ nombre: "X" })).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await patch({ nombre: "X" })).status).toBe(404);
    h.on = true;
    h.rol = "member";
    expect((await patch({ nombre: "X" })).status).toBe(403);
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("una sala que no existe o es de otra organización → 404 not_found", async () => {
    const res = await patch({ nombre: "X" }, "sala_x");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("el supervisor de Poblado no edita una sala de Laureles (403) y sí una de Poblado", async () => {
    h.rol = "supervisor";
    h.sedes = [{ id: "sede_poblado" }];
    falsa.con(schema.sala, [salaFila("sala_1", "sede_laureles")]);
    const res = await patch({ nombre: "X" });
    expect(res.status).toBe(403);
    expect(falsa.escrituras).toHaveLength(0);

    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    expect((await patch({ nombre: "X" })).status).toBe(200);
  });

  it("edita nombre, equipamiento y limpieza; la limpieza null vuelve al valor del negocio", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado", { limpiezaMinutos: 5 })]);
    falsa.retornosUpdate.push([salaFila("sala_1", "sede_poblado", { nombre: "C1", equipamiento: ["Rayos X"], limpiezaMinutos: null })]);
    const res = await patch({ nombre: "C1", equipamiento: ["Rayos X", " rayos x"], limpiezaMinutos: null });
    expect(res.status).toBe(200);
    expect((await res.json()).sala).toMatchObject({ nombre: "C1", sedeNombre: "Poblado", limpiezaMinutos: null });
    expect(falsa.de(schema.sala, "update")[0]?.valores).toMatchObject({
      nombre: "C1", equipamiento: ["Rayos X"], limpiezaMinutos: null,
    });
  });

  it("la sede no se puede cambiar: el cuerpo con sedeId no la mueve", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    expect((await patch({ sedeId: "sede_laureles", nombre: "X" })).status).toBe(200);
    expect(falsa.de(schema.sala, "update")[0]?.valores).not.toHaveProperty("sedeId");
  });

  it("nombre repetido en la sede → 409 duplicada", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    falsa.fallos.update.push(unica);
    const res = await patch({ nombre: "Consultorio 2" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicada");
  });

  it("activa: false → 200 cuando no hay citas por venir", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    falsa.con(schema.booking, [{ n: 0 }]);
    falsa.retornosUpdate.push([salaFila("sala_1", "sede_poblado", { activa: false })]);
    const res = await patch({ activa: false });
    expect(res.status).toBe(200);
    expect((await res.json()).sala.activa).toBe(false);
  });

  it("con citas por venir pide confirmar (409 con_citas) y con la confirmación no toca booking", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    falsa.con(schema.booking, [{ n: 2 }]);
    const res = await patch({ activa: false });
    expect(res.status).toBe(409);
    const cuerpo = await res.json();
    expect(cuerpo.error.code).toBe("con_citas");
    expect(cuerpo.citas).toBe(2);
    expect(falsa.escrituras).toHaveLength(0);

    expect((await patch({ activa: false, confirmarConCitas: true })).status).toBe(200);
    expect(falsa.de(schema.booking)).toHaveLength(0);
  });

  it("limpieza 121 → 422 invalid_body", async () => {
    falsa.con(schema.sala, [salaFila("sala_1", "sede_poblado")]);
    const res = await patch({ limpiezaMinutos: 121 });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
  });
});
