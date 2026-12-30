import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 R10 — Cada módulo de la agenda por profesional prueba SUS lecturas: toda
 * consulta que arma lleva `organization_id` y la organización de quien llama
 * (Constitución III, regla 3). La base es de mentira (regla 4) pero anota cada
 * `where` con la tabla de su `from`; el SQL se compila con el dialecto de
 * Postgres y se comprueba que nombra la columna y que su parámetro es `org_1`.
 *
 * Si alguien quita `scoped()` de una de estas lecturas, la prueba de ese módulo
 * falla con la tabla que quedó sin organización. (El módulo de carga del motor
 * tiene la suya en `profesionales-carga.test.ts`.)
 */

const h = vi.hoisted(() => ({
  consultas: [] as { tabla: unknown; condicion: unknown }[],
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  const anotar = (db: Record<string, unknown>) => {
    const anotada = (metodo: "select" | "selectDistinct") => {
      const seleccionar = db[metodo] as (...x: unknown[]) => Record<string, (...a: unknown[]) => unknown>;
      return (...args: unknown[]) => {
        const cadena = seleccionar(...args);
        let tabla: unknown;
        const from = cadena.from!;
        const where = cadena.where!;
        cadena.from = (t: unknown) => {
          tabla = t;
          return from(t);
        };
        cadena.where = (condicion: unknown) => {
          h.consultas.push({ tabla, condicion });
          return where(condicion);
        };
        return cadena;
      };
    };
    db.select = anotada("select");
    db.selectDistinct = anotada("selectDistinct");
    return db;
  };
  return {
    ...original,
    getDb: () => {
      const db = anotar(dbFalsa());
      // Las transacciones usan la misma base anotada.
      db.transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(db);
      return db;
    },
  };
});
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: () => {},
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => [] }));
vi.mock("@/server/inbox/acceso-tramos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/inbox/acceso-tramos")>()),
  conversacionVisible: () => undefined,
}));
vi.mock("@/server/recordatorios/avisos", () => ({
  disponibilidadDeAvisos: async () => ({}),
  avisarCambioDeCita: async () => ({ estado: "enviado", envioId: "env_1" }),
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  puedeEditarHorario: async () => "si",
}));

