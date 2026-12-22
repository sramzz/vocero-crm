import { asc, count, eq, max } from "drizzle-orm";
import {
  LIMITES_BANCO,
  sniffImagenMime,
  type AlbumDto,
  type ImagenDto,
  type MimeBanco,
} from "@/lib/banco-imagenes";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { deleteMediaFile, readMediaFile, saveMediaFile } from "@/server/whatsapp/media";

/**
 * 076 — Banco de imágenes en el servidor: álbumes e imágenes que el agente
 * puede mandar. Cada consulta pasa por `scoped()` con la organización.
 */

type FilaAlbum = typeof schema.albumImagenes.$inferSelect;
type FilaImagen = typeof schema.imagenBanco.$inferSelect;

/** 23505 = unique_violation de Postgres (Drizzle deja el código real en `cause`). */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (code === "23505") return true;
  const cause = (err as { cause?: unknown }).cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === "23505"
  );
}

function aImagenDto(f: FilaImagen): ImagenDto {
  return {
    id: f.id,
    pie: f.pie,
    mimeType: f.mimeType,
    fileSize: f.fileSize,
    orden: f.orden,
    createdAt: f.createdAt.toISOString(),
  };
}

function aAlbumDto(f: FilaAlbum, imagenes: FilaImagen[]): AlbumDto {
  return {
    id: f.id,
    nombre: f.nombre,
    cuando: f.cuando,
    activo: f.activo,
    orden: f.orden,
    imagenes: imagenes.map(aImagenDto),
  };
}

/** Por `orden` y luego `createdAt`; las imágenes de cada álbum, por `orden`. */
export async function listarAlbumes(organizationId: string): Promise<AlbumDto[]> {
  const db = getDb();
  const albumes = await db
    .select()
    .from(schema.albumImagenes)
    .where(scoped(schema.albumImagenes.organizationId, organizationId))
    .orderBy(asc(schema.albumImagenes.orden), asc(schema.albumImagenes.createdAt));
  const imagenes = await db
    .select()
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId))
    .orderBy(asc(schema.imagenBanco.orden), asc(schema.imagenBanco.createdAt));
  return albumes.map((a) =>
    aAlbumDto(
      a,
      imagenes.filter((i) => i.albumId === a.id)
    )
  );
}

export async function crearAlbum(
  organizationId: string,
  datos: { nombre: string; cuando: string | null }
): Promise<{ album: AlbumDto } | "duplicado" | "limite"> {
  const db = getDb();
  const [medida] = await db
    .select({ n: count(), max: max(schema.albumImagenes.orden) })
    .from(schema.albumImagenes)
    .where(scoped(schema.albumImagenes.organizationId, organizationId));
  if ((medida?.n ?? 0) >= LIMITES_BANCO.albumes) return "limite";

  const fila = {
    id: newId("albumImagenes"),
    organizationId,
    nombre: datos.nombre,
    cuando: datos.cuando,
    orden: (medida?.max ?? -1) + 1,
  };
  try {
    await db.insert(schema.albumImagenes).values(fila);
  } catch (err) {
    if (isUniqueViolation(err)) return "duplicado";
    throw err;
  }
  return {
    album: { id: fila.id, nombre: fila.nombre, cuando: fila.cuando, activo: true, orden: fila.orden, imagenes: [] },
  };
}

export async function editarAlbum(
  organizationId: string,
  id: string,
  cambios: { nombre?: string; cuando?: string | null; activo?: boolean }
): Promise<{ album: AlbumDto } | "no_encontrado" | "duplicado"> {
  const db = getDb();
  // Solo las claves que llegan: una clave ausente no se toca.
  const set: Partial<typeof schema.albumImagenes.$inferInsert> = { updatedAt: new Date() };
  if (cambios.nombre !== undefined) set.nombre = cambios.nombre;
  if (cambios.cuando !== undefined) set.cuando = cambios.cuando;
  if (cambios.activo !== undefined) set.activo = cambios.activo;

  let filas: FilaAlbum[];
  try {
    filas = await db
      .update(schema.albumImagenes)
      .set(set)
      .where(scoped(schema.albumImagenes.organizationId, organizationId, eq(schema.albumImagenes.id, id)))
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) return "duplicado";
    throw err;
  }
  const fila = filas[0];
  if (!fila) return "no_encontrado";

  const imagenes = await db
    .select()
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.albumId, id)))
    .orderBy(asc(schema.imagenBanco.orden), asc(schema.imagenBanco.createdAt));
  return { album: aAlbumDto(fila, imagenes) };
}

