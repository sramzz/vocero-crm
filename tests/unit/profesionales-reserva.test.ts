import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";
import type { HuecoProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T30 — Reservar con recursos. T30a: `resolverRecursos` (la base, la
 * fachada del motor y las banderas se simulan: reglas 4 y 5). T30b añade abajo
 * lo que `createSessionBooking` hace con ese resultado.
 */

const h = vi.hoisted(() => ({
  /** Lo que devolverá `buscarHueco`; `null` ⇒ ya no hay hora. */
  hueco: null as unknown,
  llamadasHueco: [] as { whenISO: string; consulta: Record<string, unknown> }[],
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  buscarHueco: async (_org: string, whenISO: string, consulta: Record<string, unknown>) => {
    h.llamadasHueco.push({ whenISO, consulta });
    return h.hueco;
  },
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { resolverRecursos } from "@/server/agenda/profesionales/reserva";
import { BookingError } from "@/server/agenda/service";

const SLOT = "2026-12-21T15:00:00.000Z";
const ajustes: CalendarSettings = {
  ...DEFAULT_CALENDAR_SETTINGS,
  timezone: "America/Bogota",
  bufferMinutes: 10,
  agendarPorProfesional: true,
};

const servicioValoracion = {
  id: "sv_val", nombre: "Valoración", descripcion: null, duracionMinutos: 30,
  especialidadId: null, especialidadNombre: null, equipamientoRequerido: null,
  agendablePorAgente: true, predeterminado: true, activo: true, orden: 1,
};
const servicioEndo = {
  ...servicioValoracion, id: "sv_endo", nombre: "Endodoncia", duracionMinutos: 90,
  especialidadId: "es_endo", predeterminado: false, agendablePorAgente: false,
};

function huecoDe(extra: Partial<HuecoProfesional> = {}): HuecoProfesional {
  return {
    startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
    profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" },
    sede: { id: "sd_poblado", nombre: "Poblado" },
    salaId: "sl_c1", motivo: "orden",
    ...extra,
  };
}

function pedir(extra: Partial<Parameters<typeof resolverRecursos>[0]> = {}) {
  return resolverRecursos({
    organizationId: "org_1", startUtc: SLOT,
    servicioId: "sv_val", profesionalId: null, sedeId: "sd_poblado",
    contactId: "ct_1", conversationId: "cv_1", porAgente: false,
    settings: ajustes,
    ...extra,
  });
}

async function falla(promesa: Promise<unknown>) {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(BookingError);
  return error as BookingError;
}

beforeEach(() => {
  falsa.reset();
  h.hueco = huecoDe();
  h.llamadasHueco = [];
  falsa.con(schema.servicio, [servicioValoracion]);
  falsa.con(schema.sala, [{ limpiezaMinutos: null }]);
});

describe("resolverRecursos — el profesional pedido", () => {
  it("075 M1 pedir un profesional que no hace el servicio es invalid", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_general" }]);

    const error = await falla(pedir({ servicioId: "sv_endo", profesionalId: "pr_ruiz" }));
    expect(error.code).toBe("invalid");
    expect(error.message).toBe("Ese profesional no hace ese servicio.");
    // Se decide antes de buscar hueco.
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un profesional que no existe es invalid, igual que uno que no hace el servicio", async () => {
    falsa.con(schema.profesional, []);
    const error = await falla(pedir({ profesionalId: "pr_fantasma" }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un profesional inactivo es invalid aunque tenga la especialidad", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: false }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_endo" }]);
    const error = await falla(pedir({ profesionalId: "pr_ruiz" }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese profesional no hace ese servicio." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("si el profesional sí hace el servicio, el hueco se busca para él", async () => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, activo: true }]);
    const recursos = await pedir({ profesionalId: "pr_ruiz" });
    expect(recursos.profesionalId).toBe("pr_ruiz");
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ profesionalId: "pr_ruiz" });
  });

  it("un profesional con la especialidad del servicio sí es apto", async () => {
    falsa.con(schema.servicio, [{ ...servicioEndo, agendablePorAgente: true }]);
    falsa.con(schema.profesional, [{ id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, activo: true }]);
    falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "es_endo" }]);
    h.hueco = huecoDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez" } });
    const recursos = await pedir({ servicioId: "sv_endo", profesionalId: "pr_gomez" });
    expect(recursos.profesionalId).toBe("pr_gomez");
  });
});

