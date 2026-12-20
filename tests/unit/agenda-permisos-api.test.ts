import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  agendaOn: true,
  puedeOperarContacto: true,
  puedeOperarConversacion: true,
  puedeOperarCita: true,
  citaVisible: false,
  actor: {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "owner",
    politica: { "tramo.leer": "organizacion" },
  },
  llamadas: [] as string[],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => state.actor,
  getSessionOrNull: async () => state.actor,
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => state.agendaOn,
  agendaDisabledResponse: () => Response.json({ error: { code: "not_found" } }, { status: 404 }),
}));

// 075 — esta prueba fija la agenda de hoy: la bandera `PROFESIONALES` se simula
// apagada, así pasa igual aunque el entorno la traiga encendida. Con la bandera
// encendida, la ruta se prueba en `profesionales-patch-cita.test.ts`.
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => false,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));

vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return { ...original, getSettings: async () => ({ timezone: "America/Bogota" }) };
});

vi.mock("@/server/agenda/acceso", () => ({
  filtroLecturaCitas: () => undefined,
  puedeOperarContactoCita: async () => state.puedeOperarContacto,
  puedeOperarConversacionCita: async () => state.puedeOperarConversacion,
  puedeOperarCita: async () => {
    state.llamadas.push("autorizar-cita");
    return state.puedeOperarCita;
  },
}));

vi.mock("@/server/agenda/queries", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/queries")>();
  return {
    ...original,
    getBookingById: async () => (state.citaVisible ? { id: "bk_1" } : null),
    listBookings: async () => [],
    listBookingsInRange: async () => ({ bookings: [], truncated: false }),
  };
});

vi.mock("@/server/agenda/service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/service")>();
  return {
    ...original,
    createBlock: async () => {
      state.llamadas.push("crear-bloque");
      return { id: "bk_block" };
    },
    createSessionBooking: async () => {
      state.llamadas.push("crear-cita");
      return {
        booking: { id: "bk_1" },
        meetingLink: null,
        linkPending: false,
        label: "lunes, 9:00",
      };
    },
    cancelBooking: async () => {
      state.llamadas.push("cancelar");
    },
    markBookingStatus: async () => {
      state.llamadas.push("estado");
    },
    rescheduleBooking: async () => {
      state.llamadas.push("mover");
      return { label: "lunes, 9:00" };
    },
    retryMeetingLink: async () => {
      state.llamadas.push("reintentar-enlace");
      return { meetingLink: null, linkPending: false };
    },
  };
});

vi.mock("@/server/recordatorios/avisos", () => ({
  avisarCambioDeCita: async () => {
    state.llamadas.push("avisar");
    return { estado: "enviado", envioId: "env_1" };
  },
  disponibilidadDeAvisos: async () => ({}),
}));

vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (organizationId: string, evento: { type: string; data: { bookingId?: string } }) => {
    state.llamadas.push(`publicar ${organizationId} ${evento.type} ${evento.data.bookingId}`);
  },
}));

const { POST } = await import("@/app/api/bookings/route");
const { PATCH } = await import("@/app/api/bookings/[id]/route");

