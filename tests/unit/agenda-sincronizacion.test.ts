import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectorError } from "@/server/agenda/connectors/types";

/**
 * 069 (C02a, C04a, C04c, C06b) — El motor separa tres estados que antes eran
 * uno: «falta el evento de Calendar» (`calendarSyncPending`), «falta el enlace
 * de Meet» (`linkPending`) y «falta avisar al cliente» (`linkNeedsDelivery`).
 * Una cita sin Meet puede faltar de sincronizar, pero jamás tiene enlace
 * pendiente; y reintentar reutiliza la identidad del evento.
 */

const SLOT = "2026-08-05T15:00:00.000Z";

const settings = {
  weeklyHours: { wed: [{ start: "09:00", end: "18:00" }] },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "google" as const,
  meetingLink: null,
  googleMeetPorDefecto: true,
};

const createMeeting = vi.fn();
const refreshMeeting = vi.fn();
const updateMeeting = vi.fn(async () => {});
const deleteMeeting = vi.fn(async () => {});
const bindConnector = vi.fn(async () => ({
  id: "google",
  createMeeting,
  refreshMeeting,
  updateMeeting,
  deleteMeeting,
  testConnection: async () => ({ ok: true }),
}));

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => settings }));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async () => ({ startUtc: SLOT, endUtc: "…", label: "mié 5 ago, 09:00" }),
  computeAvailability: async () => [],
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/offers")>();
  return {
    ...original,
    getOffers: async () => [{ startUtc: SLOT, label: "mié 5 ago, 09:00" }],
    replaceOffers: async () => {},
    clearOffers: async () => {},
  };
});
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector,
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
// 070: cuál sede toca se prueba aparte; aquí solo importa el título del evento.
const sedes = vi.hoisted(() => ({
  resuelta: null as string | null,
  activas: [] as { id: string; nombre: string; predeterminada: boolean }[],
}));
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => sedes.resuelta,
  sedesActivas: async () => sedes.activas,
}));

const selectRows: unknown[][] = [];
let lastInsert: Record<string, unknown> | null = null;
/** Lo que devolvería la fila antes del UPDATE de la entrega. */
let filaBloqueada: Record<string, unknown> | null = null;
const updates: Record<string, unknown>[] = [];

function chain(rows: unknown[]) {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "where", "orderBy", "leftJoin"]) c[m] = () => c;
  c.limit = () => Promise.resolve(rows);
  return c;
}

const actualiza = () => ({
  set: (v: Record<string, unknown>) => ({
    where: () => ({
      returning: () => {
        updates.push(v);
        return Promise.resolve([{ ...(lastInsert ?? filaBloqueada ?? {}), scheduledAt: new Date(SLOT), ...v }]);
      },
    }),
  }),
});

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    select: () => chain(selectRows.shift() ?? []),
    insert: () => ({
      values: (v: Record<string, unknown>) => ({
        returning: () => {
          lastInsert = v;
          return Promise.resolve([
            { ...v, scheduledAt: new Date(SLOT), externalRef: null, meetingLink: null, linkPending: false, linkNeedsDelivery: false },
          ]);
        },
      }),
    }),
    update: actualiza,
    transaction: async (cb: (tx: unknown) => unknown) =>
      cb({
        select: () => ({ from: () => ({ where: () => ({ for: () => Promise.resolve(filaBloqueada ? [filaBloqueada] : []) }) }) }),
        update: actualiza,
      }),
  }),
  schema: {
    booking: {},
    conversation: { organizationId: "organizationId", id: "id" },
    contact: { organizationId: "organizationId", id: "id", name: "name" },
    sede: { organizationId: "organizationId", id: "id", nombre: "nombre" },
    lead: { organizationId: "organizationId", contactId: "contactId" },
    pipelineStage: { organizationId: "organizationId" },
    offeredSlot: {},
  },
}));

async function agendar(extra: Record<string, unknown> = {}, lecturasDeLaEntrega: unknown[][] = []) {
  const { createSessionBooking } = await import("@/server/agenda/service");
  selectRows.push([{ contactId: "ct_1", isTest: false }]); // conversación
  selectRows.push([{ name: "Ana" }]); // contacto
  selectRows.push([]); // sin lead
  selectRows.push(...lecturasDeLaEntrega);
  return createSessionBooking({
    organizationId: "org_1",
    conversationId: "cv_1",
    startUtc: SLOT,
    source: "ai",
    requireOffer: true,
    ...extra,
  });
}

beforeEach(() => {
  selectRows.length = 0;
  lastInsert = null;
  filaBloqueada = null;
  updates.length = 0;
  createMeeting.mockReset();
  refreshMeeting.mockReset();
  updateMeeting.mockClear();
  deleteMeeting.mockClear();
  settings.connector = "google";
  settings.googleMeetPorDefecto = true;
  sedes.resuelta = null;
  sedes.activas = [];
});

