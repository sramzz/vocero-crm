import { withAuth } from "@/lib/api";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { listarPendientes } from "@/server/agenda/profesionales/pendientes";

export const dynamic = "force-dynamic";

/**
 * 075 § 2.8 — Los pendientes abiertos que ve quien llama, el más viejo
 * primero, y los dos números de citas por revisar. Cualquier sesión puede
 * pedirlo: lo que ve cada una lo decide `listarPendientes` (el rol
 * `profesional` recibe la lista vacía).
 */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  return Response.json(await listarPendientes(session));
});
