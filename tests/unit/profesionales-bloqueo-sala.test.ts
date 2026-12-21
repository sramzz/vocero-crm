import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 075 T48a — Bloquear una sala (consultorio fuera de servicio) por
 * `POST /api/bookings { kind: "block", salaId }`.
 *
 * Quién puede: con `salaId`, quien configura la sede de esa sala
 * (`puedeConfigurarSede`); sin `salaId`, solo el propietario (lo de hoy). Y la
 * regla de esta fase: `salaId` solo vale con el modo por profesional
 * encendido (la bandera Y el interruptor); si no, se ignora y manda lo de hoy.
 * La base, el catálogo y las banderas se simulan (reglas 4 y 5).
 */

const state = vi.hoisted(() => ({
  actor: null as unknown,
  /** La bandera de despliegue `PROFESIONALES` y el interruptor de la organización. */
  bandera: true,
  modo: true,
  /** Las sedes que el actor administra cuando su alcance es «sedes». */
  sedesDelActor: [{ id: "sd_poblado" }] as { id: string }[],
  /** El catálogo de salas. */
  salas: [] as unknown[],
  llamadasSala: [] as string[],
  /** `createBlock`. */
  bloqueos: [] as Record<string, unknown>[],
  errorBloqueo: null as unknown,
}));

const PROPIETARIO = {
  userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner",
  politica: { "agenda.configurar": "organizacion", "agenda.operar": "organizacion" } as Record<string, string>,
};
const SUPERVISOR = {
  userId: "usr_2", memberId: "mem_2", organizationId: "org_a", role: "member",
  politica: { "agenda.configurar": "sedes", "agenda.operar": "sedes" } as Record<string, string>,
};
const OPERADOR = {
  userId: "usr_3", memberId: "mem_3", organizationId: "org_a", role: "member",
  politica: { "agenda.operar": "sedes" } as Record<string, string>,
};

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => {
    if (!state.actor) throw new (await import("@/lib/auth/session")).UnauthorizedError();
    return state.actor;
  },
  getSessionOrNull: async () => state.actor,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => state.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
// Sin `importOriginal`: `settings.ts` y `modo.ts` se importan entre sí.
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", agendarPorProfesional: state.modo }),
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => state.sedesDelActor }));
vi.mock("@/server/agenda/profesionales/salas", () => ({
  obtenerSala: async (_org: string, id: string) => {
    state.llamadasSala.push(id);
    return state.salas.find((s) => (s as { id: string }).id === id) ?? null;
  },
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createBlock: async (input: Record<string, unknown>) => {
    state.bloqueos.push(input);
    if (state.errorBloqueo) throw state.errorBloqueo;
    return { id: "bk_bloqueo" };
  },
}));

const reservas = await import("@/app/api/bookings/route");
const { BookingError } = await import("@/server/agenda/service");

const INICIO = "2026-12-23T14:00:00.000Z";
const sala = (id: string, sedeId: string, extra: Record<string, unknown> = {}) => ({
  id, sedeId, sedeNombre: sedeId, nombre: id, orden: 1, equipamiento: [], limpiezaMinutos: null, activa: true, ...extra,
});

const bloquear = (extra: Record<string, unknown> = {}) =>
  reservas.POST(
    new Request("http://localhost/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "block", startUtc: INICIO, durationMinutes: 120, notes: "Mantenimiento", ...extra }),
    })
  );

beforeEach(() => {
  state.actor = SUPERVISOR;
  state.bandera = true;
  state.modo = true;
  state.sedesDelActor = [{ id: "sd_poblado" }];
  state.salas = [sala("sl_poblado", "sd_poblado"), sala("sl_laureles", "sd_laureles"), sala("sl_vieja", "sd_poblado", { activa: false })];
  state.llamadasSala = [];
  state.bloqueos = [];
  state.errorBloqueo = null;
});

