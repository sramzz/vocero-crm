import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol, type Politica } from "@/lib/auth/capacidades";

/**
 * 080 — Las rutas de «Agendar desde la semana» por dentro: qué deciden y qué
 * responden (reglas 4 y 5: sin Postgres, banderas y modo simulados). La política
 * de cada rol es la del catálogo.
 */

const h = vi.hoisted(() => ({
  /** La bandera de despliegue `PROFESIONALES` y el interruptor de la organización. */
  bandera: true,
  modo: true,
  sesion: { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "member", politica: {} as Politica },
  /** Las sedes de la cuenta (`listarSedes`). */
  sedes: ["sede_poblado"],
  /** Lo que el actor puede: ver a la persona y llevar su chat. */
  ve: true,
  lleva: false,
  /** La conversación real de la persona, si tiene. */
  chat: null as string | null,
  /** Las salas de la organización. */
  salas: {} as Record<string, { id: string; nombre: string; sedeId: string; activa: boolean }>,
  llamadas: [] as string[],
  creaciones: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => h.sesion,
  getSessionOrNull: async () => h.sesion,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => h.bandera && h.modo }));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", slotMinutes: 30, connector: "enlace-fijo", googleMeetPorDefecto: false }),
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes.map((id) => ({ id })) }));
vi.mock("@/server/agenda/profesionales/salas", () => ({
  obtenerSala: async (_org: string, id: string) => {
    h.llamadas.push(`sala ${id}`);
    return h.salas[id] ?? null;
  },
}));
vi.mock("@/server/agenda/unir-chat", () => ({
  conversacionRealDe: async (_org: string, contactId: string) => {
    h.llamadas.push(`chat de ${contactId}`);
    return h.chat;
  },
}));
vi.mock("@/server/agenda/acceso", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/acceso")>();
  const { puedeAgendarEnSede } = await import("@/server/agenda/profesionales/acceso");
  return {
    ...real,
    contactoLegible: async () => h.ve,
    puedeOperarContactoCita: async () => h.lleva,
    puedeOperarConversacionCita: async (_actor: unknown, id: string) => {
      h.llamadas.push(`operar chat ${id}`);
      return h.lleva;
    },
    // La de verdad lee el contacto en la base; la sede la decide la de verdad.
    puedeAgendarDesdeCitas: async (actor: Parameters<typeof puedeAgendarEnSede>[0], input: { sedeId: string }) =>
      !h.ve ? "sin_contacto" : (await puedeAgendarEnSede(actor, input.sedeId)) ? "si" : "fuera_de_sede",
  };
});
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createSessionBooking: async (input: Record<string, unknown>) => {
    h.creaciones.push(input);
    return { booking: { id: "bk_1" }, meetingLink: null, linkPending: false, label: "lun 4 ene, 09:00" };
  },
}));

const { POST } = await import("@/app/api/bookings/route");

function comoRol(role: string) {
  h.sesion = { ...h.sesion, role, politica: politicaDelRol(role)! };
}
const pedido = (cuerpo?: unknown) =>
  new Request("http://localhost/api/bookings", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
  });
async function respuesta(res: Response) {
  const texto = await res.text();
  return { status: res.status, json: texto ? (JSON.parse(texto) as Record<string, unknown>) : null };
}

beforeEach(() => {
  h.bandera = true;
  h.modo = true;
  h.sedes = ["sede_poblado"];
  h.ve = true;
  h.lleva = false;
  h.chat = null;
  h.salas = {
    sa_c1: { id: "sa_c1", nombre: "Consultorio 1", sedeId: "sede_poblado", activa: true },
    sa_l1: { id: "sa_l1", nombre: "Consultorio L1", sedeId: "sede_laureles", activa: true },
    sa_vieja: { id: "sa_vieja", nombre: "Consultorio viejo", sedeId: "sede_poblado", activa: false },
  };
  h.llamadas = [];
  h.creaciones = [];
  comoRol("member");
});

