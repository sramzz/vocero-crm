import { redirect } from "next/navigation";
import { TeamClient } from "@/components/settings/team-client";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { listarSedes } from "@/server/equipo/acceso";
import { listarEquipo } from "@/server/equipo/gestion";

export const dynamic = "force-dynamic";

export default async function TeamSettingsPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  // 075 — La cuenta del doctor no ve el equipo: la raíz decide a dónde va.
  if (esSoloProfesional(session.role)) redirect("/");

  const puedeCrear = session.politica["equipo.crear"] === "organizacion";
  const puedeEditar = session.politica["equipo.editar"] === "organizacion";
  const puedeEditarRecepcion = session.politica["recepcion.editar"] === "organizacion";
  const [equipo, sedes] = await Promise.all([
    listarEquipo(session),
    puedeCrear || puedeEditar ? listarSedes(session) : [],
  ]);

  return (
    <TeamClient miembros={equipo.members} sedes={sedes}
      numero={puedeEditarRecepcion ? equipo.numeros?.[0] : undefined}
      puedeCrear={puedeCrear} puedeEditar={puedeEditar} profesionales={profesionalesEnabled()} />
  );
}
