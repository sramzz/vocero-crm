import { asc, count, eq, max } from "drizzle-orm";
import { LIMITES_BANCO, type AlbumDto, type ImagenDto } from "@/lib/banco-imagenes";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { deleteMediaFile } from "@/server/whatsapp/media";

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
