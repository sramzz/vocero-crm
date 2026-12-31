import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionContext } from "@/lib/auth/session";
import { politicaDelRol } from "@/lib/auth/capacidades";

/**
 * 081 · A — `iniciarConversacion`: qué se llama y en qué orden según quién
 * atiende y la situación (plan § 6.2). La base se simula por tabla: `fuera` es
 * lo que se lee antes del candado y `dentro` lo que se lee con la transacción.
 */

type Conv = { id: string; lastInboundAt: Date | null; aiEnabled: boolean; handoffAt: Date | null };
type Trabajo = { estado: string; memberId: string | null; version: number };
type Estado = { conv: Conv | null; trabajo: Trabajo | null; encendido: boolean; tramoVisible: boolean };

const m = vi.hoisted(() => ({
  pasos: [] as string[],
  fuera: {} as Record<string, unknown>,
  dentro: {} as Record<string, unknown>,
  tramo: { id: "tr_1" } as { id: string } | null,
  contexto: null as unknown,
  hilo: vi.fn(),
  contacto: vi.fn(),
  crear: vi.fn(),
  operar: vi.fn(),
  enviar: vi.fn(),
  publicar: vi.fn(),
  cambios: vi.fn(),
  despacho: vi.fn(() => true),
}));

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const base = (dentro: boolean) => {
    const estado = () => (dentro ? m.dentro : m.fuera) as unknown as Estado;
    const filas = (tabla: unknown) => {
      if (tabla === real.schema.conversation) return estado().conv ? [estado().conv] : [];
      if (tabla === real.schema.agentProfile) return [{ enabled: estado().encendido }];
      if (tabla === real.schema.tramoConversacion) {
        m.pasos.push("tramo");
        return estado().tramoVisible ? [{ id: "tr_1" }] : [];
      }
      throw new Error("tabla inesperada");
    };
    return {
      dentro,
      select: () => ({
        from: (tabla: unknown) => ({
          where: () => {
            const leidas = filas(tabla);
            return Object.assign(Promise.resolve(leidas), { limit: async () => leidas });
          },
        }),
      }),
      update: () => ({
        set: (valores: unknown) => ({
          where: async () => {
            m.pasos.push("update");
            m.cambios(valores);
          },
        }),
      }),
    };
  };
  const fuera = base(false);
  return { ...real, getDb: () => fuera, txDePrueba: base(true) };
});
vi.mock("@/server/contacts", () => ({ getContactById: m.contacto }));
vi.mock("@/server/inbox/acceso-tramos", () => ({ contactoVisible: () => undefined, tramoVisible: () => undefined }));
vi.mock("@/server/inbox/ingest", () => ({ getOrCreateConversation: m.crear }));
vi.mock("@/server/brains/config", () => ({ despachoActivo: m.despacho }));
vi.mock("@/server/trabajo/operar", () => ({ operarTrabajo: m.operar }));
vi.mock("@/server/trabajo/estado", () => ({
  leerTrabajo: async (_org: string, _conv: string, db?: { dentro: boolean }) =>
    ((db?.dentro ? m.dentro : m.fuera) as unknown as Estado).trabajo,
}));
vi.mock("@/server/whatsapp/templates", () => ({ sendTemplate: m.enviar }));
vi.mock("@/server/inbox/escritura-hilo", () => ({
  escribirEnHilo: async (input: { actor?: unknown }, ejecutar: () => Promise<unknown>) => {
    m.hilo(input);
    m.pasos.push(input.actor ? "hilo con actor" : "hilo sin actor");
    const db = (await import("@/lib/db")) as unknown as { txDePrueba: unknown };
    m.contexto = { tx: db.txDePrueba, tramo: m.tramo };
    try {
      return await ejecutar();
    } finally {
      m.contexto = null;
    }
  },
  escrituraActual: () => m.contexto,
  publicarEnHilo: m.publicar,
}));

import { iniciarConversacion, leerInicio } from "@/server/inbox/iniciar-conversacion";

const actor = (role = "owner"): SessionContext => ({
  userId: "usr_yo",
  memberId: "mem_yo",
  organizationId: "org_1",
  role,
  politica: politicaDelRol(role)!,
});

const CONTACTO = { id: "ct_1", phone: "573000000001", waIdentity: null, aiPaused: false };
const conv = (cambios: Partial<Conv> = {}): Conv => ({ id: "cv_1", lastInboundAt: null, aiEnabled: true, handoffAt: null, ...cambios });
const enPausa = () => conv({ aiEnabled: false, handoffAt: new Date("2027-01-04T10:00:00Z") });
const trabajo = (estado: string, memberId: string | null, version = 3): Trabajo => ({ estado, memberId, version });

