import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R08 — Quién ve la tarjeta de recordatorios: vive en Ajustes → Agenda, que
 * no existe con `AGENDA` apagada ni para quien no configura el negocio, y sus
 * rutas tampoco.
 */
const { requireSession, getSessionOrNull, agendaEnabled } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getSessionOrNull: vi.fn(),
  agendaEnabled: vi.fn(),
}));

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession,
  getSessionOrNull,
}));
vi.mock("@/server/agenda/flag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/flag")>()),
  agendaEnabled,
}));

import AgendaSettingsPage from "@/app/(app)/settings/calendar/page";
import { GET, PUT } from "@/app/api/calendar/recordatorios/route";

const PROPIETARIO = { role: "owner", organizationId: "org_1", politica: { "negocio.configurar": "organizacion" } };
const OPERADOR = { role: "member", organizationId: "org_1", politica: {} };
const NO_EXISTE = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const entrar = (sesion: object) => {
  requireSession.mockResolvedValue(sesion);
  getSessionOrNull.mockResolvedValue(sesion);
};
const pedir = () =>
  Promise.all([
    GET(),
    PUT(new Request("http://localhost/api/calendar/recordatorios", { method: "PUT", body: "{}" })),
  ]);

beforeEach(() => {
  vi.clearAllMocks();
  agendaEnabled.mockReturnValue(true);
});

describe("070 R08 quién ve los recordatorios", () => {
  it("quien configura el negocio entra a Ajustes → Agenda", async () => {
    entrar(PROPIETARIO);
    await expect(AgendaSettingsPage()).resolves.toBeTruthy();
  });

  it("con AGENDA apagada no existen ni la pantalla ni las rutas", async () => {
    entrar(PROPIETARIO);
    agendaEnabled.mockReturnValue(false);

    await expect(AgendaSettingsPage()).rejects.toMatchObject(NO_EXISTE);
    expect((await pedir()).map((r) => r.status)).toEqual([404, 404]);
  });

  it("un operador no tiene la pantalla y las rutas le responden 403", async () => {
    entrar(OPERADOR);

    await expect(AgendaSettingsPage()).rejects.toMatchObject(NO_EXISTE);
    expect((await pedir()).map((r) => r.status)).toEqual([403, 403]);
  });
});
