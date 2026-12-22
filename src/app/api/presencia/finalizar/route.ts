import { z } from "zod";
import { apiError, parseBody, noParaProfesional, withAuth } from "@/lib/api";
import { finalizarTurno, prepararFinTurno } from "@/server/trabajo/fin-turno";

export const dynamic = "force-dynamic";

const cuerpo = z.object({
  version: z.string().regex(/^[a-f0-9]{64}$/),
  nuevoResponsable: z.string().trim().min(1).max(200).nullable(),
}).strict();

export const GET = withAuth(async (actor) => {
  const cerrada = noParaProfesional(actor);
  if (cerrada) return cerrada;
  return Response.json(await prepararFinTurno(actor));
});

export const POST = withAuth(async (actor, req: Request) => {
  const cerrada = noParaProfesional(actor);
  if (cerrada) return cerrada;
  const body = await parseBody(req, cuerpo);
  if (!body.ok) return body.response;
  const res = await finalizarTurno(actor, body.data.version, body.data.nuevoResponsable);
  if (res.estado === "ok") return Response.json({ total: res.hilos.length });
  if (res.estado === "cupo") return apiError(409, "sin_cupo", "La persona elegida no tiene cupo para todos tus hilos");
  if (res.estado === "destino") return apiError(409, "destino_invalido", "La persona elegida no puede recibir todos tus hilos");
  return apiError(409, "version_obsoleta", "El trabajo a tu cargo cambió. Revisa de nuevo el cierre del turno.");
});
