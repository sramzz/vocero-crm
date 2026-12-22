import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 069 (C02b, C07, C09, C05a) — El contrato HTTP de la modalidad: validación
 * Zod de los campos aditivos en las dos altas, el permiso del propietario sobre
 * el valor por defecto y la lectura del diálogo.
 */

const state = vi.hoisted(() => ({
  actor: {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "owner",
    politica: { "tramo.leer": "organizacion", "negocio.configurar": "organizacion" } as Record<string, string>,
  },
  creaciones: [] as Record<string, unknown>[],
  guardados: [] as Record<string, unknown>[],
  vigente: true,
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => state.actor,
  getSessionOrNull: async () => state.actor,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => Response.json({ error: { code: "not_found" } }, { status: 404 }),
}));
// 075: este archivo prueba la agenda de hoy; la bandera de los profesionales se
// simula apagada para que valga igual con `PROFESIONALES=on pnpm test`.
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => false,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/acceso", () => ({
  filtroLecturaCitas: () => undefined,
  puedeOperarContactoCita: async () => true,
  puedeOperarConversacionCita: async () => true,
  puedeOperarCita: async () => true,
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_a",
}));
vi.mock("@/server/agenda/availability", () => ({ computeAvailability: async () => [] }));
vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return {
    ...original,
    getSettings: async () => ({
      timezone: "America/Bogota",
      connector: "google",
      googleMeetPorDefecto: state.vigente,
    }),
    upsertSettings: async (_org: string, input: Record<string, unknown>) => {
      state.guardados.push(input);
      return { ...input, connector: "google" };
    },
  };
});
vi.mock("@/server/agenda/service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/service")>();
  return {
    ...original,
    createSessionBooking: async (input: Record<string, unknown>) => {
      state.creaciones.push(input);
      return { booking: { id: "bk_1" }, meetingLink: null, linkPending: false, label: "lunes" };
    },
  };
});

vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async () => null,
  sedesActivas: async () => [
    { id: "sede_c", nombre: "Centro", predeterminada: true },
    { id: "sede_n", nombre: "Norte", predeterminada: false },
  ],
}));

const manual = await import("@/app/api/bookings/route");
const bot = await import("@/app/api/bot/bookings/route");
const ajustes = await import("@/app/api/calendar/settings/route");
const disponibilidad = await import("@/app/api/calendar/availability/route");

