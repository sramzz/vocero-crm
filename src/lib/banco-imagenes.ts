/**
 * 076 — Banco de imágenes: límites y reglas puras.
 *
 * Álbumes de fotos (antes y después, el consultorio, el equipo) que el agente
 * puede mandar por WhatsApp cuando el cliente las pide. Este archivo no
 * importa nada del servidor: lo usan el servidor, la pantalla y las pruebas.
 */

export const LIMITES_BANCO = {
  albumes: 20,
  imagenesPorAlbum: 30,
  nombre: 60,
  cuando: 300,
  pie: 300,
  /** El de `MEDIA_LIMITS.image`. */
  maxBytes: 5 * 1024 * 1024,
  porEnvio: 3,
  porConversacionEn24h: 10,
  memoriaDias: 30,
} as const;

export const MIMES_BANCO = ["image/jpeg", "image/png", "image/webp"] as const;
export type MimeBanco = (typeof MIMES_BANCO)[number];

/**
 * El tipo según los primeros bytes; `null` si no es JPEG, PNG ni WebP. Nunca se
 * fía del `content-type` que declare el cliente: un HTML disfrazado de PNG no
 * pasa. Con menos de 12 bytes no hay nada que reconocer.
 */
export function sniffImagenMime(bytes: Uint8Array): MimeBanco | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return "image/png";
  const en = (desde: number, texto: string) =>
    [...texto].every((c, i) => bytes[desde + i] === c.charCodeAt(0));
  if (en(0, "RIFF") && en(8, "WEBP")) return "image/webp";
  return null;
}

export type ImagenDto = {
  id: string;
  pie: string | null;
  mimeType: MimeBanco;
  fileSize: number;
  orden: number;
  createdAt: string;
};

export type AlbumDto = {
  id: string;
  nombre: string;
  cuando: string | null;
  activo: boolean;
  orden: number;
  imagenes: ImagenDto[];
};

/** Pura. `imagenes` llega en el orden del álbum. */
export function elegirImagenes(input: {
  imagenes: readonly { id: string }[];
  yaEnviadas: ReadonlySet<string>;
  cantidad: number;
}): { elegidas: string[]; restantes: number; motivo: null | "sin_nuevas" } {
  const nuevas = input.imagenes.filter((i) => !input.yaEnviadas.has(i.id));
  const elegidas = nuevas.slice(0, input.cantidad).map((i) => i.id);
  return {
    elegidas,
    restantes: nuevas.length - elegidas.length,
    motivo: nuevas.length === 0 ? "sin_nuevas" : null,
  };
}

/** El contador de un álbum: «1 imagen», «4 imágenes». */
export function cuentaDeImagenes(n: number): string {
  return n === 1 ? "1 imagen" : `${n} imágenes`;
}

/** Lo que se confirma antes de borrar un álbum con `n` imágenes. */
export function avisoDeBorrarAlbum(n: number): string {
  if (n === 0) return "Se borra el álbum. No tiene imágenes.";
  if (n === 1) return "Se borra su imagen. Las ya enviadas siguen en sus chats.";
  return `Se borran sus ${n} imágenes. Las ya enviadas siguen en sus chats.`;
}

/** La línea que queda en una conversación de prueba en lugar de la imagen. */
export function textoDePrueba(album: string, pie: string | null): string {
  const base = `🖼 Imagen del álbum «${album}»`;
  return pie ? `${base}: ${pie}` : base;
}

/** Extensión para el nombre del archivo que ve WhatsApp. */
export function extensionDe(mime: MimeBanco): "jpg" | "png" | "webp" {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  return "webp";
}