function request(body: unknown) {
  return new Request("http://localhost/api/bookings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function post(body: unknown) {
  const response = await POST(request(body));
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function patch(body: unknown) {
  const response = await PATCH(
    new Request("http://localhost/api/bookings/bk_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "bk_1" }) }
  );
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

beforeEach(() => {
  state.agendaOn = true;
  state.puedeOperarContacto = true;
  state.puedeOperarConversacion = true;
  state.puedeOperarCita = true;
  state.citaVisible = false;
  state.actor = {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "owner",
    politica: { "tramo.leer": "organizacion" },
  };
  state.llamadas = [];
});

describe("070 — el aviso de un cambio", () => {
  // El «booking.updated» del propio cambio sale antes del aviso: sin otro después,
  // quien más tenga la cita abierta se queda viendo «Enviando…».
  it.each([
    ["cancelar", { action: "cancel" }, "cancelar"],
    ["mover", { action: "reschedule", startUtc: "2026-12-03T14:00:00Z" }, "mover"],
  ])("al %s con aviso, publica la cita de nuevo cuando el aviso ya quedó anotado", async (_caso, cambio, hecho) => {
    expect((await patch({ ...cambio, notificar: true })).status).toBe(200);

    expect(state.llamadas.slice(state.llamadas.indexOf(hecho))).toEqual([
      hecho, "avisar", "publicar org_a booking.updated bk_1",
    ]);
  });

  it("sin pedir aviso no publica nada de más", async () => {
    expect((await patch({ action: "cancel", notificar: false })).status).toBe(200);

    expect(state.llamadas).toEqual(["cancelar"]);
  });
});

describe("autorización de Agenda", () => {
  it("deniega crear una cita para un contacto no operable", async () => {
    state.actor.role = "member";
    state.puedeOperarContacto = false;
    expect((await post({ kind: "session", contactId: "ct_fuera", startUtc: "2026-12-02T14:00:00Z" })).status).toBe(404);
    expect(state.llamadas).toEqual([]);
  });

  it("valida que la conversación pertenezca al contacto operable", async () => {
    state.actor.role = "member";
    state.puedeOperarConversacion = false;
    expect((await post({ kind: "session", contactId: "ct_1", conversationId: "cv_otro", startUtc: "2026-12-02T14:00:00Z" })).status).toBe(404);
    expect(state.llamadas).toEqual([]);
  });

  it("permite al propietario crear una cita para un contacto sin conversación", async () => {
    const { status } = await post({ kind: "session", contactId: "ct_1", startUtc: "2026-12-02T14:00:00Z" });
    expect(status).toBe(201);
    expect(state.llamadas).toEqual(["crear-cita"]);
  });

  it("reserva el bloqueo global al propietario", async () => {
    state.actor.role = "supervisor";
    expect((await post({ kind: "block", startUtc: "2026-12-02T14:00:00Z", durationMinutes: 30 })).status).toBe(403);
    expect(state.llamadas).toEqual([]);
  });

  it("deniega operar una cita ajena antes de llamar al servicio", async () => {
    state.actor.role = "member";
    state.puedeOperarCita = false;
    expect((await patch({ action: "cancel" })).status).toBe(404);
    expect(state.llamadas).toEqual(["autorizar-cita"]);
  });

  it("permite al propietario cancelar y mover sin asumir el hilo", async () => {
    state.puedeOperarCita = false;
    expect((await patch({ action: "cancel" })).status).toBe(200);
    expect((await patch({ action: "reschedule", startUtc: "2026-12-03T14:00:00Z" })).status).toBe(200);
    expect(state.llamadas).toEqual(["cancelar", "mover"]);
  });

  it("sigue exigiendo responsabilidad al propietario para el resultado y el enlace", async () => {
    state.puedeOperarCita = false;
    expect((await patch({ action: "status", status: "realizada" })).status).toBe(404);
    expect((await patch({ action: "send_link" })).status).toBe(404);
    expect(state.llamadas).toEqual(["autorizar-cita", "autorizar-cita"]);
  });

  it.each(["supervisor", "member"])("a %s que no lleva el hilo le dice cómo poder mover la cita", async (rol) => {
    state.actor.role = rol;
    state.puedeOperarCita = false;
    state.citaVisible = true;
    const res = await patch({ action: "reschedule", startUtc: "2026-12-03T14:00:00Z" });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain("«Tomar conversación»");
    expect(state.llamadas).toEqual(["autorizar-cita"]);
  });

  it("mantiene las rutas de Agenda en 404 si la bandera está apagada", async () => {
    state.agendaOn = false;
    expect((await post({ kind: "session", contactId: "ct_1", startUtc: "2026-12-02T14:00:00Z" })).status).toBe(404);
    expect((await patch({ action: "cancel" })).status).toBe(404);
    expect(state.llamadas).toEqual([]);
  });
});