describe("alta: modalidad, detalles e identidad del evento", () => {
  it("guarda modalidad efectiva, título y ubicación, y asigna el id del evento ANTES de llamar a Google", async () => {
    createMeeting.mockResolvedValue({ externalId: "x", joinUrl: null });
    await agendar({ includeGoogleMeet: false, title: "Control", location: "Consultorio 2", notes: "Traer documento" });
    expect(lastInsert).toMatchObject({
      incluyeGoogleMeet: false,
      titulo: "Control",
      ubicacion: "Consultorio 2",
      notes: "Traer documento",
      calendarSyncPending: true, // nace por sincronizar; la entrega lo apaga
    });
    expect(String(lastInsert?.externalEventId)).toMatch(/^[a-v0-9]{5,1024}$/);
  });

  it("omitida la opción rige el valor de la organización; explícita (incluso false) gana", async () => {
    createMeeting.mockResolvedValue({ externalId: "x", joinUrl: null });
    settings.googleMeetPorDefecto = false;
    await agendar();
    expect(lastInsert?.incluyeGoogleMeet).toBe(false);
    await agendar({ includeGoogleMeet: true });
    expect(lastInsert?.incluyeGoogleMeet).toBe(true);
    settings.googleMeetPorDefecto = true;
    await agendar({ includeGoogleMeet: false });
    expect(lastInsert?.incluyeGoogleMeet).toBe(false);
  });

  it("opción Meet explícita con un conector no Google ⇒ invalid, sin tocar nada", async () => {
    settings.connector = "zoom" as never;
    await expect(agendar({ includeGoogleMeet: true })).rejects.toMatchObject({ code: "invalid" });
    expect(lastInsert).toBeNull();
    expect(createMeeting).not.toHaveBeenCalled();
  });

  it("Zoom: sin modalidad, sin id de evento, sin sincronización de Calendar", async () => {
    settings.connector = "zoom" as never;
    createMeeting.mockResolvedValue({ externalId: "z1", joinUrl: "https://zoom.test/j/1" });
    await agendar();
    expect(lastInsert).toMatchObject({ incluyeGoogleMeet: null, calendarSyncPending: false, externalEventId: null });
  });
});

describe("entrega a Calendar", () => {
  it("SIN Meet y Google responde bien: sincronizada, sin enlace, sin entrega pendiente", async () => {
    createMeeting.mockResolvedValue({ externalId: "evt_1", joinUrl: null });
    const r = await agendar({ includeGoogleMeet: false, title: "Control", location: "Consultorio 2" });
    expect(createMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: "Control",
        location: "Consultorio 2",
        includeConference: false,
        eventId: lastInsert?.externalEventId,
      })
    );
    expect(updates.at(-1)).toMatchObject({
      externalRef: "evt_1",
      meetingLink: null,
      linkPending: false,
      calendarSyncPending: false,
    });
    expect(r.linkPending).toBe(false);
  });

  it("título vacío usa «Cita — nombre»", async () => {
    createMeeting.mockResolvedValue({ externalId: "evt_1", joinUrl: null });
    await agendar({ includeGoogleMeet: false, title: null });
    expect(createMeeting).toHaveBeenCalledWith(expect.objectContaining({ topic: "Cita — Ana" }));
  });

  it.each([
    ["con dos sedes activas el evento dice la de la cita", 2, "Cita — Ana · Norte"],
    ["con una sola sede activa el título no cambia", 1, "Cita — Ana"],
  ])("070: %s", async (_caso, cuantas, titulo) => {
    createMeeting.mockResolvedValue({ externalId: "evt_1", joinUrl: null });
    sedes.resuelta = "sede_norte";
    sedes.activas = [
      { id: "sede_norte", nombre: "Norte", predeterminada: true },
      { id: "sede_centro", nombre: "Centro", predeterminada: false },
    ].slice(0, cuantas);
    await agendar({ includeGoogleMeet: false }, [[{ nombre: "Norte" }]]); // la sede de la cita
    expect(createMeeting).toHaveBeenCalledWith(expect.objectContaining({ topic: titulo }));
  });

  it("SIN Meet y Google falla: la cita existe, falta sincronizar y NO hay enlace pendiente", async () => {
    createMeeting.mockRejectedValue(new ConnectorError("google", "boom", { status: 500 }));
    const r = await agendar({ includeGoogleMeet: false });
    expect(r.booking).toBeTruthy();
    expect(updates.at(-1)).toMatchObject({ calendarSyncPending: true, linkPending: false, meetingLink: null });
    expect(r.linkPending).toBe(false);
  });

  it("CON Meet y Google falla: faltan las dos cosas, independientes", async () => {
    createMeeting.mockRejectedValue(new ConnectorError("google", "boom", { status: 500 }));
    await agendar({ includeGoogleMeet: true });
    expect(updates.at(-1)).toMatchObject({ calendarSyncPending: true, linkPending: true });
  });

  it("CON Meet, evento creado y enlace aún pendiente: sincronizada, enlace pendiente", async () => {
    createMeeting.mockResolvedValue({ externalId: "evt_1", joinUrl: null });
    await agendar({ includeGoogleMeet: true });
    expect(createMeeting).toHaveBeenCalledWith(expect.objectContaining({ includeConference: true }));
    expect(updates.at(-1)).toMatchObject({ calendarSyncPending: false, linkPending: true });
  });
});

