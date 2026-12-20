import { beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({
  actor: null as null | Record<string, unknown>,
}));
const DUENO = { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner", politica: { "agente.conocimiento.editar": "organizacion" } };
const OPERADOR = { userId: "usr_2", memberId: "mem_2", organizationId: "org_a", role: "member", politica: {} };

vi.mock("@/lib/auth/session", () => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!sesion.actor) throw new UnauthorizedError();
      return sesion.actor;
    },
    getSessionOrNull: async () => sesion.actor,
  };
});

const h = vi.hoisted(() => ({
  subirImagen: vi.fn(),
  editarImagen: vi.fn(),
  borrarImagen: vi.fn(),
  leerImagen: vi.fn(),
}));

vi.mock("@/server/imagenes/banco", () => ({
  subirImagen: h.subirImagen,
  editarImagen: h.editarImagen,
  borrarImagen: h.borrarImagen,
  leerImagen: h.leerImagen,
}));

import { POST } from "@/app/api/agent/imagenes/albumes/[id]/imagenes/route";
import { DELETE, PATCH } from "@/app/api/agent/imagenes/[imagenId]/route";
import { GET as VER } from "@/app/api/agent/imagenes/[imagenId]/archivo/route";

// El PNG de 1×1 (70 bytes), como en banco-imagenes-lib.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

const ctx = () => ({ params: Promise.resolve({ id: "alb_1" }) });
const subir = (query = "?autorizo=1") =>
  new Request(`http://localhost/api/agent/imagenes/albumes/alb_1/imagenes${query}`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: PNG,
  });

beforeEach(() => {
  sesion.actor = DUENO;
  for (const f of Object.values(h)) f.mockReset();
});

describe("banco de imágenes: subir una imagen", () => {
  it("076 subir: un operador → 403", async () => {
    sesion.actor = OPERADOR;
    const r = await POST(subir(), ctx());
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe("forbidden");
    expect(h.subirImagen).not.toHaveBeenCalled();
  });

  it("076 subir sin ?autorizo=1 → 422 sin_autorizacion", async () => {
    const r = await POST(subir(""), ctx());
    expect(r.status).toBe(422);
    expect((await r.json()).error).toEqual({
      code: "sin_autorizacion",
      message: "Marca que tienes permiso para compartir la imagen",
    });
    expect(h.subirImagen).not.toHaveBeenCalled();
  });

  it("076 subir con content-length de más → 413 sin leer el cuerpo", async () => {
    const arrayBuffer = vi.fn();
    const falsa = {
      url: "http://localhost/api/agent/imagenes/albumes/alb_1/imagenes?autorizo=1",
      headers: new Headers({ "content-length": "9999999" }),
      arrayBuffer,
    } as unknown as Request;
    const r = await POST(falsa, ctx());
    expect(r.status).toBe(413);
    expect((await r.json()).error.code).toBe("tamano");
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(h.subirImagen).not.toHaveBeenCalled();
  });

  it("076 subir sin content-length y de más → 413 sin leer el cuerpo hasta el final", async () => {
    // Un cuerpo en trozos de 1 MB (100 MB en total, sin tamaño declarado). Si la ruta lo lee entero antes de
    // mirar el tamaño, el contador llega a 100; con tope, se detiene a poco de pasar los 5 MB.
    const MB = 1024 * 1024;
    const TROZOS = 100;
    let leidos = 0;
    let cancelado = false;
    const cuerpo = new ReadableStream<Uint8Array>({
      pull(controlador) {
        if (leidos >= TROZOS) return controlador.close();
        leidos++;
        controlador.enqueue(new Uint8Array(MB));
      },
      cancel() {
        cancelado = true;
      },
    });
    const peticion = new Request("http://localhost/api/agent/imagenes/albumes/alb_1/imagenes?autorizo=1", {
      method: "POST",
      body: cuerpo,
      duplex: "half",
    } as RequestInit);
    expect(peticion.headers.get("content-length")).toBeNull();
    // Si la ruta no se detuviera, `subirImagen` diría lo mismo: lo que se mide es hasta dónde se leyó.
    h.subirImagen.mockResolvedValue("tamano");

    const r = await POST(peticion, ctx());
    expect(r.status).toBe(413);
    expect((await r.json()).error).toEqual({
      code: "tamano",
      message: "La imagen pasa del límite de 5 MB de WhatsApp",
    });
    expect(leidos).toBeLessThan(TROZOS);
    expect(leidos).toBeLessThanOrEqual(8);
    expect(cancelado).toBe(true);
    expect(h.subirImagen).not.toHaveBeenCalled();
  });

  it.each([
    ["vacio", 422, "vacio", "La imagen llegó vacía"],
    ["tamano", 413, "tamano", "La imagen pasa del límite de 5 MB de WhatsApp"],
    ["formato", 422, "formato", "Formato no admitido. Usa JPEG, PNG o WebP"],
    ["album_no_encontrado", 404, "not_found", "Ese álbum no existe"],
    ["limite", 409, "limite", "Este álbum ya tiene 30 imágenes"],
  ])("076 subir: cada rechazo con su código y su mensaje", async (resultado, status, code, message) => {
    h.subirImagen.mockResolvedValue(resultado);
    const r = await POST(subir(), ctx());
    expect(r.status).toBe(status);
    expect((await r.json()).error).toEqual({ code, message });
  });

  it("076 subir: pasa los bytes y quién la autorizó → 201", async () => {
    h.subirImagen.mockResolvedValue({ imagen: { id: "img_1", pie: null } });
    const r = await POST(subir(), ctx());
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ imagen: { id: "img_1", pie: null } });
    const [org, album, archivo] = h.subirImagen.mock.calls[0]!;
    expect([org, album, archivo.userId]).toEqual(["org_a", "alb_1", "usr_1"]);
    expect(Buffer.compare(Buffer.from(archivo.data), PNG)).toBe(0);
  });
});