describe("POST /api/bookings — bloquear una sala", () => {
  it("075 M1 el supervisor de Poblado bloquea una sala de Poblado: 201 y la sala va al bloqueo", async () => {
    const res = await bloquear({ salaId: "sl_poblado" });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ booking: { id: "bk_bloqueo" } });
    expect(state.bloqueos).toEqual([
      { organizationId: "org_a", startUtc: INICIO, durationMinutes: 120, notes: "Mantenimiento", salaId: "sl_poblado" },
    ]);
  });

  it("075 M1 el supervisor de Poblado no bloquea una sala de Laureles: 403 y no escribe", async () => {
    const res = await bloquear({ salaId: "sl_laureles" });

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(state.bloqueos).toEqual([]);
  });

  it("075 R04 una sala con una fecha fuera de 2000–2100 es 422 invalid_body (no 500) y no escribe", async () => {
    for (const startUtc of ["+010000-01-01T00:00:00.000Z", "+275760-09-13T00:00:00.000Z", "9999-12-31T23:30:00Z", "2026-02-30T10:00:00Z"]) {
      const res = await bloquear({ salaId: "sl_poblado", startUtc });
      expect(res.status, startUtc).toBe(422);
      expect((await res.json()).error.code).toBe("invalid_body");
    }
    expect(state.bloqueos).toEqual([]);
  });

  it("075 R04 la fecha solo se mira donde la sala cuenta: sin el modo, salaId y su fecha se ignoran como siempre", async () => {
    state.modo = false;
    state.actor = PROPIETARIO;
    const res = await bloquear({ salaId: "sl_poblado", startUtc: "+010000-01-01T00:00:00.000Z" });
    expect(res.status).toBe(201);
    expect(Object.keys(state.bloqueos[0]!)).not.toContain("salaId");
  });

  it("sin salaId y sin ser propietario sigue siendo 403 (lo de hoy)", async () => {
    const res = await bloquear();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toEqual({
      code: "forbidden",
      message: "Solo el propietario puede crear bloqueos globales",
    });
    // `salaId: null` es lo mismo que no mandarlo.
    expect((await bloquear({ salaId: null })).status).toBe(403);
    expect(state.bloqueos).toEqual([]);
    // Ni siquiera se consultó una sala.
    expect(state.llamadasSala).toEqual([]);
  });

  it("el propietario sin salaId bloquea toda la agenda, sin llave de sala", async () => {
    state.actor = PROPIETARIO;
    const res = await bloquear();

    expect(res.status).toBe(201);
    expect(state.bloqueos).toEqual([
      { organizationId: "org_a", startUtc: INICIO, durationMinutes: 120, notes: "Mantenimiento" },
    ]);
    expect(Object.keys(state.bloqueos[0]!)).not.toContain("salaId");
  });

  it("el propietario también bloquea una sala, de cualquier sede", async () => {
    state.actor = PROPIETARIO;
    expect((await bloquear({ salaId: "sl_laureles" })).status).toBe(201);
    expect(state.bloqueos[0]).toMatchObject({ salaId: "sl_laureles" });
  });

  it("075 M1 con la bandera apagada, salaId se ignora: el supervisor sigue en 403 y el propietario bloquea todo", async () => {
    state.bandera = false;
    expect((await bloquear({ salaId: "sl_poblado" })).status).toBe(403);
    expect(state.bloqueos).toEqual([]);
    expect(state.llamadasSala).toEqual([]);

    state.actor = PROPIETARIO;
    expect((await bloquear({ salaId: "sl_poblado" })).status).toBe(201);
    expect(Object.keys(state.bloqueos[0]!)).not.toContain("salaId");
  });

  it("075 R3 con la bandera encendida y el interruptor apagado, salaId también se ignora", async () => {
    state.modo = false;
    expect((await bloquear({ salaId: "sl_poblado" })).status).toBe(403);
    expect(state.bloqueos).toEqual([]);
    expect(state.llamadasSala).toEqual([]);

    state.actor = PROPIETARIO;
    expect((await bloquear({ salaId: "sl_laureles" })).status).toBe(201);
    expect(Object.keys(state.bloqueos[0]!)).not.toContain("salaId");
  });

  it("quien no configura ninguna sede (un operador) no bloquea salas: 403", async () => {
    state.actor = OPERADOR;
    const res = await bloquear({ salaId: "sl_poblado" });
    expect(res.status).toBe(403);
    expect(state.bloqueos).toEqual([]);
  });

  it("una sala que no existe (o es de otra organización) es 404 y no escribe", async () => {
    const res = await bloquear({ salaId: "sl_fantasma" });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
    expect(state.bloqueos).toEqual([]);
    // Lo pregunta con la organización de la sesión: `obtenerSala` ya filtra por ella.
    expect(state.llamadasSala).toEqual(["sl_fantasma"]);
  });

  it("una sala que ya no está activa es 422 invalid_body: no tiene sentido bloquearla", async () => {
    const res = await bloquear({ salaId: "sl_vieja" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(state.bloqueos).toEqual([]);
  });

  it("un salaId vacío o que no es texto es 422 (como cualquier cuerpo malo)", async () => {
    expect((await bloquear({ salaId: "" })).status).toBe(422);
    expect((await bloquear({ salaId: 7 })).status).toBe(422);
    expect(state.bloqueos).toEqual([]);
  });

  it("con citas en esa sala a esa hora: 409 slot_taken con el mensaje del contrato y slots vacío", async () => {
    state.errorBloqueo = new BookingError("slot_taken", "Ese horario ya está ocupado");

    const res = await bloquear({ salaId: "sl_poblado" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "slot_taken", message: "Hay citas en esa sala a esa hora. Muévelas primero." },
      slots: [],
    });
  });

  it("el bloqueo general que choca conserva su mensaje de siempre", async () => {
    state.actor = PROPIETARIO;
    state.errorBloqueo = new BookingError("slot_taken", "Ese horario ya está ocupado");

    const res = await bloquear();

    expect(res.status).toBe(409);
    expect((await res.json()).error).toEqual({ code: "slot_taken", message: "Ese horario ya está ocupado" });
  });

  it("sin sesión es 401", async () => {
    state.actor = null;
    expect((await bloquear({ salaId: "sl_poblado" })).status).toBe(401);
  });
});