import { buscarProfesional, referenciasInvalidas } from "@/server/agenda/profesionales/horario-http";
import { crearProfesional, listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { resolverRecursos } from "@/server/agenda/profesionales/reserva";
import { listarSolicitud, simularCambio, solicitudPendienteDe } from "@/server/agenda/profesionales/solicitudes";
import { listarPendientes } from "@/server/agenda/profesionales/pendientes";

const ORG = "org_1";
const actor = (role = "owner"): SessionContext => ({
  userId: "u_1", memberId: "mem_1", organizationId: ORG, role, politica: politicaDelRol(role) ?? {},
});

const nombreDe = (tabla: unknown) => {
  const t = tabla as Record<symbol, unknown>;
  const simbolo = Object.getOwnPropertySymbols(t).find((s) => s.description === "drizzle:Name");
  return simbolo ? String(t[simbolo]) : "?";
};

/** Cada lectura anotada: su tabla y SQL compilado. */
const lecturas = () =>
  h.consultas.map((c) => ({ tabla: nombreDe(c.tabla), ...new PgDialect().sqlToQuery(c.condicion as SQL) }));

/** Todas las lecturas de la llamada llevan la columna y la organización; si no, nombra la tabla. */
function sinOrganizacion(): string[] {
  return lecturas()
    .filter((l) => !l.sql.includes("organization_id") || !l.params.includes(ORG))
    .map((l) => l.tabla);
}

/** Que se leyó (al menos) esa tabla, para que la prueba no pase por no haber leído nada. */
const tablasLeidas = () => new Set(lecturas().map((l) => l.tabla));

beforeEach(() => {
  falsa.reset();
  h.consultas.length = 0;
});

describe("075 R10 toda lectura lleva la organización (regla 3)", () => {
  it("horario-http: buscarProfesional", async () => {
    await buscarProfesional(ORG, "pr_1");
    expect(tablasLeidas()).toEqual(new Set(["profesional"]));
    expect(sinOrganizacion()).toEqual([]);
  });

  it("horario-http: referenciasInvalidas lee las sedes y los servicios por la organización", async () => {
    falsa.con(schema.sede, [{ id: "sd_1" }]);
    falsa.con(schema.servicio, [{ id: "sv_1", especialidadId: null, activo: true }]);
    falsa.con(schema.profesional, [{ id: "pr_1", activo: true }]);
    const problema = await referenciasInvalidas(ORG, [
      { dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sd_1", servicioIds: ["sv_1"] },
    ], "pr_1");
    expect(problema).toBeNull();
    expect(tablasLeidas()).toEqual(
      new Set(["sede", "servicio", "profesional", "profesional_especialidad", "profesional_servicio_excluido"])
    );
    expect(sinOrganizacion()).toEqual([]);
  });

  it("profesionales: la lista lee profesionales, especialidades, sedes, cuentas y solicitudes por la organización", async () => {
    falsa.con(schema.profesional, [{ id: "pr_1", nombre: "Ruiz", orden: 0, activo: true, memberId: "mem_9" }]);
    await listarProfesionales(ORG, { incluirInactivos: true });
    expect(tablasLeidas()).toEqual(
      new Set([
        "profesional", "profesional_especialidad", "profesional_servicio_excluido", "franja_profesional", "franja_fecha",
        "member", "solicitud_cambio", "calendar_settings",
      ])
    );
    expect(sinOrganizacion()).toEqual([]);
  });

  it("profesionales: crear lee la cuenta vinculada (member) y las especialidades por la organización", async () => {
    falsa.con(schema.member, [{ role: "profesional", activo: true, retiradoAt: null }]);
    falsa.con(schema.especialidad, []);
    const r = await crearProfesional(actor(), { nombre: "Ruiz", memberId: "mem_9", especialidadIds: ["es_1"] });
    expect(r).toMatchObject({ ok: false, error: "especialidad_invalida" });
    expect(tablasLeidas()).toEqual(new Set(["profesional", "member", "especialidad"]));
    expect(sinOrganizacion()).toEqual([]);
  });

  it("reserva: resolverRecursos lee el servicio, el profesional y sus especialidades por la organización", async () => {
    falsa.con(schema.servicio, [
      { id: "sv_1", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null, agendablePorAgente: true, activo: true },
    ]);
    falsa.con(schema.profesional, [{ id: "pr_1", nombre: "Ruiz", orden: 0, activo: true }]);
    await resolverRecursos({
      organizationId: ORG, startUtc: "2026-12-21T15:00:00.000Z", servicioId: "sv_1", profesionalId: "pr_1",
      sedeId: null, contactId: "ct_1", porAgente: false,
      settings: { timezone: "America/Bogota", bufferMinutes: 0 } as never,
    }).catch(() => undefined);
    for (const tabla of ["servicio", "profesional", "profesional_especialidad"]) expect(tablasLeidas().has(tabla), tabla).toBe(true);
    expect(sinOrganizacion()).toEqual([]);
  });

  it("solicitudes: leer la solicitud (pendiente de un profesional o por id) lleva la organización", async () => {
    await solicitudPendienteDe(ORG, "pr_1");
    await listarSolicitud(actor(), "sol_1");
    expect(tablasLeidas().has("solicitud_cambio")).toBe(true);
    expect(sinOrganizacion()).toEqual([]);
  });

  it("solicitudes: simular un cambio busca al profesional por la organización", async () => {
    await simularCambio(actor(), "pr_1", { tipo: "horario", franjas: [] });
    expect(tablasLeidas().has("profesional")).toBe(true);
    expect(sinOrganizacion()).toEqual([]);
  });

  it("pendientes: el listado lee los pendientes, las citas y sus conversaciones por la organización", async () => {
    falsa.con(schema.pendienteAgenda, [
      {
        id: "pa_1", tipo: "avisar_cliente", sedeId: null, profesionalId: null, bookingId: "bk_1", solicitudId: null,
        detalle: { tipo: "avisar_cliente", aviso: "cancelacion", resumen: "x" }, createdAt: new Date(),
      },
    ]);
    falsa.con(schema.booking, [
      { id: "bk_1", bookingId: "bk_1", conversationId: "cv_1", scheduledAt: new Date(), isTest: false, status: "agendada" },
    ]);
    await listarPendientes(actor());
    expect(tablasLeidas().has("pendiente_agenda")).toBe(true);
    // La cita se lee dos veces: «abrir chat» y los datos del aviso (`citasDelAviso`).
    expect(lecturas().filter((l) => l.tabla === "booking").length).toBeGreaterThanOrEqual(2);
    expect(sinOrganizacion()).toEqual([]);
  });
});
