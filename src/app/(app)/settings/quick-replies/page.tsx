import { QuickRepliesClient } from "@/components/settings/quick-replies-client";
import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function QuickRepliesSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["respuestas.editar"] !== "organizacion") notFound();
  return <QuickRepliesClient />;
}
