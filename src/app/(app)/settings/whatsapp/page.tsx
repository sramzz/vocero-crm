import { WhatsappWizard } from "@/components/settings/whatsapp-wizard";
import { getSessionOrNull } from "@/lib/auth/session";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function WhatsappSettingsPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  return <WhatsappWizard puedeConfigurarRecepcion={session.role === "owner"} />;
}
