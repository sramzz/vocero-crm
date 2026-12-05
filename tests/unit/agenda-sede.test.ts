import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { elegirSede } from "@/server/agenda/sede";
import { BookingError, createSessionBooking, rescheduleBooking } from "@/server/agenda/service";

/**
 * 070 V01 — La sede de la cita: cuál se elige (pura) y que los dos caminos que
 * fijan el horario (agendar y mover) lo dejen anotado.
 */

const SLOT = "2026-12-09T15:00:00.000Z";
const ANTES = "2026-12-08T14:00:00.000Z";
const AHORA = new Date("2026-12-05T12:00:00.000Z");

const estado = vi.hoisted(() => ({
  sedeDelHilo: null as string | null,
  insertado: null as Record<string, unknown> | null,
  actualizado: null as Record<string, unknown> | null,
}));

vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", slotMinutes: 30, connector: "enlace-fijo" }),
}));
vi.mock("@/server/agenda/availability", () => ({
  findSlot: async (_org: string, startUtc: string) => ({ startUtc }),
  computeAvailability: async () => [],
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  clearOffers: async () => {},
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({ createMeeting: async () => ({ externalId: null, joinUrl: null }) }),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/leads/stage-history", () => ({ moveLeadToStage: async () => ({ ok: true }) }));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));
/** Base de mentira: las filas salen según la tabla consultada. */
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { schema } = original;
  const filas = (tabla: unknown): unknown[] => {
    if (tabla === schema.sede) {
      return [
        { id: "sede_centro", nombre: "Centro", predeterminada: true },
        { id: "sede_norte", nombre: "Norte", predeterminada: false },
      ];
    }
    if (tabla === schema.conversation) return [{ contactId: "ct_1", isTest: false }];
    if (tabla === schema.tramoConversacion) return [{ sedeId: estado.sedeDelHilo }];
    if (tabla === schema.contact) return [{ name: "Ana", sedeId: "sede_centro" }];
    if (tabla === schema.booking) {
      return [{
        id: "bk_1", organizationId: "org_1", status: "agendada", scheduledAt: new Date(ANTES),
        durationMinutes: 30, externalRef: null, isTest: false,
      }];
    }
    return [];
  };
  const guardada = (v: Record<string, unknown>) => ({
    id: "bk_1", organizationId: "org_1", durationMinutes: 30, externalRef: null,
    meetingLink: null, linkPending: false, isTest: false, ...v,
  });
  return {
    ...original,
    getDb: () => ({
      select: () => {
        let tabla: unknown;
        const c: Record<string, unknown> = {};
        c.from = (t: unknown) => { tabla = t; return c; };
        for (const paso of ["where", "orderBy", "limit"]) c[paso] = () => c;
        c.then = (resuelve: (v: unknown[]) => unknown) => resuelve(filas(tabla));
        return c;
      },
      insert: () => ({
        values: (v: Record<string, unknown>) => ({
          returning: () => {
            estado.insertado = v;
            return Promise.resolve([guardada(v)]);
          },
        }),
      }),
      update: () => ({
        set: (v: Record<string, unknown>) => ({
          where: () => ({
            returning: () => {
              // El primer UPDATE de cada prueba es el que cambia la cita.
              estado.actualizado ??= v;
              return Promise.resolve([guardada(v)]);
            },
          }),
        }),
      }),
    }),
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AHORA);
  estado.sedeDelHilo = "sede_norte";
  estado.insertado = null;
  estado.actualizado = null;
});
afterEach(() => vi.useRealTimers());

describe("elegirSede", () => {
  const eleccion = (over: Partial<Parameters<typeof elegirSede>[0]> = {}) =>
    elegirSede({
      explicita: null,
      activas: ["centro", "norte", "principal"],
      sedeDelHilo: "centro",
      sedeDelContacto: "norte",
      predeterminada: "principal",
      ...over,
    });

  it("la explícita activa gana sobre la del hilo", () => {
    expect(eleccion({ explicita: "norte" })).toBe("norte");
  });

  it("una explícita retirada o de otra organización es inválida", () => {
    expect(eleccion({ explicita: "sede_retirada" })).toBe("invalida");
    expect(eleccion({ explicita: "sede_de_otra_org" })).toBe("invalida");
  });

  it("sin explícita (null, omitida o vacía) es la del hilo", () => {
    expect(eleccion({ explicita: null })).toBe("centro");
    expect(eleccion({ explicita: undefined })).toBe("centro");
    expect(eleccion({ explicita: "" })).toBe("centro");
  });

  it("con el hilo sin sede (o en una retirada) es la del contacto", () => {
    expect(eleccion({ sedeDelHilo: null })).toBe("norte");
    expect(eleccion({ sedeDelHilo: "sede_retirada" })).toBe("norte");
  });

  it("con el contacto en una sede retirada es la predeterminada", () => {
    expect(eleccion({ sedeDelHilo: null, sedeDelContacto: "sede_retirada" })).toBe("principal");
  });

  it("sin nada de dónde sacarla es null", () => {
    expect(eleccion({ activas: [], sedeDelHilo: null, sedeDelContacto: null, predeterminada: null })).toBeNull();
  });
});

describe("agendar guarda la sede y cuándo se fijó el horario", () => {
  const agendar = (extra: Partial<Parameters<typeof createSessionBooking>[0]> = {}) =>
    createSessionBooking({
      organizationId: "org_1",
      conversationId: "cv_1",
      startUtc: SLOT,
      source: "manual",
      requireOffer: false,
      ...extra,
    });

  it("sin sede explícita escribe la del hilo, con recordatorios y horarioFijadoAt", async () => {
    await agendar();
    expect(estado.insertado).toMatchObject({ sedeId: "sede_norte", sinRecordatorios: false, horarioFijadoAt: AHORA });
  });

  it("la sede explícita y el rechazo de recordatorios se guardan", async () => {
    await agendar({ sedeId: "sede_centro", sinRecordatorios: true });
    expect(estado.insertado).toMatchObject({ sedeId: "sede_centro", sinRecordatorios: true });
  });

  it("una sede que no está activa no inserta nada: el hueco no se consume", async () => {
    const intento = agendar({ sedeId: "sede_ajena" });
    await expect(intento).rejects.toBeInstanceOf(BookingError);
    await expect(intento).rejects.toMatchObject({ code: "invalid", message: "Sede no válida" });
    expect(estado.insertado).toBeNull();
  });
});

describe("mover fija un horario nuevo", () => {
  it("escribe horarioFijadoAt y devuelve el horario anterior", async () => {
    const resultado = await rescheduleBooking({ organizationId: "org_1", bookingId: "bk_1", startUtc: SLOT });
    expect(estado.actualizado).toMatchObject({ scheduledAt: new Date(SLOT), horarioFijadoAt: AHORA });
    expect(resultado.anteriorUtc).toBe(ANTES);
  });
});
