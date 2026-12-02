import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { cambiarEstadoMiembro } from "@/server/equipo/estado-miembro";
import { respuestaEquipo } from "@/server/equipo/http";

export const dynamic = "force-dynamic";

const esquema = z.object({ activo: z.boolean() }).strict();
type Params = { params: Promise<{ memberId: string }> };

export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (session.role !== "owner") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, esquema);
  if (!body.ok) return body.response;
  const { memberId } = await params;
  return respuestaEquipo(await cambiarEstadoMiembro(session, memberId, body.data.activo));
});
