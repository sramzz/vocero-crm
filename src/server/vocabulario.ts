import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  VOCABULARIO_POR_DEFECTO,
  vocabularioSchema,
  type Vocabulario,
} from "@/lib/vocabulario";

/**
 * 075 — El vocabulario del negocio vive en `organization.metadata.vocabulario`,
 * junto a la apariencia (`src/server/apariencia.ts`, mismo patrón): guardar uno
 * conserva las demás claves.
 */

function leerMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const m = JSON.parse(metadata) as unknown;
    return typeof m === "object" && m !== null && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function metadataDe(organizationId: string): Promise<Record<string, unknown>> {
  const [fila] = await getDb()
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  return leerMetadata(fila?.metadata ?? null);
}

/** El guardado; si la clave falta o no valida, el de por defecto. */
export async function vocabularioDelNegocio(organizationId: string): Promise<Vocabulario> {
  const r = vocabularioSchema.safeParse((await metadataDe(organizationId)).vocabulario);
  return r.success ? r.data : VOCABULARIO_POR_DEFECTO;
}

/** Valida y guarda; lanza si un texto no cumple. Devuelve lo guardado (recortado). */
export async function guardarVocabulario(organizationId: string, v: Vocabulario): Promise<Vocabulario> {
  const valido = vocabularioSchema.parse(v);
  const meta = await metadataDe(organizationId);
  meta.vocabulario = valido;
  await getDb()
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
  return valido;
}
