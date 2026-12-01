import { apiError, parseBody, withAuth } from "@/lib/api";
import { cambioTrabajoSchema, candidatosDeTrabajo, operarTrabajo } from "@/server/trabajo/operar";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
export const GET = withAuth(async (actor, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const candidatos = await candidatosDeTrabajo(actor, id);
  if (!candidatos) return apiError(404, "not_found", "Conversación no encontrada");
  return Response.json({ candidatos });
});

export const POST = withAuth(async (actor, req: Request, ctx: Params) => {
  const body = await parseBody(req, cambioTrabajoSchema);
  if (!body.ok) return body.response;
  const { id } = await ctx.params;
  const resultado = await operarTrabajo(actor, id, body.data);
  switch (resultado.estado) {
    case "ok":
      return Response.json({ version: resultado.trabajo.version });
    case "not_found":
      return apiError(404, "not_found", "Conversación no encontrada");
    case "forbidden":
      return apiError(403, "forbidden", "No puedes cambiar quién atiende esta conversación");
    case "version_obsoleta":
      return apiError(409, resultado.estado, "Otra persona cambió la atención. Vuelve a abrir el hilo.");
    case "destino_invalido":
      return apiError(409, resultado.estado, "La persona elegida no puede atender esta conversación");
    case "sin_cupo":
      return apiError(409, resultado.estado, "La persona elegida no tiene cupo");
    case "fuera_de_linea":
      return apiError(409, resultado.estado, "La persona elegida está fuera de línea");
  }
});
