import { TemplatesClient } from "@/components/settings/templates-client";
import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function TemplatesSettingsPage() {
  const session = await getSessionOrNull();
  if (session?.politica["negocio.configurar"] !== "organizacion") notFound();
  return <TemplatesClient />;
}
