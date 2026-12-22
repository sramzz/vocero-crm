import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { tieneCapacidad } from "@/lib/auth/capacidades";
import { vocabularioSchema } from "@/lib/vocabulario";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { guardarVocabulario, vocabularioDelNegocio } from "@/server/vocabulario";

export const dynamic = "force-dynamic";

const cuerpo = z.object({ vocabulario: vocabularioSchema });

/** 075 § 2.10 — Las palabras del negocio; cualquier sesión las lee. */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  return Response.json({ vocabulario: await vocabularioDelNegocio(session.organizationId) });
});

/** Solo quien configura el negocio las cambia. */
export const PUT = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  if (!tieneCapacidad(session.role, "negocio.configurar")) {
    return apiError(403, "forbidden", "No tienes permiso para cambiar las palabras del negocio");
  }
  const body = await parseBody(req, cuerpo);
  if (!body.ok) return body.response;
  return Response.json({ vocabulario: await guardarVocabulario(session.organizationId, body.data.vocabulario) });
});
