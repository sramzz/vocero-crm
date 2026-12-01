import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireSession, listarRespuestas, agendaEnabled, isChannelEnabled } = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listarRespuestas: vi.fn(),
  agendaEnabled: vi.fn(),
  isChannelEnabled: vi.fn(),
}));

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession,
}));

vi.mock("@/server/quick-replies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/quick-replies")>()),
  listarRespuestas,
}));

vi.mock("@/server/agenda/flag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/flag")>()),
  agendaEnabled,
}));

vi.mock("@/server/channels/enabled", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/channels/enabled")>()),
  isChannelEnabled,
}));

describe("permisos de ajustes por API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    agendaEnabled.mockReturnValue(true);
    isChannelEnabled.mockReturnValue(true);
    requireSession.mockResolvedValue({
      role: "supervisor",
      organizationId: "org_prueba",
      politica: {},
    });
  });

  it("niega a supervisor los endpoints privados de IA, agente, conocimiento y Laboratorio", async () => {
    const [
      ai,
      perfil,
      conocimiento,
      tamano,
      laboratorio,
      agenda,
    ] = await Promise.all([
      import("@/app/api/settings/ai/route"),
      import("@/app/api/agent/profile/route"),
      import("@/app/api/kb/route"),
      import("@/app/api/kb/size/route"),
      import("@/app/api/lab/runs/route"),
      import("@/app/api/calendar/settings/route"),
    ]);

    const respuestas = await Promise.all([
      ai.GET(),
      ai.PUT(new Request("http://localhost/api/settings/ai", { method: "PUT", body: "{}" })),
      perfil.GET(),
      conocimiento.GET(),
      tamano.GET(),
      laboratorio.GET(),
      agenda.GET(),
      agenda.PUT(new Request("http://localhost/api/calendar/settings", { method: "PUT", body: "{}" })),
    ]);

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([
      403, 403, 403, 403, 403, 403, 403, 403,
    ]);
  });

  it("permite consumir respuestas existentes y niega su edición", async () => {
    const existentes = [{ id: "qr_1", shortcut: "saludo", content: "Hola" }];
    listarRespuestas.mockResolvedValue(existentes);
    const { GET, POST } = await import("@/app/api/quick-replies/route");

    const lectura = await GET();
    expect(lectura.status).toBe(200);
    expect(await lectura.json()).toEqual({ respuestas: existentes, puedeEditar: false });
    expect(listarRespuestas).toHaveBeenCalledWith("org_prueba");

    const edicion = await POST(new Request("http://localhost/api/quick-replies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }));
    expect(edicion.status).toBe(403);
  });

  it("niega al supervisor configurar canales opcionales cuando la bandera está encendida", async () => {
    const [instagram, messenger, tiktok] = await Promise.all([
      import("@/app/api/settings/instagram/route"),
      import("@/app/api/settings/messenger/route"),
      import("@/app/api/settings/tiktok/route"),
    ]);
    const body = () => new Request("http://localhost/api/settings/channel", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const respuestas = await Promise.all([
      instagram.GET(), instagram.PUT(body()),
      messenger.GET(), messenger.PUT(body()),
      tiktok.GET(), tiktok.PUT(body()),
    ]);
    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([
      403, 403, 403, 403, 403, 403,
    ]);
    expect(isChannelEnabled).toHaveBeenCalled();
  });

  it("niega al supervisor cambiar credenciales de WhatsApp o crear plantillas", async () => {
    const [whatsapp, templates, webhook] = await Promise.all([
      import("@/app/api/settings/whatsapp/route"),
      import("@/app/api/templates/route"),
      import("@/app/api/settings/webhook/route"),
    ]);

    const respuestas = await Promise.all([
      whatsapp.GET(),
      whatsapp.PUT(new Request("http://localhost/api/settings/whatsapp", { method: "PUT", body: "{}" })),
      templates.POST(new Request("http://localhost/api/templates", { method: "POST", body: "{}" })),
      webhook.POST(new Request("http://localhost/api/settings/webhook", { method: "POST", body: "{}" })),
    ]);

    expect(respuestas.map((respuesta) => respuesta.status)).toEqual([403, 403, 403, 403]);
  });
});
