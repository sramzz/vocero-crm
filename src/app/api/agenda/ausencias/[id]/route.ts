import { eq } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { puedeEditarHorario } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { leerFranjas } from "@/server/agenda/profesionales/franjas";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { sedesDe } from "@/server/agenda/profesionales/horario-http";
import { cancelBooking } from "@/server/agenda/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * 075 § 2.4 — «Quitar»: cancela una ausencia. Solo vale para un bloqueo que
 * tenga profesional; las demás citas y los bloqueos generales o de sala tienen
 * sus propias rutas y permisos.
 */
export const DELETE = withAuth(async (session, _req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const { id } = await params;
  const { booking } = schema;
  const [fila] = await getDb()
    .select({ id: booking.id, kind: booking.kind, profesionalId: booking.profesionalId })
    .from(booking)
    .where(scoped(booking.organizationId, session.organizationId, eq(booking.id, id)))
    .limit(1);
  if (!fila || fila.kind !== "block" || !fila.profesionalId) return respuestaDeError("not_found");

  const vigentes = await leerFranjas(session.organizationId, fila.profesionalId);
  if ((await puedeEditarHorario(session, fila.profesionalId, sedesDe(vigentes))) === "no") {
    return apiError(403, "forbidden", "No tienes permiso para cambiar este horario");
  }
  await cancelBooking({ organizationId: session.organizationId, bookingId: fila.id });
  return Response.json({ ok: true });
});
