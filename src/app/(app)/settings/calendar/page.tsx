import { notFound } from "next/navigation";
import { AgendaClient } from "@/components/settings/agenda-client";
import { agendaEnabled } from "@/server/agenda/flag";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AgendaSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["negocio.configurar"] !== "organizacion") notFound();
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return (
    <AgendaClient
      esPropietario={session.role === "owner"}
      profesionales={profesionalesEnabled()}
    />
  );
}
