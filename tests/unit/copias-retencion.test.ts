import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copiaPostgres } from "../../scripts/copias/respaldo.mjs";

const dobles = vi.hoisted(() => ({
  coincide: vi.fn(),
  comprobarEspacio: vi.fn(),
  comprobarSeparacion: vi.fn(),
  configBucket: vi.fn(),
  ejecutar: vi.fn(),
  huella: vi.fn(),
  s3: vi.fn<(config: unknown, args: string[]) => Promise<string>>(),
  uri: vi.fn(),
}));
vi.mock("../../scripts/copias/almacen.mjs", () => dobles);

const idVencido = "2026-11-28T01-00-00-000Z-11111111-1111-4111-8111-111111111111";
const idReciente = "2026-11-29T23-00-00-000Z-22222222-2222-4222-8222-222222222222";
const idFuturo = "2026-12-01T00-00-00-000Z-33333333-3333-4333-8333-333333333333";
const vencido = `postgres/${idVencido}/`;
const reciente = `postgres/${idReciente}/`;
const fechaVieja = "2026-11-28T01:00:00Z";

beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
  vi.stubEnv("DATABASE_URL", "postgresql://vocero@localhost/vocero");
  vi.stubEnv("APP_BASE_URL", "https://prueba.invalid");
  vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
  vi.stubEnv("MEDIA_STORE", "disco");
  vi.stubEnv("COPIAS_POSTGRES_RETENCION_HORAS", "24");
  dobles.configBucket.mockReturnValue({ bucket: "prueba" });
  dobles.ejecutar.mockResolvedValue("1234");
  dobles.huella.mockResolvedValue({ bytes: 1, sha256: "a".repeat(64) });
  dobles.coincide.mockResolvedValue(true);
  dobles.s3.mockImplementation(async (_config, args) => args.includes("list-objects-v2") ? JSON.stringify([
    [vencido + "vocero.dump", fechaVieja],
    [vencido + "manifiesto.json", fechaVieja],
    [reciente + "vocero.dump", "2026-11-29T23:00:00Z"],
    [`postgres/${idFuturo}/vocero.dump`, fechaVieja],
    ["medios/referencia/vocero.dump", fechaVieja],
    [vencido + "otro.json", fechaVieja],
  ]) : "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function llamadas(operacion: string) {
  return dobles.s3.mock.calls.filter(([, args]) => args.includes(operacion)).map(([, args]) => args);
}

describe("Retención de PostgreSQL posterior a la publicación", () => {
  it("publica la copia nueva antes de retirar solo los objetos vencidos", async () => {
    const resultado = await copiaPostgres();
    expect(resultado).toMatchObject({ objetosEliminados: 2 });
    expect(llamadas("delete-object").map((args) => args.at(-1))).toEqual([
      vencido + "manifiesto.json",
      vencido + "vocero.dump",
    ]);
    const operaciones = dobles.s3.mock.calls.map(([, args]) => args[1]);
    expect(operaciones.indexOf("put-object")).toBeLessThan(operaciones.indexOf("delete-object"));
  });

  it("conserva todas las copias si falla la publicación del manifiesto", async () => {
    dobles.s3.mockImplementation(async (_config, args) => {
      if (args.includes("put-object")) throw new Error("publicación fallida");
      return "";
    });
    await expect(copiaPostgres()).rejects.toThrow("publicación fallida");
    expect(llamadas("delete-object")).toEqual([]);
  });

  it("conserva todas las copias cuando no se configura retención", async () => {
    vi.stubEnv("COPIAS_POSTGRES_RETENCION_HORAS", "");
    await copiaPostgres();
    expect(llamadas("list-objects-v2")).toEqual([]);
    expect(llamadas("delete-object")).toEqual([]);
  });
});
