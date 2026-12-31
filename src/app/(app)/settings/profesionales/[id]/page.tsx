import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { rutaDeLaSemana } from "@/lib/calendario-disponibilidad";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { buscarProfesional } from "@/server/agenda/profesionales/horario-http";

export const dynamic = "force-dynamic";

/** 081 · H7 — El editor del horario vive en «Disponibilidad»: esta dirección, que puede estar guardada, lleva allí. */
export default async function HorarioProfesionalPage({ params }: { params: Promise<{ id: string }> }) {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puedeConfigurarCatalogo(session)) redirect("/settings");
  const { id } = await params;
  const profesional = await buscarProfesional(session.organizationId, id);
  if (!profesional) notFound();
  redirect(rutaDeLaSemana(id));
}
