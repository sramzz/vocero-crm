import { eq } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { validarCambioKb } from "@/server/kb/editar";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra puede editar el conocimiento del agente");
  }
  const { id } = await ctx.params;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return apiError(422, "invalid_body", "El body debe ser JSON válido");
  }

  const db = getDb();
  const donde = scoped(schema.kbEntry.organizationId, session.organizationId, eq(schema.kbEntry.id, id));
  const [actual] = await db.select({ kind: schema.kbEntry.kind }).from(schema.kbEntry).where(donde);
  if (!actual) return apiError(404, "not_found", "Entrada no encontrada");

  // Solo propiedades válidas para el tipo GUARDADO; el tipo y el id nunca cambian.
  const validado = validarCambioKb(actual.kind, raw);
  if (!validado.ok) return apiError(422, "invalid_body", validado.detalle);
  const { kind: _kind, ...campos } = validado.cambio;

  const updated = await db
    .update(schema.kbEntry)
    .set({ ...campos, updatedAt: new Date() })
    .where(donde)
    .returning();
  if (!updated[0]) return apiError(404, "not_found", "Entrada no encontrada");
  return Response.json({ entry: updated[0] });
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (session.politica["agente.conocimiento.editar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo quien administra puede editar el conocimiento del agente");
  }
  const { id } = await ctx.params;
  const db = getDb();
  const deleted = await db
    .delete(schema.kbEntry)
    .where(
      scoped(
        schema.kbEntry.organizationId,
        session.organizationId,
        eq(schema.kbEntry.id, id)
      )
    )
    .returning();
  if (!deleted[0]) return apiError(404, "not_found", "Entrada no encontrada");
  return Response.json({ deleted: true });
});
