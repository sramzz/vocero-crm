import { notFound, redirect } from "next/navigation";
import { ServiciosClient } from "@/components/agenda/servicios-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { puedeConfigurarCatalogo } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

/** 075 · C3 — Ajustes → Tipos de cita (o como el negocio llame a lo que se agenda). */
export default async function ServiciosPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!profesionalesEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puedeConfigurarCatalogo(session)) redirect("/settings");
  // Los precios van en la moneda del negocio (079).
  const { currency } = await getBranding(session.organizationId);
  return <ServiciosClient moneda={currency} />;
}
