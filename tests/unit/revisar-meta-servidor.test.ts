import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 074 — El servidor de «Revisar la conexión con Meta», con el cliente real
 * (`graphRequest`) sobre un `fetch` falso. Las lecturas van en paralelo, así
 * que el `fetch` responde POR URL, no por orden.
 */

const env = vi.hoisted(() => ({
  APP_BASE_URL: "https://crm.ejemplo.test",
  META_WEBHOOK_VERIFY_TOKEN: "verify-token-xyz",
  META_GRAPH_BASE_URL: "https://graph.facebook.com",
  META_GRAPH_API_VERSION: "v25.0",
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

const db = vi.hoisted(() => ({
  aprobadas: [] as { name: string; language: string }[],
  falla: false,
}));
vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => {
          if (db.falla) throw new Error("la base no contesta");
          return db.aprobadas;
        },
      }),
    }),
  }),
  schema: {
    template: { organizationId: "organization_id", name: "name", language: "language", status: "status" },
  },
}));

import { MetaApiError } from "@/lib/meta/client";
import { describirErrorDeMeta, revisarConexionMeta } from "@/server/whatsapp/revisar-meta";
import type { Credentials } from "@/server/whatsapp/credentials";

const TOKEN = "EAAG-SECRETO";
const URL_PROPIA = "https://crm.ejemplo.test/api/webhooks/wa/verify-token-xyz";

const creds: Credentials = {
  id: "cred_1",
  organizationId: "org_1",
  wabaId: "111",
  messagingAccountId: null,
  phoneNumberId: "222",
  displayPhoneNumber: "+52 55 0000 0000",
  verifiedName: "Clínica Ejemplo",
  status: "connected",
  token: TOKEN,
};

const BLOQUEADA = {
  health_status: {
    can_send_message: "BLOCKED",
    entities: [
      {
        entity_type: "WABA",
        id: "900000000000001",
        can_send_message: "BLOCKED",
        errors: [
          {
            error_code: 141006,
            error_description: "There is an error with the payment method.",
            possible_solution: "Please add a new payment method to the account.",
          },
        ],
      },
    ],
  },
};
const LIMITADA = {
  health_status: {
    can_send_message: "LIMITED",
    entities: [
      {
        entity_type: "PHONE_NUMBER",
        id: "900000000000004",
        can_send_message: "LIMITED",
        errors: [{ error_code: 138024, error_description: "SIP not enabled" }],
        additional_info: ["Your display name has not been approved yet."],
      },
    ],
  },
};

// ── El «mundo» de Meta: una respuesta por id y campo ──

type Respuesta = { __resp: true; status: number; body: unknown };
const mundo = vi.hoisted(() => ({ r: {} as Record<string, unknown> }));
const fetchMock = vi.fn();

const meta500 = (): Respuesta => ({
  __resp: true,
  status: 500,
  body: { error: { message: "An unknown error occurred", code: 1, type: "OAuthException" } },
});
const cuentaPartida = (): Respuesta => ({
  __resp: true,
  status: 400,
  body: {
    error: { message: "Unsupported get request", code: 100, error_subcode: 2388339, type: "GraphMethodException" },
  },
});

/** Por defecto: todo bien y suscrito a este CRM. */
function predeterminado(): Record<string, unknown> {
  return {
    "222|webhook_configuration": { id: "222", webhook_configuration: { phone_number: URL_PROPIA } },
    "222|health_status": { id: "222", health_status: { can_send_message: "AVAILABLE" } },
    "222|new_name_status": { id: "222" },
    "222|name_status": {
      id: "222",
      verified_name: "Clínica Ejemplo",
      name_status: "APPROVED",
      quality_rating: "GREEN",
      account_mode: "LIVE",
    },
    "111|currency": { id: "111", name: "Cuenta uno", currency: "USD" },
    "111|subscribed_apps": {
      data: [{ whatsapp_business_api_data: { id: "7", name: "Vocero" } }],
    },
    "111|health_status": { id: "111", health_status: { can_send_message: "AVAILABLE" } },
    "111|message_templates": { data: [{ name: "aviso", language: "es", status: "APPROVED" }] },
  };
}

