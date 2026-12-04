import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { cambiarSedeContactoSinHilo } from "@/server/inbox/sede-contacto";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const esquema = z.object({ sedeId: z.string().trim().min(1).max(200) }).strict();

/**
 * 069 S03a — Cambia la sede de un contacto importado sin hilo (solo propietario).
 * Con hilo existente responde 409 `tiene_hilo` y la conversación a trasladar.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (session.politica["tramo.trasladar"] !== "organizacion") {
    return apiError(403, "forbidden", "No tienes permiso para cambiar la sede de un contacto");
  }
  const body = await parseBody(req, esquema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await cambiarSedeContactoSinHilo(session, id, body.data.sedeId);
  switch (resultado.estado) {
    case "ok":
      return Response.json({ ok: true, contact: { id, sedeId: resultado.sedeId }, movido: resultado.movido });
    case "sin_permiso":
      return apiError(403, "forbidden", "No tienes permiso para cambiar la sede de un contacto");
    case "contacto_inexistente":
      return apiError(404, "not_found", "Contacto no encontrado");
    case "sede_inexistente":
      return apiError(404, "not_found", "Sede no encontrada");
    case "sede_retirada":
      return apiError(409, "sede_retirada", "La sede elegida ya fue eliminada");
    case "tiene_hilo":
      return Response.json({
        error: {
          code: "tiene_hilo",
          message: "El contacto ya tiene una conversación: trasládala desde la bandeja, con su nota de traspaso",
        },
        conversationId: resultado.conversationId,
      }, { status: 409 });
  }
});
