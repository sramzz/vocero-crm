"use client";

import { useEffect, useState } from "react";
import { dayHeading, hora12, wallClock } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import type { FilaEstadoEnvio } from "@/server/recordatorios/estado";
import type { Booking } from "./booking-look";

/** 070 — Cómo se le explica al personal cada motivo de un recordatorio o aviso. */
const MOTIVO_DE_ENVIO: Record<string, string> = {
  // Omitido al decidirlo.
  superado: "ya salía uno más cercano a la cita",
  cita_cambio: "la cita cambió antes de enviarlo",
  cita_sin_recordatorios: "el paciente no los quiso para esta cita",
  contacto_sin_recordatorios: "el paciente no los quiere",
  sin_conversacion: "la cita no tiene conversación",
  sin_whatsapp: "el paciente no está en WhatsApp",
  sin_identidad: "el contacto no tiene WhatsApp utilizable",
  // Nunca llegó a intentarse.
  recordatorios_apagados: "los recordatorios están apagados",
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
};

const NOMBRE_DEL_AVISO = {
  cancelacion: "Aviso de cancelación",
  reprogramacion: "Aviso de reprogramación",
};

/** «4 dic, 3:00 p. m.», en la hora del negocio. */
function momentoCorto(iso: string, timezone: string): string {
  const { day, minutes } = wallClock(iso, timezone);
  const { day: numero, month } = dayHeading(day);
  return `${numero} ${month}, ${hora12(minutes)}`;
}

function estadoDeEnvio(fila: FilaEstadoEnvio, timezone: string): string {
  const motivo = MOTIVO_DE_ENVIO[fila.motivo ?? ""] ?? "hubo un error al enviarlo";
  switch (fila.estado) {
    case "enviado":
      return `Enviado ${fila.enviadoAt ? momentoCorto(fila.enviadoAt, timezone) : ""}`.trim();
    case "pendiente":
      return "Pendiente";
    case "no_se_enviara":
      return `No se enviará: ${motivo}`;
    case "en_pausa":
      // Si lo que falta es la plantilla, el motivo ya viene escrito del servidor.
      return `En pausa: ${MOTIVO_DE_ENVIO[fila.motivo ?? ""] ?? fila.motivo}`;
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

/** 070 — Los recordatorios y avisos de la cita, una línea cada uno. Solo los trae su detalle. */
export function RecordatoriosDeCita({ booking: b, timezone }: { booking: Booking; timezone: string }) {
  /** `filas: null` = no se pudieron leer. */
  const [leido, setLeido] = useState<{ id: string; filas: FilaEstadoEnvio[] | null } | null>(null);

  // `b` es otro objeto cada vez que el calendario se relee: ahí se ponen al día.
  useEffect(() => {
    let vigente = true;
    void fetch(`/api/bookings/${b.id}`)
      .then(async (res) =>
        res.ok ? ((await res.json()) as { booking: { envios: FilaEstadoEnvio[] } }).booking.envios : null
      )
      .catch(() => null)
      .then((filas) => {
        if (!vigente) return;
        // Un tropiezo al releer no borra lo que ya se veía de esta cita.
        setLeido((antes) => (!filas && antes?.id === b.id ? antes : { id: b.id, filas }));
      });
    return () => {
      vigente = false;
    };
  }, [b]);

  if (leido?.id !== b.id || leido.filas?.length === 0) return null;
  return (
    <section className="border-b p-4" aria-label="Recordatorios">
      <p className="kicker mb-2">Recordatorios</p>
      {leido.filas ? (
        <ul className="space-y-1.5">
          {leido.filas.map((fila) => (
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
      ) : (
        <p className="text-sm text-text-3">No pudimos cargar los recordatorios.</p>
      )}
    </section>
  );
}