const json = (url: string, method: string, body: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const alta = (extra: Record<string, unknown>) =>
  manual.POST(json("/api/bookings", "POST", { kind: "session", contactId: "ct_1", startUtc: "2026-12-02T14:00:00Z", ...extra }));
const altaBot = (extra: Record<string, unknown>) =>
  bot.POST(json("/api/bot/bookings", "POST", { conversationId: "cv_1", startUtc: "2026-12-02T14:00:00Z", ...extra }));

beforeEach(() => {
  state.creaciones = [];
  state.guardados = [];
  state.vigente = true;
  state.actor = {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_a",
    role: "owner",
    politica: { "tramo.leer": "organizacion", "negocio.configurar": "organizacion" },
  };
});

describe.each([
  ["POST /api/bookings", alta],
  ["POST /api/bot/bookings", altaBot],
])("%s: campos aditivos", (_nombre, post) => {
  it("sin los campos nuevos sigue siendo 201 y el servicio recibe «omitido»", async () => {
    const res = await post({});
    expect(res.status).toBe(201);
    expect(state.creaciones[0]?.includeGoogleMeet).toBeUndefined();
  });

  it("false explícito llega como false (no se confunde con omitido)", async () => {
    expect((await post({ includeGoogleMeet: false })).status).toBe(201);
    expect(state.creaciones[0]?.includeGoogleMeet).toBe(false);
  });

  it("título, ubicación y descripción viajan; el texto vacío se omite (null)", async () => {
    const res = await post({ title: " Control ", location: "", notes: "Traer documento" });
    expect(res.status).toBe(201);
    expect(state.creaciones[0]).toMatchObject({ title: "Control", location: null, notes: "Traer documento" });
  });

  it.each([
    ["título de 201 caracteres", { title: "a".repeat(201) }],
    ["ubicación de 201 caracteres", { location: "a".repeat(201) }],
    ["modalidad de tipo texto", { includeGoogleMeet: "si" }],
    ["modalidad numérica", { includeGoogleMeet: 1 }],
  ])("%s ⇒ 422 y no se crea nada", async (_caso, extra) => {
    const res = await post(extra);
    expect(res.status).toBe(422);
    expect(state.creaciones).toHaveLength(0);
  });
});

describe("070 — la sede en las altas", () => {
  it("el operador elige sede: sedeId llega al servicio", async () => {
    expect((await alta({ sedeId: "sede_n" })).status).toBe(201);
    expect(state.creaciones[0]?.sedeId).toBe("sede_n");
  });

  it("omitida o null, decide el servicio", async () => {
    expect((await alta({})).status).toBe(201);
    expect((await alta({ sedeId: null })).status).toBe(201);
    expect(state.creaciones.map((c) => c.sedeId ?? null)).toEqual([null, null]);
  });

  it.each([["vacía", ""], ["numérica", 7]])("una sede %s ⇒ 422 y no se crea nada", async (_caso, sedeId) => {
    expect((await alta({ sedeId })).status).toBe(422);
    expect(state.creaciones).toHaveLength(0);
  });

  it("el cerebro no elige sede: la cita toma la del hilo", async () => {
    expect((await altaBot({ sedeId: "sede_n" })).status).toBe(201);
    expect(state.creaciones[0]).not.toHaveProperty("sedeId");
  });
});

describe("PUT /api/calendar/settings: el Meet por defecto es del propietario", () => {
  const put = (body: unknown) => ajustes.PUT(json("/api/calendar/settings", "PUT", body));

  it("el propietario lo cambia", async () => {
    expect((await put({ googleMeetPorDefecto: false })).status).toBe(200);
    expect(state.guardados[0]).toMatchObject({ googleMeetPorDefecto: false });
  });

  it("supervisor y operador no llegan ni a los ajustes (403)", async () => {
    for (const role of ["supervisor", "member"]) {
      state.actor = { ...state.actor, role, politica: { "tramo.leer": "sedes" } };
      expect((await put({ googleMeetPorDefecto: false })).status).toBe(403);
    }
    expect(state.guardados).toHaveLength(0);
  });

  it("un administrador heredado edita el horario pero no cambia el Meet por defecto", async () => {
    state.actor = { ...state.actor, role: "admin" };
    const res = await put({ googleMeetPorDefecto: false });
    expect(res.status).toBe(403);
    expect(state.guardados).toHaveLength(0);
    // Reenviar el valor vigente (la pantalla manda el formulario entero) no es un cambio.
    expect((await put({ slotMinutes: 45, googleMeetPorDefecto: true })).status).toBe(200);
    expect((await put({ slotMinutes: 45 })).status).toBe(200);
  });

  it("un valor que no es booleano es 422", async () => {
    expect((await put({ googleMeetPorDefecto: "no" })).status).toBe(422);
  });
});

describe("GET /api/calendar/availability: la lectura del diálogo", () => {
  it("entrega el conector y el valor por defecto a una sesión que solo opera (sin ajustes)", async () => {
    state.actor = { ...state.actor, role: "member", politica: { "tramo.leer": "sedes" } };
    state.vigente = false;
    const res = await disponibilidad.GET(new Request("http://localhost/api/calendar/availability"));
    expect(res.status).toBe(200);
    expect((await res.json()).opciones).toEqual({
      connector: "google",
      googleMeetPorDefecto: false,
      // 070: las sedes activas, solo lo que el selector necesita.
      sedes: [{ id: "sede_c", nombre: "Centro" }, { id: "sede_n", nombre: "Norte" }],
    });
    // …y el endpoint administrativo sigue cerrado para ella.
    expect((await ajustes.GET()).status).toBe(403);
  });
});
