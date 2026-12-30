import { eq, gt } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { DIAS, type FranjaDto } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz } from "@/lib/time/slots";
import { puedeEditarHorario } from "@/server/agenda/profesionales/acceso";
import { serviciosAtendidosPor } from "@/server/agenda/profesionales/atencion";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { sedesDelProfesional } from "@/server/agenda/profesionales/fechas";
import { fueraDelHorario, leerFranjas } from "@/server/agenda/profesionales/franjas";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import {
  buscarProfesional,
  referenciasInvalidas,
  respuestaDePropuesta,
  respuestaDeRechazo,
  sedesDe,
} from "@/server/agenda/profesionales/horario-http";
import {
  proponerCambio,
  simularCambio,
  solicitudPendienteDe,
} from "@/server/agenda/profesionales/solicitudes";
import { sedesActivas } from "@/server/agenda/sede";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const franjaSchema = z.object({
  dia: z.enum(DIAS as [FranjaDto["dia"], ...FranjaDto["dia"][]]),
  // Las horas se validan en `validarFranjas`, que dice cuál está mal.
  inicio: z.string().max(10),
  fin: z.string().max(10),
  sedeId: z.string().min(1),
  // `null` = todos sus servicios; una lista vacía no es «ninguno», es un error (como en `validacion.ts`).
  servicioIds: z.array(z.string().min(1)).min(1).max(200).nullable(),
});
const putSchema = z.object({ franjas: z.array(franjaSchema).max(500) });

const SIN_PERMISO = "No tienes permiso para ver o cambiar este horario";

/** Las ausencias que aún no acaban: bloqueos de ese profesional, agendados. */
async function ausenciasFuturas(organizationId: string, profesionalId: string, ahora: Date) {
  const { booking } = schema;
  // Una ausencia dura 31 días como mucho: lo anterior ya terminó.
  const desde = new Date(ahora.getTime() - 31 * 86_400_000);
  const filas = await getDb()
    .select({
      id: booking.id,
      scheduledAt: booking.scheduledAt,
      durationMinutes: booking.durationMinutes,
      notes: booking.notes,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId,
      eq(booking.profesionalId, profesionalId), eq(booking.kind, "block"),
      eq(booking.status, "agendada"), gt(booking.scheduledAt, desde)))
    .orderBy(booking.scheduledAt);
  return filas
    .map((f) => ({
      id: f.id,
      desdeUtc: f.scheduledAt.toISOString(),
      hastaUtc: new Date(f.scheduledAt.getTime() + f.durationMinutes * 60_000).toISOString(),
      motivo: f.notes,
    }))
    .filter((a) => Date.parse(a.hastaUtc) > ahora.getTime());
}

/**
 * 075 § 2.3 — El horario de un profesional, sus ausencias por venir, la
 * solicitud abierta y lo que queda fuera del horario del negocio (D4). 079 —
 * `servicioIdsAtendidos`: los tipos activos que atiende; la cuenta de un doctor
 * no lee la lista de doctores, por eso viajan aquí.
 */
export const GET = withAuth(async (session, _req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const { id } = await params;
  const profesional = await buscarProfesional(session.organizationId, id);
  if (!profesional) return respuestaDeError("not_found");

  const settings = await getSettings(session.organizationId);
  const [franjas, suyas] = await Promise.all([
    leerFranjas(session.organizationId, id),
    sedesDelProfesional(session.organizationId, id, dayIsoInTz(new Date(), settings.timezone)),
  ]);
  const puedo = await puedeEditarHorario(session, id, suyas);
  if (puedo === "no") return apiError(403, "forbidden", SIN_PERMISO);

  const [ausencias, solicitud, servicioIdsAtendidos, sedes] = await Promise.all([
    ausenciasFuturas(session.organizationId, id, new Date()),
    solicitudPendienteDe(session.organizationId, id, new Date(), session),
    serviciosAtendidosPor(session.organizationId, id),
    // 075 · P3 — La cuenta del doctor no lee Ajustes → Sedes (su política es
    // vacía) y su editor necesita de dónde elegir. Solo id y nombre, y solo
    // para quien edita lo SUYO: quien configura las lee con su alcance.
    puedo === "propio" ? sedesActivas(session.organizationId) : Promise.resolve(null),
  ]);
  return Response.json({
    profesional,
    franjas,
    ausencias,
    solicitud,
    fueraDelHorarioDelNegocio: fueraDelHorario(franjas, settings.weeklyHours),
    timezone: settings.timezone,
    puedo,
    servicioIdsAtendidos,
    ...(sedes ? { sedes: sedes.map((sede) => ({ id: sede.id, nombre: sede.nombre })) } : {}),
  });
});

/**
 * 075 § 2.3 — Reemplaza el horario entero. Si deja citas fuera, no se aplica:
 * queda como solicitud (202). Con `?simular=1` no escribe y devuelve las citas
 * que quedarían fuera.
 */
export const PUT = withAuth(async (session, req: Request, { params }: Params) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const { id } = await params;
  const propuesta = { tipo: "horario" as const, franjas: body.data.franjas };

  if (!(await buscarProfesional(session.organizationId, id))) return respuestaDeError("not_found");
  const { timezone, weeklyHours } = await getSettings(session.organizationId);
  const suyas = await sedesDelProfesional(session.organizationId, id, dayIsoInTz(new Date(), timezone));
  if ((await puedeEditarHorario(session, id, [...suyas, ...sedesDe(propuesta.franjas)])) === "no") {
    return apiError(403, "forbidden", SIN_PERMISO);
  }
  const mala = await referenciasInvalidas(session.organizationId, propuesta.franjas, id);
  if (mala) return apiError(422, "franjas_invalidas", mala);

  if (new URL(req.url).searchParams.get("simular") === "1") {
    const simulado = await simularCambio(session, id, propuesta);
    if (simulado.estado === "rechazado") return respuestaDeRechazo(simulado)!;
    return Response.json({ afectadas: simulado.afectadas });
  }

  const resultado = await proponerCambio(session, id, propuesta);
  return respuestaDePropuesta(resultado, {
    fueraDelHorarioDelNegocio: fueraDelHorario(propuesta.franjas, weeklyHours),
  });
});
