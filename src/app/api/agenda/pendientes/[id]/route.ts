import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { resolverPendiente } from "@/server/agenda/profesionales/pendientes";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const accionSchema = z.object({ accion: z.enum(["resolver", "avisar"]) });

/**
 * 075 § 2.8 — `resolver` cierra un aviso o un cambio aplicado; una solicitud de
 * cambio no se cierra a mano (422). `avisar` responde 422 hasta la T54.
 */
export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, accionSchema);
  if (!body.ok) return body.response;
  if (body.data.accion === "avisar") {
    return apiError(422, "invalid_body", "El aviso al cliente todavía no está disponible");
  }
  const { id } = await params;
  const resultado = await resolverPendiente(session, id);
  if (resultado === "no_encontrado") return respuestaDeError("not_found");
  if (resultado === "no_resoluble") {
    return apiError(422, "invalid_body", "Una solicitud de cambio no se cierra a mano: se aprueba, se rechaza o se retira");
  }
  return Response.json({ ok: true });
});
