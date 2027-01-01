import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import { TEXTO_DE_MOTIVO } from "@/lib/iniciar-conversacion";

/** 081 · A — `GET` y `POST /api/contacts/{id}/start-conversation` (contrato § 2). */
const m = vi.hoisted(() => ({ session: vi.fn(), leer: vi.fn(), iniciar: vi.fn() }));

vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireSession: m.session,
}));
vi.mock("@/server/inbox/iniciar-conversacion", async (original) => ({
  ...(await original<typeof import("@/server/inbox/iniciar-conversacion")>()),
  leerInicio: m.leer,
  iniciarConversacion: m.iniciar,
}));

import { GET, POST } from "@/app/api/contacts/[id]/start-conversation/route";
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { TemplateError } from "@/server/whatsapp/templates";

const URL_RUTA = "http://localhost/api/contacts/ct_1/start-conversation";
const ctx = { params: Promise.resolve({ id: "ct_1" }) };
const sesion = (role: string) => ({
  userId: "usr_1", memberId: "mem_1", organizationId: "org_1", role, politica: politicaDelRol(role),
});
const leer = () => GET(new Request(URL_RUTA), ctx);
const enviar = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request(URL_RUTA, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    ctx
  );

const DECISION = {
  ventanaAbierta: false,
  situacion: "nueva",
  opciones: { agente: { disponible: true, motivo: null }, yo: { disponible: true, motivo: null } },
  predeterminada: "agente",
};
const ENVIADA = { ok: true, messageId: "msg_1", conversationId: "cv_1", atiende: "agente" };

beforeEach(() => {
  vi.clearAllMocks();
  m.session.mockResolvedValue(sesion("owner"));
  m.leer.mockResolvedValue(DECISION);
  m.iniciar.mockResolvedValue(ENVIADA);
});

describe("081 — GET start-conversation", () => {
  it("081 A1 el GET devuelve la decisión", async () => {
    const res = await leer();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DECISION);
    expect(m.leer).toHaveBeenCalledWith(sesion("owner"), "ct_1");
  });

  it("081 A1 la cuenta del doctor recibe 403 en el GET", async () => {
    m.session.mockResolvedValue(sesion("profesional"));
    expect((await leer()).status).toBe(403);
    expect(m.leer).not.toHaveBeenCalled();
  });

  it("un contacto que no se ve es 404 y uno sin identidad, 422", async () => {
    m.leer.mockResolvedValue("not_found");
    let res = await leer();
    expect([res.status, (await res.json()).error.code]).toEqual([404, "not_found"]);
    m.leer.mockResolvedValue("no_identity");
    res = await leer();
    expect([res.status, (await res.json()).error.code]).toEqual([422, "no_identity"]);
  });
});

describe("081 — POST start-conversation", () => {
  it("081 A9 el POST pasa la situación que vio el formulario", async () => {
    const res = await enviar(
      { templateId: "tpl_1", variables: ["Ana"], atiende: "agente", situacion: "con_agente" },
      { "x-vocero-tramo": "tr_1" }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ messageId: "msg_1", conversationId: "cv_1", atiende: "agente" });
    expect(m.iniciar).toHaveBeenCalledWith(sesion("owner"), {
      contactId: "ct_1", templateId: "tpl_1", variables: ["Ana"], atiende: "agente", situacion: "con_agente", tramoId: "tr_1",
    });
  });

  it("el aviso de que no se devolvió llega en la respuesta", async () => {
    m.iniciar.mockResolvedValue({ ...ENVIADA, atiende: "yo", aviso: "no_se_devolvio" });
    expect(await (await enviar({ templateId: "tpl_1", atiende: "agente" })).json()).toMatchObject({ atiende: "yo", aviso: "no_se_devolvio" });
  });

  it("081 A11 sin permiso el POST responde 403", async () => {
    m.iniciar.mockResolvedValue({ ok: false, estado: 403, code: "forbidden", message: TEXTO_DE_MOTIVO.sin_permiso });
    const res = await enviar({ templateId: "tpl_1", atiende: "agente" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: "forbidden", message: TEXTO_DE_MOTIVO.sin_permiso } });
  });

  it("081 A12 sin atiende vale yo", async () => {
    await enviar({ templateId: "tpl_1" });
    expect(m.iniciar).toHaveBeenCalledWith(sesion("owner"), expect.objectContaining({ atiende: "yo", situacion: undefined }));
  });

  it("081 A12 la cuenta del doctor recibe en el POST el 404 del ejecutor", async () => {
    m.session.mockResolvedValue(sesion("profesional"));
    m.iniciar.mockResolvedValue({ ok: false, estado: 404, code: "not_found", message: "Contacto no encontrado" });
    expect((await enviar({ templateId: "tpl_1" })).status).toBe(404);
    expect(m.iniciar).toHaveBeenCalledTimes(1);
  });

  it("con un cuerpo que no vale, quien no ve el contacto sigue recibiendo 404", async () => {
    m.leer.mockResolvedValue("not_found");
    expect((await enviar({})).status).toBe(404);
    m.leer.mockResolvedValue(DECISION);
    for (const malo of [{}, { templateId: "tpl_1", atiende: "nadie" }, { templateId: "tpl_1", situacion: "otra" }]) {
      const res = await enviar(malo);
      expect([res.status, (await res.json()).error.code]).toEqual([422, "invalid_body"]);
    }
    expect(m.iniciar).not.toHaveBeenCalled();
  });

  it("los fallos del envío conservan su estado y su código", async () => {
    for (const [error, estado, code] of [
      [new TemplateError("invalid", "x"), 422, "invalid"],
      [new TemplateError("meta_unavailable", "x"), 503, "meta_unavailable"],
      [new SendError("sandbox_violation", "x"), 409, "sandbox_violation"],
      [new EscrituraHiloError(409, "tramo_cambiado", "x"), 409, "tramo_cambiado"],
    ] as const) {
      m.iniciar.mockRejectedValueOnce(error);
      const res = await enviar({ templateId: "tpl_1", atiende: "agente" });
      expect([res.status, (await res.json()).error.code]).toEqual([estado, code]);
    }
  });
});