/**
 * Primero la fila, después los archivos: un archivo huérfano es inofensivo; una
 * fila sin archivo, no. Las filas de sus imágenes caen en cascada.
 */
export async function borrarAlbum(organizationId: string, id: string): Promise<"ok" | "no_encontrado"> {
  const db = getDb();
  const imagenes = await db
    .select({ id: schema.imagenBanco.id })
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.albumId, id)));
  const borradas = await db
    .delete(schema.albumImagenes)
    .where(scoped(schema.albumImagenes.organizationId, organizationId, eq(schema.albumImagenes.id, id)))
    .returning({ id: schema.albumImagenes.id });
  if (borradas.length === 0) return "no_encontrado";
  for (const i of imagenes) {
    await deleteMediaFile(organizationId, i.id).catch(() => null);
  }
  return "ok";
}

/**
 * Sube una imagen al álbum. El orden de las guardas importa: vacío, tamaño y
 * formato se rechazan sin tocar la base. El tipo sale de los BYTES, nunca de
 * lo que declare el cliente. Primero el archivo y luego la fila; si la fila
 * falla, el archivo se borra.
 */
export async function subirImagen(
  organizationId: string,
  albumId: string,
  archivo: { data: Uint8Array; userId: string }
): Promise<{ imagen: ImagenDto } | "album_no_encontrado" | "limite" | "vacio" | "tamano" | "formato"> {
  const { data } = archivo;
  if (data.byteLength === 0) return "vacio";
  if (data.byteLength > LIMITES_BANCO.maxBytes) return "tamano";
  const mime = sniffImagenMime(data);
  if (!mime) return "formato";

  const db = getDb();
  const [album] = await db
    .select({ id: schema.albumImagenes.id })
    .from(schema.albumImagenes)
    .where(scoped(schema.albumImagenes.organizationId, organizationId, eq(schema.albumImagenes.id, albumId)));
  if (!album) return "album_no_encontrado";

  const [medida] = await db
    .select({ n: count(), max: max(schema.imagenBanco.orden) })
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.albumId, albumId)));
  if ((medida?.n ?? 0) >= LIMITES_BANCO.imagenesPorAlbum) return "limite";

  const id = newId("imagenBanco");
  await saveMediaFile(organizationId, id, data, mime);
  try {
    const [fila] = await db
      .insert(schema.imagenBanco)
      .values({
        id,
        organizationId,
        albumId,
        pie: null,
        mimeType: mime,
        fileSize: data.byteLength,
        orden: (medida?.max ?? -1) + 1,
        autorizadaPorUserId: archivo.userId,
        // Explícito: el DTO lo necesita y así no depende de lo que devuelva la base.
        createdAt: new Date(),
      })
      .returning();
    if (!fila) throw new Error("No se pudo guardar la imagen");
    return { imagen: aImagenDto(fila) };
  } catch (err) {
    await deleteMediaFile(organizationId, id).catch(() => null);
    throw err;
  }
}

/** Primero la fila, después el archivo: un archivo huérfano es inofensivo. */
export async function borrarImagen(organizationId: string, id: string): Promise<"ok" | "no_encontrada"> {
  const borradas = await getDb()
    .delete(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.id, id)))
    .returning({ id: schema.imagenBanco.id });
  if (borradas.length === 0) return "no_encontrada";
  await deleteMediaFile(organizationId, id).catch(() => null);
  return "ok";
}

