import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T12 — Editar el nombre, la dirección y el enlace de Maps de una sede
 * (contrato § 2.11). Sin bandera: existe siempre. La base es de mentira.
 */

const h = vi.hoisted(() => ({ permiso: true, sesion: true, rol: "owner" }));

vi.mock("@/lib/auth", () => ({ crearUsuarioEquipo: vi.fn() }));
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
vi.mock("@/server/equipo/baja-sede", () => ({ retirarSede: vi.fn() }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/server/equipo/presencia", () => ({ obtenerPresencia: async () => ({ estado: "offline" }) }));
vi.mock("@/server/equipo/acceso", () => ({
  autorizarCambioEquipo: async () => h.permiso,
  listarSedes: async () => [],
  listarNumerosRecepcion: async () => [],
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { PATCH } from "@/app/api/settings/sedes/[id]/route";
import { editarSede } from "@/server/equipo/gestion";
import { editarSedeSchema } from "@/server/equipo/validacion";

const actor = (role = "owner"): SessionContext => ({
  userId: "u_1", memberId: "mem_1", organizationId: "org_1", role, politica: politicaDelRol(role)!,
});
const unica = Object.assign(new Error("duplicate key"), { code: "23505" });

beforeEach(() => {
  falsa.reset();
  h.permiso = true;
  h.sesion = true;
  h.rol = "owner";
});

describe("editarSedeSchema", () => {
  it("075 C4 el enlace de Maps debe empezar por https", () => {
    expect(editarSedeSchema.safeParse({ mapsUrl: "http://maps.app.goo.gl/abc" }).success).toBe(false);
    expect(editarSedeSchema.safeParse({ mapsUrl: "maps.app.goo.gl/abc" }).success).toBe(false);
    expect(editarSedeSchema.safeParse({ mapsUrl: "https://maps.app.goo.gl/abc" }).success).toBe(true);
    expect(editarSedeSchema.safeParse({ mapsUrl: null }).success).toBe(true);
  });

  it("el enlace admite hasta 500 caracteres; la dirección, hasta 200; el nombre, de 1 a 120", () => {
    const largo = (n: number) => "https://x.co/" + "a".repeat(n - "https://x.co/".length);
    expect(editarSedeSchema.safeParse({ mapsUrl: largo(500) }).success).toBe(true);
    expect(editarSedeSchema.safeParse({ mapsUrl: largo(501) }).success).toBe(false);
    expect(editarSedeSchema.safeParse({ direccion: "a".repeat(200) }).success).toBe(true);
    expect(editarSedeSchema.safeParse({ direccion: "a".repeat(201) }).success).toBe(false);
    expect(editarSedeSchema.safeParse({ nombre: "a".repeat(120) }).success).toBe(true);
    expect(editarSedeSchema.safeParse({ nombre: "a".repeat(121) }).success).toBe(false);
    expect(editarSedeSchema.safeParse({ nombre: "  " }).success).toBe(false);
  });

  it("un texto vacío de dirección o de enlace se guarda como null", () => {
    expect(editarSedeSchema.parse({ direccion: "  ", mapsUrl: "" })).toEqual({ direccion: null, mapsUrl: null });
  });

  it("exige al menos un campo y no admite otros", () => {
    expect(editarSedeSchema.safeParse({}).success).toBe(false);
    expect(editarSedeSchema.safeParse({ nombre: "Centro", otra: 1 }).success).toBe(false);
  });
});

describe("editarSede", () => {
  it("guarda los campos recibidos y devuelve la sede", async () => {
    falsa.retornosUpdate.push([{ id: "sede_1", nombre: "Poblado", direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" }]);
    const resultado = await editarSede(actor(), "sede_1", { direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" });
    expect(resultado).toEqual({
      sede: { id: "sede_1", nombre: "Poblado", direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" },
    });
    expect(falsa.de(schema.sede, "update")[0]?.valores).toEqual({
      direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc",
    });
  });

  it("una sede se puede renombrar", async () => {
    falsa.retornosUpdate.push([{ id: "sede_1", nombre: "Poblado Norte", direccion: null, mapsUrl: null }]);
    const resultado = await editarSede(actor(), "sede_1", { nombre: "Poblado Norte" });
    expect(resultado).toMatchObject({ sede: { nombre: "Poblado Norte" } });
    expect(falsa.de(schema.sede, "update")[0]?.valores).toEqual({ nombre: "Poblado Norte" });
  });

  it("sin el permiso de crear sedes no escribe nada", async () => {
    h.permiso = false;
    expect(await editarSede(actor("supervisor"), "sede_1", { nombre: "X" })).toBe("sin_permiso");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("una sede que no existe, es de otra organización o está retirada → sede_inexistente", async () => {
    expect(await editarSede(actor(), "sede_x", { nombre: "X" })).toBe("sede_inexistente");
  });

  it("nombre repetido → sede_duplicada (la ruta lo responde como duplicate)", async () => {
    falsa.fallos.update.push(unica);
    expect(await editarSede(actor(), "sede_1", { nombre: "Laureles" })).toBe("sede_duplicada");
  });
});

describe("PATCH /api/settings/sedes/{id}", () => {
  const patch = (cuerpo: unknown, id = "sede_1") =>
    PATCH(
      new Request(`http://localhost/api/settings/sedes/${id}`, { method: "PATCH", body: JSON.stringify(cuerpo) }),
      { params: Promise.resolve({ id }) }
    );

  it("sin sesión, 401", async () => {
    h.sesion = false;
    expect((await patch({ nombre: "X" })).status).toBe(401);
  });

  it("el supervisor no edita sedes: 403 y no se toca la base", async () => {
    h.rol = "supervisor";
    const res = await patch({ nombre: "X" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("el propietario guarda y recibe los campos de vuelta (200)", async () => {
    falsa.retornosUpdate.push([{ id: "sede_1", nombre: "Poblado", direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" }]);
    const res = await patch({ direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      sede: { id: "sede_1", nombre: "Poblado", direccion: "Calle 10 # 5-20", mapsUrl: "https://maps.app.goo.gl/abc" },
    });
  });

  it("un enlace http:// → 422 invalid_body y no se escribe", async () => {
    const res = await patch({ mapsUrl: "http://maps.app.goo.gl/abc" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(falsa.escrituras).toHaveLength(0);
  });

  it("una sede que no existe → 404 not_found", async () => {
    const res = await patch({ nombre: "X" }, "sede_x");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("nombre repetido → 409 duplicate, el código que ya usa crear sede", async () => {
    falsa.fallos.update.push(unica);
    const res = await patch({ nombre: "Laureles" });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicate");
  });

  it("no depende de ninguna bandera: responde con la agenda y los profesionales apagados", async () => {
    falsa.retornosUpdate.push([{ id: "sede_1", nombre: "Centro", direccion: null, mapsUrl: null }]);
    expect((await patch({ nombre: "Centro" })).status).toBe(200);
  });
});
