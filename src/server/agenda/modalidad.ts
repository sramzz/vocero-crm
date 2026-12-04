import { createHash } from "node:crypto";
import { z } from "zod";
import { CONNECTOR_META, type ConnectorId } from "@/lib/agenda-connectors";

/**
 * 069 — Modalidad y detalles de una cita, en UN solo sitio.
 *
 * Lo comparten el alta manual (`POST /api/bookings`) y la del cerebro
 * (`POST /api/bot/bookings`): mismos campos opcionales, misma validación y la
 * misma resolución de «¿con Meet o sin Meet?».
 */

export const MAX_TEXTO_EVENTO = 200;

/** Texto opcional del evento: se recorta, ≤ 200 y vacío ⇒ `null` (se omite). */
const textoEvento = z
  .string()
  .trim()
  .max(MAX_TEXTO_EVENTO)
  .nullish()
  .transform((v) => (v ? v : null));

/**
 * Campos aditivos del contrato de reservas. `includeGoogleMeet` omitido (o
 * `null`) ⇒ rige el valor de la organización; `false` explícito ⇒ sin Meet.
 * Un texto o un número ahí es 422: nunca se interpreta «lo que quiso decir».
 */
export const camposCitaShape = {
  includeGoogleMeet: z.boolean().nullish(),
  title: textoEvento,
  location: textoEvento,
};

export type ModalidadResuelta = {
  /** Modalidad efectiva a guardar en la cita; `null` ⇒ no aplica (no Google). */
  incluyeGoogleMeet: boolean | null;
};

/**
 * Resuelve la modalidad de una cita nueva:
 *  - conector distinto de Google: no hay selector. Una opción explícita (aunque
 *    sea `false`) es un error del llamador; omitida ⇒ `null`.
 *  - Google: la opción explícita (incluido `false`) gana; si se omitió, el
 *    valor vigente de la organización.
 *
 * Devuelve `null` cuando la combinación es inválida (el servicio lo traduce a
 * 422 sin crear nada).
 */
export function resolverModalidad(input: {
  connector: ConnectorId;
  explicita: boolean | null | undefined;
  predeterminadaOrg: boolean;
}): ModalidadResuelta | null {
  const explicita = input.explicita ?? undefined;
  if (input.connector !== "google") {
    if (explicita !== undefined) return null;
    return { incluyeGoogleMeet: null };
  }
  return { incluyeGoogleMeet: explicita ?? input.predeterminadaOrg };
}

/**
 * ¿La cita pidió videollamada? Google: lo que se guardó al crear (una fila
 * anterior sin valor se lee como con Meet, que es lo que siempre hizo). Los
 * demás conectores: lo que prometen por cita.
 */
export function pideVideollamada(
  booking: { connector: string | null; incluyeGoogleMeet: boolean | null },
  connectorActivo: ConnectorId
): boolean {
  const connector = (booking.connector ?? connectorActivo) as ConnectorId;
  if (connector === "google") return booking.incluyeGoogleMeet !== false;
  return CONNECTOR_META[connector]?.perBookingLink ?? false;
}

/**
 * Identidad idempotente del evento de Google, derivada de forma determinista
 * del id de la cita. El hex de sha256 cae dentro del alfabeto base32hex
 * `[a-v0-9]` que exige Google (5–1024 caracteres).
 */
export function eventoIdDeCita(bookingId: string): string {
  return createHash("sha256").update(bookingId).digest("hex");
}