describe("resolverRecursos — el servicio", () => {
  it("sin servicioId usa el predeterminado", async () => {
    const recursos = await pedir({ servicioId: undefined });
    expect(recursos.servicioId).toBe("sv_val");
    expect(h.llamadasHueco[0]?.consulta).toMatchObject({ servicioId: "sv_val" });
  });

  it("sin servicioId y sin predeterminado es invalid", async () => {
    falsa.con(schema.servicio, []);
    const error = await falla(pedir({ servicioId: null }));
    expect(error).toMatchObject({ code: "invalid", message: "Falta definir el servicio por defecto." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un servicio que no existe es invalid", async () => {
    falsa.con(schema.servicio, []);
    const error = await falla(pedir({ servicioId: "sv_fantasma" }));
    expect(error.code).toBe("invalid");
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("un servicio inactivo es invalid", async () => {
    falsa.con(schema.servicio, [{ ...servicioValoracion, activo: false }]);
    const error = await falla(pedir());
    expect(error.code).toBe("invalid");
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("por agente, un servicio que solo agenda el personal es invalid", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    const error = await falla(pedir({ servicioId: "sv_endo", porAgente: true }));
    expect(error).toMatchObject({ code: "invalid", message: "Ese servicio lo agenda el personal." });
    expect(h.llamadasHueco).toHaveLength(0);
  });

  it("el personal sí puede agendar ese mismo servicio", async () => {
    falsa.con(schema.servicio, [servicioEndo]);
    const recursos = await pedir({ servicioId: "sv_endo", porAgente: false });
    expect(recursos.servicioId).toBe("sv_endo");
  });
});

describe("resolverRecursos — el hueco", () => {
  it("sin hueco a esa hora es slot_taken", async () => {
    h.hueco = null;
    const error = await falla(pedir());
    expect(error).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse." });
  });

  it("le pasa a buscarHueco todo lo que decide la hora", async () => {
    const ahora = new Date("2026-12-20T12:00:00.000Z");
    await pedir({ excludeBookingId: "bk_9", duracionMinutos: 60, now: ahora });
    expect(h.llamadasHueco).toHaveLength(1);
    expect(h.llamadasHueco[0]).toEqual({
      whenISO: SLOT,
      consulta: {
        servicioId: "sv_val", profesionalId: null, contactId: "ct_1", conversationId: "cv_1",
        sedeId: "sd_poblado", cualquierProfesional: true, excludeBookingId: "bk_9",
        duracionMinutos: 60, now: ahora, settings: ajustes,
      },
    });
  });

  it("devuelve profesional, sala y sede del hueco, y su duración", async () => {
    h.hueco = huecoDe({
      endUtc: "2026-12-21T16:00:00.000Z", salaId: "sl_l1",
      profesional: { id: "pr_gomez", nombre: "Dr. Gómez" }, sede: { id: "sd_laureles", nombre: "Laureles" },
    });
    const recursos = await pedir();
    expect(recursos).toMatchObject({
      servicioId: "sv_val", profesionalId: "pr_gomez", salaId: "sl_l1", sedeId: "sd_laureles",
      duracionMinutos: 60,
    });
    expect(recursos.hueco).toBe(h.hueco);
  });
});

describe("resolverRecursos — la limpieza", () => {
  it("una sala sin limpieza propia usa la del negocio", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: null }]);
    expect((await pedir()).limpiezaMinutos).toBe(10);
  });

  it("una sala con limpieza propia usa la suya", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: 5 }]);
    expect((await pedir()).limpiezaMinutos).toBe(5);
  });

  it("una limpieza propia de 0 minutos se respeta (no cae a la del negocio)", async () => {
    falsa.con(schema.sala, [{ limpiezaMinutos: 0 }]);
    expect((await pedir()).limpiezaMinutos).toBe(0);
  });
});
