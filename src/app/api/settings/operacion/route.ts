import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import {
  configuracionDeOperacion,
  configuracionDeRecepcion,
  guardarConfiguracionRecepcion,
  guardarConfiguracionSede,
} from "@/server/equipo/horarios";
import { configuracionRecepcionSchema, configuracionSedeSchema } from "@/server/equipo/validacion-operacion";

export const dynamic = "force-dynamic";

const guardarSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("sede") }).merge(configuracionSedeSchema),
  z.object({ tipo: z.literal("recepcion") }).merge(configuracionRecepcionSchema),
]);

export const GET = withAuth(async (session) => {
  if (session.politica["operacion.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo el propietario puede consultar estas políticas");
  }
  const [sedes, recepcion] = await Promise.all([
    configuracionDeOperacion(session.organizationId),
    configuracionDeRecepcion(session.organizationId),
  ]);
  return Response.json({ sedes, recepcion });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (session.politica["operacion.configurar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo el propietario puede cambiar estas políticas");
  }
  const body = await parseBody(req, guardarSchema);
  if (!body.ok) return body.response;
  if (body.data.tipo === "sede") {
    const guardada = await guardarConfiguracionSede(session.organizationId, body.data);
    if (!guardada) return apiError(404, "not_found", "Sede no encontrada");
  } else {
    const guardada = await guardarConfiguracionRecepcion(session.organizationId, body.data.horario);
    if (!guardada) return apiError(404, "not_found", "No hay un número de WhatsApp conectado");
  }
  return Response.json({ ok: true });
});
