import type { ConnectorId } from "@/lib/agenda-connectors";

/**
 * 015 — El contrato público de un conector de agenda.
 *
 * Deliberadamente pequeño: CUATRO operaciones, medidas del uso real en
 * producción de la integración de Zoom del fork de agencia — ni una más en
 * meses de operación. Ver specs/015-motor-agenda-universal/contracts/conector.md.
 *
 * Lo que NO está aquí y es a propósito: leer disponibilidad ajena (free/busy).
 * La disponibilidad se calcula 100% local, con una query y aritmética; meter al
 * proveedor en ese camino acoplaría su latencia y sus caídas a la pantalla que
 * más se usa. Los compromisos de fuera se reflejan con bloqueos manuales.
 *
 * Reglas que hace cumplir el MOTOR, no cada conector:
 *  1. Los efectos corren DESPUÉS de escribir la verdad en el CRM y son
 *     best-effort: una excepción de aquí jamás revierte ni bloquea la cita.
 *  2. Una cita de prueba del Laboratorio NUNCA llega hasta aquí — la aserción
 *     vive antes de la bifurcación por conector. Un conector no comprueba
 *     `is_test`: no le toca.
 */

export type MeetingRequest = {
  /** "Cita — <nombre del contacto>". */
  topic: string;
  /** Instante UTC ISO-8601 con Z. */
  startUtc: string;
  durationMinutes: number;
  /** Zona IANA del negocio: el proveedor la usa para mostrarla a los suyos. */
  timezone: string;
  /** Descripción visible del evento (la `notes` de la cita). */
  notes?: string;
  /** 069 — ubicación del evento; los conectores sin calendario la ignoran. */
  location?: string;
  /**
   * 069 — identidad idempotente del evento, asignada y persistida por el motor
   * ANTES de llamar al proveedor. Si el proveedor ya tiene un evento con ese
   * id (la respuesta de un intento anterior se perdió), se recupera en vez de
   * duplicarlo. Solo la usa Google.
   */
  eventId?: string;
  /**
   * 069 — ¿pide videollamada? `false` ⇒ el conector no solicita conferencia.
   * Omitido equivale a `true`: es lo que siempre hicieron los conectores.
   */
  includeConference?: boolean;
};

/**
 * Lo que se cambia de una reunión ya creada. 075 — `topic` es opcional: solo
 * llega al reasignar la cita (cambia el profesional o la sala, que van en el
 * título). Si no llega, el conector no toca el título.
 */
export type MeetingUpdate = Pick<
  MeetingRequest,
  "startUtc" | "durationMinutes" | "timezone"
> & { topic?: string };

export type MeetingResult = {
  /** Id de la reunión/evento en el proveedor; null si no genera uno. */
  externalId: string | null;
  /** Lo que se le comparte al cliente; null si este conector no da link. */
  joinUrl: string | null;
};

export type TestConnectionResult =
  | { ok: true; detail?: string }
  | { ok: false; error: string };

export type AgendaConnector<Creds> = {
  id: ConnectorId;
  /** ¿Necesita credenciales guardadas para operar? */
  requiresCredentials: boolean;

  createMeeting(creds: Creds, req: MeetingRequest): Promise<MeetingResult>;

  updateMeeting(
    creds: Creds,
    externalId: string,
    req: MeetingUpdate
  ): Promise<void>;

  /** Idempotente: un 404 del proveedor es éxito (ya no estaba). */
  deleteMeeting(creds: Creds, externalId: string): Promise<void>;

  testConnection(creds: Creds): Promise<TestConnectionResult>;

  /**
   * OPCIONAL: vuelve a leer una reunión ya creada.
   *
   * Existe por los proveedores que generan el enlace de forma asíncrona
   * (Google crea la conferencia en segundo plano y su respuesta inmediata
   * puede venir `pending`). Sin esto, "Reintentar enlace" sobre una cita que ya
   * tiene evento crearía un DUPLICADO en el calendario del dueño.
   *
   * Un conector cuyo enlace llega de inmediato —Zoom— no la necesita.
   */
  refreshMeeting?(creds: Creds, externalId: string): Promise<MeetingResult>;
};

/**
 * Error de un conector. `isAuthError` no es decorativo: cuando es true, el
 * motor marca la credencial como rota y la UI muestra la tarjeta de
 * reconexión. En el fork existe un helper igual que nadie consume y un estado
 * `error` que nunca se escribe — el aviso no llega y el dueño se entera por
 * el cliente que no recibió su link.
 */
export class ConnectorError extends Error {
  readonly connectorId: ConnectorId;
  readonly status: number | null;
  readonly isAuthError: boolean;

  constructor(
    connectorId: ConnectorId,
    message: string,
    opts?: { status?: number | null; isAuthError?: boolean }
  ) {
    super(message);
    this.name = "ConnectorError";
    this.connectorId = connectorId;
    this.status = opts?.status ?? null;
    // Criterio estricto: SOLO 401. El helper del fork trata cualquier 400 como
    // problema de credenciales, y un 400 de validación marcaría la conexión
    // como rota sin estarlo.
    this.isAuthError = opts?.isAuthError ?? opts?.status === 401;
  }
}
