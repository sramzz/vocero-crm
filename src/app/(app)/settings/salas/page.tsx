import { notFound, redirect } from "next/navigation";
import { SalasClient } from "@/components/agenda/salas-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";

export const dynamic = "force-dynamic";

/** 075 · C2 — Ajustes → Consultorios (o como el negocio llame al lugar). */
export default async function SalasPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puedeConfigurarCatalogo(session)) redirect("/settings");
  return <SalasClient />;
}
