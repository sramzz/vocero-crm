import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { getSessionOrNull } from "@/lib/auth/session";
import { esSoloProfesional } from "@/lib/auth/roles";
import { cuentaPendientesDelMenu } from "@/lib/nav";
import { aparienciaActual } from "@/server/apariencia";
import { getBranding } from "@/server/branding";
import { AppShell } from "@/components/app-shell";
import { resolveCommit } from "@/lib/version";
import { agendaEnabled } from "@/server/agenda/flag";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { vocabularioDelNegocio } from "@/server/vocabulario";
import { enabledChannels } from "@/server/channels/enabled";
import { navKicker } from "@/lib/channels";
import { avisoIaDe } from "@/server/ai/aviso";
import { AvisoIaBanner } from "@/components/avisos/aviso-ia";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const branding = await getBranding(session.organizationId);
  const authSession = await getAuth().api.getSession({
    headers: await headers(),
  });
  // 062 — Para el botón de sol y luna: salta a la pareja del tema actual.
  const { apariencia } = await aparienciaActual(session.organizationId);
  // El agente encendido y sin con qué pensar se ve desde fuera igual que un
  // bot roto. Se resuelve en el servidor y en el layout para que se vea desde
  // CUALQUIER pantalla, no solo desde el panel de un contacto (#85).
  // 075 — La cuenta del doctor no configura la IA: no se le avisa de ella.
  const aviso = esSoloProfesional(session.role) ? null : await avisoIaDe(session.organizationId);
  // 075 — Con la bandera encendida, las palabras del negocio (Doctor,
  // Consultorio…) bajan a las pantallas; apagada, ni se consultan.
  const profesionales = profesionalesEnabled();
  const vocabulario = profesionales
    ? await vocabularioDelNegocio(session.organizationId)
    : undefined;
  // 075 — El contador de pendientes del menú solo existe con el modo encendido
  // (bandera e interruptor) y no para la cuenta del doctor.
  const conPendientes =
    profesionales && cuentaPendientesDelMenu({ modo: true, role: session.role }) && (await modoProfesional(session.organizationId));

  return (
    <AppShell
      branding={branding}
      userName={authSession?.user.name ?? "Usuario"}
      role={session.role}
      apariencia={apariencia}
      // Se resuelve aquí, en el servidor: el cliente no ve `SOURCE_COMMIT`.
      // Baja con su procedencia, para que la insignia no presente como
      // verificado un commit que no salió del build (#50).
      commit={resolveCommit()}
      // Qué módulos opcionales existen se decide en el servidor y baja por
      // prop, igual que los canales de la Bandeja. El nav es un componente de
      // cliente: no puede —ni debe— leer variables de entorno.
      agenda={agendaEnabled()}
      profesionales={profesionales}
      pendientes={conPendientes}
      vocabulario={vocabulario}
      kicker={navKicker([...enabledChannels()])}
      aviso={<AvisoIaBanner aviso={aviso} />}
    >
      {children}
    </AppShell>
  );
}
