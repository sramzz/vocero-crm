import { redirect } from "next/navigation";
import { destinoDeEntradaProfesional, esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { guideFirst } from "@/server/onboarding/guide";

export const dynamic = "force-dynamic";

/**
 * La raíz decide a dónde se entra (issue #86): mientras falte un paso de la
 * guía de inicio o el agente siga apagado, a `/onboarding`; con todo listo,
 * a la Bandeja como siempre. Sin sesión, `/inbox` manda al login.
 */
export default async function Home() {
  const session = await getSessionOrNull();
  // 075 — La cuenta del doctor no pasa por la guía ni por la Bandeja: entra a
  // su agenda. Las páginas de chats la devuelven aquí, así que esta raíz es la
  // única que decide el destino.
  if (session && esSoloProfesional(session.role)) {
    redirect(destinoDeEntradaProfesional(profesionalesEnabled()));
  }
  if (session && (await guideFirst(session))) redirect("/onboarding");
  redirect("/inbox");
}
