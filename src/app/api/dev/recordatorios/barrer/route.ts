import { z } from "zod";
import { parseBody } from "@/lib/api";
import { mockGuard } from "@/lib/dev-guard";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { barrerRecordatorios } from "@/server/recordatorios/barrido";

export const dynamic = "force-dynamic";

const cuerpo = z.object({ ahora: z.iso.datetime({ offset: true }).optional() });

/**
 * 070 — Solo con mocks: el arnés corre un barrido a la hora que quiera sin
 * esperar al worker. 404 en producción y con la agenda apagada.
 */
export async function POST(req: Request) {
  const guard = mockGuard();
  if (guard) return guard;
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, cuerpo);
  if (!body.ok) return body.response;
  const ahora = body.data.ahora ? new Date(body.data.ahora) : new Date();
  return Response.json(await barrerRecordatorios(ahora));
}