describe("reintento idempotente (C04c / C06b)", () => {
  const base = {
    id: "booking_1",
    organizationId: "org_1",
    contactId: "ct_1",
    status: "agendada",
    isTest: false,
    connector: "google",
    scheduledAt: new Date(SLOT),
    durationMinutes: 30,
    titulo: null,
    ubicacion: "Consultorio 2",
    notes: null,
    incluyeGoogleMeet: false,
    externalEventId: "abcdef0123",
    externalRef: null,
    meetingLink: null,
    linkPending: false,
    linkNeedsDelivery: false,
    calendarSyncPending: true,
  };

  it("reutiliza el id persistido: dos reintentos no son dos eventos distintos", async () => {
    const { retryCalendarSync } = await import("@/server/agenda/service");
    createMeeting.mockRejectedValueOnce(new ConnectorError("google", "timeout"));
    createMeeting.mockResolvedValueOnce({ externalId: "abcdef0123", joinUrl: null });
    filaBloqueada = { ...base };
    selectRows.push([{ name: "Ana" }], [{ name: "Ana" }]);

    await retryCalendarSync({ organizationId: "org_1", bookingId: "booking_1" });
    expect(updates.at(-1)).toMatchObject({ calendarSyncPending: true }); // sigue pendiente

    await retryCalendarSync({ organizationId: "org_1", bookingId: "booking_1" });
    expect(updates.at(-1)).toMatchObject({
      externalRef: "abcdef0123",
      calendarSyncPending: false,
      linkPending: false,
      meetingLink: null,
    });
    for (const [req] of createMeeting.mock.calls) {
      expect(req).toMatchObject({ eventId: "abcdef0123", includeConference: false });
    }
  });

  it("una cita ya sincronizada no es reintentable; una cancelada tampoco", async () => {
    const { retryCalendarSync } = await import("@/server/agenda/service");
    filaBloqueada = { ...base, calendarSyncPending: false, externalRef: "abcdef0123" };
    await expect(retryCalendarSync({ organizationId: "org_1", bookingId: "booking_1" })).rejects.toMatchObject({
      code: "invalid",
    });
    filaBloqueada = { ...base, status: "cancelada" };
    await expect(retryCalendarSync({ organizationId: "org_1", bookingId: "booking_1" })).rejects.toMatchObject({
      code: "invalid",
    });
    expect(createMeeting).not.toHaveBeenCalled();
  });

  it("«Enviar enlace» nunca aplica: una sin Meet sincronizada queda sin entrega pendiente", async () => {
    const { retryCalendarSync } = await import("@/server/agenda/service");
    createMeeting.mockResolvedValue({ externalId: "abcdef0123", joinUrl: null });
    filaBloqueada = { ...base };
    selectRows.push([{ name: "Ana" }]);
    const r = await retryCalendarSync({ organizationId: "org_1", bookingId: "booking_1" });
    expect(r.linkPending).toBe(false);
  });
});

describe("reprogramar y cancelar conservan la identidad del evento", () => {
  const sincronizada = {
    id: "booking_1",
    organizationId: "org_1",
    status: "agendada",
    isTest: false,
    connector: "google",
    scheduledAt: new Date(SLOT),
    durationMinutes: 30,
    incluyeGoogleMeet: false,
    externalEventId: "abcdef0123",
    externalRef: "abcdef0123",
    calendarSyncPending: false,
    linkPending: false,
    meetingLink: null,
  };

  it("mover parcha el MISMO evento y no crea otro", async () => {
    const { rescheduleBooking } = await import("@/server/agenda/service");
    selectRows.push([sincronizada]);
    lastInsert = null;
    filaBloqueada = sincronizada;
    await rescheduleBooking({ organizationId: "org_1", bookingId: "booking_1", startUtc: SLOT });
    expect(updateMeeting).toHaveBeenCalledWith("abcdef0123", expect.objectContaining({ startUtc: SLOT }));
    expect(createMeeting).not.toHaveBeenCalled();
  });

  it("cancelar borra el mismo evento; con el evento aún por confirmar borra su id idempotente", async () => {
    const { cancelBooking } = await import("@/server/agenda/service");
    selectRows.push([sincronizada]);
    await cancelBooking({ organizationId: "org_1", bookingId: "booking_1" });
    expect(deleteMeeting).toHaveBeenCalledWith("abcdef0123");

    deleteMeeting.mockClear();
    selectRows.push([{ ...sincronizada, externalRef: null, calendarSyncPending: true }]);
    await cancelBooking({ organizationId: "org_1", bookingId: "booking_1" });
    expect(deleteMeeting).toHaveBeenCalledWith("abcdef0123");
  });
});
