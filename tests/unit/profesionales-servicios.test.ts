import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfesionalDto, SalaDto, ServicioDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { avisosDeServicios } from "@/server/agenda/profesionales/servicios";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T11 — Servicios (tipos de cita): los avisos puros, el servidor y las
 * rutas (contrato § 2.6). La base es de mentira; banderas y sesión, simuladas.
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

import { GET, POST } from "@/app/api/agenda/servicios/route";
import { PATCH } from "@/app/api/agenda/servicios/[id]/route";

const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});
const doctor = (id: string, especialidadIds: string[], activo = true): ProfesionalDto => ({
  id, nombre: `Dr. ${id}`, orden: 0, activo, sedes: [], cuenta: null, solicitudPendiente: false,
  especialidades: especialidadIds.map((e) => ({ id: e, nombre: e, orden: 0, peso: 1 })),
  serviciosExcluidos: [],
});
const sala = (id: string, equipamiento: string[], activa = true): SalaDto => ({
  id, sedeId: "sede_1", sedeNombre: "Poblado", nombre: id, orden: 0, equipamiento, limpiezaMinutos: null, activa,
});

describe("avisosDeServicios", () => {
  it("un servicio de Ortodoncia sin doctor que la tenga → sinProfesional", () => {
    const r = avisosDeServicios({
      servicios: [servicio("srv_orto", { especialidad: { id: "esp_orto", nombre: "Ortodoncia" } })],
      profesionales: [doctor("prof_1", ["esp_endo"])],
      salas: [],
    });
    expect(r.sinProfesional).toEqual(["srv_orto"]);
    expect(r.sinSala).toEqual([]);
  });

  it("un doctor inactivo no cuenta: la especialidad sigue sin quién la atienda", () => {
    const r = avisosDeServicios({
      servicios: [servicio("srv_orto", { especialidad: { id: "esp_orto", nombre: "Ortodoncia" } })],
      profesionales: [doctor("prof_1", ["esp_orto"], false)],
      salas: [],
    });
    expect(r.sinProfesional).toEqual(["srv_orto"]);
  });

  it("un servicio que exige «rayos x» con una sala «Rayos X» → no avisa", () => {
    const r = avisosDeServicios({
      servicios: [servicio("srv_rx", { equipamientoRequerido: "rayos x" })],
      profesionales: [doctor("prof_1", [])],
      salas: [sala("sala_1", ["  Rayos   X "])],
    });
    expect(r).toEqual({ sinProfesional: [], sinSala: [], sinEspecialidad: ["srv_rx"] });
  });

  it("sin ninguna sala (o solo inactivas) → sinSala", () => {
    const servicios = [servicio("srv_rx", { equipamientoRequerido: "rayos x" })];
    expect(avisosDeServicios({ servicios, profesionales: [], salas: [] }).sinSala).toEqual(["srv_rx"]);
    expect(
      avisosDeServicios({ servicios, profesionales: [], salas: [sala("sala_1", ["Rayos X"], false)] }).sinSala
    ).toEqual(["srv_rx"]);
  });

  it("un servicio sin especialidad ni equipamiento nunca avisa", () => {
    expect(avisosDeServicios({ servicios: [servicio("srv_1")], profesionales: [doctor("prof_1", [])], salas: [] }))
      .toEqual({ sinProfesional: [], sinSala: [], sinEspecialidad: ["srv_1"] });
  });
});

const unica = Object.assign(new Error("duplicate key"), { code: "23505" });
const peticion = (metodo: string, cuerpo?: unknown, url = "http://localhost/api/agenda/servicios") =>
  new Request(url, { method: metodo, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const filaServicio = (id: string, extra: Record<string, unknown> = {}) => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidadId: null,
  especialidadNombre: null, equipamientoRequerido: null, agendablePorAgente: true,
  predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false, ...extra,
});

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
});

describe("GET /api/agenda/servicios", () => {
  it("sin sesión, 401; con la bandera apagada, 404", async () => {
    h.sesion = false;
    expect((await GET(peticion("GET"))).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await GET(peticion("GET"))).status).toBe(404);
    expect((await POST(peticion("POST", { nombre: "Limpieza", duracionMinutos: 30 }))).status).toBe(404);
  });

  it("cualquier sesión lee los servicios con sus avisos", async () => {
    h.rol = "member";
    falsa.con(schema.servicio, [
      filaServicio("srv_orto", { especialidadId: "esp_orto", especialidadNombre: "Ortodoncia" }),
      filaServicio("srv_rx", { equipamientoRequerido: "Rayos X" }),
    ]);
    const res = await GET(peticion("GET"));
    expect(res.status).toBe(200);
    const cuerpo = await res.json();
    expect(cuerpo.servicios[0]).toMatchObject({
      id: "srv_orto", especialidad: { id: "esp_orto", nombre: "Ortodoncia" }, duracionMinutos: 30,
    });
    expect(cuerpo.servicios[1].especialidad).toBeNull();
    expect(cuerpo.sinProfesional).toEqual(["srv_orto", "srv_rx"]);
    expect(cuerpo.sinSala).toEqual(["srv_rx"]);
    expect(cuerpo.sinEspecialidad).toEqual(["srv_rx"]);
  });

  it("?todos=1 es solo de quien configura", async () => {
    const url = "http://localhost/api/agenda/servicios?todos=1";
    h.rol = "member";
    expect((await GET(peticion("GET", undefined, url))).status).toBe(403);
    h.rol = "supervisor";
    expect((await GET(peticion("GET", undefined, url))).status).toBe(200);
  });
});