/** Lo que se lee fuera y, si no se dice otra cosa, lo mismo dentro del candado. */
function hay(fuera: Partial<Estado>, dentro: Partial<Estado> = {}) {
  m.fuera = { conv: null, trabajo: null, encendido: true, tramoVisible: true, ...fuera };
  m.dentro = { ...m.fuera, conv: (m.fuera.conv as Conv | null) ?? conv(), ...dentro };
}

const iniciar = (atiende: "agente" | "yo", extra: Partial<Parameters<typeof iniciarConversacion>[1]> = {}, quien = actor()) =>
  iniciarConversacion(quien, { contactId: "ct_1", templateId: "tpl_1", variables: ["Ana"], atiende, ...extra });

const CAMBIO = {
  ok: false,
  estado: 409,
  code: "atencion_cambio",
  message: "Cambió la atención de esta conversación. Vuelve a abrir el formulario.",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.pasos.length = 0;
  m.tramo = { id: "tr_1" };
  m.despacho.mockReturnValue(true);
  m.contacto.mockResolvedValue(CONTACTO);
  m.crear.mockImplementation(async () => {
    m.pasos.push("crear");
    return { id: "cv_1" };
  });
  m.operar.mockImplementation(async (_actor: unknown, _id: string, datos: { accion: string }) => {
    m.pasos.push(datos.accion);
    return { estado: "ok" };
  });
  m.enviar.mockImplementation(async () => {
    m.pasos.push("enviar");
    return { messageId: "msg_1" };
  });
  m.publicar.mockImplementation(() => m.pasos.push("publicar"));
});

