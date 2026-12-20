import { redirect } from "next/navigation";
import { InboxClient } from "@/components/inbox/inbox-client";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { CHANNEL_ORDER } from "@/lib/channels";
import { enabledChannels } from "@/server/channels/enabled";
import { listarSedes } from "@/server/equipo/acceso";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default async function InboxPage() {
  // 075 — La cuenta del doctor no ve chats: la raíz decide a dónde va.
  const session = await getSessionOrNull();
  if (esSoloProfesional(session?.role)) redirect("/");

  /**
   * 014 — Qué bandejas existen se decide en el servidor, no mirando los datos.
   * Si se dedujera de las conversaciones cargadas, la marca de canal aparecería
   * y desaparecería sola: una instancia con Instagram encendido pero sin DMs
   * todavía se vería como una instancia de un solo canal, y el primer mensaje
   * repintaría la lista entera.
   */
  const enabled = enabledChannels();
  const channels = CHANNEL_ORDER.filter((c) => enabled.has(c));

  // 026 — Eliminar una conversación es de quien administra el negocio. El
  // servidor lo exige en la ruta; esto solo decide si la opción se enseña.
  const sedes = session ? await listarSedes(session) : [];

  return <InboxClient channels={channels} sedes={sedes}
    agendaActiva={agendaEnabled()}
    todasLasSedes={session?.politica["sedes.leer"] === "organizacion"}
    canDelete={session?.role === "owner"}
    puedeTrasladar={Boolean(session?.politica["tramo.trasladar"])}
    puedeAsignar={Boolean(session?.politica["trabajo.asignar"])}
    puedeEnrutar={Boolean(session?.politica["recepcion.enrutar"])} />;
}
