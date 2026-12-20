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
