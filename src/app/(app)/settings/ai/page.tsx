import { AiClient } from "@/components/settings/ai-client";
import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AiSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["ia.configurar"] !== "organizacion") notFound();
  return <AiClient />;
}
