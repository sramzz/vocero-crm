import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { quitarFechas, simularQuitar, type QuitadoFechas } from "@/server/agenda/profesionales/fechas";
import { respuestaDeFechas } from "@/server/agenda/profesionales/fechas-http";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { buscarProfesional } from "@/server/agenda/profesionales/horario-http";

export const dynamic = "force-dynamic";

const ids = z.array(z.string().min(1)).max(60).default([]);
const quitarSchema = z.object({
  profesionalId: z.string().min(1),
  alcance: z.enum(["dia", "serie"]),
  ids,
  ausenciaIds: ids,
  serieId: z.string().min(1).nullish(),
});

/**
 * 078 § 2.4 — Quita fechas sueltas o ausencias de un profesional: las de un día,
 * o las que faltan de una serie. Si deja citas fuera queda en Pendientes. Con
 * `?simular=1` no escribe.
 */
export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, quitarSchema as z.ZodType<z.output<typeof quitarSchema>>);
  if (!body.ok) return body.response;
  const entrada: QuitadoFechas = { ...body.data, serieId: body.data.serieId ?? null };
  if (!(await buscarProfesional(session.organizationId, entrada.profesionalId))) return respuestaDeError("not_found");
  if (new URL(req.url).searchParams.get("simular") === "1") {
    return respuestaDeFechas(await simularQuitar(session, entrada));
  }
  return respuestaDeFechas(await quitarFechas(session, entrada));
});
