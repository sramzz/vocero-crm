import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 — Un recordatorio o aviso (`origin = 'automatico'`) no le contesta a
 * nadie. Aquí, las tres lecturas que deciden «ya le contestamos»: Resultados
 * (ventanas por vencer), lo que se le entrega al cerebro y el reloj de espera
 * del hilo. Se mira la condición que cada una manda a Postgres; su efecto
 * contra datos lo prueba el guion E2E.
 */

/** Base de mentira: anota cada consulta con su tabla y su condición. */
const base = vi.hoisted(() => ({
  consultas: [] as { tabla: unknown; where: unknown }[],
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const consulta = () => {
    let tabla: unknown;
    const c: Record<string, unknown> = {};
    c.from = (t: unknown) => {
      tabla = t;
      return c;
    };
    for (const paso of ["innerJoin", "leftJoin", "groupBy", "orderBy", "limit"]) c[paso] = () => c;
    c.where = (where: unknown) => {
      base.consultas.push({ tabla, where });
      return c;
    };
    c.then = (resuelve: (filas: unknown[]) => unknown) => resuelve([]);
    return c;
  };
  return { ...(await importOriginal<typeof import("@/lib/db")>()), getDb: () => ({ select: consulta }) };
});
vi.mock("@/server/inbox/queries", () => ({ getConversation: async () => ({ conversation: { isTest: false } }) }));
vi.mock("@/server/trabajo/estado", () => ({ leerTrabajo: async () => null }));
vi.mock("@/server/equipo/horarios", () => ({
  HORARIO_PREDETERMINADO: { umbralMinutos: 30 },
  horarioDeRecepcion: vi.fn(),
  horarioDeSede: vi.fn(),
  minutosDeServicio: () => 0,
}));
vi.mock("@/server/equipo/presencia", () => ({ obtenerPresencia: vi.fn() }));

import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { hygieneBlock } from "@/server/analytics/hygiene";
import { rafagaDe } from "@/server/brains/deliver";
import { esperasDelHilo } from "@/server/trabajo/esperas";

beforeEach(() => {
  base.consultas = [];
});

/** Las consultas a una tabla, ya en SQL y con los espacios colapsados. */
const consultasA = (tabla: unknown) =>
  base.consultas
    .filter((c) => c.tabla === tabla)
    .map((c) => {
      const { sql, params } = new PgDialect().sqlToQuery(c.where as SQL);
      return { sql: sql.replace(/\s+/g, " "), params };
    });

describe("Resultados · ventanas por vencer", () => {
  it("«ya contestamos» es un saliente posterior al cliente que no sea automático, no la última actividad", async () => {
    await hygieneBlock("org_1", "COP");
    const [ventanas] = consultasA(schema.conversation);
    expect(ventanas!.sql).toContain(
      "not exists ( select 1 from message r where r.organization_id = $"
    );
    expect(ventanas!.sql).toContain('and r.conversation_id = "conversation"."id"');
    expect(ventanas!.sql).toContain(
      `and r.direction = 'out' and r.origin <> 'automatico' and coalesce(r.wa_timestamp, r.created_at) > "conversation"."last_inbound_at"`
    );
    // La última actividad la mueve también un recordatorio.
    expect(ventanas!.sql).not.toContain("last_message_at");
  });
});

describe("la ráfaga que se le debe al cerebro", () => {
  it("lo atrasado solo lo salda una persona: un envío automático no cuenta", async () => {
    await rafagaDe("org_1", "cv_1", ["msg_atrasado"]);
    const atrasados = consultasA(schema.message).at(-1)!;
    expect(atrasados.sql).toContain(
      "and s.direction = 'out' and s.ai_generated = false and s.origin <> 'automatico'"
    );
  });
});

describe("el reloj de espera del hilo", () => {
  it("ni la última salida ni la última de una persona cuentan un envío automático", async () => {
    const actor = { organizationId: "org_1", politica: {} } as unknown as SessionContext;
    await esperasDelHilo(actor, "cv_1");
    const salidas = consultasA(schema.message).filter((c) => c.params.includes("out"));
    expect(salidas).toHaveLength(2);
    for (const consulta of salidas) {
      expect(consulta.sql).toContain('"message"."origin" <> $');
      expect(consulta.params).toContain("automatico");
    }
  });
});
