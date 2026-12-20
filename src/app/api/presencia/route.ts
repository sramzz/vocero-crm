import { z } from "zod";
import { apiError, parseBody, noParaProfesional, withAuth } from "@/lib/api";
import { politicaDelRol } from "@/lib/auth/capacidades";
import { cambiarPresencia, obtenerPresencia } from "@/server/equipo/presencia";
import { barrerReparto } from "@/server/trabajo/worker";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  sessionId: z.string().uuid(),
  accion: z.enum(["conectar", "senal", "desconectar"]),
}).strict();

export const GET = withAuth(async (session) => {
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  if (!politicaDelRol(session.role)) return apiError(403, "forbidden", "El rol no puede gestionar su turno");
  return Response.json(await obtenerPresencia({
    organizationId: session.organizationId,
    memberId: session.memberId,
  }));
});

export const PUT = withAuth(async (session, req: Request) => {
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  if (!politicaDelRol(session.role)) return apiError(403, "forbidden", "El rol no puede gestionar su turno");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const resultado = await cambiarPresencia({
    organizationId: session.organizationId,
    memberId: session.memberId,
    sessionId: body.data.sessionId,
    accion: body.data.accion,
  });
  if (resultado === "turno_por_confirmar") {
    return apiError(409, "turno_por_confirmar", "Confirma el inicio de un turno nuevo para conectarte");
  }
  if (body.data.accion === "conectar") void barrerReparto();
  return Response.json(await obtenerPresencia({
    organizationId: session.organizationId,
    memberId: session.memberId,
  }));
});
