import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** Lo que devuelve cada `select`, en el orden en que el código los hace. Un `Error` hace fallar esa consulta. */
  lecturas: [] as (unknown[] | Error)[],
  /** Cada `insert`, `update` y `delete`, con su tabla y lo que se le pasó a `values` o `set`. */
  escrituras: [] as { op: "insert" | "update" | "delete"; tabla: unknown; valores?: unknown }[],
  /** Lo que devuelve cada escritura (`returning`), en orden. Si está vacía, devuelve `[valores]`. */
  devueltas: [] as unknown[][],
  /** La próxima escritura de ese tipo lanza este error (una sola vez). */
  fallaEscritura: null as null | { op: "insert" | "update" | "delete"; error: unknown },
  transacciones: 0,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  type Cadena = Record<string, unknown>;
  const cadena = (resultado: () => Promise<unknown[]>): Cadena => {
    const c: Cadena = {};
    for (const m of ["from", "innerJoin", "leftJoin", "where", "orderBy", "groupBy", "limit", "onConflictDoNothing", "returning"]) {
      c[m] = () => c;
    }
    c.then = (ok: (v: unknown[]) => unknown, ko?: (e: unknown) => unknown) => resultado().then(ok, ko);
    return c;
  };
  const escritura = (op: "insert" | "update" | "delete", tabla: unknown): Cadena => {
    const registro: { op: typeof op; tabla: unknown; valores?: unknown } = { op, tabla };
    h.escrituras.push(registro);
    const c = cadena(async () => {
      if (h.fallaEscritura?.op === op) {
        const { error } = h.fallaEscritura;
        h.fallaEscritura = null;
        throw error;
      }
      return h.devueltas.length > 0 ? h.devueltas.shift()! : [registro.valores ?? {}];
    });
    c.values = (v: unknown) => ((registro.valores = v), c);
    c.set = (v: unknown) => ((registro.valores = v), c);
    return c;
  };
  const db = {
    select: (_campos?: unknown) => {
      const filas = h.lecturas.shift() ?? [];
      return cadena(async () => {
        if (filas instanceof Error) throw filas;
        return filas;
      });
    },
    insert: (t: unknown) => escritura("insert", t),
    update: (t: unknown) => escritura("update", t),
    delete: (t: unknown) => escritura("delete", t),
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      h.transacciones++;
      return fn(db);
    },
  };
  return { ...original, getDb: () => db };
});

import { schema } from "@/lib/db";

const h2 = vi.hoisted(() => ({
  n: 0,
  m: 0,
  send: vi.fn(),
  hilo: vi.fn(),
  prueba: vi.fn(),
  leer: vi.fn(),
}));

vi.mock("@/server/inbox/send", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/inbox/send")>();
  return { ...original, sendMediaMessage: h2.send };
});
vi.mock("@/server/inbox/escritura-hilo", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/inbox/escritura-hilo")>();
  return { ...original, escribirEnHilo: h2.hilo };
});
vi.mock("@/server/lab/sandbox", () => ({ guardarRespuestaDePrueba: h2.prueba }));
vi.mock("@/server/imagenes/banco", () => ({ leerImagen: h2.leer }));

import { enviarImagenesPorElCerebro } from "@/server/imagenes/envio";
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { MENSAJE_TIEMPO_AGOTADO, SendError } from "@/server/inbox/send";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

const CONV = { aiEnabled: true, handoffAt: null as Date | null, isTest: false, channel: "whatsapp" };
const IMAGENES = [
  { id: "img_1", pie: "Caso 1" },
  { id: "img_2", pie: "Caso 2" },
  { id: "img_3", pie: null },
];

