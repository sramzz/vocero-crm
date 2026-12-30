import { z } from "zod";
import { apiError, noParaProfesional, withAuth } from "@/lib/api";
import { eachDateInRange, esDiaDelCalendario } from "@/lib/time/slots";
import { profesionalesDisabledResponse, profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { ocupacionDeLaSemana } from "@/server/agenda/profesionales/ocupacion-semana";

export const dynamic = "force-dynamic";

const DIAS_COMO_MUCHO = 31;
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(esDiaDelCalendario);
const consultaSchema = z
  .object({ from: fecha, to: fecha })
  .refine(({ from, to }) => from <= to && eachDateInRange(from, to).length <= DIAS_COMO_MUCHO);

/**
 * 080 § 2 — En qué tramos atiende cada profesional esos días y qué tiempo está
 * ocupado, sin datos de nadie: ni nombres, ni ids de citas, ni tipos.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const cerrada = noParaProfesional(session);
  if (cerrada) return cerrada;
  if (!session.politica["agenda.agendar"]) return apiError(403, "forbidden", "No puedes agendar desde Citas.");
  if (!(await modoProfesional(session.organizationId))) return apiError(404, "not_found", "No disponible");

  const consulta = consultaSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!consulta.success) {
    return apiError(422, "invalid_body", `Indica from y to (AAAA-MM-DD), en orden y con ${DIAS_COMO_MUCHO} días como mucho`);
  }
  const ocupacion = await ocupacionDeLaSemana(session.organizationId, session, {
    fromISO: consulta.data.from, toISO: consulta.data.to,
  });
  return Response.json(ocupacion, { headers: { "Cache-Control": "no-store" } });
});
