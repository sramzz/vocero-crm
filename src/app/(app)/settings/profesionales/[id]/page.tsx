import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { HorarioProfesional } from "@/components/agenda/horario-profesional";
import { getSessionOrNull } from "@/lib/auth/session";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { buscarProfesional } from "@/server/agenda/profesionales/horario-http";

export const dynamic = "force-dynamic";

/** 075 · D1–D4 — El horario y las ausencias de un profesional, desde Ajustes. */
export default async function HorarioProfesionalPage({ params }: { params: Promise<{ id: string }> }) {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puedeConfigurarCatalogo(session)) redirect("/settings");
  const { id } = await params;
  const profesional = await buscarProfesional(session.organizationId, id);
  if (!profesional) notFound();
  return (
    <section className="min-w-0 max-w-3xl space-y-4" aria-labelledby="horario-titulo">
      <div className="space-y-1">
        <Link
          href="/settings/profesionales"
          className="text-sm text-text-2 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          ← Volver
        </Link>
        <h3 id="horario-titulo" className="text-lg font-semibold">{profesional.nombre}</h3>
      </div>
      <HorarioProfesional profesionalId={id} />
    </section>
  );
}
