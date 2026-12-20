import { beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({
  actor: null as null | Record<string, unknown>,
}));
const DUENO = { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner", politica: { "agente.conocimiento.editar": "organizacion" } };
const OPERADOR = { userId: "usr_2", memberId: "mem_2", organizationId: "org_a", role: "member", politica: {} };

vi.mock("@/lib/auth/session", () => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!sesion.actor) throw new UnauthorizedError();
      return sesion.actor;
    },
    getSessionOrNull: async () => sesion.actor,
  };
});

const h = vi.hoisted(() => ({
  listarAlbumes: vi.fn(),
  crearAlbum: vi.fn(),
  editarAlbum: vi.fn(),
  borrarAlbum: vi.fn(),
}));

vi.mock("@/server/imagenes/banco", () => ({
  listarAlbumes: h.listarAlbumes,
  crearAlbum: h.crearAlbum,
  editarAlbum: h.editarAlbum,
  borrarAlbum: h.borrarAlbum,
}));

import { GET } from "@/app/api/agent/imagenes/route";
import { POST } from "@/app/api/agent/imagenes/albumes/route";
import { DELETE, PATCH } from "@/app/api/agent/imagenes/albumes/[id]/route";

const post = (cuerpo: string) =>
  new Request("http://localhost/api/agent/imagenes/albumes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: cuerpo,
  });

beforeEach(() => {
  sesion.actor = DUENO;
  for (const f of Object.values(h)) f.mockReset();
  h.listarAlbumes.mockResolvedValue([]);
});

describe("banco de imágenes: rutas de álbumes", () => {
  it("076 rutas de álbumes: sin sesión → 401", async () => {
    sesion.actor = null;
    const r = await GET();
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
  });

  it("076 rutas de álbumes: un operador → 403 sin llamar al banco", async () => {
    sesion.actor = OPERADOR;
    const g = await GET();
    expect(g.status).toBe(403);
    expect((await g.json()).error.code).toBe("forbidden");
    const p = await POST(post(JSON.stringify({ nombre: "A" })));
    expect(p.status).toBe(403);
    expect((await p.json()).error.code).toBe("forbidden");
    for (const f of Object.values(h)) expect(f).not.toHaveBeenCalled();
  });

  it("076 GET lista los álbumes con los límites", async () => {
    h.listarAlbumes.mockResolvedValue([{ id: "alb_1", imagenes: [] }]);
    const r = await GET();
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.limites).toEqual({ albumes: 20, imagenesPorAlbum: 30, maxBytes: 5242880 });
    expect(cuerpo.albumes).toEqual([{ id: "alb_1", imagenes: [] }]);
    expect(h.listarAlbumes).toHaveBeenCalledWith("org_a");
  });

  it("076 POST crea → 201", async () => {
    h.crearAlbum.mockResolvedValue({ album: { id: "alb_1", nombre: "Diseño" } });
    const r = await POST(post(JSON.stringify({ nombre: "  Diseño  ", cuando: "" })));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ album: { id: "alb_1", nombre: "Diseño" } });
    expect(h.crearAlbum).toHaveBeenCalledWith("org_a", { nombre: "Diseño", cuando: null });
  });

  it("076 POST duplicado o en el límite → 409", async () => {
    h.crearAlbum.mockResolvedValue("duplicado");
    const d = await POST(post(JSON.stringify({ nombre: "Igual" })));
    expect(d.status).toBe(409);
    expect((await d.json()).error).toEqual({ code: "duplicado", message: "Ya hay un álbum con ese nombre" });

    h.crearAlbum.mockResolvedValue("limite");
    const l = await POST(post(JSON.stringify({ nombre: "Otro" })));
    expect(l.status).toBe(409);
    expect((await l.json()).error).toEqual({ code: "limite", message: "Llegaste al máximo de 20 álbumes" });
  });

  it("076 POST con un cuerpo malo → 422", async () => {
    const malo = await POST(post("no es json"));
    expect(malo.status).toBe(422);
    expect((await malo.json()).error.code).toBe("invalid_body");
    const largo = await POST(post(JSON.stringify({ nombre: "x".repeat(61) })));
    expect(largo.status).toBe(422);
    expect((await largo.json()).error.code).toBe("invalid_body");
    expect(h.crearAlbum).not.toHaveBeenCalled();
  });
});

const ctx = (id = "alb_1") => ({ params: Promise.resolve({ id }) });
const patch = (cuerpo: unknown) =>
  new Request("http://localhost/api/agent/imagenes/albumes/alb_1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
const borrar = () => new Request("http://localhost/api/agent/imagenes/albumes/alb_1", { method: "DELETE" });

describe("banco de imágenes: rutas de un álbum", () => {
  it("076 PATCH y DELETE de un operador → 403", async () => {
    sesion.actor = OPERADOR;
    const p = await PATCH(patch({ activo: false }), ctx());
    expect(p.status).toBe(403);
    expect((await p.json()).error.code).toBe("forbidden");
    const d = await DELETE(borrar(), ctx());
    expect(d.status).toBe(403);
    expect((await d.json()).error.code).toBe("forbidden");
    expect(h.editarAlbum).not.toHaveBeenCalled();
    expect(h.borrarAlbum).not.toHaveBeenCalled();
  });

  it("076 PATCH cambia un álbum → 200", async () => {
    h.editarAlbum.mockResolvedValue({ album: { id: "alb_1", activo: false } });
    const r = await PATCH(patch({ activo: false }), ctx());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ album: { id: "alb_1", activo: false } });
    const [org, id, d] = h.editarAlbum.mock.calls[0]!;
    expect([org, id]).toEqual(["org_a", "alb_1"]);
    expect(Object.entries(d).filter(([, v]) => v !== undefined).map(([k]) => k)).toEqual(["activo"]);
  });

  it("076 PATCH de un álbum de otra organización → 404", async () => {
    h.editarAlbum.mockResolvedValue("no_encontrado");
    const r = await PATCH(patch({ nombre: "Nuevo" }), ctx("alb_ajeno"));
    expect(r.status).toBe(404);
    expect((await r.json()).error).toEqual({ code: "not_found", message: "Ese álbum no existe" });
  });

  it("076 PATCH duplicado → 409; sin claves → 422", async () => {
    h.editarAlbum.mockResolvedValue("duplicado");
    const d = await PATCH(patch({ nombre: "Igual" }), ctx());
    expect(d.status).toBe(409);
    expect((await d.json()).error).toEqual({ code: "duplicado", message: "Ya hay un álbum con ese nombre" });

    const vacio = await PATCH(patch({}), ctx());
    expect(vacio.status).toBe(422);
    expect((await vacio.json()).error.code).toBe("invalid_body");
    expect(h.editarAlbum).toHaveBeenCalledTimes(1);
  });

  it("076 DELETE → 200; si no existe → 404", async () => {
    h.borrarAlbum.mockResolvedValue("ok");
    const ok = await DELETE(borrar(), ctx());
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(h.borrarAlbum).toHaveBeenCalledWith("org_a", "alb_1");

    h.borrarAlbum.mockResolvedValue("no_encontrado");
    const no = await DELETE(borrar(), ctx("alb_x"));
    expect(no.status).toBe(404);
    expect((await no.json()).error.code).toBe("not_found");
  });
});
