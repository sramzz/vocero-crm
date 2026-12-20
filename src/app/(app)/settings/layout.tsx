import { SettingsNav } from "@/components/settings/settings-nav";
import { filtroDeAmbito } from "@/lib/auth/capacidades";
import { getSessionOrNull } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { agendaEnabled } from "@/server/agenda/flag";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { atribucionEnabled } from "@/server/attribution/flag";
import { isChannelEnabled } from "@/server/channels/enabled";

// La bandera se lee en cada petición: si esto se resolviera al construir, la
// imagen quedaría con la agenda apagada para siempre y encenderla en la
// plataforma no haría nada.
export const dynamic = "force-dynamic";

export default async function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getSessionOrNull();
  const privacidadUrl = getEnv().POLITICA_PRIVACIDAD_URL;
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-[17px] font-bold tracking-tight">Configuración</h2>
        {privacidadUrl && (
          <a className="text-sm text-text-2 underline underline-offset-4" href={privacidadUrl}>
            Política de privacidad
          </a>
        )}
      </header>
      {/* En móvil las pestañas van arriba (en fila), no como columna lateral. */}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <SettingsNav
          agenda={agendaEnabled()}
          atribucion={atribucionEnabled()}
          instagram={isChannelEnabled("instagram")}
          messenger={isChannelEnabled("messenger")}
          tiktok={isChannelEnabled("tiktok")}
          sedes={filtroDeAmbito(session?.politica, "sedes.leer", "sedes") !== "ninguno"}
          profesionales={profesionalesEnabled()}
          role={session?.role}
        />
        <div className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}
