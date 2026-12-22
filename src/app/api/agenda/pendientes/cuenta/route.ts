import { withAuth } from "@/lib/api";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { contarPendientes } from "@/server/agenda/profesionales/pendientes";

export const dynamic = "force-dynamic";

/** 075 § 2.8 — Cuántos pendientes tiene quien llama: es el número de la barra. */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  return Response.json({ total: await contarPendientes(session) });
});
