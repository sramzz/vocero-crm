import { parseBody, withAuth } from "@/lib/api";
import { listarSedes } from "@/server/equipo/acceso";
import { crearSede } from "@/server/equipo/gestion";
import { respuestaEquipo } from "@/server/equipo/http";
import { crearSedeSchema } from "@/server/equipo/validacion";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) =>
  Response.json({ sedes: await listarSedes(session) })
);

export const POST = withAuth(async (session, req: Request) => {
  if (session.politica["sedes.crear"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, crearSedeSchema);
  if (!body.ok) return body.response;
  return respuestaEquipo(await crearSede(session, body.data.nombre), 201);
});