const ctxImg = (imagenId = "img_1") => ({ params: Promise.resolve({ imagenId }) });
const patchImg = (cuerpo: unknown) =>
  new Request("http://localhost/api/agent/imagenes/img_1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
const reqImg = (method: string, ruta = "img_1") =>
  new Request(`http://localhost/api/agent/imagenes/${ruta}`, { method });

describe("banco de imágenes: una imagen", () => {
  it("076 imagen: un operador → 403 en PATCH, DELETE y archivo", async () => {
    sesion.actor = OPERADOR;
    const p = await PATCH(patchImg({ pie: "x" }), ctxImg());
    const d = await DELETE(reqImg("DELETE"), ctxImg());
    const a = await VER(reqImg("GET", "img_1/archivo"), ctxImg());
    for (const r of [p, d, a]) {
      expect(r.status).toBe(403);
      expect((await r.json()).error.code).toBe("forbidden");
    }
    expect(h.editarImagen).not.toHaveBeenCalled();
    expect(h.borrarImagen).not.toHaveBeenCalled();
    expect(h.leerImagen).not.toHaveBeenCalled();
  });

  it("076 PATCH del pie → 200; de otra organización → 404", async () => {
    h.editarImagen.mockResolvedValue({ imagen: { id: "img_1", pie: "Caso 1" } });
    const ok = await PATCH(patchImg({ pie: "Caso 1" }), ctxImg());
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ imagen: { id: "img_1", pie: "Caso 1" } });
    const [org, id, cambios] = h.editarImagen.mock.calls[0]!;
    expect([org, id]).toEqual(["org_a", "img_1"]);
    expect(Object.entries(cambios).filter(([, v]) => v !== undefined)).toEqual([["pie", "Caso 1"]]);

    h.editarImagen.mockResolvedValue("no_encontrada");
    const no = await PATCH(patchImg({ mover: "arriba" }), ctxImg("img_ajena"));
    expect(no.status).toBe(404);
    expect((await no.json()).error).toEqual({ code: "not_found", message: "Esa imagen no existe" });

    const vacio = await PATCH(patchImg({}), ctxImg());
    expect(vacio.status).toBe(422);
    expect((await vacio.json()).error.code).toBe("invalid_body");
  });

  it("076 DELETE → 200; si no existe → 404", async () => {
    h.borrarImagen.mockResolvedValue("ok");
    const ok = await DELETE(reqImg("DELETE"), ctxImg());
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(h.borrarImagen).toHaveBeenCalledWith("org_a", "img_1");

    h.borrarImagen.mockResolvedValue("no_encontrada");
    const no = await DELETE(reqImg("DELETE", "img_x"), ctxImg("img_x"));
    expect(no.status).toBe(404);
    expect((await no.json()).error.code).toBe("not_found");
  });

  it("076 archivo: bytes con su tipo, nosniff, sandbox y caché privada de una hora", async () => {
    h.leerImagen.mockResolvedValue({ data: PNG, mimeType: "image/png" });
    const r = await VER(reqImg("GET", "img_1/archivo"), ctxImg());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(r.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(Buffer.compare(Buffer.from(await r.arrayBuffer()), PNG)).toBe(0);
    expect(h.leerImagen).toHaveBeenCalledWith("org_a", "img_1");
  });

  it("076 archivo de otra organización o sin archivo → 404", async () => {
    h.leerImagen.mockResolvedValue(null);
    const r = await VER(reqImg("GET", "img_x/archivo"), ctxImg("img_x"));
    expect(r.status).toBe(404);
    expect((await r.json()).error.code).toBe("not_found");
  });

  it("076 archivo: un fallo del almacenamiento → 500, no 404", async () => {
    h.leerImagen.mockRejectedValue(new Error("EACCES: permission denied"));
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const r = await VER(reqImg("GET", "img_1/archivo"), ctxImg());
      expect(r.status).toBe(500);
      expect((await r.json()).error.code).toBe("internal");
    } finally {
      errores.mockRestore();
    }
  });

  it("076 archivo sin sesión → 401", async () => {
    sesion.actor = null;
    const r = await VER(reqImg("GET", "img_1/archivo"), ctxImg());
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe("unauthorized");
    expect(h.leerImagen).not.toHaveBeenCalled();
  });
});
