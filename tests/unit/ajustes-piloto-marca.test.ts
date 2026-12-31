import { beforeEach, describe, expect, it, vi } from "vitest";

/** 081 · M — La marca se guarda por partes: el color en Apariencia, el resto en Marca. */
const mocks = vi.hoisted(() => ({ session: vi.fn(), guardar: vi.fn(), leer: vi.fn() }));

vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireSession: mocks.session,
}));
vi.mock("@/server/branding", () => ({ getBranding: mocks.leer, saveBranding: mocks.guardar }));

import { PUT } from "@/app/api/settings/branding/route";

const actual = {
  name: "Clínica Prueba",
  accent: "#0d5bff",
  currency: "COP",
  favicon: { mime: "image/png", v: "1" },
};
const pedir = (body: unknown) =>
  PUT(
    new Request("http://localhost/api/settings/branding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({
    organizationId: "org_a",
    role: "owner",
    politica: { "marca.editar": "organizacion" },
  });
  mocks.leer.mockResolvedValue(actual);
});

describe("081 — PUT /api/settings/branding", () => {
  it("081 M2 solo el color conserva nombre y moneda", async () => {
    const res = await pedir({ accent: "#112233" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.guardar).toHaveBeenCalledWith("org_a", { ...actual, accent: "#112233" });
  });

  it("081 M4 solo el nombre conserva el color", async () => {
    expect((await pedir({ name: " Otro nombre " })).status).toBe(200);
    expect(mocks.guardar).toHaveBeenCalledWith("org_a", { ...actual, name: "Otro nombre" });
  });

  it("081 M2 un cuerpo vacío es 422", async () => {
    expect((await pedir({})).status).toBe(422);
    // Lo que la ruta no conoce no cuenta como un cambio.
    expect((await pedir({ favicon: null })).status).toBe(422);
    expect(mocks.guardar).not.toHaveBeenCalled();
  });

  it("081 M2 el cuerpo completo sigue valiendo", async () => {
    const completo = { name: "Otra", accent: "#3f5972", currency: "USD" };
    expect((await pedir(completo)).status).toBe(200);
    expect(mocks.guardar).toHaveBeenCalledWith("org_a", { ...completo, favicon: actual.favicon });
  });

  it("un valor inválido sigue siendo 422 aunque venga solo", async () => {
    expect((await pedir({ accent: "rojo" })).status).toBe(422);
    expect((await pedir({ name: "  " })).status).toBe(422);
    expect((await pedir({ currency: "ORO" })).status).toBe(422);
    expect(mocks.guardar).not.toHaveBeenCalled();
  });

  it("081 M6 quien no es propietario recibe 403", async () => {
    mocks.session.mockResolvedValue({ organizationId: "org_a", role: "supervisor", politica: {} });
    expect((await pedir({ accent: "#112233" })).status).toBe(403);
    // El permiso va antes que el cuerpo: uno inválido no cambia la respuesta.
    expect((await pedir({})).status).toBe(403);
    expect(mocks.guardar).not.toHaveBeenCalled();
  });
});
