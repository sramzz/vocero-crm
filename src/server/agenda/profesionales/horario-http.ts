/**
 * 075 — Lo que comparten las rutas del horario y de las ausencias
 * (contrato §§ 2.3 y 2.4): el profesional, las referencias de las franjas y la
 * traducción del resultado de una propuesta a respuesta HTTP.
 */
import { eq, inArray, isNull } from "drizzle-orm";
import { apiError } from "@/lib/api";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { serviciosAtendidosPor } from "@/server/agenda/profesionales/atencion";
import type { ResultadoPropuesta } from "@/server/agenda/profesionales/solicitudes";

/** El profesional de esa organización, o `null`. */
export async function buscarProfesional(
  organizationId: string,
  profesionalId: string
): Promise<{ id: string; nombre: string; activo: boolean } | null> {
  const { profesional } = schema;
  const [fila] = await getDb()
    .select({ id: profesional.id, nombre: profesional.nombre, activo: profesional.activo })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, profesionalId)))
    .limit(1);
  return fila ?? null;
}

/** Las sedes distintas que nombran las franjas. */
export const sedesDe = (franjas: FranjaDto[]): string[] => [...new Set(franjas.map((f) => f.sedeId))];

/**
 * null si cada sede existe y está activa, y cada servicio de `servicioIds` es
 * un servicio activo de la organización que ese profesional atiende (079); si
 * no, la frase para el 422.
 */
export async function referenciasInvalidas(
  organizationId: string,
  franjas: FranjaDto[],
  profesionalId: string
): Promise<string | null> {
  const db = getDb();
  const sedeIds = sedesDe(franjas);
  if (sedeIds.length > 0) {
    const { sede } = schema;
    const activas = await db.select({ id: sede.id }).from(sede)
      .where(scoped(sede.organizationId, organizationId, inArray(sede.id, sedeIds), isNull(sede.retiradaAt)));
    const existentes = new Set(activas.map((s) => s.id));
    if (sedeIds.some((id) => !existentes.has(id))) return "Una de las sedes no existe o ya fue eliminada";
  }
  const servicioIds = [...new Set(franjas.flatMap((f) => f.servicioIds ?? []))];
  if (servicioIds.length > 0) {
    const { servicio } = schema;
    const activos = await db.select({ id: servicio.id }).from(servicio)
      .where(scoped(servicio.organizationId, organizationId, inArray(servicio.id, servicioIds), eq(servicio.activo, true)));
    const existentes = new Set(activos.map((s) => s.id));
    if (servicioIds.some((id) => !existentes.has(id))) return "Uno de los tipos de cita no existe o está desactivado";
    const suyos = new Set(await serviciosAtendidosPor(organizationId, profesionalId));
    if (servicioIds.some((id) => !suyos.has(id))) return "Uno de los tipos de cita no lo atiende esta persona";
  }
  return null;
}

/**
 * `aplicado` → 200, `pendiente` → 202, y cada rechazo con su código (contrato
 * §§ 2.3 y 2.4). `extra` se suma al cuerpo del 200.
 */
export function respuestaDePropuesta(
  resultado: ResultadoPropuesta,
  extra: Record<string, unknown> = {}
): Response {
  if (resultado.estado === "aplicado") return Response.json({ estado: "aplicado", ...extra });
  if (resultado.estado === "pendiente") {
    return Response.json(
      { estado: "pendiente", solicitudId: resultado.solicitudId, afectadas: resultado.afectadas },
      { status: 202 }
    );
  }
  switch (resultado.codigo) {
    case "sin_permiso":
      return apiError(403, "forbidden", resultado.mensaje);
    case "ya_hay_solicitud":
      return apiError(409, "ya_hay_solicitud", resultado.mensaje);
    default:
      return apiError(422, resultado.codigo, resultado.mensaje);
  }
}

/** Para `?simular=1`: el rechazo como respuesta, o `null` si no lo hay. */
export function respuestaDeRechazo(resultado: { estado: string; codigo?: string; mensaje?: string }): Response | null {
  if (resultado.estado !== "rechazado") return null;
  return respuestaDePropuesta(resultado as Extract<ResultadoPropuesta, { estado: "rechazado" }>);
}
