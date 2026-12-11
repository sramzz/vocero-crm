import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 073 — Plantillas al día. Meta manda también sobre el TEXTO y el ID de la
 * plantilla: el sync copia el cuerpo y el `wa_template_id` a la fila que casa,
 * solo si algo cambió, una vez por pasada, y dice qué textos cambiaron. Aquí
 * se prueba la regla pura (`cambiosDeSync`, `cuerpoDeMeta`) y el sync con un
 * `fetch` y una base falsos.
 */

const env = vi.hoisted(() => ({
  APP_BASE_URL: "https://crm.ejemplo.test",
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-xyz",
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

const creds = vi.hoisted(() => ({
  current: null as null | {
    id: string;
    organizationId: string;
    wabaId: string;
    messagingAccountId: string | null;
    phoneNumberId: string;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    status: "connected" | "reconnect_required";
    token: string;
  },
}));
vi.mock("@/server/whatsapp/credentials", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/whatsapp/credentials")>();
  return {
    cuentaDePlantillas: real.cuentaDePlantillas,
    getCredentialsByOrg: async () => creds.current,
    getCredentialsByWabaId: async () => creds.current,
    markReconnectRequired: vi.fn(async () => {}),
  };
});
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
vi.mock("@/server/inbox/send", () => ({
  callGraphSend: vi.fn(),
  SendError: class SendError extends Error {},
}));
vi.mock("@/server/inbox/ingest", () => ({ serializeMessage: (m: unknown) => m }));

/** Base de datos de mentira: lo justo para crear y sincronizar plantillas. */
const db = vi.hoisted(() => ({
  local: [] as Record<string, unknown>[],
  insertados: [] as Record<string, unknown>[],
  actualizados: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: async () => db.local }) }),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        db.insertados.push(v);
        const filas = async () => [{ ...v }];
        return {
          onConflictDoUpdate: () => ({ returning: filas }),
          onConflictDoNothing: () => ({ returning: filas }),
        };
      },
    }),
    update: () => ({
      set: (v: Record<string, unknown>) => ({
        where: async () => {
          db.actualizados.push(v);
        },
      }),
    }),
  }),
  schema: {
    template: { id: "id", organizationId: "organization_id", name: "name", language: "language" },
  },
}));

import {
  cambiosDeSync,
  cuerpoDeMeta,
  syncTemplates,
  syncTemplatesDetalle,
} from "@/server/whatsapp/templates";

