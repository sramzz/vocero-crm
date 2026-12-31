import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimit } from "@/lib/rate-limit";
// Estático a propósito (como en `bot-profile`): la ruta nace con los dobles.
import { GET } from "@/app/api/bot/context/route";

/**
 * 070 — `contact.sinRecordatorios` en `GET /api/bot/context`: con la agenda
 * encendida va SIEMPRE (aunque las citas no se puedan leer), para que el
 * cerebro no le prometa recordatorios a quien el equipo dio de baja; con la
 * agenda apagada la llave falta.
 */

const dbState = vi.hoisted(() => ({ queue: [] as unknown[][] }));
const { citas } = vi.hoisted(() => ({ citas: vi.fn() }));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "from", "innerJoin", "leftJoin", "where", "limit", "orderBy"]) {
    builder[m] = () => builder;
  }
  (builder as { then: unknown }).then = (resolve: (v: unknown) => void) =>
    resolve(dbState.queue.shift() ?? []);
  return { ...actual, getDb: () => builder };
});
vi.mock("@/server/bot/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/bot/auth")>();
  return { ...actual, resolveInstanceOrg: async () => "org_1" };
});
vi.mock("@/server/agenda/context", () => ({ citasParaContexto: citas }));
vi.mock("@/server/attribution/store", () => ({ anuncioDelContacto: async () => null }));
vi.mock("@/server/bot/stage", () => ({ siguientesDelLead: async () => [] }));
vi.mock("@/server/bot/routing", () => ({ contextoDeRuteo: async () => ({}) }));
vi.mock("@/server/inbox/tramos", () => ({ tramoVigente: async () => null }));
vi.mock("@/server/inbox/plantillas-enviadas", () => ({ plantillasEnviadas: async () => [] }));

const KEY = "clave-de-servicio-larga-0123456789abcdef";
const BLOQUE = { timezone: "America/Bogota", next: null, unresolved: null, lastClosed: null };

function hilo(sinRecordatorios: boolean) {
  return {
    contact: {
      id: "ct_1",
      name: "Ana",
      waIdentity: "573001112233",
      channel: "whatsapp",
      phone: "573001112233",
      ficha: {},
      sinRecordatorios,
    },
    conversation: {
      id: "cv_1",
      aiEnabled: true,
      handoffAt: null,
      lastInboundAt: null,
      channel: "whatsapp",
      isTest: false,
    },
  };
}

async function contexto() {
  const res = await GET(
    new Request("http://localhost/api/bot/context?conversationId=cv_1", {
      headers: { "x-api-key": KEY },
    })
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { contact: Record<string, unknown>; booking?: unknown };
}

describe("070 — GET /api/bot/context → contact.sinRecordatorios", () => {
  beforeEach(() => {
    vi.stubEnv("BOT_API_KEY", KEY);
    vi.stubEnv("AGENDA", "on");
    resetRateLimit();
    citas.mockReset().mockResolvedValue(BLOQUE);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("dado de baja por el equipo, el contexto lo dice", async () => {
    dbState.queue = [[hilo(true)], []];
    const body = await contexto();
    expect(body.contact.sinRecordatorios).toBe(true);
    expect(body.booking).toEqual(BLOQUE);
  });

  it("sin baja, dice `false`: es lo único que deja prometerlos", async () => {
    dbState.queue = [[hilo(false)], []];
    expect((await contexto()).contact.sinRecordatorios).toBe(false);
  });

  it("si las citas no se pudieron leer, la baja viaja igual", async () => {
    citas.mockResolvedValue(null);
    dbState.queue = [[hilo(true)], []];
    const body = await contexto();
    expect(body).not.toHaveProperty("booking");
    expect(body.contact.sinRecordatorios).toBe(true);
  });

  it("con la agenda apagada la llave falta", async () => {
    vi.stubEnv("AGENDA", "");
    citas.mockResolvedValue(null);
    dbState.queue = [[hilo(true)], []];
    const body = await contexto();
    expect(body.contact).not.toHaveProperty("sinRecordatorios");
    expect(body).not.toHaveProperty("booking");
  });
});