/** Encola las seis lecturas del envío, en su orden. */
function preparar(
  o: {
    conversacion?: Partial<typeof CONV> | null;
    tools?: string[] | null;
    album?: { id: string; nombre: string } | null;
    imagenes?: { id: string; pie: string | null }[];
    en24h?: number;
    yaEnviadas?: string[];
  } = {}
) {
  h.lecturas.push(
    o.conversacion === null ? [] : [{ ...CONV, ...o.conversacion }],
    [{ tools: o.tools === undefined ? ["imagenes"] : o.tools }],
    o.album === null ? [] : [o.album ?? { id: "alb_1", nombre: "Diseño de sonrisa" }],
    o.imagenes ?? IMAGENES,
    [{ n: o.en24h ?? 0 }],
    (o.yaEnviadas ?? []).map((imagenId) => ({ imagenId }))
  );
}

const llamar = (cantidad = 1) =>
  enviarImagenesPorElCerebro({ organizationId: "org_1", conversationId: "cv_1", albumId: "alb_1", cantidad });

const enviosAnotados = () =>
  h.escrituras.filter((e) => e.op === "insert" && e.tabla === schema.imagenEnvio);

let errores: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
  h.lecturas = [];
  h.escrituras = [];
  h.devueltas = [];
  h.fallaEscritura = null;
  h.transacciones = 0;
  h2.n = 0;
  h2.m = 0;
  h2.send.mockReset();
  h2.send.mockImplementation(async () => ({ messageId: `msg_${++h2.n}` }));
  h2.hilo.mockReset();
  h2.hilo.mockImplementation(async (_ctx: unknown, fn: () => Promise<unknown>) => fn());
  h2.prueba.mockReset();
  h2.prueba.mockImplementation(async () => ({ messageId: `msg_prueba_${++h2.m}` }));
  h2.leer.mockReset();
  h2.leer.mockResolvedValue({ data: PNG, mimeType: "image/png" });
});

describe("076 envío del cerebro: guardas", () => {
  it("076 envío: conversación que no existe → 404 not_found", async () => {
    preparar({ conversacion: null });
    const res = await llamar();
    expect(res).toMatchObject({ ok: false, status: 404, code: "not_found" });
    expect(h2.send).not.toHaveBeenCalled();
  });

  it("076 envío: una persona tomó el chat → 409 ai_paused", async () => {
    preparar({ conversacion: { handoffAt: new Date() } });
    expect(await llamar()).toMatchObject({ ok: false, status: 409, code: "ai_paused" });
    preparar({ conversacion: { aiEnabled: false } });
    expect(await llamar()).toMatchObject({ ok: false, status: 409, code: "ai_paused" });
    expect(h2.send).not.toHaveBeenCalled();
  });

  it("076 envío: herramienta apagada → 409 herramienta_apagada", async () => {
    for (const tools of [null, ["ficha"]]) {
      h.lecturas = [];
      preparar({ tools });
      expect(await llamar()).toEqual({
        ok: false,
        status: 409,
        code: "herramienta_apagada",
        message: "La herramienta «Enviar imágenes» está apagada en el perfil del agente",
      });
    }
    expect(h2.send).not.toHaveBeenCalled();
  });

  it("076 envío: álbum inexistente o en pausa → 404 album_no_encontrado", async () => {
    preparar({ album: null });
    expect(await llamar()).toEqual({
      ok: false,
      status: 404,
      code: "album_no_encontrado",
      message: "Ese álbum no existe o está en pausa. Vuelve a leer el perfil y usa un id de imagenes.albumes",
    });
  });

  it("076 envío: álbum sin imágenes → 409 album_vacio", async () => {
    preparar({ imagenes: [] });
    expect(await llamar()).toEqual({
      ok: false,
      status: 409,
      code: "album_vacio",
      message: "Ese álbum no tiene imágenes",
    });
  });

  it("076 envío: canal sin adjuntos → 409 canal_sin_imagenes", async () => {
    preparar({ conversacion: { channel: "instagram" } });
    expect(await llamar()).toEqual({
      ok: false,
      status: 409,
      code: "canal_sin_imagenes",
      message: "Por este canal no se pueden enviar imágenes. Sigue con texto",
    });
    expect(h2.send).not.toHaveBeenCalled();
  });

  it("076 envío: con 10 en 24 h → 409 limite_imagenes", async () => {
    preparar({ en24h: 10 });
    expect(await llamar()).toEqual({
      ok: false,
      status: 409,
      code: "limite_imagenes",
      message: "Ya se enviaron 10 imágenes a esta conversación en las últimas 24 horas. Sigue con texto",
    });
    expect(h2.send).not.toHaveBeenCalled();
  });

  it("076 envío: con 9 en 24 h y cantidad 3, sale 1", async () => {
    preparar({ en24h: 9 });
    const res = await llamar(3);
    expect(res).toMatchObject({ ok: true });
    if (res.ok) expect(res.enviadas.length).toBe(1);
    expect(h2.send).toHaveBeenCalledTimes(1);
  });

  it("076 envío: ya las recibió todas → sin_nuevas", async () => {
    preparar({ yaEnviadas: ["img_1", "img_2", "img_3"] });
    expect(await llamar(3)).toEqual({ ok: true, enviadas: [], fallidas: 0, restantes: 0, motivo: "sin_nuevas" });
    expect(h2.send).not.toHaveBeenCalled();
  });
});