const fetchMock = vi.fn();
const respond = (data: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data), { status }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db.local = [];
  db.insertados = [];
  db.actualizados = [];
  creds.current = {
    id: "cred_1",
    organizationId: "org_1",
    wabaId: "111",
    messagingAccountId: "333",
    phoneNumberId: "222",
    displayPhoneNumber: null,
    verifiedName: null,
    status: "connected",
    token: "EAAG-token",
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fila = (extra: Record<string, unknown> = {}) => ({
  id: "tpl_1",
  name: "cita_cancelada",
  language: "es",
  status: "approved" as const,
  category: "UTILITY",
  body: "Hola {{1}}, tu cita quedó cancelada.",
  waTemplateId: "wa_1",
  rejectionReason: null,
  ...extra,
});

const deMeta = (texto: string | null, extra: Record<string, unknown> = {}) => ({
  id: "wa_1",
  name: "cita_cancelada",
  language: "es",
  status: "APPROVED",
  category: "UTILITY",
  components: texto === null ? [] : [{ type: "BODY", text: texto }],
  ...extra,
});

describe("cambiosDeSync (regla pura)", () => {
  it("sin cambios → null", () => {
    expect(cambiosDeSync(fila(), deMeta(fila().body), "approved")).toBeNull();
  });

  it("solo cambia el texto: toma el de Meta tal cual y cuenta las variables", () => {
    const nuevo = "Hola {{1}},\n\nTu cita del {{2}} quedó cancelada.  ";
    const c = cambiosDeSync(fila(), deMeta(nuevo), "approved");
    expect(c?.set.body).toBe(nuevo);
    expect(c?.texto).toEqual({ variablesAntes: 1, variablesAhora: 2 });
  });

  it("Meta trae {{1}} y {{3}}: el cuerpo local no cambia y, si nada más cambia, null", () => {
    expect(cuerpoDeMeta(deMeta("Hola {{1}} y {{3}}"))).toBeNull();
    expect(cambiosDeSync(fila(), deMeta("Hola {{1}} y {{3}}"), "approved")).toBeNull();
  });

  it("Meta sin BODY: igual que el anterior", () => {
    expect(cuerpoDeMeta(deMeta(null))).toBeNull();
    expect(cambiosDeSync(fila(), deMeta(null), "approved")).toBeNull();
  });

  it("una fila sin body (como las de la 065) no lanza y cuenta 0 variables antes", () => {
    const sinBody = { ...fila(), body: undefined };
    const c = cambiosDeSync(sinBody, deMeta("Hola {{1}}"), "approved");
    expect(c?.set.body).toBe("Hola {{1}}");
    expect(c?.texto).toEqual({ variablesAntes: 0, variablesAhora: 1 });
  });

  it("id distinto y lo demás igual: toma el de Meta (AC4)", () => {
    const c = cambiosDeSync(fila({ waTemplateId: "viejo" }), deMeta(fila().body, { id: "nuevo" }), "approved");
    expect(c?.set.waTemplateId).toBe("nuevo");
    expect(c?.texto).toBeNull();
  });

  it("fila rechazada con motivo local y Meta sin motivo: conserva el local", () => {
    const local = fila({ status: "rejected", rejectionReason: "motivo del webhook" });
    const c = cambiosDeSync(local, deMeta("Hola {{1}}, otro texto", { status: "REJECTED" }), "rejected");
    expect(c?.set.rejectionReason).toBe("motivo del webhook");
    expect(c?.set.body).toBe("Hola {{1}}, otro texto");
  });
});

describe("syncTemplatesDetalle", () => {
  it("una fila y Meta con texto nuevo: un update con body, textos con 1, updated 1 (AC1)", async () => {
    db.local = [fila()];
    const nuevo = "Hola {{1}},\n\nTu cita quedó cancelada.";
    respond({ data: [deMeta(nuevo)] });
    const r = await syncTemplatesDetalle("org_1");
    expect(r.updated).toBe(1);
    expect(r.textos).toEqual([
      { name: "cita_cancelada", language: "es", variablesAntes: 1, variablesAhora: 1 },
    ]);
    expect(db.actualizados).toHaveLength(1);
    expect(db.actualizados[0]).toMatchObject({ body: nuevo, status: "approved" });
  });

  it("Meta pasa de 3 a 4 variables (AC2)", async () => {
    db.local = [fila({ body: "Hola {{1}}, {{2}} y {{3}}" })];
    respond({ data: [deMeta("Hola {{1}}, {{2}}, {{3}} y {{4}}")] });
    const r = await syncTemplatesDetalle("org_1");
    expect(r.textos[0]).toMatchObject({ variablesAntes: 3, variablesAhora: 4 });
  });

  it("todo igual: updated 0, textos vacío y ningún update (AC5)", async () => {
    db.local = [fila()];
    respond({ data: [deMeta(fila().body)] });
    const r = await syncTemplatesDetalle("org_1");
    expect(r).toEqual({ updated: 0, textos: [] });
    expect(db.actualizados).toEqual([]);
  });

  it("dos plantillas de Meta con el mismo name + language e id distintos: una sola escritura", async () => {
    db.local = [fila({ waTemplateId: "otro" })];
    respond({
      data: [deMeta("Texto A {{1}}", { id: "wa_a" }), deMeta("Texto B {{1}}", { id: "wa_b" })],
    });
    const r = await syncTemplatesDetalle("org_1");
    expect(db.actualizados).toHaveLength(1);
    expect(db.actualizados[0]).toMatchObject({ waTemplateId: "wa_a", body: "Texto A {{1}}" });
    expect(r.updated).toBe(1);
  });

  it("una plantilla nueva en Meta se importa como hoy y no sale en textos", async () => {
    db.local = [];
    respond({ data: [deMeta("Hola {{1}}, bienvenido.", { id: "wa_n", name: "bienvenida" })] });
    const r = await syncTemplatesDetalle("org_1");
    expect(db.insertados).toHaveLength(1);
    expect(db.insertados[0]).toMatchObject({ name: "bienvenida", body: "Hola {{1}}, bienvenido." });
    expect(r).toEqual({ updated: 1, textos: [] });
  });

  it("syncTemplates devuelve el mismo updated, como número", async () => {
    db.local = [fila()];
    respond({ data: [deMeta("Otro texto {{1}}")] });
    expect(await syncTemplates("org_1")).toBe(1);
  });
});
