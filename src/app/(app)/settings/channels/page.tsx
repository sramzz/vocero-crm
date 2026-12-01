import { notFound } from "next/navigation";
import { ChannelsClient } from "@/components/settings/channels-client";
import { isChannelEnabled } from "@/server/channels/enabled";
import { ZERNIO_CHANNELS } from "@/server/zernio/conexiones";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ChannelsSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["canales.leer"] !== "organizacion") notFound();
  // Con WhatsApp solo esta pantalla no existe en esta instancia (ADR-001).
  if (!ZERNIO_CHANNELS.some((c) => isChannelEnabled(c))) notFound();
  return <ChannelsClient />;
}
