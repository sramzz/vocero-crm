import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 075 T47 — El profesional habitual en la ficha del contacto (A5):
 * `PATCH /api/contacts/{id}` acepta `profesionalHabitualId` y el `GET` trae
 * `profesionalHabitual`. Solo con el modo por profesional encendido (la
 * bandera y el interruptor): con cualquiera de los dos apagados el campo se
 * ignora y el `GET` no cambia ni una llave. Base, banderas y permisos, simulados.
 */

const h = vi.hoisted(() => ({
  bandera: true,
  modo: true,
  /** Lo que ve y puede el actor sobre el contacto. */
  visible: true,
  editable: true,
  /** Lo que devuelve `cambiarHabitual` y lo que se le pidió. */
  resultadoHabitual: "ok" as "ok" | "profesional_invalido",
  llamadasHabitual: [] as unknown[][],
  habitualLeido: null as { id: string; nombre: string } | null,
  /** Lo que se escribió en `contact`. */
  escrituras: [] as Record<string, unknown>[],
  settingsLeidos: 0,
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({
    userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner",
    politica: { "tramo.leer": "organizacion" },
  }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => {
    h.settingsLeidos += 1;
    return { agendarPorProfesional: h.modo };
  },
}));
vi.mock("@/server/agenda/profesionales/habitual", () => ({
  cambiarHabitual: async (...args: unknown[]) => {
    h.llamadasHabitual.push(args);
    return h.resultadoHabitual;
  },
  habitualDelContacto: async () => h.habitualLeido,
}));
vi.mock("@/server/contacts", () => ({
  getContactById: async (_org: string, _id: string, acceso?: unknown) => {
    // `contactoVisible` y `contactoEditable` simulados devuelven una marca.
    if (acceso === "visible") return h.visible ? { id: "ct_1" } : null;
    if (acceso === "editable") return h.editable ? { id: "ct_1" } : null;
    return { id: "ct_1" };
  },
  getContactStage: async () => null,
  serializeContact: (c: { id: string }) => ({ id: c.id, name: "Marta" }),
}));
vi.mock("@/server/inbox/acceso-tramos", () => ({ contactoVisible: () => "visible" }));
vi.mock("@/server/trabajo/acceso", () => ({
  contactoEditable: () => "editable",
  contactoOperable: () => "operable",
  SIN_PERMISO_DE_EDITAR: "No tienes permiso para editar este contacto.",
}));
vi.mock("@/server/bot/ficha", () => ({ upsertFicha: async () => ({}) }));
vi.mock("@/server/contacts-import", () => ({ pauseConversations: async () => {} }));
vi.mock("@/server/attribution/store", () => ({
  anuncioDelContacto: async () => null,
  repararImagenSiFalta: () => {},
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...original,
    getDb: () => ({
      update: () => ({
        set: (valores: Record<string, unknown>) => {
          h.escrituras.push(valores);
          return { where: () => ({ returning: async () => [{ id: "ct_1" }] }) };
        },
      }),
    }),
  };
});

const { GET, PATCH } = await import("@/app/api/contacts/[id]/route");

const ctx = { params: Promise.resolve({ id: "ct_1" }) };
const editar = (cuerpo: unknown) =>
  PATCH(new Request("http://localhost/api/contacts/ct_1", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
  }), ctx);
const leer = () => GET(new Request("http://localhost/api/contacts/ct_1"), ctx);

beforeEach(() => {
  h.bandera = true;
  h.modo = true;
  h.visible = true;
  h.editable = true;
  h.resultadoHabitual = "ok";
  h.llamadasHabitual = [];
  h.habitualLeido = null;
  h.escrituras = [];
  h.settingsLeidos = 0;
});

