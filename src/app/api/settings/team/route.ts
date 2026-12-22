import { parseBody, noParaProfesional, withAuth } from "@/lib/api";
import { crearCuenta, listarEquipo } from "@/server/equipo/gestion";
import { respuestaEquipo } from "@/server/equipo/http";
import { crearCuentaSchema } from "@/server/equipo/validacion";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  return Response.json(await listarEquipo(session));
});

export const POST = withAuth(async (session, req: Request) => {
  if (session.politica["equipo.crear"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, crearCuentaSchema);
  if (!body.ok) return body.response;
  return respuestaEquipo(await crearCuenta(session, body.data), 201);
});
