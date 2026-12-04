import { parseBody, withAuth } from "@/lib/api";
import { retirarMiembro } from "@/server/equipo/baja-miembro";
import { editarAmbito } from "@/server/equipo/gestion";
import { respuestaEquipo } from "@/server/equipo/http";
import { ambitoEquipoSchema } from "@/server/equipo/validacion";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ memberId: string }> };

export const PATCH = withAuth(async (session, req: Request, { params }: Params) => {
  if (session.politica["equipo.editar"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const body = await parseBody(req, ambitoEquipoSchema);
  if (!body.ok) return body.response;
  const { memberId } = await params;
  return respuestaEquipo(await editarAmbito(session, memberId, body.data));
});

/**
 * 069 M02 — Eliminar del equipo a una persona ya desactivada (solo propietario).
 * Repetir sobre una persona ya retirada responde 200.
 */
export const DELETE = withAuth(async (session, _req: Request, { params }: Params) => {
  if (session.politica["equipo.retirar"] !== "organizacion") return respuestaEquipo("sin_permiso");
  const { memberId } = await params;
  return respuestaEquipo(await retirarMiembro(session, memberId));
});
