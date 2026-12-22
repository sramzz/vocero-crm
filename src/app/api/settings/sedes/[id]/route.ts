import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { retirarSede } from "@/server/equipo/baja-sede";
import { editarSede } from "@/server/equipo/gestion";
import { respuestaEquipo } from "@/server/equipo/http";
import { editarSedeSchema } from "@/server/equipo/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const esquema = z.object({ sustitutaId: z.string().trim().min(1).max(200).optional() }).strict();

/**
 * 075 § 2.11 — Nombre, dirección y enlace de Google Maps de la sede. Solo el
 * propietario (`sedes.crear`). Existe siempre: no depende de ninguna bandera.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (session.politica["sedes.crear"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, editarSedeSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const resultado = await editarSede(session, id, body.data);
  return typeof resultado === "string" ? respuestaEquipo(resultado) : Response.json(resultado);
});

/**
 * 069 S04 — Baja de una sede. Solo el propietario activo (también releído en la
 * transacción). Repetir sobre una sede ya retirada responde 200 con la misma
 * fecha. Cuerpo opcional: `{ sustitutaId }`, obligatorio al retirar la
 * predeterminada.
 */
export const DELETE = withAuth(async (session, req: Request, { params }: Params) => {
  if (session.politica["sedes.retirar"] !== "organizacion") {
    return apiError(403, "forbidden", "No tienes permiso para eliminar sedes");
  }
  const texto = await req.text();
  let crudo: unknown = {};
  if (texto.trim()) {
    try {
      crudo = JSON.parse(texto);
    } catch {
      return apiError(422, "invalid_body", "El body debe ser JSON válido");
    }
  }
  const datos = esquema.safeParse(crudo);
  if (!datos.success) return apiError(422, "invalid_body", "Indica la sede sustituta con `sustitutaId`");
  const { id } = await params;
  const resultado = await retirarSede(session, id, datos.data);
  switch (resultado.estado) {
    case "ok":
      return Response.json({ ok: true, retiradaAt: resultado.retiradaAt.toISOString() });
    case "sin_permiso":
      return apiError(403, "forbidden", "No tienes permiso para eliminar sedes");
    case "sede_inexistente":
      return apiError(404, "not_found", "Sede no encontrada");
    case "ultima_sede":
      return apiError(409, "ultima_sede", "La organización debe conservar al menos una sede activa");
    case "sustituta_requerida":
      return apiError(409, "sustituta_requerida", "Elige la sede activa que será la predeterminada");
    case "sustituta_invalida":
      return apiError(409, "sustituta_invalida", "La sede sustituta debe ser otra sede activa de la organización");
    case "dependencias":
      return Response.json({
        error: {
          code: "sede_con_dependencias",
          message: "La sede todavía tiene configuración, personal o contactos vigentes",
        },
        dependencias: resultado.dependencias,
      }, { status: 409 });
  }
});