describe("076 envío del cerebro: el envío", () => {
  it("076 envío: salen en orden, con su pie, como mensaje de la IA", async () => {
    preparar();
    const res = await llamar(2);
    expect(h2.hilo).toHaveBeenCalledTimes(2);
    expect(h2.hilo).toHaveBeenNthCalledWith(
      1,
      { organizationId: "org_1", conversationId: "cv_1", bot: true },
      expect.any(Function)
    );
    expect(h2.hilo).toHaveBeenNthCalledWith(
      2,
      { organizationId: "org_1", conversationId: "cv_1", bot: true },
      expect.any(Function)
    );
    expect(h2.send).toHaveBeenNthCalledWith(1, {
      conversationId: "cv_1",
      organizationId: "org_1",
      file: { data: PNG, mimeType: "image/png", fileName: "imagen.png" },
      caption: "Caso 1",
      aiGenerated: true,
    });
    expect(h2.send).toHaveBeenNthCalledWith(2, expect.objectContaining({ caption: "Caso 2", aiGenerated: true }));
    const anotados = enviosAnotados();
    expect(anotados).toHaveLength(2);
    expect(anotados[0]?.valores).toMatchObject({
      organizationId: "org_1",
      conversationId: "cv_1",
      imagenId: "img_1",
      messageId: "msg_1",
    });
    expect(anotados[1]?.valores).toMatchObject({ imagenId: "img_2", messageId: "msg_2" });
    expect(res).toEqual({
      ok: true,
      enviadas: [
        { imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" },
        { imagenId: "img_2", messageId: "msg_2", pie: "Caso 2" },
      ],
      fallidas: 0,
      restantes: 1,
      motivo: null,
    });
  });

  it("076 envío: una imagen sin pie sale sin caption", async () => {
    preparar({ yaEnviadas: ["img_1", "img_2"] });
    await llamar();
    expect(h2.send).toHaveBeenCalledTimes(1);
    expect(h2.send).toHaveBeenCalledWith(expect.objectContaining({ caption: undefined }));
  });

  it("076 envío: en el Laboratorio queda una línea de texto y nada sale", async () => {
    preparar({ conversacion: { isTest: true, channel: "instagram" } });
    const res = await llamar();
    expect(h2.prueba).toHaveBeenCalledTimes(1);
    expect(h2.prueba).toHaveBeenCalledWith({
      organizationId: "org_1",
      conversationId: "cv_1",
      text: "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1",
    });
    expect(h2.send).not.toHaveBeenCalled();
    expect(h2.leer).not.toHaveBeenCalled();
    expect(h2.hilo).not.toHaveBeenCalled();
    const anotados = enviosAnotados();
    expect(anotados).toHaveLength(1);
    expect(anotados[0]?.valores).toMatchObject({ imagenId: "img_1", messageId: "msg_prueba_1" });
    expect(res).toMatchObject({ ok: true, enviadas: [{ imagenId: "img_1", messageId: "msg_prueba_1" }] });
  });
});

describe("076 envío del cerebro: cuando algo falla", () => {
  const PAUSA = () => new EscrituraHiloError(409, "ai_paused", "La IA está pausada en esta conversación");
  const TIEMPO_AGOTADO = () =>
    Object.assign(new SendError("meta_unavailable", MENSAJE_TIEMPO_AGOTADO), { messageId: "msg_fallido" });

  it("076 envío: falta el archivo de la única elegida → 200 con fallidas 1", async () => {
    preparar();
    h2.leer.mockResolvedValueOnce(null);
    expect(await llamar(1)).toEqual({ ok: true, enviadas: [], fallidas: 1, restantes: 3, motivo: null });
    expect(errores).toHaveBeenCalledWith("[076] falta el archivo", "img_1");
    expect(h2.send).not.toHaveBeenCalled();
    expect(enviosAnotados()).toHaveLength(0);
  });

  it("076 envío: salió pero falla anotarla → 200 con la imagen y el error registrado", async () => {
    preparar();
    const causa = new Error("conexión con la base perdida");
    h.fallaEscritura = { op: "insert", error: causa };
    const res = await llamar(1);
    expect(res).toEqual({
      ok: true,
      enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }],
      fallidas: 0,
      restantes: 2,
      motivo: null,
    });
    expect(h2.send).toHaveBeenCalledTimes(1);
    expect(errores).toHaveBeenCalledWith("[076] la imagen salió pero no se pudo anotar el envío", "img_1", "msg_1", causa);
  });

  it("076 envío: falla el almacenamiento al leer la única elegida → el error sube y nada se anota", async () => {
    preparar();
    const causa = new Error("EACCES: permission denied");
    h2.leer.mockRejectedValueOnce(causa);
    await expect(llamar(1)).rejects.toBe(causa);
    expect(h2.send).not.toHaveBeenCalled();
    expect(enviosAnotados()).toHaveLength(0);
  });

  it("076 envío: falla el almacenamiento al leer la segunda → 200 con la primera y fallidas 1", async () => {
    preparar();
    const causa = new Error("EACCES: permission denied");
    h2.leer.mockResolvedValueOnce({ data: PNG, mimeType: "image/png" }).mockRejectedValueOnce(causa);
    const res = await llamar(2);
    expect(res).toMatchObject({ ok: true, fallidas: 1 });
    if (res.ok) expect(res.enviadas.map((e) => e.imagenId)).toEqual(["img_1"]);
    expect(errores).toHaveBeenCalledWith("[076] error tras enviar", causa);
    expect(enviosAnotados()).toHaveLength(1);
  });

  it("076 envío: falta el archivo de la primera, la segunda sale", async () => {
    preparar();
    h2.leer.mockResolvedValueOnce(null);
    const res = await llamar(2);
    expect(res).toMatchObject({ ok: true, fallidas: 1 });
    if (res.ok) expect(res.enviadas.map((e) => e.imagenId)).toEqual(["img_2"]);
  });

  it.each([
    ["window_closed", "La ventana de 24 h está cerrada", 409],
    ["message_limit", "El canal no admite más mensajes", 409],
    ["sandbox_violation", "Conversación de prueba", 409],
    ["meta_error", "Meta rechazó el mensaje", 502],
    ["not_connected", "WhatsApp no está conectado", 502],
    ["reconnect_required", "Reconecta WhatsApp", 502],
    ["meta_unavailable", "Meta no está disponible ahora", 502],
  ] as const)("076 envío: SendError en la primera → el error, con su status (%s)", async (code, message, status) => {
    preparar();
    h2.send.mockRejectedValueOnce(new SendError(code, message));
    expect(await llamar(2)).toEqual({ ok: false, status, code, message });
    expect(enviosAnotados()).toHaveLength(0);
  });

  it("076 envío: Meta no contesta al subir la primera → 502 upload_failed", async () => {
    preparar();
    h2.send.mockRejectedValueOnce(new SendError("upload_failed", "No se pudo subir el adjunto a WhatsApp"));
    expect(await llamar(2)).toEqual({
      ok: false,
      status: 502,
      code: "upload_failed",
      message: "No se pudo subir el adjunto a WhatsApp",
    });
    expect(h2.send).toHaveBeenCalledTimes(1);
    expect(enviosAnotados()).toHaveLength(0);
  });

  it("076 envío: Meta no contesta al enviar la primera → 502 meta_unavailable y queda anotada", async () => {
    preparar();
    h2.send.mockRejectedValueOnce(TIEMPO_AGOTADO());
    expect(await llamar(2)).toEqual({
      ok: false,
      status: 502,
      code: "meta_unavailable",
      message: MENSAJE_TIEMPO_AGOTADO,
    });
    const anotados = enviosAnotados();
    expect(anotados).toHaveLength(1);
    expect(anotados[0]?.valores).toMatchObject({ imagenId: "img_1", messageId: "msg_fallido" });
    expect(h2.send).toHaveBeenCalledTimes(1);
  });

  it("076 envío: Meta no contesta y tampoco se puede anotar → sigue el 502 meta_unavailable, con el error registrado", async () => {
    preparar();
    const causa = new Error("conexión con la base perdida");
    h.fallaEscritura = { op: "insert", error: causa };
    h2.send.mockRejectedValueOnce(TIEMPO_AGOTADO());
    expect(await llamar(2)).toEqual({
      ok: false,
      status: 502,
      code: "meta_unavailable",
      message: MENSAJE_TIEMPO_AGOTADO,
    });
    expect(h2.send).toHaveBeenCalledTimes(1);
    expect(errores).toHaveBeenCalledWith("[076] la imagen en duda no se pudo anotar", "img_1", causa);
  });

  it("076 envío: SendError en la segunda → 200 con la primera y fallidas 1", async () => {
    preparar();
    h2.send.mockResolvedValueOnce({ messageId: "msg_1" }).mockRejectedValueOnce(TIEMPO_AGOTADO());
    expect(await llamar(3)).toEqual({
      ok: true,
      enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }],
      fallidas: 1,
      restantes: 1,
      motivo: null,
    });
    const anotados = enviosAnotados();
    expect(anotados).toHaveLength(2);
    expect(anotados[0]?.valores).toMatchObject({ imagenId: "img_1", messageId: "msg_1" });
    expect(anotados[1]?.valores).toMatchObject({ imagenId: "img_2", messageId: "msg_fallido" });
    expect(h2.send).toHaveBeenCalledTimes(2);
  });

  it("076 envío: otro error en la primera se relanza", async () => {
    preparar();
    const pausa = PAUSA();
    h2.hilo.mockRejectedValueOnce(pausa);
    await expect(llamar(2)).rejects.toBe(pausa);
    expect(enviosAnotados()).toHaveLength(0);
  });

  it("076 envío: una persona toma el chat tras la primera → 200 con la primera", async () => {
    preparar();
    h2.hilo
      .mockImplementationOnce(async (_c: unknown, fn: () => Promise<unknown>) => fn())
      .mockRejectedValueOnce(PAUSA());
    expect(await llamar(3)).toEqual({
      ok: true,
      enviadas: [{ imagenId: "img_1", messageId: "msg_1", pie: "Caso 1" }],
      fallidas: 1,
      restantes: 2,
      motivo: null,
    });
    expect(enviosAnotados()).toHaveLength(1);
    expect(h2.hilo).toHaveBeenCalledTimes(2);
    expect(errores).not.toHaveBeenCalled();
  });
});
