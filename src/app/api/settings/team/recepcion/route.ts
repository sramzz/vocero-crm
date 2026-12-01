import { parseBody, withAuth } from "@/lib/api";
import { listarNumerosRecepcion } from "@/server/equipo/acceso";
import { editarRecepcion } from "@/server/equipo/gestion";
import { respuestaEquipo } from "@/server/equipo/http";
import { editarRecepcionSchema } from "@/server/equipo/validacion";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) =>
  Response.json({ numeros: await listarNumerosRecepcion(session) })
);

export const PATCH = withAuth(async (session, req: Request) => {
  if (session.politica["recepcion.editar"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, editarRecepcionSchema);
  if (!body.ok) return body.response;
  return respuestaEquipo(await editarRecepcion(session, body.data));
});