function campoDe(ruta: string, consulta: string): string {
  if (ruta.endsWith("/subscribed_apps")) return "subscribed_apps";
  if (ruta.endsWith("/message_templates")) return "message_templates";
  // `new_name_status` ANTES que `name_status`: el segundo está dentro del primero.
  for (const c of ["webhook_configuration", "health_status", "new_name_status", "name_status", "currency"]) {
    if (consulta.includes(c)) return c;
  }
  return "?";
}

function responder(url: string): Response {
  const u = new URL(url);
  const partes = u.pathname.replace(/^\/v25\.0\//, "").split("/");
  const id = partes[0]!;
  const ruta = partes.join("/");
  const clave = `${id}|${campoDe(ruta, u.searchParams.get("fields") ?? "")}`;
  const r = mundo.r[clave];
  if (r === undefined) {
    return new Response(JSON.stringify({ error: { message: `sin respuesta para ${clave}`, code: 100 } }), {
      status: 404,
    });
  }
  if (typeof r === "function") return (r as (u: URL) => Response)(u);
  if (typeof r === "object" && r !== null && "__resp" in r) {
    const e = r as Respuesta;
    return new Response(JSON.stringify(e.body), { status: e.status });
  }
  return new Response(JSON.stringify(r), { status: 200 });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => responder(url));
  mundo.r = predeterminado();
  db.aprobadas = [{ name: "aviso", language: "es" }];
  db.falla = false;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const revisar = (cuentaExtra: string | null = null, c: Credentials = creds) =>
  revisarConexionMeta({ organizationId: "org_1", creds: c, cuentaExtra });

describe("revisarConexionMeta", () => {
  it("todo en orden: ok, ok, ok", async () => {
    const d = await revisar();
    expect(d.veredicto).toEqual({ entrantes: { tipo: "ok" }, envios: "ok", plantillas: "ok" });
    expect(d.numero).toMatchObject({ id: "222", mostrado: "+52 55 0000 0000" });
    expect(d.cuentas.map((c) => c.papel)).toEqual(["whatsapp"]);
    expect(d.plantillasDelCrm).toBe(1);
  });

  it("el caso de Oral 10 de antes del arreglo", async () => {
    mundo.r["111|health_status"] = { id: "111", ...BLOQUEADA };
    mundo.r["111|message_templates"] = { data: [] };
    mundo.r["222|health_status"] = { id: "222", ...LIMITADA };
    mundo.r["222|name_status"] = {
      id: "222",
      verified_name: "Clínica Ejemplo",
      name_status: "DECLINED",
      quality_rating: "YELLOW",
      account_mode: "LIVE",
    };
    const d = await revisar();
    expect(d.veredicto.entrantes).toEqual({ tipo: "ok" });
    expect(d.veredicto.envios).toBe("bloqueado");
    expect(d.veredicto.plantillas).toBe("faltan");
    expect(d.numero.nombre.ok && d.numero.nombre.valor.estado).toBe("DECLINED");
    const waba = d.cuentas[0]!;
    expect(waba.plantillas.ok && waba.plantillas.valor).toEqual({
      tipo: "lista",
      aprobadas: 0,
      faltan: [{ name: "aviso", language: "es" }],
    });
    expect(waba.salud.ok && waba.salud.valor.errores[0]!.codigo).toBe(141006);
    expect(d.numero.salud.ok && d.numero.salud.valor.llamadas[0]!.codigo).toBe(138024);
  });

  it("new_name_status falla: el nombre sigue ok y los nuevos van en null", async () => {
    mundo.r["222|new_name_status"] = meta500();
    const d = await revisar();
    expect(d.numero.nombre.ok).toBe(true);
    expect(d.numero.nombre.ok && d.numero.nombre.valor).toMatchObject({
      estado: "APPROVED",
      nuevoEstado: null,
      nuevoNombre: null,
    });
  });

  it("new_name_status trae nombre nuevo en trámite", async () => {
    mundo.r["222|new_name_status"] = { id: "222", new_name_status: "PENDING_REVIEW", new_display_name: "Otro Nombre" };
    const d = await revisar();
    expect(d.numero.nombre.ok && d.numero.nombre.valor).toMatchObject({
      nuevoEstado: "PENDING_REVIEW",
      nuevoNombre: "Otro Nombre",
    });
  });

  it("el name_status falla: la sección nombre es ok:false", async () => {
    mundo.r["222|name_status"] = meta500();
    const d = await revisar();
    expect(d.numero.nombre.ok).toBe(false);
  });

  it("subscribed_apps de una cuenta da 500: solo esa sección es ok:false", async () => {
    mundo.r["111|subscribed_apps"] = meta500();
    const d = await revisar();
    const c = d.cuentas[0]!;
    expect(c.suscripciones.ok).toBe(false);
    expect(c.info.ok).toBe(true);
    expect(c.salud.ok).toBe(true);
    expect(c.plantillas.ok).toBe(true);
    expect(d.numero.override.ok).toBe(true);
  });

  it("2388339 en las plantillas: no_guarda, y sin error", async () => {
    mundo.r["111|message_templates"] = cuentaPartida();
    const d = await revisar();
    expect(d.cuentas[0]!.plantillas).toEqual({ ok: true, valor: { tipo: "no_guarda" } });
    expect(d.veredicto.plantillas).toBe("desconocido");
  });

  it("cuentaExtra igual al WABA ID: no se duplica la cuenta", async () => {
    const d = await revisar("111");
    expect(d.cuentas).toHaveLength(1);
  });

  it("la Cuenta de mensajes distinta entra con su papel, y la igual al WABA no", async () => {
    mundo.r["333|currency"] = { id: "333", name: "Mensajes", currency: "USD" };
    mundo.r["333|subscribed_apps"] = { data: [] };
    mundo.r["333|health_status"] = { id: "333", health_status: { can_send_message: "AVAILABLE" } };
    mundo.r["333|message_templates"] = { data: [{ name: "aviso", language: "es", status: "APPROVED" }] };
    const d = await revisar(null, { ...creds, messagingAccountId: "333" });
    expect(d.cuentas.map((c) => [c.id, c.papel])).toEqual([
      ["111", "whatsapp"],
      ["333", "mensajes"],
    ]);
    const mismo = await revisar(null, { ...creds, messagingAccountId: "111" });
    expect(mismo.cuentas).toHaveLength(1);
  });

  it("una cuenta extra se revisa pero no cambia los veredictos", async () => {
    mundo.r["999|currency"] = { id: "999", name: "Cuenta ajena", currency: "COP" };
    mundo.r["999|subscribed_apps"] = { data: [] };
    mundo.r["999|health_status"] = { id: "999", ...BLOQUEADA };
    mundo.r["999|message_templates"] = { data: [] };
    const sin = await revisar();
    const con = await revisar("999");
    expect(con.cuentas.map((c) => c.papel)).toEqual(["whatsapp", "extra"]);
    const extra = con.cuentas[1]!;
    expect(extra.plantillas.ok && extra.plantillas.valor).toMatchObject({ tipo: "lista", aprobadas: 0 });
    expect(con.veredicto).toEqual(sin.veredicto);
  });

  it("pagina las plantillas y se corta si Meta repite un cursor", async () => {
    const pagina = (after: string | undefined, nombre: string) => ({
      data: [{ name: nombre, language: "es", status: "APPROVED" }],
      ...(after
        ? { paging: { cursors: { after }, next: `https://graph.facebook.com/x?after=${after}` } }
        : {}),
    });
    mundo.r["111|message_templates"] = (u: URL) => {
      const after = u.searchParams.get("after");
      const cuerpo = !after ? pagina("c1", "uno") : after === "c1" ? pagina("c2", "dos") : pagina("c2", "tres");
      return new Response(JSON.stringify(cuerpo), { status: 200 });
    };
    db.aprobadas = [];
    const d = await revisar();
    // uno (sin cursor), dos (c1), tres (c2); la cuarta repetiría c2 y se corta.
    const c = d.cuentas[0]!;
    expect(c.plantillas.ok && c.plantillas.valor).toMatchObject({ tipo: "lista", aprobadas: 3 });
    const pedidas = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes("/message_templates"));
    expect(pedidas).toHaveLength(3);
    expect(pedidas[0]).toContain("fields=name,language,status&limit=100");
  });

  it("solo cuenta las APPROVED", async () => {
    mundo.r["111|message_templates"] = {
      data: [
        { name: "aviso", language: "es", status: "APPROVED" },
        { name: "otra", language: "es", status: "REJECTED" },
        { name: "mas", language: "es", status: "PENDING" },
      ],
    };
    const d = await revisar();
    const c = d.cuentas[0]!;
    expect(c.plantillas.ok && c.plantillas.valor).toMatchObject({ aprobadas: 1 });
  });

  it("solo lee: todas las llamadas son GET, con el token en la cabecera y con tiempo máximo", async () => {
    await revisar("999");
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(12);
    for (const [url, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
      expect(url).not.toContain(TOKEN);
    }
  });

  it("si falla la base, la excepción sube (la ruta da 500)", async () => {
    db.falla = true;
    await expect(revisar()).rejects.toThrow("la base no contesta");
  });

  it("sin secretos: ni el token, ni el verify token, ni /api/webhooks/, ni el secreto de otra URL", async () => {
    mundo.r["111|subscribed_apps"] = {
      data: [
        {
          whatsapp_business_api_data: { id: "7", name: "Otra app" },
          override_callback_uri: "https://otro.ejemplo/hook/SECRETO123",
        },
        {
          whatsapp_business_api_data: { id: "8", name: "Vocero" },
          override_callback_uri: URL_PROPIA,
        },
      ],
    };
    mundo.r["222|webhook_configuration"] = {
      id: "222",
      webhook_configuration: { phone_number: "https://otro.ejemplo/numero/SECRETO123" },
    };
    const d = await revisar();
    const json = JSON.stringify(d);
    for (const prohibido of [TOKEN, "verify-token-xyz", "/api/webhooks/", "SECRETO123"]) {
      expect(json).not.toContain(prohibido);
    }
    expect(json).toContain("otro.ejemplo");
    expect(d.numero.override).toEqual({ ok: true, valor: { tipo: "otro", host: "otro.ejemplo" } });
    expect(d.veredicto.entrantes).toEqual({ tipo: "otro_destino", host: "otro.ejemplo" });
  });

  it("los mensajes de error no llevan el token, la URL ni details", async () => {
    mundo.r["111|health_status"] = meta500();
    const d = await revisar();
    const json = JSON.stringify(d);
    expect(json).not.toContain(TOKEN);
    expect(json).not.toContain("graph.facebook.com");
    expect(d.cuentas[0]!.salud).toEqual({ ok: false, error: "Meta: An unknown error occurred" });
  });
});

describe("describirErrorDeMeta", () => {
  const err = (status: number, code: number | null = null, sub: number | null = null) =>
    new MetaApiError("mensaje de Meta", {
      status,
      code,
      details: sub ? { error: { error_subcode: sub } } : undefined,
    });

  it("token inválido o vencido (401 o código 190)", () => {
    expect(describirErrorDeMeta(err(401))).toBe("El token no es válido o expiró.");
    expect(describirErrorDeMeta(err(400, 190))).toBe("El token no es válido o expiró.");
  });
  it("status 0: red o tiempo máximo", () => {
    expect(describirErrorDeMeta(err(0))).toBe("Meta no respondió.");
  });
  it("código 200, código 10 o 403: sin permiso sobre la cuenta", () => {
    const texto =
      "El token no tiene permiso sobre esta cuenta. Asígnala al usuario del sistema en Meta.";
    expect(describirErrorDeMeta(err(400, 200))).toBe(texto);
    expect(describirErrorDeMeta(err(400, 10))).toBe(texto);
    expect(describirErrorDeMeta(err(403))).toBe(texto);
  });
  it("100 con subcódigo 33: Meta no encuentra la cuenta", () => {
    expect(describirErrorDeMeta(err(400, 100, 33))).toBe(
      "Meta no encuentra esta cuenta, o el token no la ve."
    );
  });
  it("otro error de Meta: su mensaje", () => {
    expect(describirErrorDeMeta(err(500, 1))).toBe("Meta: mensaje de Meta");
    expect(describirErrorDeMeta(err(400, 100))).toBe("Meta: mensaje de Meta");
  });
  it("cualquier otra cosa", () => {
    expect(describirErrorDeMeta(new Error("x"))).toBe("Error inesperado al consultar a Meta.");
    expect(describirErrorDeMeta("x")).toBe("Error inesperado al consultar a Meta.");
  });
  it("el orden de la tabla: un 401 gana a un status 0 o a un 403", () => {
    expect(describirErrorDeMeta(err(401, 10))).toBe("El token no es válido o expiró.");
  });
});
