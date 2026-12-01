import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  actor: {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "member",
    politica: { "tramo.leer": "sedes" },
  },
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => state.actor,
  getSessionOrNull: async () => state.actor,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...original,
    getDb: () => {
      throw new Error("Un informe global no debe consultar la base para un actor denegado");
    },
  };
});

const routes = [
  await import("@/app/api/analytics/sales/route").then((m) => (req: Request) => m.GET(req)),
  await import("@/app/api/analytics/bot/route").then((m) => (req: Request) => m.GET(req)),
  await import("@/app/api/analytics/ads/route").then((m) => (req: Request) => m.GET(req)),
  await import("@/app/api/analytics/hygiene/route").then((m) => (_req: Request) => m.GET()),
];

beforeEach(() => {
  state.actor = {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "member",
    politica: { "tramo.leer": "sedes" },
  };
});

describe("informes auxiliares globales", () => {
  it.each(routes.map((_, index) => index))(
    "bloque %i deniega antes de consultar la organización o aceptar un filtro inválido",
    async (index) => {
      const req = new Request("http://localhost/api/analytics?from=mal&to=mal");
      const response = await routes[index]!(req);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: "forbidden" },
      });
    }
  );

  it("el propietario conserva acceso a los agregados globales", async () => {
    const { exigirPropietarioParaInformeGlobal } = await import("@/server/analytics/acceso");
    expect(exigirPropietarioParaInformeGlobal({ role: "owner" })).toBeNull();
    expect(exigirPropietarioParaInformeGlobal({ role: "supervisor" })?.status).toBe(403);
    expect(exigirPropietarioParaInformeGlobal({ role: "admin" })?.status).toBe(403);
  });
});