describe("081 — con Agente", () => {
  it("081 A2 Agente envía sin tomar la conversación", async () => {
    hay({});
    expect(await iniciar("agente", { situacion: "nueva" })).toEqual({
      ok: true, messageId: "msg_1", conversationId: "cv_1", atiende: "agente",
    });
    expect(m.pasos).toEqual(["crear", "hilo sin actor", "enviar", "publicar"]);
    expect(m.operar).not.toHaveBeenCalled();
    expect(m.cambios).not.toHaveBeenCalled();
    expect(m.hilo.mock.calls[0]![0]).not.toHaveProperty("actor");
  });

  it("una conversación que ya atiende el agente no se crea ni se cambia", async () => {
    hay({ conv: conv() });
    expect(await iniciar("agente")).toMatchObject({ ok: true, atiende: "agente" });
    expect(m.pasos).toEqual(["hilo sin actor", "enviar", "publicar"]);
  });

  it("081 A2 el mensaje lleva el autor aunque no haya responsable", async () => {
    hay({});
    await iniciar("agente");
    expect(m.enviar).toHaveBeenCalledWith({
      organizationId: "org_1", conversationId: "cv_1", templateId: "tpl_1", variables: ["Ana"], authorUserId: "usr_yo",
    });
  });

  it("081 A2 sin responsable se comprueba que quien envía ve el tramo", async () => {
    hay({ conv: conv() }, { tramoVisible: false });
    expect(await iniciar("agente", {}, actor("supervisor"))).toEqual({
      ok: false, estado: 404, code: "not_found", message: "Conversación no encontrada",
    });
    expect(m.pasos).toEqual(["hilo sin actor", "tramo"]);

    // Si lo ve, se envía; la comprobación va antes.
    m.pasos.length = 0;
    hay({ conv: conv() });
    expect(await iniciar("agente", {}, actor("supervisor"))).toMatchObject({ ok: true });
    expect(m.pasos).toEqual(["hilo sin actor", "tramo", "enviar", "publicar"]);
  });

  it("081 A2 el aviso a la Bandeja sale por publicarEnHilo", async () => {
    hay({});
    await iniciar("agente");
    expect(m.publicar.mock.calls).toEqual([
      ["org_1", { type: "conversation.updated", data: { conversation: { id: "cv_1" } } }],
    ]);
    expect(m.pasos.indexOf("publicar")).toBeGreaterThan(m.pasos.indexOf("enviar"));
  });

  it("081 A5 pedir Agente sin agente da agente_no_disponible", async () => {
    hay({ encendido: false });
    expect(await iniciar("agente")).toEqual({
      ok: false, estado: 409, code: "agente_no_disponible", message: "El agente está apagado.",
    });
    hay({});
    m.despacho.mockReturnValue(false);
    expect(await iniciar("agente")).toMatchObject({ code: "agente_no_disponible", message: "No hay un agente conectado." });
    m.despacho.mockReturnValue(true);
    m.contacto.mockResolvedValue({ ...CONTACTO, aiPaused: true });
    expect(await iniciar("agente")).toMatchObject({ code: "agente_no_disponible", message: "El agente está en pausa para esta persona." });
    expect(m.pasos).toEqual([]);
  });

  it("081 A6 la propia se devuelve al agente después de enviar", async () => {
    hay({ conv: enPausa(), trabajo: trabajo("atencion", "mem_yo", 4) });
    m.operar.mockResolvedValueOnce({ estado: "version_obsoleta" });
    expect(await iniciar("agente")).toEqual({ ok: true, messageId: "msg_1", conversationId: "cv_1", atiende: "agente" });
    expect(m.pasos).toEqual(["hilo con actor", "enviar", "devolver_ia"]);
    expect(m.operar).toHaveBeenCalledTimes(2);
    expect(m.operar).toHaveBeenLastCalledWith(actor(), "cv_1", { accion: "devolver_ia", version: 4 });
  });

  it("081 A6 si no se puede devolver, avisa y queda con quien envió", async () => {
    const propia = { conv: enPausa(), trabajo: trabajo("atencion", "mem_yo") };
    const conAviso = { ok: true, messageId: "msg_1", conversationId: "cv_1", atiende: "yo", aviso: "no_se_devolvio" };
    hay(propia);
    m.operar.mockResolvedValue({ estado: "version_obsoleta" });
    expect(await iniciar("agente")).toEqual(conAviso);
    expect(m.operar).toHaveBeenCalledTimes(3);

    m.operar.mockReset().mockResolvedValue({ estado: "forbidden" });
    expect(await iniciar("agente")).toEqual(conAviso);
    expect(m.operar).toHaveBeenCalledTimes(1);

    // Un fallo de la base tampoco sale como error: la plantilla ya se envió.
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    m.operar.mockReset().mockRejectedValue(new Error("se cayó la base"));
    expect(await iniciar("agente")).toEqual(conAviso);
    consola.mockRestore();
  });

  it("081 A7 en pausa enciende la IA después de enviar", async () => {
    hay({ conv: enPausa(), trabajo: trabajo("finalizado", null) });
    expect(await iniciar("agente", { situacion: "en_pausa" })).toMatchObject({ ok: true, atiende: "agente" });
    expect(m.pasos).toEqual(["hilo sin actor", "enviar", "update", "publicar"]);
    expect(m.cambios.mock.calls).toEqual([
      [{ aiEnabled: true, handoffAt: null, handoffReason: null, updatedAt: expect.any(Date) }],
    ]);
  });

  it("081 A9 si la situación cambió dentro del candado no se envía", async () => {
    // Otra persona la tomó, o entró a la cola.
    for (const tomada of [trabajo("atencion", "mem_otra"), trabajo("cola", null)]) {
      hay({ conv: conv() }, { conv: enPausa(), trabajo: tomada });
      expect(await iniciar("agente", { situacion: "con_agente" })).toEqual(CAMBIO);
    }
    // Una recién creada se compara con «con el agente», que es como nace.
    hay({}, { conv: enPausa() });
    expect(await iniciar("agente", { situacion: "nueva" })).toEqual(CAMBIO);
    expect(m.enviar).not.toHaveBeenCalled();
    expect(m.cambios).not.toHaveBeenCalled();
    expect(m.publicar).not.toHaveBeenCalled();
  });

  it("dentro del candado también se mira la ventana y el interruptor del agente", async () => {
    hay({ conv: conv() }, { conv: conv({ lastInboundAt: new Date() }) });
    expect(await iniciar("agente")).toMatchObject({ ok: false, estado: 409, code: "window_open" });
    hay({ conv: conv() }, { encendido: false });
    expect(await iniciar("agente")).toMatchObject({ ok: false, estado: 409, code: "agente_no_disponible" });
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("081 A14 con Agente, si el envío falla la atención no cambia", async () => {
    const rechazo = new Error("Meta rechazó la plantilla");
    m.enviar.mockRejectedValue(rechazo);
    for (const situacion of [
      {},
      { conv: conv() },
      { conv: enPausa(), trabajo: trabajo("finalizado", null) },
      { conv: enPausa(), trabajo: trabajo("atencion", "mem_yo") },
    ]) {
      hay(situacion);
      await expect(iniciar("agente")).rejects.toBe(rechazo);
    }
    expect(m.cambios).not.toHaveBeenCalled();
    expect(m.operar).not.toHaveBeenCalled();
    expect(m.publicar).not.toHaveBeenCalled();
  });
});

describe("081 — con Yo", () => {
  it("081 A4 Yo toma y envía como hoy", async () => {
    hay({});
    expect(await iniciar("yo", { tramoId: "tr_9" })).toEqual({
      ok: true, messageId: "msg_1", conversationId: "cv_1", atiende: "yo",
    });
    expect(m.pasos).toEqual(["crear", "asumir", "hilo con actor", "enviar"]);
    expect(m.operar.mock.calls).toEqual([[actor(), "cv_1", { accion: "asumir", version: 0 }]]);
    expect(m.hilo).toHaveBeenCalledWith({ organizationId: "org_1", conversationId: "cv_1", actor: actor(), tramoId: "tr_9" });
    expect(m.enviar).toHaveBeenCalledWith({
      organizationId: "org_1", conversationId: "cv_1", templateId: "tpl_1", variables: ["Ana"],
    });

    // Lo de hoy si no se pudo tomar la recién creada.
    m.operar.mockResolvedValue({ estado: "version_obsoleta" });
    expect(await iniciar("yo")).toEqual({
      ok: false, estado: 409, code: "estado_incompatible", message: "No se pudo asumir la conversación",
    });
  });

  it("081 K4 Yo toma una conversación que nadie lleva", async () => {
    for (const situacion of [
      { conv: conv() },
      { conv: enPausa(), trabajo: trabajo("finalizado", null, 7) },
      { conv: enPausa(), trabajo: trabajo("cola", null, 7) },
    ]) {
      m.pasos.length = 0;
      hay(situacion);
      expect(await iniciar("yo")).toMatchObject({ ok: true, atiende: "yo" });
      expect(m.pasos).toEqual(["asumir", "hilo con actor", "enviar"]);
      expect(m.operar).toHaveBeenLastCalledWith(actor(), "cv_1", {
        accion: "asumir", version: "trabajo" in situacion ? 7 : 0,
      });
    }
    m.enviar.mockClear();
    m.operar.mockResolvedValueOnce({ estado: "forbidden" });
    expect(await iniciar("yo")).toMatchObject({ estado: 403, code: "forbidden" });
    m.operar.mockResolvedValueOnce({ estado: "version_obsoleta" });
    expect(await iniciar("yo")).toEqual(CAMBIO);
    expect(m.enviar).not.toHaveBeenCalled();
  });

  it("081 A14 con Yo sobre una propia, si el envío falla la atención no cambia", async () => {
    const rechazo = new Error("Meta rechazó la plantilla");
    m.enviar.mockRejectedValue(rechazo);
    hay({ conv: enPausa(), trabajo: trabajo("atencion", "mem_yo") });
    await expect(iniciar("yo")).rejects.toBe(rechazo);
    expect(m.pasos).toEqual(["hilo con actor"]);
    expect(m.operar).not.toHaveBeenCalled();
    expect(m.cambios).not.toHaveBeenCalled();
  });

  it("081 A15 con Yo sobre una que no llevaba, si el envío falla queda tomada", async () => {
    const rechazo = new Error("Meta rechazó la plantilla");
    m.enviar.mockRejectedValue(rechazo);
    hay({ conv: conv() });
    await expect(iniciar("yo")).rejects.toBe(rechazo);
    // La toma va antes y no se deshace.
    expect(m.pasos).toEqual(["asumir", "hilo con actor"]);
    expect(m.operar).toHaveBeenCalledTimes(1);
  });
});

describe("081 — antes de enviar", () => {
  it("081 A9 si la situación no es la que vio el formulario no se envía", async () => {
    hay({ conv: enPausa(), trabajo: trabajo("cola", null) });
    expect(await iniciar("yo", { situacion: "nueva" })).toEqual(CAMBIO);
    expect(await iniciar("agente", { situacion: "con_agente" })).toEqual(CAMBIO);
    expect(m.pasos).toEqual([]);
  });

  it("los demás motivos salen con su código", async () => {
    hay({ conv: conv({ lastInboundAt: new Date() }) });
    expect(await iniciar("yo")).toMatchObject({ estado: 409, code: "window_open" });
    hay({ conv: enPausa(), trabajo: trabajo("atencion", "mem_otra") });
    expect(await iniciar("yo")).toMatchObject({ estado: 403, code: "forbidden", message: "La lleva otra persona del equipo." });
    hay({});
    expect(await iniciar("agente", {}, actor("member"))).toMatchObject({ estado: 403, code: "forbidden" });
    m.contacto.mockResolvedValue({ ...CONTACTO, phone: null });
    expect(await iniciar("yo")).toMatchObject({ estado: 422, code: "no_identity" });
    m.contacto.mockResolvedValue(null);
    expect(await iniciar("yo")).toMatchObject({ estado: 404, code: "not_found", message: "Contacto no encontrado" });
    expect(m.pasos).toEqual([]);
  });

  it("leerInicio devuelve la decisión y no cambia nada", async () => {
    hay({});
    expect(await leerInicio(actor(), "ct_1")).toMatchObject({ situacion: "nueva", predeterminada: "agente" });
    m.contacto.mockResolvedValue(null);
    expect(await leerInicio(actor(), "ct_1")).toBe("not_found");
    expect(m.pasos).toEqual([]);
  });
});