describe("POST /api/bookings desde la semana", () => {
  const agendar = async (extra: Record<string, unknown> = {}) =>
    respuesta(await POST(pedido({ kind: "session", contactId: "ct_1", startUtc: "2027-01-04T14:00:00.000Z", ...extra })));
  const NO_EXISTE = { error: { code: "not_found", message: "Contacto no encontrado" } };

  it("080 P1 con salaId agenda quien ve a la persona y tiene la sede", async () => {
    for (const [rol, sala] of [["member", "sa_c1"], ["supervisor", "sa_c1"], ["owner", "sa_l1"]] as const) {
      comoRol(rol);
      h.creaciones = [];
      // La sede del cuerpo no cuenta: manda la de la sala.
      const { status } = await agendar({ salaId: sala, sedeId: "sede_otra", profesionalId: "pr_ruiz", servicioId: "sv_val" });
      expect(status, rol).toBe(201);
      expect(h.creaciones[0]).toMatchObject({
        salaId: sala, sedeId: h.salas[sala]!.sedeId, contactId: "ct_1", profesionalId: "pr_ruiz", servicioId: "sv_val",
        source: "manual", requireOffer: false,
      });
    }
  });

  it("080 P2 sede ajena es 403 y persona invisible es 404", async () => {
    expect(await agendar({ salaId: "sa_l1" })).toEqual({
      status: 403, json: { error: { code: "forbidden", message: "No puedes agendar en esa sede." } },
    });
    h.ve = false;
    expect(await agendar({ salaId: "sa_c1" })).toEqual({ status: 404, json: NO_EXISTE });
    expect(await agendar({ salaId: "sa_l1" })).toEqual({ status: 404, json: NO_EXISTE });
    expect(h.creaciones).toEqual([]);
  });

  it("080 P5 con el modo apagado salaId se ignora", async () => {
    for (const apagar of [() => (h.bandera = false), () => (h.modo = false)]) {
      h.bandera = h.modo = true;
      apagar();
      h.lleva = false;
      expect((await agendar({ salaId: "sa_c1" })).status).toBe(404);
      h.lleva = true;
      h.creaciones = [];
      // Ni siquiera una sala que no existe: no se mira.
      expect((await agendar({ salaId: "sa_fantasma", sedeId: "sede_otra" })).status).toBe(201);
      expect(h.creaciones[0]).toMatchObject({ sedeId: "sede_otra", conversationId: null });
      expect(h.creaciones[0]).not.toHaveProperty("salaId");
    }
    expect(h.llamadas).toEqual([]);
  });

  it("080 P6 sin salaId el permiso es el de hoy", async () => {
    for (const rol of ["owner", "supervisor", "member"]) {
      comoRol(rol);
      h.lleva = false;
      expect(await agendar()).toEqual({ status: 404, json: NO_EXISTE });
      h.lleva = true;
      expect((await agendar()).status).toBe(201);
    }
    expect(h.creaciones[0]).not.toHaveProperty("salaId");
  });

  it("080 M3 sin conversationId la cita se une a la conversación real del contacto", async () => {
    h.chat = "cv_real";
    expect((await agendar({ salaId: "sa_c1" })).status).toBe(201);
    expect(h.creaciones[0]).toMatchObject({ conversationId: "cv_real" });
    // Sin chat, la cita queda sin conversación.
    h.chat = null;
    await agendar({ salaId: "sa_c1" });
    expect(h.creaciones[1]).toMatchObject({ conversationId: null });
  });

  it("con conversationId se comprueba esa conversación, como hoy, y no se busca otra", async () => {
    h.lleva = true;
    expect((await agendar({ conversationId: "cv_1", salaId: "sa_c1" })).status).toBe(201);
    expect(h.llamadas).toContain("operar chat cv_1");
    expect(h.llamadas).not.toContain("chat de ct_1");
    expect(h.creaciones[0]).toMatchObject({ conversationId: "cv_1" });
    h.lleva = false;
    expect((await agendar({ conversationId: "cv_1", salaId: "sa_c1" })).status).toBe(404);
  });

  it.each(["sa_fantasma", "sa_vieja"])("una sala que no existe o está inactiva (%s) es 422", async (salaId) => {
    expect(await agendar({ salaId })).toEqual({
      status: 422, json: { error: { code: "invalid_body", message: "Esa sala no existe." } },
    });
    expect(h.creaciones).toEqual([]);
  });
});
