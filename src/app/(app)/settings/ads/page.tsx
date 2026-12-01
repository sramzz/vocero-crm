import { notFound } from "next/navigation";
import { AdsClient } from "@/components/settings/ads-client";
import { atribucionEnabled } from "@/server/attribution/flag";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdsSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["negocio.configurar"] !== "organizacion") notFound();
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!atribucionEnabled()) notFound();
  return <AdsClient />;
}
