import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import type { CalendarSettings } from "@/server/agenda/settings";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 080 T10 — Reservar en el consultorio pedido (`resolverRecursos` con `salaId`).
 * La base y la fachada del motor se simulan: la sala que se guarda es la que
 * devuelve el motor (R1), y si solo falla la sala el mensaje lo dice (G9).
 */

const h = vi.hoisted(() => ({
  /** Lo que devuelve `buscarHueco`, según si la consulta trae o no una sala. */
  conSala: null as unknown,
  sinSala: null as unknown,
  llamadas: [] as Record<string, unknown>[],
  /** Los valores que cada `where` comparó. */
  consultados: [] as unknown[],
}));

function parametros(nodo: unknown): unknown[] {
  if (typeof nodo !== "object" || nodo === null) return [];
  const o = nodo as { queryChunks?: unknown[]; value?: unknown };
  if (Array.isArray(o.queryChunks)) return o.queryChunks.flatMap(parametros);
  return "encoder" in o && "value" in o ? [o.value] : [];
}

vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/disponibilidad", () => ({
  buscarHueco: async (_org: string, _when: string, consulta: Record<string, unknown>) => {
    h.llamadas.push(consulta);
    return "salaId" in consulta ? h.conSala : h.sinSala;
  },
  huecosProfesional: async () => ({ huecos: [], preferido: null, motivoVacio: null }),
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ajustes }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const base = dbFalsa() as { select: () => Record<string, (...a: unknown[]) => unknown> } & Record<string, unknown>;
      return {
        ...base,
        select: () => {
          const consulta = base.select();
          const donde = consulta.where!;
          consulta.where = (condicion: unknown) => {
            h.consultados.push(...parametros(condicion));
            return donde(condicion);
          };
          return consulta;
        },
      };
    },
  };
});

import { resolverRecursos } from "@/server/agenda/profesionales/reserva";
import { BookingError } from "@/server/agenda/service";

const SLOT = "2026-12-21T15:00:00.000Z";
const ajustes = { bufferMinutes: 10, timezone: "America/Bogota", agendarPorProfesional: true } as unknown as CalendarSettings;

const hueco = (salaId: string, nombre: string) => ({
  startUtc: SLOT, endUtc: "2026-12-21T15:30:00.000Z", label: "lun 21 dic, 10:00",
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, sede: { id: "sd_poblado", nombre: "Poblado" },
  salaId, sala: { id: salaId, nombre }, motivo: "orden",
});

/** Lo que `obtenerSala` lee: una sala con su sede. */
const sala = (activa: boolean) => ({
  id: "sa_c2", nombre: "Consultorio 2", sedeId: "sd_poblado", sedeNombre: "Poblado",
  equipamiento: [], limpiezaMinutos: null, activa, orden: 2,
});

const pedir = (salaId?: string | null) =>
  resolverRecursos({
    organizationId: "org_1", startUtc: SLOT, servicioId: "sv_val", profesionalId: null, sedeId: "sd_poblado",
    contactId: "ct_1", conversationId: null, porAgente: false, settings: ajustes,
    ...(salaId === undefined ? {} : { salaId }),
  });
async function falla(promesa: Promise<unknown>) {
  const error = await promesa.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(BookingError);
  return error as BookingError;
}

beforeEach(() => {
  falsa.reset();
  h.conSala = hueco("sa_c2", "Consultorio 2");
  h.sinSala = hueco("sa_c1", "Consultorio 1");
  h.llamadas = [];
  h.consultados = [];
  falsa.con(schema.servicio, [{
    id: "sv_val", nombre: "Valoración", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null,
    agendablePorAgente: true, predeterminado: true, activo: true, orden: 1,
  }]);
  falsa.con(schema.sala, [sala(true)]);
});

describe("resolverRecursos con el consultorio pedido", () => {
  it("080 G8 resolverRecursos devuelve la sala pedida", async () => {
    expect(await pedir("sa_c2")).toMatchObject({ salaId: "sa_c2", sedeId: "sd_poblado", profesionalId: "pr_ruiz" });
    expect(h.llamadas).toHaveLength(1);
    expect(h.llamadas[0]).toMatchObject({ salaId: "sa_c2", servicioId: "sv_val", cualquierProfesional: true });
  });

  it("080 G9 sin hueco en la sala pedida pero sí en otra: slot_taken con su mensaje", async () => {
    h.conSala = null;
    expect(await falla(pedir("sa_c2"))).toMatchObject({
      code: "slot_taken", message: "Esa sala no se puede usar a esa hora.",
    });
    expect(h.llamadas).toHaveLength(2);
    expect(h.llamadas[1]).not.toHaveProperty("salaId");
  });

  it("sin hueco ni con sala ni sin ella, el mensaje es el de siempre", async () => {
    h.conSala = null;
    h.sinSala = null;
    expect(await falla(pedir("sa_c2"))).toMatchObject({ code: "slot_taken", message: "Ese horario acaba de ocuparse." });
  });

  it("080 R5 una sala de otra organización no existe", async () => {
    falsa.con(schema.sala, []);
    expect(await falla(pedir("sa_ajena"))).toMatchObject({ code: "invalid", message: "Esa sala no existe." });
    // La sala se buscó dentro de la organización de quien agenda.
    expect(h.consultados).toEqual(expect.arrayContaining(["org_1", "sa_ajena"]));
    expect(h.llamadas).toHaveLength(0);
  });

  it("una sala inactiva tampoco existe", async () => {
    falsa.con(schema.sala, [sala(false)]);
    expect(await falla(pedir("sa_c2"))).toMatchObject({ code: "invalid", message: "Esa sala no existe." });
    expect(h.llamadas).toHaveLength(0);
  });

  it.each([undefined, null])("sin sala pedida (%s) se busca una vez y sin el campo", async (salaId) => {
    expect((await pedir(salaId)).salaId).toBe("sa_c1");
    expect(h.llamadas).toHaveLength(1);
    expect(h.llamadas[0]).not.toHaveProperty("salaId");
  });
});