/**
 * El almacenamiento falló al leer el archivo de una imagen que sí existe (permisos, disco o bucket
 * caídos): no es lo mismo que «el archivo ya no está». La causa original queda en `cause`.
 */
export class ErrorLecturaImagen extends Error {
  readonly imagenId: string;
  constructor(imagenId: string, cause: unknown) {
    super(`No se pudo leer el archivo de la imagen ${imagenId}`, { cause });
    this.name = "ErrorLecturaImagen";
    this.imagenId = imagenId;
  }
}

/**
 * Los bytes y el tipo guardado; `null` si no hay fila o el archivo ya no está (ENOENT). Cualquier
 * otro fallo al leer el archivo se registra (id y causa, nunca los bytes) y se lanza como
 * `ErrorLecturaImagen`: quien llama no debe tomarlo por una imagen borrada.
 */
export async function leerImagen(
  organizationId: string,
  id: string
): Promise<{ data: Buffer; mimeType: MimeBanco } | null> {
  const [fila] = await getDb()
    .select({ mimeType: schema.imagenBanco.mimeType })
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.id, id)));
  if (!fila) return null;
  try {
    return { data: await readMediaFile(organizationId, id), mimeType: fila.mimeType };
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === "ENOENT") return null;
    console.error(
      "[076] no se pudo leer el archivo de la imagen",
      id,
      err instanceof Error ? err.message : String(err)
    );
    throw new ErrorLecturaImagen(id, err);
  }
}

/**
 * Cambia el pie y/o mueve la imagen un lugar. Si llegan los dos, primero el
 * pie. Mover intercambia el `orden` con la vecina del mismo álbum, en una
 * transacción; en un extremo no escribe nada.
 */
export async function editarImagen(
  organizationId: string,
  id: string,
  cambios: { pie?: string | null; mover?: "arriba" | "abajo" }
): Promise<{ imagen: ImagenDto } | "no_encontrada"> {
  const db = getDb();
  let actual: FilaImagen | undefined;

  if (cambios.pie !== undefined) {
    const [fila] = await db
      .update(schema.imagenBanco)
      .set({ pie: cambios.pie })
      .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.id, id)))
      .returning();
    if (!fila) return "no_encontrada";
    actual = fila;
  }

  const direccion = cambios.mover;
  if (direccion) {
    const movida = await db.transaction(async (tx) => {
      const [fila] = await tx
        .select()
        .from(schema.imagenBanco)
        .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.id, id)));
      if (!fila) return null;
      const lista = await tx
        .select({ id: schema.imagenBanco.id, orden: schema.imagenBanco.orden })
        .from(schema.imagenBanco)
        .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.albumId, fila.albumId)))
        .orderBy(asc(schema.imagenBanco.orden), asc(schema.imagenBanco.createdAt));

      const escribir = (imagenId: string, orden: number) =>
        tx
          .update(schema.imagenBanco)
          .set({ orden })
          .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.id, imagenId)));

      // Con órdenes repetidos no hay vecina bien definida: se renumera antes.
      if (new Set(lista.map((i) => i.orden)).size !== lista.length) {
        for (const [posicion, imagen] of lista.entries()) {
          await escribir(imagen.id, posicion);
          imagen.orden = posicion;
        }
      }

      const yo = lista.find((i) => i.id === id);
      const posicion = lista.findIndex((i) => i.id === id);
      const vecina = lista[direccion === "abajo" ? posicion + 1 : posicion - 1];
      if (!yo || !vecina) return { ...fila, orden: yo?.orden ?? fila.orden };
      const miOrden = yo.orden;
      await escribir(id, vecina.orden);
      await escribir(vecina.id, miOrden);
      return { ...fila, orden: vecina.orden };
    });
    if (!movida) return "no_encontrada";
    actual = movida; // la lectura de la transacción ya trae el pie nuevo
  }

  return actual ? { imagen: aImagenDto(actual) } : "no_encontrada";
}
