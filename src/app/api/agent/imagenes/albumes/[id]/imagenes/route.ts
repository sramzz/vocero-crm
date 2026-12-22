import { LIMITES_BANCO } from "@/lib/banco-imagenes";
import { apiError, withAuth } from "@/lib/api";
import { subirImagen } from "@/server/imagenes/banco";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 076 — Subir una imagen a un álbum. El cuerpo va crudo, sin multipart, como
 * el icono de la marca. El `content-type` de la petición no se mira: el tipo
 * sale de los bytes (`subirImagen`).
 */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") return apiError(403, "forbidden", "Solo quien administra puede gestionar las imágenes del agente");
  const { id } = await ctx.params;

  if (new URL(req.url).searchParams.get("autorizo") !== "1") {
    return apiError(422, "sin_autorizacion", "Marca que tienes permiso para compartir la imagen");
  }

  // Si el cliente ya dice que pasa del límite, ni se lee el cuerpo.
  const declarado = Number(req.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > LIMITES_BANCO.maxBytes) {
    return apiError(413, "tamano", mensajeTamano());
  }

  // Sin tamaño declarado (transferencia en trozos) el cuerpo se lee con tope: en cuanto pasa del límite se corta.
  const data = await leerCuerpoConTope(req, LIMITES_BANCO.maxBytes);
  if (data === "tamano") return apiError(413, "tamano", mensajeTamano());

  const r = await subirImagen(session.organizationId, id, {
    data,
    userId: session.userId,
  });
  if (r === "vacio") return apiError(422, "vacio", "La imagen llegó vacía");
  if (r === "tamano") return apiError(413, "tamano", mensajeTamano());
  if (r === "formato") return apiError(422, "formato", "Formato no admitido. Usa JPEG, PNG o WebP");
  if (r === "album_no_encontrado") return apiError(404, "not_found", "Ese álbum no existe");
  if (r === "limite") {
    return apiError(409, "limite", `Este álbum ya tiene ${LIMITES_BANCO.imagenesPorAlbum} imágenes`);
  }
  return Response.json({ imagen: r.imagen }, { status: 201 });
});

/**
 * Lee el cuerpo a trozos y se detiene (cancelando el resto) en cuanto lleva más de `maxBytes`:
 * `"tamano"`. Así un cuerpo sin `content-length` no se guarda entero en memoria antes de rechazarlo.
 */
async function leerCuerpoConTope(req: Request, maxBytes: number): Promise<Uint8Array | "tamano"> {
  if (!req.body) return new Uint8Array(0);
  const lector = req.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await lector.cancel().catch(() => undefined);
      return "tamano";
    }
    trozos.push(value);
  }
  const data = new Uint8Array(total);
  let desde = 0;
  for (const trozo of trozos) {
    data.set(trozo, desde);
    desde += trozo.byteLength;
  }
  return data;
}

function mensajeTamano(): string {
  return `La imagen pasa del límite de ${LIMITES_BANCO.maxBytes / 1024 / 1024} MB de WhatsApp`;
}
