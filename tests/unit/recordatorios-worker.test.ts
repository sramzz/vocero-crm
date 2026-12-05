import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

/**
 * 070 R05 — El worker: un barrido al arrancar y otro cada cinco minutos, uno a
 * la vez, un solo intervalo por proceso, y solo con la agenda encendida.
 */
const barrido = vi.hoisted(() => ({ barrer: vi.fn() }));
vi.mock("@/server/recordatorios/barrido", () => ({ barrerRecordatorios: barrido.barrer }));
// `instrumentation-node` arrastra el resto del arranque: nada de eso corre aquí.
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), schema: {} }));
vi.mock("@/lib/env", () => ({ getEnv: vi.fn() }));

import { resumeRecordatorios } from "@/instrumentation-node";
import { iniciarRecordatorios, RECORDATORIOS_INTERVALO_MS } from "@/server/recordatorios/worker";

const ARRANQUE = new Date("2026-12-05T12:00:00.000Z");
const global_ = globalThis as { __voceroRecordatorios?: unknown };

let intervalos: MockInstance<typeof setInterval>;
let errores: MockInstance<typeof console.error>;
let avisos: MockInstance<typeof console.log>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: ARRANQUE });
  delete global_.__voceroRecordatorios;
  intervalos = vi.spyOn(globalThis, "setInterval");
  errores = vi.spyOn(console, "error").mockImplementation(() => {});
  avisos = vi.spyOn(console, "log").mockImplementation(() => {});
  barrido.barrer.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  delete global_.__voceroRecordatorios;
});

const pasan = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const horas = () => barrido.barrer.mock.calls.map(([ahora]) => (ahora as Date).toISOString());

describe("070 R05 iniciarRecordatorios", () => {
  it("barre al arrancar y después cada cinco minutos, con la hora de cada vez", async () => {
    iniciarRecordatorios();
    await pasan(0);
    expect(horas()).toEqual(["2026-12-05T12:00:00.000Z"]);

    expect(RECORDATORIOS_INTERVALO_MS).toBe(300_000);
    await pasan(299_999);
    expect(barrido.barrer).toHaveBeenCalledTimes(1);
    await pasan(1);
    await pasan(300_000);
    expect(horas()).toEqual([
      "2026-12-05T12:00:00.000Z",
      "2026-12-05T12:05:00.000Z",
      "2026-12-05T12:10:00.000Z",
    ]);
  });

  it("llamarlo dos veces no crea dos intervalos", async () => {
    iniciarRecordatorios();
    iniciarRecordatorios();
    await pasan(300_000);

    expect(intervalos).toHaveBeenCalledTimes(1);
    expect(barrido.barrer).toHaveBeenCalledTimes(2);
  });

  it("no sostiene vivo el proceso: su temporizador va con `unref`", () => {
    const unref = vi.fn();
    intervalos.mockReturnValue({ unref } as unknown as ReturnType<typeof setInterval>);

    iniciarRecordatorios();

    expect(intervalos).toHaveBeenCalledWith(expect.any(Function), 300_000);
    expect(unref).toHaveBeenCalledTimes(1);
  });

  it("un barrido a la vez: mientras uno dura, los siguientes se saltan", async () => {
    let terminar = () => {};
    barrido.barrer.mockImplementationOnce(() => new Promise<void>((listo) => (terminar = listo)));

    iniciarRecordatorios();
    await pasan(900_000);
    expect(barrido.barrer).toHaveBeenCalledTimes(1);

    terminar();
    await pasan(300_000);
    expect(barrido.barrer).toHaveBeenCalledTimes(2);
  });

  it("un barrido que revienta no lo para, y al log solo va el nombre del error", async () => {
    barrido.barrer.mockRejectedValueOnce(new TypeError("573000000001 Ana Pérez"));

    iniciarRecordatorios();
    await pasan(300_000);

    expect(barrido.barrer).toHaveBeenCalledTimes(2);
    expect(errores).toHaveBeenCalledTimes(1);
    const dicho = errores.mock.calls[0]!.join(" ");
    expect(dicho).toContain("[recordatorios]");
    expect(dicho).toContain("TypeError");
    expect(dicho).not.toContain("Ana");
  });
});

describe("070 R05 el arranque", () => {
  it("con la agenda apagada el worker no arranca", async () => {
    vi.stubEnv("AGENDA", "");

    resumeRecordatorios();
    await pasan(600_000);

    expect(intervalos).not.toHaveBeenCalled();
    expect(barrido.barrer).not.toHaveBeenCalled();
    expect(avisos).not.toHaveBeenCalled();
  });

  it("con la agenda encendida arranca y lo dice en el log", async () => {
    vi.stubEnv("AGENDA", "on");

    resumeRecordatorios();
    await pasan(300_000);

    expect(barrido.barrer).toHaveBeenCalledTimes(2);
    expect(avisos).toHaveBeenCalledWith(expect.stringMatching(/^\[boot\] recordatorios de cita/));
  });
});
