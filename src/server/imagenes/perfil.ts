import { and, asc, count, eq } from "drizzle-orm";
import { herramientasEfectivas } from "@/lib/agent-roles";
import { LIMITES_BANCO } from "@/lib/banco-imagenes";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * 076 — Los álbumes que ve el cerebro en `GET /api/bot/profile`: solo los
 * activos con al menos una imagen, en el orden en que se crearon. Nunca lleva
 * enlaces, rutas ni bytes: el cerebro elige un álbum por su `id` y el CRM
 * envía el archivo (`POST /api/bot/images`).
 */
export type BotImagenes = {
  maxPorEnvio: number;
  albumes: { id: string; nombre: string; cuando: string | null; cantidad: number }[];
};

/**
 * `null` con la herramienta apagada (ni se toca la base), sin álbumes activos
 * con imágenes, o si falla la lectura: el perfil es lo que deja al cerebro
 * contestar y las imágenes son opcionales (mismo criterio que
 * `agendaParaPerfil`).
 */
export async function imagenesParaPerfil(
  organizationId: string,
  tools: readonly string[] | null | undefined
): Promise<BotImagenes | null> {
  if (!herramientasEfectivas(tools).includes("imagenes")) return null;
  try {
    const filas = await getDb()
      .select({
        id: schema.albumImagenes.id,
        nombre: schema.albumImagenes.nombre,
        cuando: schema.albumImagenes.cuando,
        cantidad: count(schema.imagenBanco.id),
      })
      .from(schema.albumImagenes)
      .innerJoin(
        schema.imagenBanco,
        and(
          eq(schema.imagenBanco.organizationId, schema.albumImagenes.organizationId),
          eq(schema.imagenBanco.albumId, schema.albumImagenes.id)
        )
      )
      .where(scoped(schema.albumImagenes.organizationId, organizationId, eq(schema.albumImagenes.activo, true)))
      .groupBy(schema.albumImagenes.id)
      .orderBy(asc(schema.albumImagenes.orden), asc(schema.albumImagenes.createdAt));
    if (filas.length === 0) return null;
    return {
      maxPorEnvio: LIMITES_BANCO.porEnvio,
      albumes: filas.map((f) => ({
        id: f.id,
        nombre: f.nombre,
        cuando: f.cuando,
        cantidad: Number(f.cantidad),
      })),
    };
  } catch (err) {
    console.error("[076] no se pudieron leer los álbumes", err);
    return null;
  }
}
