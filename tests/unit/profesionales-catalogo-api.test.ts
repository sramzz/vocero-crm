import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T09 — Profesionales: servidor y rutas (contrato § 2.2). La base es de
 * mentira; las banderas y la sesión se simulan (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({ on: true, sesion: true, rol: "owner", publicados: [] as unknown[] }));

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

// T62: desactivar publica `agenda.pendientes` si retiró una solicitud.
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (_organizationId: string, evento: unknown) => {
    h.publicados.push(evento);
  },
}));

import { GET, POST } from "@/app/api/agenda/profesionales/route";
import { PATCH } from "@/app/api/agenda/profesionales/[id]/route";

const unica = (restriccion: string) =>
  Object.assign(new Error("duplicate key"), { code: "23505", constraint_name: restriccion });
const peticion = (metodo: string, cuerpo?: unknown, url = "http://localhost/api/agenda/profesionales") =>
  new Request(url, {
    method: metodo,
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const fila = (id: string, nombre: string, extra: Record<string, unknown> = {}) => ({
  id, nombre, orden: 0, activo: true, memberId: null, ...extra,
});

beforeEach(() => {
  falsa.reset();
  h.publicados = [];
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
    falsa.con(schema.profesionalEspecialidad, [{ profesionalId: "prof_1", id: "esp_1", nombre: "Ortodoncia", orden: 2, peso: 1 }]);
    falsa.con(schema.franjaProfesional, [{ profesionalId: "prof_1", id: "sede_1", nombre: "Poblado" }]);
    falsa.con(schema.member, [{ memberId: "mem_9", nombre: "Ana Ruiz" }]);
    falsa.con(schema.solicitudCambio, [{ profesionalId: "prof_1" }]);
    const res = await GET(peticion("GET"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      profesionales: [{
        id: "prof_1", nombre: "Dra. Ruiz", orden: 0, activo: true,
        especialidades: [{ id: "esp_1", nombre: "Ortodoncia", orden: 2, peso: 1 }],
        serviciosExcluidos: [],
        sedes: [{ id: "sede_1", nombre: "Poblado" }],
        cuenta: { memberId: "mem_9", nombre: "Ana Ruiz" },
        solicitudPendiente: true,
      }],
    });
  });

  it("075 R08 la cuenta del doctor solo recibe la cuenta vinculada de SU ficha; en las demás, null (la llave se queda)", async () => {
    h.rol = "profesional";
    falsa.con(schema.profesional, [
      fila("prof_1", "Dra. Ruiz", { memberId: "mem_1" }),
      fila("prof_2", "Dr. Gómez", { memberId: "mem_9" }),
      fila("prof_3", "Dra. Pérez"),
    ]);
    falsa.con(schema.member, [{ memberId: "mem_1", nombre: "Ana Ruiz" }, { memberId: "mem_9", nombre: "Luis Gómez" }]);
    const res = await GET(peticion("GET"));
    expect(res.status).toBe(200);
    const lista = (await res.json()).profesionales as { id: string; cuenta: unknown }[];
    expect(lista.map((p) => [p.id, p.cuenta])).toEqual([
      ["prof_1", { memberId: "mem_1", nombre: "Ana Ruiz" }],
      ["prof_2", null],
      ["prof_3", null],
    ]);
    // La llave sigue en todas las fichas: quien lee la lista no nota una de menos.
    for (const p of lista) expect(Object.keys(p)).toContain("cuenta");
    expect(JSON.stringify(lista)).not.toContain("mem_9");
    expect(JSON.stringify(lista)).not.toContain("Luis Gómez");
  });

  it("075 R08 los demás roles siguen viendo la cuenta de cada ficha", async () => {
    for (const rol of ["owner", "supervisor", "member"]) {
      h.rol = rol;
      falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { memberId: "mem_1" }), fila("prof_2", "Dr. Gómez", { memberId: "mem_9" })]);
      falsa.con(schema.member, [{ memberId: "mem_1", nombre: "Ana Ruiz" }, { memberId: "mem_9", nombre: "Luis Gómez" }]);
      const lista = (await (await GET(peticion("GET"))).json()).profesionales as { cuenta: { memberId: string } | null }[];
      expect(lista.map((p) => p.cuenta?.memberId), rol).toEqual(["mem_1", "mem_9"]);
    }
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

describe("PATCH /api/agenda/profesionales/{id}", () => {
  const patch = (cuerpo: unknown, id = "prof_1") =>
    PATCH(peticion("PATCH", cuerpo, `http://localhost/api/agenda/profesionales/${id}`), ctx(id));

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

  it("un profesional que no existe o es de otra organización → 404 not_found", async () => {
    const res = await patch({ nombre: "X" }, "prof_x");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("edita el nombre, el orden y las especialidades (200)", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    falsa.con(schema.especialidad, [{ id: "esp_2" }]);
    falsa.con(schema.profesionalEspecialidad, [
      { organizationId: "org_1", profesionalId: "prof_1", especialidadId: "esp_1", orden: 4, peso: 60 },
    ]);
    const res = await patch({ nombre: "Dra. Ruiz M.", orden: 2, especialidadIds: ["esp_2"] });
    expect(res.status).toBe(200);
    const [cambio] = falsa.de(schema.profesional, "update");
    expect(cambio?.valores).toMatchObject({ nombre: "Dra. Ruiz M.", orden: 2 });
    expect(falsa.de(schema.profesionalEspecialidad, "delete")).toHaveLength(1);
    expect(falsa.de(schema.profesionalEspecialidad, "insert")[0]?.valores).toEqual([
      { organizationId: "org_1", profesionalId: "prof_1", especialidadId: "esp_2", orden: 1, peso: 1 },
    ]);
  });

  it("nombre repetido → 409 duplicado", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    falsa.fallos.update.push(unica("profesional_org_nombre_uq"));
    const res = await patch({ nombre: "Dr. Gómez" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicado");
  });

  it("solo el propietario cambia la cuenta: el supervisor recibe 403 forbidden", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    h.rol = "supervisor";
    const res = await patch({ memberId: "mem_9" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("el supervisor puede reenviar la misma cuenta que ya tiene", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { memberId: "mem_9" })]);
    h.rol = "supervisor";
    expect((await patch({ nombre: "Dra. Ruiz", memberId: "mem_9" })).status).toBe(200);
  });

  it("el propietario vincula y desvincula la cuenta", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    falsa.con(schema.member, [{ role: "profesional", activo: true, retiradoAt: null }]);
    expect((await patch({ memberId: "mem_9" })).status).toBe(200);
    expect(falsa.de(schema.profesional, "update")[0]?.valores).toMatchObject({ memberId: "mem_9" });

    falsa.reset();
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { memberId: "mem_9" })]);
    expect((await patch({ memberId: null })).status).toBe(200);
    expect(falsa.de(schema.profesional, "update")[0]?.valores).toMatchObject({ memberId: null });
  });

  it("cuenta de rol member o desactivada → 422 cuenta_invalida", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    for (const cuenta of [
      { role: "member", activo: true, retiradoAt: null },
      { role: "profesional", activo: false, retiradoAt: null },
    ]) {
      falsa.con(schema.member, [cuenta]);
      const res = await patch({ memberId: "mem_9" });
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("cuenta_invalida");
    }
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("075 C6 desactivar con citas pide confirmar", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    falsa.con(schema.booking, [{ n: 3 }]);
    const res = await patch({ activo: false });
    expect(res.status).toBe(409);
    const cuerpo = await res.json();
    expect(cuerpo.error.code).toBe("con_citas");
    expect(cuerpo.citas).toBe(3);
    // Sin confirmación no cambia nada.
    expect(falsa.escrituras).toHaveLength(0);

    const confirmada = await patch({ activo: false, confirmarConCitas: true });
    expect(confirmada.status).toBe(200);
    expect(falsa.de(schema.profesional, "update")[0]?.valores).toMatchObject({ activo: false });
    // Las citas no se tocan.
    expect(falsa.de(schema.booking)).toHaveLength(0);
  });

  it("al desactivar, quien lo tenía de habitual deja de tenerlo", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
    falsa.con(schema.booking, [{ n: 0 }]);
    expect((await patch({ activo: false })).status).toBe(200);
    expect(falsa.de(schema.contact, "update")[0]?.valores).toEqual({ profesionalHabitualId: null });
  });

  describe("075 C6 desactivar retira la solicitud de cambio abierta", () => {
    // Los `update` de la baja, en orden: el profesional, el «habitual» de los contactos,
    // la solicitud (reclamada con `returning`) y sus pendientes.
    const conSolicitud = () => {
      falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
      falsa.con(schema.booking, [{ n: 0 }]);
      falsa.retornosUpdate = [[], [], [{ id: "sol_1" }]];
    };
    const eventosDePendientes = () =>
      h.publicados.filter((e) => (e as { type?: string }).type === "agenda.pendientes");

    it("075 C6 desactivar con una solicitud abierta la deja retirada por quien desactiva y resuelve su pendiente", async () => {
      conSolicitud();
      expect((await patch({ activo: false })).status).toBe(200);
      expect(falsa.de(schema.solicitudCambio, "update")[0]?.valores).toMatchObject({
        estado: "retirada", resueltaPorUserId: "u_1",
      });
      expect(falsa.de(schema.pendienteAgenda, "update")[0]?.valores).toMatchObject({
        estado: "resuelto", resueltoPorUserId: "u_1",
      });
      expect(eventosDePendientes()).toHaveLength(1);
    });

    it("075 C6 sin solicitud abierta no resuelve pendientes ni publica", async () => {
      falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
      falsa.con(schema.booking, [{ n: 0 }]);
      falsa.retornosUpdate = [[], [], []];
      expect((await patch({ activo: false })).status).toBe(200);
      expect(falsa.de(schema.solicitudCambio, "update")).toHaveLength(1);
      expect(falsa.de(schema.pendienteAgenda)).toHaveLength(0);
      expect(eventosDePendientes()).toHaveLength(0);
    });

    it("075 C6 desactivar sin confirmar con citas NO toca la solicitud", async () => {
      conSolicitud();
      falsa.con(schema.booking, [{ n: 2 }]);
      expect((await patch({ activo: false })).status).toBe(409);
      expect(falsa.escrituras).toHaveLength(0);
      expect(eventosDePendientes()).toHaveLength(0);
    });

    it("editar sin desactivar (nombre, orden) o reactivar no toca solicitudes", async () => {
      falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz")]);
      expect((await patch({ nombre: "Dra. Ruiz López" })).status).toBe(200);
      falsa.reset();
      falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { activo: false })]);
      expect((await patch({ activo: true })).status).toBe(200);
      expect(falsa.de(schema.solicitudCambio)).toHaveLength(0);
      expect(falsa.de(schema.pendienteAgenda)).toHaveLength(0);
    });

    it("si la transacción falla no se publica nada", async () => {
      conSolicitud();
      falsa.fallos.update = [undefined, undefined, new Error("se cayó la base")];
      expect((await patch({ activo: false })).status).toBe(500);
      expect(eventosDePendientes()).toHaveLength(0);
    });
  });

  it("reactivar solo comprueba el límite; con 60 activos → 409 limite", async () => {
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { activo: false })]);
    expect((await patch({ activo: true })).status).toBe(200);
    expect(falsa.de(schema.contact)).toHaveLength(0);

    falsa.reset();
    falsa.con(schema.profesional, [fila("prof_1", "Dra. Ruiz", { activo: false, n: 60 })]);
    const res = await patch({ activo: true });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("limite");
  });

  it("cuerpo inválido → 422 invalid_body", async () => {
    expect((await patch({ orden: 1000 })).status).toBe(422);
  });
});
