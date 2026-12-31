import { notFound, redirect } from "next/navigation";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { rutaDeLaSemana } from "@/lib/calendario-disponibilidad";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

/**
 * 081 · H7 — La cuenta del doctor edita su semana en la hoja de «Disponibilidad»:
 * esta dirección, que puede estar guardada, lleva allí. La página de destino
 * resuelve de quién es la cuenta.
 */
export default async function HorarioDeLaSemanaPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  // Quien administra el catálogo llega a los horarios desde la lista de Ajustes.
  if (!esSoloProfesional(session.role)) redirect("/settings/profesionales");
  redirect(rutaDeLaSemana());
}