describe("PATCH /api/contacts/{id} — profesionalHabitualId", () => {
  it("guarda el habitual que existe y está activo", async () => {
    const res = await editar({ profesionalHabitualId: "pr_gomez" });
    expect(res.status).toBe(200);
    expect(h.llamadasHabitual).toEqual([["org_a", "ct_1", "pr_gomez"]]);
  });

  it("un id inexistente (o inactivo) es 422 invalid_body y no toca nada más del contacto", async () => {
    h.resultadoHabitual = "profesional_invalido";
    const res = await editar({ profesionalHabitualId: "pr_inventado", notes: "hola" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(h.escrituras).toEqual([]);
  });

  it("null lo quita", async () => {
    const res = await editar({ profesionalHabitualId: null });
    expect(res.status).toBe(200);
    expect(h.llamadasHabitual).toEqual([["org_a", "ct_1", null]]);
  });

  it("075 A5 con la bandera apagada el campo se ignora y responde 200", async () => {
    h.bandera = false;
    const res = await editar({ profesionalHabitualId: "pr_gomez" });
    expect(res.status).toBe(200);
    expect(h.llamadasHabitual).toEqual([]);
    expect(h.settingsLeidos).toBe(0);
  });

  it("075 A5 con la bandera encendida y el interruptor apagado el campo también se ignora", async () => {
    h.modo = false;
    const res = await editar({ profesionalHabitualId: "pr_gomez" });
    expect(res.status).toBe(200);
    expect(h.llamadasHabitual).toEqual([]);
  });

  it("quien no puede editar el contacto recibe 403 y el habitual no cambia", async () => {
    h.editable = false;
    const res = await editar({ profesionalHabitualId: "pr_gomez" });
    expect(res.status).toBe(403);
    expect(h.llamadasHabitual).toEqual([]);
  });

  it("un contacto que no se ve es 404 y el habitual no cambia", async () => {
    h.visible = false;
    const res = await editar({ profesionalHabitualId: "pr_gomez" });
    expect(res.status).toBe(404);
    expect(h.llamadasHabitual).toEqual([]);
  });

  it("un valor que no es texto ni null es 422 y no cambia nada", async () => {
    for (const malo of [5, "", true, ["pr_x"]]) {
      expect((await editar({ profesionalHabitualId: malo })).status).toBe(422);
    }
    expect(h.llamadasHabitual).toEqual([]);
  });

  it("sin el campo, no se toca el habitual ni se leen los ajustes", async () => {
    const res = await editar({ notes: "algo" });
    expect(res.status).toBe(200);
    expect(h.llamadasHabitual).toEqual([]);
    expect(h.settingsLeidos).toBe(0);
  });

  it("la respuesta trae profesionalHabitual solo con el modo encendido", async () => {
    h.habitualLeido = { id: "pr_gomez", nombre: "Dr. Gómez" };
    expect((await (await editar({ profesionalHabitualId: "pr_gomez" })).json()).profesionalHabitual)
      .toEqual({ id: "pr_gomez", nombre: "Dr. Gómez" });
    h.modo = false;
    expect(await (await editar({ notes: "x" })).json()).not.toHaveProperty("profesionalHabitual");
  });
});

describe("GET /api/contacts/{id} — profesionalHabitual", () => {
  it("con el modo encendido trae el habitual (id y nombre) o null", async () => {
    h.habitualLeido = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    expect((await (await leer()).json()).profesionalHabitual).toEqual({ id: "pr_ruiz", nombre: "Dra. Ruiz" });
    h.habitualLeido = null;
    const sin = await (await leer()).json();
    expect(sin).toHaveProperty("profesionalHabitual", null);
  });

  it("075 R3 con la bandera apagada, las llaves son las de hoy y no se lee ni un ajuste", async () => {
    h.bandera = false;
    h.habitualLeido = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    const cuerpo = await (await leer()).json();
    expect(Object.keys(cuerpo)).toEqual(["contact", "anuncio", "stage", "lead"]);
    expect(h.settingsLeidos).toBe(0);
  });

  it("075 R3 con la bandera encendida y el interruptor apagado, las llaves son las de hoy", async () => {
    h.modo = false;
    h.habitualLeido = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    expect(Object.keys(await (await leer()).json())).toEqual(["contact", "anuncio", "stage", "lead"]);
  });

  it("un contacto que no se ve es 404", async () => {
    h.visible = false;
    expect((await leer()).status).toBe(404);
  });
});
