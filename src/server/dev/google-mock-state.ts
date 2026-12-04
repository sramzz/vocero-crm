/**
 * 015 — Estado del mock de Google Calendar (solo entorno de pruebas).
 *
 * Imita la parte que más cuesta creer hasta que se ve: la conferencia de Meet
 * NO viene en la respuesta de crear el evento. Aquí el primer `GET` del evento
 * todavía la da como pendiente y el siguiente ya trae el enlace — así el
 * self-test ejercita el camino real, no uno cómodo.
 */

export type MockEvent = {
  id: string;
  summary: string;
  /** 069 — lo que recibió `events.insert`, para compararlo con lo pedido. */
  description: string | null;
  location: string | null;
  start: string;
  end: string;
  /** El cuerpo trajo `conferenceData.createRequest` Y `conferenceDataVersion=1`. */
  conferenceRequested: boolean;
  conferenceRequestId: string | null;
  /** Hubo invitados (`attendees`) o `sendUpdates`: jamás debe pasar. */
  attendeesPresent: boolean;
  sendUpdates: string | null;
  /** El id lo mandó el cliente (identidad idempotente) y no lo inventó el mock. */
  clientSuppliedId: boolean;
  /** Algún PATCH trajo `conferenceData`: mover no debe pedir otra conferencia. */
  conferenceInPatch: boolean;
  /** Cuántas veces se ha leído: la conferencia "termina" tras la primera. */
  reads: number;
  meetLink: string | null;
  updates: number;
};

type MockState = {
  events: Map<string, MockEvent>;
  deleted: string[];
  nextId: number;
  /** Lecturas que tarda la conferencia en estar lista. */
  conferenceDelayReads: number;
  rechazarCredenciales: boolean;
  /** Intentos de `events.insert` (incluidos los que fallan o chocan). */
  inserts: number;
  conflicts: number;
  /** 069 — inyección de fallos de `events.insert`; cuentan hacia atrás. */
  fallarAntesDeCrear: number;
  perderRespuesta: number;
};

const globalForMock = globalThis as unknown as { __googleMock?: MockState };

export function googleMockState(): MockState {
  if (!globalForMock.__googleMock) {
    globalForMock.__googleMock = {
      events: new Map(),
      deleted: [],
      nextId: 1,
      conferenceDelayReads: 1,
      rechazarCredenciales: false,
      inserts: 0,
      conflicts: 0,
      fallarAntesDeCrear: 0,
      perderRespuesta: 0,
    };
  }
  return globalForMock.__googleMock;
}

export function resetGoogleMock(): void {
  const s = googleMockState();
  s.events.clear();
  s.deleted.length = 0;
  s.nextId = 1;
  s.conferenceDelayReads = 1;
  s.rechazarCredenciales = false;
  s.inserts = 0;
  s.conflicts = 0;
  s.fallarAntesDeCrear = 0;
  s.perderRespuesta = 0;
}

export function googleMockSnapshot() {
  const s = googleMockState();
  return {
    events: [...s.events.values()],
    deleted: [...s.deleted],
    inserts: s.inserts,
    conflicts: s.conflicts,
    fallos: {
      fallarAntesDeCrear: s.fallarAntesDeCrear,
      perderRespuesta: s.perderRespuesta,
    },
  };
}

/**
 * Camino infeliz determinista: un refresh token terminado en `-invalid` hace
 * que Google responda `invalid_grant` — exactamente lo que pasa cuando la app
 * OAuth sigue en modo prueba y caducó a los 7 días.
 */
export function mockRefreshTokenIsBad(body: string): boolean {
  return new URLSearchParams(body).get("refresh_token")?.endsWith("-invalid") ?? true;
}
