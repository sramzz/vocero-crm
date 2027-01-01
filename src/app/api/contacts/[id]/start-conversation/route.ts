import { z } from "zod";
import { apiError, noParaProfesional, parseBody, withAuth } from "@/lib/api";
import { SITUACIONES_DE_INICIO } from "@/lib/iniciar-conversacion";
import { errorEscrituraHilo } from "@/server/inbox/escritura-hilo";
import { FALLO_DE_LECTURA, iniciarConversacion, leerInicio } from "@/server/inbox/iniciar-conversacion";
import { SendError } from "@/server/inbox/send";
import { TemplateError, templateErrorStatus } from "@/server/whatsapp/templates";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  templateId: z.string().min(1),
  variables: z.array(z.string().trim().max(500)).max(10).optional(),
  /** 081 — Sin `atiende`, la conversación queda con quien envía, como siempre. */
  atiende: z.enum(["agente", "yo"]).optional(),
  situacion: z.enum(SITUACIONES_DE_INICIO).optional(),
});

const responder = ({ estado, code, message }: { estado: number; code: string; message: string }) =>
  apiError(estado, code, message);

/** 081 — Qué puede hacer quien abre «Escribir primero», y por qué no lo demás. */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  const { id } = await ctx.params;
  const decision = await leerInicio(session, id);
  return typeof decision === "string" ? responder(FALLO_DE_LECTURA[decision]) : Response.json(decision);
});

/**
 * Escribe primero a un contacto, con una plantilla aprobada, y deja la
 * conversación con el agente o con quien envía (`iniciarConversacion`).
 */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) {
    // Quien no ve el contacto recibe 404 aunque el cuerpo no valga: así lo
    // recibe la cuenta de un doctor, que no ve ninguno.
    const decision = await leerInicio(session, id);
    return typeof decision === "string" ? responder(FALLO_DE_LECTURA[decision]) : body.response;
  }

  try {
    const { templateId, variables, atiende = "yo", situacion } = body.data;
    const resultado = await iniciarConversacion(session, {
      contactId: id,
      templateId,
      variables,
      atiende,
      situacion,
      tramoId: req.headers.get("x-vocero-tramo") ?? undefined,
    });
    if (!resultado.ok) return responder(resultado);
    const { ok: _ok, ...respuesta } = resultado;
    return Response.json(respuesta);
  } catch (err) {
    const alcance = errorEscrituraHilo(err);
    if (alcance) return alcance;
    if (err instanceof TemplateError) {
      return apiError(templateErrorStatus(err), err.code, err.message);
    }
    if (err instanceof SendError) {
      return apiError(409, err.code, err.message);
    }
    throw err;
  }
});
