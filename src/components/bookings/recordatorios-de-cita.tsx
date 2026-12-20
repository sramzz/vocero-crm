"use client";

import { useEffect, useState } from "react";
import { dayHeading, hora12, wallClock } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import type { EnviosDeCita, FilaEstadoEnvio } from "@/server/recordatorios/estado";
import type { MotivoDeAviso, MotivoOmision } from "@/server/recordatorios/tipos";
import type { Booking } from "./booking-look";

/** 070 — Cómo se le explica al personal cada motivo de un recordatorio o aviso. */
export const MOTIVO_DE_ENVIO: Record<string, string> = {
  // Omitido al decidirlo.
  superado: "ya salía uno más cercano a la cita",
  cita_cambio: "la cita cambió antes de enviarlo",
  cita_sin_recordatorios: "el paciente no los quiso para esta cita",
  contacto_sin_recordatorios: "el paciente no los quiere",
  sin_conversacion: "la cita no tiene conversación",
  sin_whatsapp: "el paciente no está en WhatsApp",
  sin_identidad: "el contacto no tiene WhatsApp utilizable",
  plantilla_no_lista: "la plantilla del aviso no está lista (revísala en Ajustes → Agenda)",
  // El aviso de un cambio, sin llegar a enviarlo.
  cita_de_prueba: "es una cita del Laboratorio",
  ya_avisado: "ya se le había avisado de este horario",
  aviso_ya_intentado: "ya se había intentado uno para este horario",
  // Nunca llegó a intentarse.
  al_agendar: "ya había pasado al agendar",
  antes_de_activar: "ya había pasado al activar los recordatorios",
  cita_empezada: "la cita ya empezó",
  // Falló al enviarlo.
  not_connected: "WhatsApp estaba desconectado",
  reconnect_required: "WhatsApp estaba desconectado",
  sin_reintento: "WhatsApp estaba desconectado",
  meta_error: "Meta lo rechazó",
  invalid: "la plantilla no está aprobada o le faltan datos",
  not_found: "no se encontró la plantilla o la conversación",
  sandbox_violation: "es una conversación de prueba",
  meta_unavailable: "Meta no confirmó si llegó",
  sin_confirmacion: "Meta no confirmó si llegó",
  error_desconocido: "hubo un error al enviarlo",
} satisfies Record<MotivoOmision | MotivoDeAviso, string> & Record<string, string>;

const NOMBRE_DEL_AVISO = {
  cancelacion: "Aviso de cancelación",
  reprogramacion: "Aviso de reprogramación",
  cambio_profesional: "Aviso de cambio de profesional",
};

export function motivoDeEnvio(motivo: string | null | undefined): string {
  return MOTIVO_DE_ENVIO[motivo ?? ""] ?? "hubo un error al enviarlo";
}

/** «4 dic, 3:00 p. m.», en la hora del negocio. */
function momentoCorto(iso: string, timezone: string): string {
  const { day, minutes } = wallClock(iso, timezone);
  const { day: numero, month } = dayHeading(day);
  return `${numero} ${month}, ${hora12(minutes)}`;
}

function estadoDeEnvio(fila: FilaEstadoEnvio, timezone: string): string {
  const motivo = motivoDeEnvio(fila.motivo);
  switch (fila.estado) {
    case "enviado":
      return `Enviado ${fila.enviadoAt ? momentoCorto(fila.enviadoAt, timezone) : ""}`.trim();
    case "pendiente":
      return "Pendiente";
    case "no_se_enviara":
      return `No se enviará: ${motivo}`;
    case "en_pausa":
      // Lo que le falta a la plantilla ya viene escrito del servidor.
      return `En pausa: ${fila.motivo}`;
    case "enviando":
      return "Enviando…";
    case "incierto":
      return "Incierto: Meta no confirmó";
    case "omitido":
      return `Omitido: ${motivo}`;
    case "fallido":
    case "ya_pasado":
      return `No se envió: ${motivo}`;
    case "reintentar":
      return fila.motivo === "sin_reintento"
        ? `No salió: ${motivo}`
        : "Pendiente: WhatsApp desconectado, se reintenta";
  }
}

/**
 * 070 — Los recordatorios y avisos de la cita, una línea cada uno. Solo los trae
 * su detalle. Con los recordatorios apagados lo dice una vez, y debajo queda lo
 * que de verdad pasó.
 */
export function RecordatoriosDeCita({ booking: b, timezone }: { booking: Booking; timezone: string }) {
  /** `detalle: null` = no se pudo leer. */
  const [leido, setLeido] = useState<{ id: string; detalle: EnviosDeCita | null } | null>(null);

  // `b` es otro objeto cada vez que el calendario se relee: ahí se ponen al día.
  useEffect(() => {
    let vigente = true;
    void fetch(`/api/bookings/${b.id}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { booking: EnviosDeCita }).booking : null))
      .catch(() => null)
      .then((detalle) => {
        if (!vigente) return;
        // Un tropiezo al releer no borra lo que ya se veía de esta cita.
        setLeido((antes) => (!detalle && antes?.id === b.id ? antes : { id: b.id, detalle }));
      });
    return () => {
      vigente = false;
    };
  }, [b]);

  if (leido?.id !== b.id) return null;
  const { detalle } = leido;
  // Que están apagados solo le importa a una cita real que todavía puede recibirlos.
  const avisaApagados =
    detalle !== null &&
    !detalle.recordatoriosActivos &&
    b.status === "agendada" &&
    !b.isTest &&
    Date.parse(b.scheduledAtUtc) > Date.now();
  // Sin nada que contar, la sección sobra.
  if (detalle && !avisaApagados && detalle.envios.length === 0) return null;
  return (
    <section className="border-b p-4" aria-label="Recordatorios">
      <p className="kicker mb-2">Recordatorios</p>
      {!detalle && <p className="text-sm text-text-3">No pudimos cargar los recordatorios.</p>}
      {avisaApagados && <p className="text-sm text-text-2">Los recordatorios están apagados</p>}
      {detalle && detalle.envios.length > 0 && (
        <ul className={cn("space-y-1.5", avisaApagados && "mt-1.5")}>
          {detalle.envios.map((fila) => (
            <li
              key={`${fila.tipo} ${fila.minutosAntes} ${fila.horario}`}
              className={cn(
                "text-sm",
                ["fallido", "incierto", "reintentar"].includes(fila.estado) ? "text-warning-text" : "text-text-2"
              )}
            >
              {[
                fila.tipo === "recordatorio" ? `${fila.antes} antes` : NOMBRE_DEL_AVISO[fila.tipo],
                estadoDeEnvio(fila, timezone),
                fila.actorNombre && `por ${fila.actorNombre}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
