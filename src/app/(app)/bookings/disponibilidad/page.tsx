import { notFound, redirect } from "next/navigation";
import { CuentaSinVincular } from "@/components/agenda/cuenta-sin-vincular";
import { DisponibilidadClient } from "@/components/agenda/disponibilidad/disponibilidad-client";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { todayInTz } from "@/lib/time/slots";
import { perfilDelActor, puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

type Params = { profesional?: string; accion?: string };

/**
 * 078 · L1 — «Disponibilidad»: tres meses de un profesional, con sus fechas
 * sueltas, sus ausencias y su horario semanal, que se edita aquí mismo (081). La abre quien configura la agenda;
 * la cuenta del doctor la ve fija en su perfil; los demás vuelven a Citas.
 */
export default async function DisponibilidadPage({ searchParams }: { searchParams: Promise<Params> }) {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const cuentaDelDoctor = esSoloProfesional(session.role);
  if (!cuentaDelDoctor && !puedeConfigurarCatalogo(session)) redirect("/bookings");
  const perfil = cuentaDelDoctor ? await perfilDelActor(session) : null;
  if (cuentaDelDoctor && !perfil) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <CuentaSinVincular />
      </div>
    );
  }

  const [params, settings] = await Promise.all([searchParams, getSettings(session.organizationId)]);
  return (
    <DisponibilidadClient
      hoy={todayInTz(new Date(), settings.timezone)}
      profesionalInicial={perfil?.id ?? params.profesional ?? null}
      fijo={cuentaDelDoctor}
      abrirNoAtiende={params.accion === "no-atiende"}
      abrirSemana={params.accion === "semana"}
    />
  );
}
