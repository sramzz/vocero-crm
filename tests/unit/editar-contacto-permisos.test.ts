import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, it, vi } from "vitest";
import type { SessionContext } from "@/lib/auth/session";
import { politicaDelRol } from "@/lib/auth/capacidades";

/**
 * 068 — Propietario y supervisor cambian la etapa, el monto, la prioridad, las
 * notas y los datos de un contacto sin llevar su conversación; el operador, solo
 * con ella a su cargo. Con base real lo recorre `scripts/e2e-roles-sedes.mjs`.
 */

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  return { schema, getDb: () => drizzle.mock({ schema }) };
});

const { contactoEditable, contactoOperable } = await import("@/server/trabajo/acceso");

function actor(role: string) {
  const politica = politicaDelRol(role);
  if (!politica) throw new Error(`rol sin política: ${role}`);
  return { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role, politica } as SessionContext;
}

const sqlDe = (clausula: SQL) => new PgDialect().sqlToQuery(clausula).sql;

describe("068 quién puede editar un contacto", () => {
  it("el propietario, cualquiera: no se mira quién lleva la conversación", () => {
    expect(sqlDe(contactoEditable(actor("owner"), "ct_1"))).toBe("true");
  });

  it("el supervisor, los de sus sedes, sin mirar quién lleva la conversación", () => {
    const condicion = sqlDe(contactoEditable(actor("supervisor"), "ct_1"));
    expect(condicion).toContain('"miembro_sede"');
    expect(condicion).not.toContain('"trabajo_conversacion"');
  });

  it("el operador y el administrador heredado, como antes: con la conversación a su cargo", () => {
    for (const rol of ["member", "admin"]) {
      const condicion = sqlDe(contactoEditable(actor(rol), "ct_1"));
      expect(condicion).toContain('"trabajo_conversacion"');
      expect(condicion).toBe(sqlDe(contactoOperable(actor(rol), "ct_1")));
    }
  });
});
