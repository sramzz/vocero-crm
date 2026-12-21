import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 C6 — Retirar la cuenta de un doctor lo deja sin cuenta: el perfil
 * conserva su historia pero ya no apunta a una persona retirada. La base es de
 * mentira; lo que se prueba es que `retirarMiembro` suelta el vínculo ANTES de
 * cerrar la membresía, solo cuando de verdad se retira.
 */

const h = vi.hoisted(() => ({ autorizado: true }));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/equipo/acceso", () => ({ autorizarCambioEquipo: async () => h.autorizado }));
vi.mock("@/server/equipo/presencia", () => ({ cerrarPresencia: async () => undefined }));
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: () => undefined,
}));

import type { SessionContext } from "@/lib/auth/session";
import { politicaDelRol } from "@/lib/auth/capacidades";
import { retirarMiembro } from "@/server/equipo/baja-miembro";

const actor: SessionContext = {
  userId: "u_boss", memberId: "mem_boss", organizationId: "org_1", role: "owner", politica: politicaDelRol("owner")!,
};

beforeEach(() => {
  falsa.reset();
  h.autorizado = true;
});

describe("075 C6 retirarMiembro suelta el perfil de profesional vinculado", () => {
  it("al retirar a una persona desactivada, su perfil queda sin cuenta y luego se cierra la membresía", async () => {
    falsa.con(schema.member, [{ userId: "u_perez", activo: false, retiradoAt: null }]);
    falsa.con(schema.trabajoConversacion, []);
    expect(await retirarMiembro(actor, "mem_perez")).toBe("ok");
    const orden = falsa.escrituras.filter((e) => e.op === "update").map((e) => e.tabla);
    expect(orden).toEqual([schema.profesional, schema.member]);
    expect(falsa.de(schema.profesional, "update")[0]?.valores).toEqual({ memberId: null });
  });

  it("no suelta nada si no se retira: sin permiso, activa, ya retirada, con titularidad vigente o inexistente", async () => {
    h.autorizado = false;
    expect(await retirarMiembro(actor, "mem_perez")).toBe("sin_permiso");
    h.autorizado = true;
    falsa.con(schema.member, [{ userId: "u_perez", activo: true, retiradoAt: null }]);
    expect(await retirarMiembro(actor, "mem_perez")).toBe("miembro_activo");
    falsa.con(schema.member, [{ userId: "u_perez", activo: false, retiradoAt: new Date() }]);
    expect(await retirarMiembro(actor, "mem_perez")).toBe("ok");
    falsa.con(schema.member, [{ userId: "u_perez", activo: false, retiradoAt: null }]);
    falsa.con(schema.trabajoConversacion, [{ id: "cv_1" }]);
    expect(await retirarMiembro(actor, "mem_perez")).toBe("titularidad_vigente");
    falsa.con(schema.member, []);
    expect(await retirarMiembro(actor, "mem_perez")).toBe("miembro_inexistente");
    expect(falsa.escrituras).toEqual([]);
  });
});
