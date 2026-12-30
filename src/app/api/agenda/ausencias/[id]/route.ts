import { eq } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz } from "@/lib/time/slots";
import { puedeEditarHorario } from "@/server/agenda/profesionales/acceso";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { sedesDelProfesional } from "@/server/agenda/profesionales/fechas";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { cancelBooking } from "@/server/agenda/service";
import { getSettings } from "@/server/agenda/settings";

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

  const { timezone } = await getSettings(session.organizationId);
  const sedes = await sedesDelProfesional(session.organizationId, fila.profesionalId, dayIsoInTz(new Date(), timezone));
  if ((await puedeEditarHorario(session, fila.profesionalId, sedes)) === "no") {
    return apiError(403, "forbidden", "No tienes permiso para cambiar este horario");
  }
  await cancelBooking({ organizationId: session.organizationId, bookingId: fila.id });
  return Response.json({ ok: true });
});
