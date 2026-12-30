import { notFound, redirect } from "next/navigation";
import { BookingsClient } from "@/components/bookings/bookings-client";
import { MisCitas } from "@/components/bookings/mis-citas";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { clampListTo, isCalendarView, isIsoDate } from "@/lib/time/calendar";
import { todayInTz } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { puedeConfigurarCatalogo, sedesConCapacidad } from "@/server/agenda/profesionales/acceso";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { getSettings } from "@/server/agenda/settings";
import { getBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

type Params = { vista?: string; fecha?: string; desde?: string; hasta?: string; pendientes?: string };

/**
 * 215 — Citas en calendario. La vista y la fecha viven en la URL
 * (`?vista=semana&fecha=2026-09-18`, o `desde`/`hasta` en la Lista) para que
 * recargar o compartir el enlace abra en el mismo sitio.
 *
 * "Hoy" se decide aquí, en la zona del NEGOCIO: el navegador de quien mira
 * puede estar en otra.
 */
export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const settings = await getSettings(session.organizationId);

  // 075 — la cuenta del doctor no ve el calendario del negocio: ve «Mis citas».
  // Sin la bandera no hay agenda propia a la que mandarla (el menú tampoco la
  // ofrece): cae en su cuenta, como desde la raíz.
  if (esSoloProfesional(session.role)) {
    if (!profesionalesEnabled()) redirect("/settings/account");
    return <MisCitas hoy={todayInTz(new Date(), settings.timezone)} timezone={settings.timezone} />;
  }

  const params = await searchParams;
  const view = isCalendarView(params.vista) ? params.vista : null;
  const listFrom = isIsoDate(params.desde) ? params.desde : null;
  const date =
    view === "lista" && listFrom
      ? listFrom
      : isIsoDate(params.fecha)
        ? params.fecha
        : todayInTz(new Date(), settings.timezone);

  // 075 — quién puede bloquear qué: solo se consulta con el modo encendido; con
  // el modo apagado, «Bloquear horario» es el de siempre (el servidor responde).
  const porProfesional = await modoProfesional(session.organizationId, settings);
  const sedesQueConfigura = porProfesional
    ? await sedesConCapacidad(session, "agenda.configurar")
    : [];
  // 078 — la vista «Disponibilidad» existe con la bandera, aunque el modo aún no esté encendido.
  const conDisponibilidad = profesionalesEnabled() && puedeConfigurarCatalogo(session);

  // 080 — la moneda del negocio, para el precio del tipo de cita en «Agendar cita».
  const { currency } = await getBranding(session.organizationId);

  return (
    <BookingsClient
      initialView={view}
      initialDate={date}
      initialListTo={
        view === "lista" && isIsoDate(params.hasta)
          ? clampListTo(date, params.hasta)
          : null
      }
      timezone={settings.timezone}
      weeklyHours={settings.weeklyHours}
      modoProfesional={porProfesional}
      esPropietario={session.role === "owner"}
      sedesQueConfigura={sedesQueConfigura}
      conDisponibilidad={conDisponibilidad}
      abrirPendientes={params.pendientes === "1"}
      moneda={currency}
    />
  );
}
