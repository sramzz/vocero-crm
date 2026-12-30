/**
 * 078 T15 — `GET` / `PUT /api/agenda/festivos` (contrato § 2.5): la lista del
 * negocio, quién la edita y qué fechas valen. El módulo que escribe se simula.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  bandera: true,
  politica: { "negocio.configurar": "organizacion" } as Record<string, string>,
  guardado: [] as unknown[][],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({
    userId: "usr_1", memberId: "mem_1", organizationId: "org_1", role: "owner", politica: h.politica,
  }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/festivos", () => ({
  leerFestivos: async () => [{ fecha: "2027-03-22", nombre: "San José" }],
  reemplazarFestivos: async (organizationId: string, lista: unknown[]) => {
    h.guardado.push([organizationId, lista]);
    return lista;
  },
}));

import { GET, PUT } from "@/app/api/agenda/festivos/route";

const poner = (cuerpo: unknown) =>
  PUT(new Request("http://localhost/api/agenda/festivos", { method: "PUT", body: JSON.stringify(cuerpo) }));
const codigo = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;
const DOS = [{ fecha: "2027-01-01", nombre: "Año Nuevo" }, { fecha: "2027-03-22", nombre: "San José" }];

beforeEach(() => {
  h.bandera = true;
  h.politica = { "negocio.configurar": "organizacion" };
  h.guardado = [];
});

describe("festivos del negocio", () => {
  it("con la bandera apagada no existe", async () => {
    h.bandera = false;
    expect((await GET()).status).toBe(404);
    expect((await poner({ festivos: DOS })).status).toBe(404);
    expect(h.guardado).toEqual([]);
  });

  it("los lee cualquier sesión", async () => {
    h.politica = {};
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ festivos: [{ fecha: "2027-03-22", nombre: "San José" }] });
  });

  it("078 RG5 solo quien configura el negocio edita los festivos", async () => {
    for (const politica of [{}, { "negocio.configurar": "sedes" }, { "agenda.configurar": "organizacion" }]) {
      h.politica = politica as Record<string, string>;
      expect((await poner({ festivos: DOS })).status).toBe(403);
      // El permiso va antes que el cuerpo: uno inválido tampoco pasa de aquí.
      const r = await poner({});
      expect(r.status).toBe(403);
      expect(await codigo(r)).toBe("forbidden");
    }
    expect(h.guardado).toEqual([]);
  });

  it("un cuerpo que no cumple el esquema es invalid_body", async () => {
    for (const cuerpo of [{}, { festivos: [{ fecha: "1/2/2027", nombre: "x" }] }, { festivos: [{ fecha: "2027-01-01", nombre: "  " }] }]) {
      const r = await poner(cuerpo);
      expect(r.status).toBe(422);
      expect(await codigo(r)).toBe("invalid_body");
    }
  });

  it("078 G1 una fecha repetida o inexistente se rechaza", async () => {
    for (const festivos of [[{ fecha: "2027-02-30", nombre: "No existe" }], [DOS[0], { ...DOS[0], nombre: "Otro" }]]) {
      const r = await poner({ festivos });
      expect(r.status).toBe(422);
      expect(await codigo(r)).toBe("datos_invalidos");
    }
    expect(h.guardado).toEqual([]);
  });

  it("una lista válida reemplaza la anterior entera", async () => {
    const r = await poner({ festivos: DOS });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ festivos: DOS });
    expect(h.guardado).toEqual([["org_1", DOS]]);
    // Vaciarla también vale.
    expect((await poner({ festivos: [] })).status).toBe(200);
  });
});
