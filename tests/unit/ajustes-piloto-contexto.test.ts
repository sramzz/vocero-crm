import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimit } from "@/lib/rate-limit";
import { resumirPlantillas, type MensajeSaliente } from "@/lib/plantillas-enviadas";
import { GET } from "@/app/api/bot/context/route";

/** 081 · X — Lo que el cerebro ve de las plantillas que el negocio envió (contrato § 3). */

const { filas, enviadas } = vi.hoisted(() => ({ filas: { cola: [] as unknown[][] }, enviadas: vi.fn() }));

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const consulta: Record<string, unknown> = {};
  for (const paso of ["select", "from", "innerJoin", "where", "limit", "orderBy"]) consulta[paso] = () => consulta;
  consulta.then = (resolver: (v: unknown) => void) => resolver(filas.cola.shift() ?? []);
  return { ...real, getDb: () => consulta };
});
vi.mock("@/server/bot/auth", async (original) => ({
  ...(await original<typeof import("@/server/bot/auth")>()),
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/server/agenda/context", () => ({ citasParaContexto: async () => null }));
vi.mock("@/server/attribution/store", () => ({ anuncioDelContacto: async () => null }));
vi.mock("@/server/bot/stage", () => ({ siguientesDelLead: async () => [] }));
vi.mock("@/server/bot/routing", () => ({ contextoDeRuteo: async () => ({}) }));
vi.mock("@/server/inbox/tramos", () => ({ tramoVigente: async () => null }));
vi.mock("@/server/inbox/plantillas-enviadas", () => ({ plantillasEnviadas: enviadas }));

const AHORA = new Date("2027-01-31T12:00:00.000Z");
const hace = (dias: number, ms = 0) => new Date(AHORA.getTime() - dias * 86_400_000 + ms);
const plantilla = (dias: number, cambios: Partial<MensajeSaliente> = {}): MensajeSaliente => ({
  createdAt: hace(dias), text: `de hace ${dias}`, origin: "template", status: "delivered", ...cambios,
});
const delAgente = (dias: number) => plantilla(dias, { text: "Con gusto", origin: "ai" });
const textos = (mensajes: MensajeSaliente[]) => resumirPlantillas(mensajes, AHORA).map((p) => p.texto);

describe("081 — resumirPlantillas", () => {
  it("081 X1 trae la fecha y el texto de cada plantilla", () => {
    expect(resumirPlantillas([plantilla(1), plantilla(4)], AHORA)).toEqual([
      { at: "2027-01-27T12:00:00.000Z", texto: "de hace 4" },
      { at: "2027-01-30T12:00:00.000Z", texto: "de hace 1" },
    ]);
  });

  it("081 X1 nunca más de tres y la más vieja primero", () => {
    // Llegan de la base de la más nueva a la más vieja.
    expect(textos([1, 2, 3, 4, 5].map((d) => plantilla(d)))).toEqual(["de hace 3", "de hace 2", "de hace 1"]);
  });

  it("081 X1 nunca de hace más de treinta días, haya o no mensajes del agente", () => {
    const limite = [plantilla(29), plantilla(30, { createdAt: hace(30, 1), text: "justo dentro" }), plantilla(30), plantilla(31)];
    expect(textos(limite)).toEqual(["justo dentro", "de hace 29"]);
    expect(textos([delAgente(1), ...limite, delAgente(60)])).toEqual(["justo dentro", "de hace 29"]);
  });

  it("081 X1 una plantilla que falló no entra", () => {
    expect(textos([plantilla(1, { status: "failed" }), plantilla(2, { status: "pending" })])).toEqual(["de hace 2"]);
    // Ni una sin texto.
    expect(textos([plantilla(1, { text: null }), plantilla(2, { text: "  " })])).toEqual([]);
  });

  it("081 X1 el texto se corta en 1024", () => {
    expect(textos([plantilla(1, { text: "a".repeat(2000) })])[0]).toHaveLength(1024);
    // El corte no deja medio emoji.
    expect(textos([plantilla(1, { text: "a".repeat(1023) + "😀" })])[0]).toBe("a".repeat(1023));
    expect(textos([plantilla(1, { text: "a".repeat(1022) + "😀" })])[0]).toBe("a".repeat(1022) + "😀");
  });

  it("081 X2 una plantilla anterior a un mensaje del agente sigue viniendo", () => {
    expect(textos([delAgente(1), plantilla(2), delAgente(3), plantilla(4)])).toEqual(["de hace 4", "de hace 2"]);
  });

  it("081 X3 un mensaje automático no entra", () => {
    expect(textos([plantilla(1, { origin: "automatico" }), plantilla(1, { origin: "operator" }), plantilla(2)])).toEqual(["de hace 2"]);
  });
});

describe("081 — GET /api/bot/context → conversation.plantillasEnviadas", () => {
  const LLAVE = "clave-de-servicio-larga-0123456789abcdef";
  const contexto = async () => {
    filas.cola = [[{
      contact: { id: "ct_1", name: "Persona", waIdentity: "573000000001", channel: "whatsapp", phone: "573000000001", ficha: {} },
      conversation: { id: "cv_1", aiEnabled: true, handoffAt: null, lastInboundAt: null, channel: "whatsapp", isTest: false },
    }], []];
    const res = await GET(
      new Request("http://localhost/api/bot/context?conversationId=cv_1", { headers: { "x-api-key": LLAVE } })
    );
    expect(res.status).toBe(200);
    return (await res.json()) as { conversation: Record<string, unknown> };
  };

  beforeEach(() => {
    vi.stubEnv("BOT_API_KEY", LLAVE);
    vi.stubEnv("AGENDA", "");
    resetRateLimit();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("081 X2 sin plantillas el contexto no trae el campo", async () => {
    enviadas.mockResolvedValue([]);
    const sin = (await contexto()).conversation;
    expect("plantillasEnviadas" in sin).toBe(false);

    const una = [{ at: "2027-01-30T12:00:00.000Z", texto: "Hola" }];
    enviadas.mockResolvedValue(una);
    expect((await contexto()).conversation).toEqual({ ...sin, plantillasEnviadas: una });
    expect(enviadas).toHaveBeenCalledWith("org_1", "cv_1");
  });
});
