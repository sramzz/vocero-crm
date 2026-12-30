import { notFound, redirect } from "next/navigation";
import { ProfesionalesClient } from "@/components/agenda/profesionales-client";
import { tieneCapacidad } from "@/lib/auth/capacidades";
import { getSessionOrNull } from "@/lib/auth/session";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

/** 075 · C1 — Ajustes → Doctores (o como el negocio llame a quien atiende). */
export default async function ProfesionalesPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puedeConfigurarCatalogo(session)) redirect("/settings");
  // Vincular la cuenta es de quien edita el equipo (el propietario).
  return (
    <ProfesionalesClient
      puedeVincular={tieneCapacidad(session.role, "equipo.editar")}
      regla={(await getSettings(session.organizationId)).reglaProfesional}
    />
  );
}