describe("POST /api/agenda/servicios", () => {
  it("el operador no escribe (403)", async () => {
    h.rol = "member";
    const res = await POST(peticion("POST", { nombre: "Limpieza", duracionMinutos: 30 }));
    expect(res.status).toBe(403);
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("crea un servicio (201): equipamiento vacío se guarda como null y el texto se recorta", async () => {
    const res = await POST(peticion("POST", {
      nombre: " Limpieza ", duracionMinutos: 45, equipamientoRequerido: "   ", descripcion: "Para control",
    }));
    expect(res.status).toBe(201);
    const cuerpo = await res.json();
    expect(cuerpo.servicio).toMatchObject({ nombre: "Limpieza", duracionMinutos: 45, predeterminado: false });
    const [insercion] = falsa.de(schema.servicio, "insert");
    expect(insercion?.valores).toMatchObject({
      organizationId: "org_1", nombre: "Limpieza", duracionMinutos: 45, equipamientoRequerido: null,
    });
    expect((insercion?.valores as { id: string }).id).toMatch(/^srv_/);
  });

  it("una especialidad que no existe → 422 especialidad_invalida", async () => {
    const res = await POST(peticion("POST", { nombre: "Ortodoncia", duracionMinutos: 30, especialidadId: "esp_x" }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("especialidad_invalida");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("duración 4 → 422 invalid_body", async () => {
    const res = await POST(peticion("POST", { nombre: "Limpieza", duracionMinutos: 4 }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
  });

  it("nombre repetido → 409 duplicado", async () => {
    falsa.fallos.insert.push(unica);
    const res = await POST(peticion("POST", { nombre: "Limpieza", duracionMinutos: 30 }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicado");
  });

  it("ya hay 60 activos → 409 limite", async () => {
    falsa.con(schema.servicio, [{ n: 60 }]);
    const res = await POST(peticion("POST", { nombre: "Limpieza", duracionMinutos: 30 }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("limite");
  });

  it("predeterminado: true desmarca primero al anterior y después escribe el nuevo", async () => {
    const res = await POST(peticion("POST", { nombre: "Valoración", duracionMinutos: 30, predeterminado: true }));
    expect(res.status).toBe(201);
    const escrituras = falsa.de(schema.servicio);
    expect(escrituras.map((e) => e.op)).toEqual(["update", "insert"]);
    expect(escrituras[0]?.valores).toMatchObject({ predeterminado: false });
    expect(escrituras[1]?.valores).toMatchObject({ predeterminado: true });
  });
});

describe("PATCH /api/agenda/servicios/{id}", () => {
  const patch = (cuerpo: unknown, id = "srv_1") =>
    PATCH(peticion("PATCH", cuerpo, `http://localhost/api/agenda/servicios/${id}`), ctx(id));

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

  it("un servicio que no existe o es de otra organización → 404 not_found", async () => {
    const res = await patch({ nombre: "X" }, "srv_x");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("edita los campos y recorta el equipamiento (vacío → null)", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1")]);
    const res = await patch({ nombre: "Limpieza dental", duracionMinutos: 40, equipamientoRequerido: " ", descripcion: "" });
    expect(res.status).toBe(200);
    expect(falsa.de(schema.servicio, "update")[0]?.valores).toMatchObject({
      nombre: "Limpieza dental", duracionMinutos: 40, equipamientoRequerido: null, descripcion: null,
    });
  });

  it("075 C3 marcar otro por defecto desmarca el anterior", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_2", { predeterminado: false })]);
    const res = await patch({ predeterminado: true }, "srv_2");
    expect(res.status).toBe(200);
    const escrituras = falsa.de(schema.servicio, "update");
    expect(escrituras).toHaveLength(2);
    // Primero se desmarca al anterior; después se escribe el nuevo.
    expect(escrituras[0]?.valores).toEqual({ predeterminado: false });
    expect(escrituras[1]?.valores).toMatchObject({ predeterminado: true });
  });

  it("volver a marcar el que ya es por defecto no toca a los demás", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1", { predeterminado: true })]);
    expect((await patch({ predeterminado: true })).status).toBe(200);
    expect(falsa.de(schema.servicio, "update")).toHaveLength(1);
  });

  it("es_predeterminado: con el modo encendido no se desactiva ni se desmarca el de por defecto", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1", { predeterminado: true })]);
    falsa.con(schema.calendarSettings, [{ agendarPorProfesional: true }]);
    for (const cuerpo of [{ activo: false }, { predeterminado: false }]) {
      const res = await patch(cuerpo);
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("es_predeterminado");
    }
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("con el modo apagado sí se puede desactivar el de por defecto", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1", { predeterminado: true })]);
    falsa.con(schema.calendarSettings, [{ agendarPorProfesional: false }]);
    expect((await patch({ activo: false })).status).toBe(200);
    expect(falsa.de(schema.servicio, "update")[0]?.valores).toMatchObject({ activo: false });
  });

  it("con la bandera de profesionales apagada el modo no cuenta, pero la ruta ya es 404", async () => {
    h.on = false;
    expect((await patch({ activo: false })).status).toBe(404);
  });

  it("nombre repetido → 409 duplicado", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1")]);
    falsa.fallos.update.push(unica);
    const res = await patch({ nombre: "Valoración" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicado");
  });

  it("una especialidad que no existe → 422 especialidad_invalida", async () => {
    falsa.con(schema.servicio, [filaServicio("srv_1")]);
    const res = await patch({ especialidadId: "esp_x" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("especialidad_invalida");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("duración 481 → 422 invalid_body", async () => {
    expect((await patch({ duracionMinutos: 481 })).status).toBe(422);
  });
});
