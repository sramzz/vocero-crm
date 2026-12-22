import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { avisarDesdePendiente, resolverPendiente } from "@/server/agenda/profesionales/pendientes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const accionSchema = z.object({ accion: z.enum(["resolver", "avisar"]) });

/**
 * 075 § 2.8 — `resolver` cierra un aviso o un cambio aplicado; una solicitud de
 * cambio no se cierra a mano (422). `avisar` manda la plantilla de WhatsApp:
 * 200 `{ estado: "enviado", motivo: null }` si salió y el pendiente queda
 * resuelto; 200 `{ estado: "no_enviado", motivo }` si no (el pendiente sigue
 * abierto: nunca un 500 por un fallo de Meta); 422 si no es un aviso.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, accionSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  if (body.data.accion === "avisar") {
    const aviso = await avisarDesdePendiente(session, id);
    if (aviso === "no_encontrado") return respuestaDeError("not_found");
    if (aviso === "no_avisable") {
      return apiError(422, "invalid_body", "Solo un aviso al cliente se manda por WhatsApp");
    }
    return Response.json(aviso);
  }
  const resultado = await resolverPendiente(session, id);
  if (resultado === "no_encontrado") return respuestaDeError("not_found");
  if (resultado === "no_resoluble") {
    return apiError(422, "invalid_body", "Una solicitud de cambio no se cierra a mano: se aprueba, se rechaza o se retira");
  }
  return Response.json({ ok: true });
});
