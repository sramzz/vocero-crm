import { withAuth } from "@/lib/api";
import { perfilDelActor } from "@/server/agenda/profesionales/acceso";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

/**
 * 075 § 2.9 — Quién es quien llama, como profesional: el perfil vinculado a su
 * cuenta, o `null` si no tiene (la cuenta del doctor aún sin vincular, o
 * cualquier otro rol). Lo lee «Mis citas» y «Mi disponibilidad». Solo `id` y
 * `nombre`: lo demás del perfil no sale de aquí.
 */
export const GET = withAuth(async (session) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const perfil = await perfilDelActor(session);
  return Response.json({ profesional: perfil ? { id: perfil.id, nombre: perfil.nombre } : null });
});
