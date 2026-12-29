import { BookingError, type BookingResult } from "@/server/agenda/service";

/**
 * 015 — La traducción entre el dominio y HTTP, en un solo sitio.
 *
 * Vive aquí y no dentro de los `route.ts` por dos razones: Next solo admite
 * handlers como exports de una ruta (así que no serían testeables), y porque
 * los códigos y la FORMA del error son contrato observable, no un detalle.
 *
 * Las dos lecciones que costaron caro en producción y que este módulo fija:
 *  - Crear responde **201**, no 200. Un cliente que validaba `=== 200` dejó a
 *    todos los leads sin agendar durante horas, y los mocks no lo vieron
 *    porque respondían 200.
 *  - El error va ANIDADO (`{"error":{"code":…}}`) con `slots` como HERMANO. Un
 *    mock con la forma plana escondió el camino de re-oferta durante semanas:
 *    todo 409 se leía como conflicto genérico y las alternativas nunca se
 *    ofrecían.
 */

export type BookingPayload = {
  bookingId: string;
  meetingLink: string | null;
  linkPending: boolean;
  /** 069 — el evento de Calendar quedó por crear: reintentar desde Citas. */
  calendarSyncPending: boolean;
  /** 069 — modalidad efectiva guardada (Google); null si no aplica. */
  includeGoogleMeet: boolean | null;
  label: string;
  /**
   * 075 — solo cuando la cita tiene profesional: con quién, qué y dónde. Sin
   * profesional (la agenda de hoy, o una cita de antes) las tres llaves FALTAN:
   * ni `null` ni vacías.
   */
  agenda?: { id: string; name: string };
  servicio?: { id: string; name: string };
  lugar?: { name: string; address: string | null; mapsUrl: string | null };
};

export function bookingPayload(result: BookingResult): BookingPayload {
  return {
    bookingId: result.booking.id,
    meetingLink: result.meetingLink,
    /**
     * true ⇒ la cita EXISTE pero el proveedor aún no entregó el enlace.
     * Confirma la cita y di que el enlace llega luego; no prometas uno que no
     * tienes.
     */
    linkPending: result.linkPending,
    calendarSyncPending: result.booking.calendarSyncPending,
    includeGoogleMeet: result.booking.incluyeGoogleMeet,
    label: result.label,
    ...(result.recursos ?? {}),
  };
}

export function bookingErrorStatus(code: BookingError["code"]): number {
  switch (code) {
    case "not_found":
      return 404;
    case "invalid":
      return 422;
    case "slot_taken":
    case "slot_not_offered":
    case "servicio_distinto":
      return 409;
  }
}

/**
 * Traduce un `BookingError` al sobre estándar. Cualquier otro error se relanza.
 * `slots` sustituye a las horas del error cuando quien responde las presenta
 * distinto (075: la superficie del cerebro).
 */
export function bookingErrorResponse(err: unknown, slots?: unknown[]): Response {
  if (!(err instanceof BookingError)) throw err;
  const code = err.code === "invalid" ? "invalid_body" : err.code;
  return Response.json(
    { error: { code, message: err.message }, slots: slots ?? err.slots },
    { status: bookingErrorStatus(err.code) }
  );
}
