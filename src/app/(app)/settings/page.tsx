import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";

export default async function SettingsPage() {
  const session = await getSessionOrNull();
  redirect(session?.politica["canales.leer"] === "organizacion" ? "/settings/whatsapp" : "/settings/appearance");
}
