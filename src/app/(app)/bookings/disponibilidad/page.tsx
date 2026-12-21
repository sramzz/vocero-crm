import { notFound, redirect } from "next/navigation";
import { CuentaSinVincular } from "@/components/agenda/cuenta-sin-vincular";
import { HorarioProfesional } from "@/components/agenda/horario-profesional";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { perfilDelActor } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

/**
 * 075 · P3 — «Mi disponibilidad»: el mismo editor de horario y ausencias de
 * Ajustes → Doctores (D1–D3), con el horario de la cuenta del doctor y nada más.
 * Lo que no deja citas fuera se aplica al instante; lo que sí, queda como
 * solicitud «Pendiente del supervisor» (S1, S2): lo decide el servidor.
 */
export default async function MiDisponibilidadPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  // Quien administra el catálogo edita los horarios desde Ajustes.
  if (!esSoloProfesional(session.role)) redirect("/settings/profesionales");

  const perfil = await perfilDelActor(session);
  return (
    <div className="h-full min-h-0 overflow-auto">
      <section className="min-w-0 max-w-3xl space-y-4 px-4 py-4 sm:px-6" aria-labelledby="mi-disponibilidad-titulo">
        <h1 id="mi-disponibilidad-titulo" className="text-[17px] font-bold tracking-tight">
          Mi disponibilidad
        </h1>
        {perfil ? <HorarioProfesional profesionalId={perfil.id} /> : <CuentaSinVincular />}
      </section>
    </div>
  );
}
