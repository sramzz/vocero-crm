import { redirect } from "next/navigation";
import { ContactsClient } from "@/components/contacts/contacts-client";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  // 075 — La cuenta del doctor no ve contactos: la raíz decide a dónde va.
  const session = await getSessionOrNull();
  if (esSoloProfesional(session?.role)) redirect("/");
  return <ContactsClient />;
}
