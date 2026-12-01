import { redirect } from "next/navigation";
import { TeamClient } from "@/components/settings/team-client";
import { TurnoPresencia } from "@/components/settings/turno-presencia";
import { getSessionOrNull } from "@/lib/auth/session";
import { listarSedes } from "@/server/equipo/acceso";
import { listarEquipo } from "@/server/equipo/gestion";

export const dynamic = "force-dynamic";

export default async function TeamSettingsPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const puedeCrear = session.politica["equipo.crear"] === "organizacion";
  const puedeEditar = session.politica["equipo.editar"] === "organizacion";
  const puedeEditarRecepcion = session.politica["recepcion.editar"] === "organizacion";
  const [equipo, sedes] = await Promise.all([
    listarEquipo(session),
    puedeCrear || puedeEditar ? listarSedes(session) : [],
  ]);

  return (
    <div className="space-y-6">
      <TurnoPresencia />
      <TeamClient miembros={equipo.members} sedes={sedes}
        numero={puedeEditarRecepcion ? equipo.numeros?.[0] : undefined}
        puedeCrear={puedeCrear} puedeEditar={puedeEditar} />
    </div>
  );
}
