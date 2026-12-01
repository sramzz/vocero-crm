import { notFound } from "next/navigation";
import { TiktokClient } from "@/components/settings/tiktok-client";
import { isChannelEnabled } from "@/server/channels/enabled";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function TiktokSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["canales.editar"] !== "organizacion") notFound();
  // Sin el canal encendido esta pantalla no existe en esta instancia (ADR-001).
  if (!isChannelEnabled("tiktok")) notFound();
  return <TiktokClient />;
}
