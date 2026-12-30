import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — `PUT /api/agenda/especialidades/{id}/orden`: a quién se ofrece primero
 * y con qué peso (contrato § 2.3). Base de mentira; banderas y sesión, simuladas.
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
      return { userId: "u_1", memberId: "mem_1", organizationId: "org_1", role: h.rol, politica: politicaDelRol(h.rol) };
    },
  };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { PUT } from "@/app/api/agenda/especialidades/[id]/orden/route";

const guardar = async (profesionales: unknown) => {
  const req = new Request("http://localhost/api/agenda/especialidades/esp_1/orden", {
    method: "PUT", body: JSON.stringify({ profesionales }),
  });
  const res = await PUT(req, { params: Promise.resolve({ id: "esp_1" }) });
  const json = (await res.json().catch(() => null)) as { error?: { code: string } } | null;
  return { status: res.status, json, codigo: json?.error?.code };
};
const escrito = () => falsa.de(schema.profesionalEspecialidad, "update").map((e) => e.valores);
const deLosDos = [{ profesionalId: "prof_gomez" }, { profesionalId: "prof_ruiz" }];

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
  falsa.con(schema.especialidad, [{ id: "esp_1" }]);
  falsa.con(schema.profesionalEspecialidad, [
    { profesionalId: "prof_ruiz", peso: 30, activo: true },
    { profesionalId: "prof_gomez", peso: 1, activo: true },
    { profesionalId: "prof_retirado", peso: 5, activo: false },
  ]);
});

describe("PUT /api/agenda/especialidades/{id}/orden", () => {
  it("079 PF3 guardar el orden numera desde 1 y no toca a los inactivos", async () => {
    const r = await guardar(deLosDos);
    expect(r.status).toBe(200);
    // Sin peso no se escribe ninguno: cada uno conserva el suyo.
    expect(r.json).toEqual({
      especialidadId: "esp_1",
      profesionales: [{ profesionalId: "prof_gomez", orden: 1, peso: 1 }, { profesionalId: "prof_ruiz", orden: 2, peso: 30 }],
    });
    expect(escrito()).toEqual([{ orden: 1 }, { orden: 2 }]);
  });

  it("los pesos se guardan con el orden", async () => {
    const r = await guardar([{ profesionalId: "prof_ruiz", peso: 70 }, { profesionalId: "prof_gomez", peso: 0 }]);
    expect(r.status).toBe(200);
    expect(escrito()).toEqual([{ orden: 1, peso: 70 }, { orden: 2, peso: 0 }]);
  });

  it("079 PF3 una lista que no coincide responde lista_desactualizada", async () => {
    const listas = [
      [{ profesionalId: "prof_ruiz" }],
      [...deLosDos, { profesionalId: "prof_nuevo" }],
      // El inactivo no va en la lista.
      [...deLosDos, { profesionalId: "prof_retirado" }],
      [{ profesionalId: "prof_ruiz" }, { profesionalId: "prof_nuevo" }],
    ];
    for (const lista of listas) expect(await guardar(lista)).toMatchObject({ status: 409, codigo: "lista_desactualizada" });
    expect(escrito()).toEqual([]);
  });

  it("079 PF5 todos los pesos en 0 se rechaza", async () => {
    expect(await guardar(deLosDos.map((x) => ({ ...x, peso: 0 })))).toMatchObject({ status: 422, codigo: "invalid_body" });
    for (const peso of [-1, 101, 1.5]) {
      expect((await guardar([{ profesionalId: "prof_ruiz", peso }, { profesionalId: "prof_gomez" }])).status).toBe(422);
    }
    expect((await guardar([deLosDos[0], deLosDos[0]])).status).toBe(422);
    expect((await guardar([])).status).toBe(422);
    expect(escrito()).toEqual([]);
  });

  it("una especialidad que no existe responde 404", async () => {
    falsa.con(schema.especialidad, []);
    expect(await guardar(deLosDos)).toMatchObject({ status: 404, codigo: "not_found" });
    expect(escrito()).toEqual([]);
  });

  it("079 RG3 con la bandera apagada la ruta del orden responde 404", async () => {
    h.on = false;
    expect((await guardar(deLosDos)).status).toBe(404);
    expect(escrito()).toEqual([]);
  });

  it("079 RG7 un operador no puede guardar el orden de una especialidad", async () => {
    h.rol = "member";
    // El permiso se mira antes que el cuerpo: uno inválido también es 403.
    expect(await guardar(deLosDos)).toMatchObject({ status: 403, codigo: "forbidden" });
    expect(await guardar([])).toMatchObject({ status: 403 });
    h.rol = "supervisor";
    expect((await guardar(deLosDos)).status).toBe(200);
    h.sesion = false;
    expect((await guardar(deLosDos)).status).toBe(401);
  });
});
