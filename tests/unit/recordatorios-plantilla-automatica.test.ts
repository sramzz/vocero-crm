import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R02 — Una plantilla que manda el sistema (recordatorio o aviso): sale con
 * la marca que permite reconocerla en Meta, queda en el hilo como automática y
 * sin autor, y Resultados no la cuenta como atención del equipo.
 */

const env = vi.hoisted(() => ({
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("@/server/whatsapp/credentials", () => ({
  getCredentialsByOrg: async () => ({ organizationId: "org_1", status: "connected", token: "EAAG-token" }),
}));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
const meta = vi.hoisted(() => ({ enviar: vi.fn(async (..._args: unknown[]) => "wamid.1") }));
vi.mock("@/server/inbox/send", () => ({
  callGraphSend: meta.enviar,
  SendError: class SendError extends Error {
    constructor(
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock("@/server/inbox/ingest", () => ({ serializeMessage: (m: unknown) => m }));
const espera = vi.hoisted(() => ({ saldar: vi.fn(async () => {}) }));
vi.mock("@/server/trabajo/estado", () => ({ saldarEsperaHumana: espera.saldar }));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => [{ id: "sede_1", nombre: "Centro" }] }));
vi.mock("@/server/inbox/acceso-tramos", () => ({ contactoVisible: () => undefined, tramoVisible: () => undefined }));
vi.mock("@/server/trabajo/acceso", () => ({ contactoOperable: () => undefined }));

/** Base de mentira: las filas salen según la tabla consultada. */
const base = vi.hoisted(() => ({
  filas: new Map<unknown, unknown[]>(),
  consultas: [] as { tabla: unknown; where: unknown }[],
  insertado: null as Record<string, unknown> | null,
  db: null as unknown,
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const consulta = () => {
    let tabla: unknown;
    const c: Record<string, unknown> = {};
    c.from = (t: unknown) => {
      tabla = t;
      return c;
    };
    for (const paso of ["innerJoin", "leftJoin", "groupBy", "orderBy", "limit"]) c[paso] = () => c;
    c.where = (where: unknown) => {
      base.consultas.push({ tabla, where });
      return c;
    };
    c.then = (resuelve: (filas: unknown[]) => unknown) => resuelve(base.filas.get(tabla) ?? []);
    return c;
  };
  base.db = {
    select: consulta,
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        base.insertado = v;
        return { returning: async () => [v] };
      },
    }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  };
  return { ...(await importOriginal<typeof import("@/lib/db")>()), getDb: () => base.db };
});

import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { resultadosDeEquipo } from "@/server/analytics/equipo";
import { conEscrituraActiva } from "@/server/inbox/escritura-hilo";
import { sendTemplate } from "@/server/whatsapp/templates";

const conversacion = (isTest = false) => [
  { conversation: { id: "cv_1", isTest }, contact: { phone: "573000000001", waUserId: null } },
];

beforeEach(() => {
  meta.enviar.mockClear();
  espera.saldar.mockClear();
  base.consultas = [];
  base.insertado = null;
  base.filas = new Map<unknown, unknown[]>([
    [schema.template, [{ id: "tpl_1", name: "recordatorio_cita", language: "es", status: "approved", body: "Hola {{1}}, te esperamos." }]],
    [schema.conversation, conversacion()],
  ]);
});

const entrada = { organizationId: "org_1", conversationId: "cv_1", templateId: "tpl_1", variables: ["Ana"] };
const automatico = { ...entrada, origin: "automatico" as const, bizOpaqueCallbackData: "env_1" };
const payload = () => meta.enviar.mock.calls[0]![1] as Record<string, unknown>;
/** Dentro del candado del hilo, como la llaman el sistema (sin actor) y el personal. */
const enElHilo = (actor: SessionContext | null) =>
  conEscrituraActiva(
    { tx: base.db as never, tramo: null, actor, eventos: [] },
    () => sendTemplate(automatico)
  );

describe("sendTemplate automática", () => {
  it("manda la marca a Meta y guarda el mensaje como automático, sin autor", async () => {
    await sendTemplate(automatico);
    expect(payload()).toMatchObject({ type: "template", biz_opaque_callback_data: "env_1" });
    expect(base.insertado).toMatchObject({ origin: "automatico", type: "template", text: "Hola Ana, te esperamos." });
    expect(base.insertado!.authorUserId).toBeUndefined();
  });

  it("sin esos campos, el envío de siempre: sin la llave y con origen plantilla", async () => {
    await sendTemplate(entrada);
    expect(payload()).not.toHaveProperty("biz_opaque_callback_data");
    expect(base.insertado).toMatchObject({ origin: "template" });
  });

  it("una conversación del Laboratorio sigue sin llegar a Meta", async () => {
    base.filas.set(schema.conversation, conversacion(true));
    await expect(sendTemplate(automatico)).rejects.toMatchObject({ code: "sandbox_violation" });
    expect(meta.enviar).not.toHaveBeenCalled();
  });

  it("la del sistema no salda la espera del paciente; la de una persona sí", async () => {
    await enElHilo(null);
    expect(espera.saldar).not.toHaveBeenCalled();
    await enElHilo({ userId: "usr_1" } as SessionContext);
    expect(espera.saldar).toHaveBeenCalledOnce();
  });
});

describe("Resultados del equipo", () => {
  it("no cuenta los envíos automáticos como atención, ni en total ni por sede", async () => {
    const actor = { organizationId: "org_1", role: "owner", userId: "usr_1", memberId: "mem_1" } as SessionContext;
    await resultadosDeEquipo(actor, { start: new Date("2026-12-01"), end: new Date("2026-12-31") } as never);
    const deMensajes = base.consultas
      .filter((c) => c.tabla === schema.message)
      .map((c) => new PgDialect().sqlToQuery(c.where as SQL));
    expect(deMensajes).toHaveLength(2);
    for (const consulta of deMensajes) {
      expect(consulta.sql).toContain('"message"."origin" <> $');
      expect(consulta.params).toContain("automatico");
    }
  });
});
