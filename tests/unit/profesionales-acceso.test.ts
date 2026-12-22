import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";

/**
 * 075 T06 — Los permisos del módulo de profesionales. La base y `listarSedes`
 * son de mentira: lo que se prueba es la decisión de cada función.
 */

const h = vi.hoisted(() => ({
  sedes: [] as { id: string }[],
  perfil: null as { id: string; nombre: string } | null,
}));

vi.mock("@/server/equipo/acceso", () => ({
  listarSedes: async () => h.sedes,
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const cadena: Record<string, unknown> = {};
  cadena.select = () => cadena;
  cadena.from = () => cadena;
  cadena.where = () => cadena;
  cadena.limit = () => cadena;
  cadena.then = (resuelve: (v: unknown[]) => unknown) => resuelve(h.perfil ? [h.perfil] : []);
  return { schema, getDb: () => cadena };
});

import {
  perfilDelActor,
  puedeConfigurarCatalogo,
  puedeConfigurarSede,
  puedeEditarHorario,
  puedeGestionarCita,
  sedesConCapacidad,
} from "@/server/agenda/profesionales/acceso";

function actor(role: string): SessionContext {
  return {
    userId: "u_1",
    memberId: "mem_1",
    organizationId: "org_1",
    role,
    politica: politicaDelRol(role)!,
  };
}

beforeEach(() => {
  h.sedes = [];
  h.perfil = null;
});

describe("sedesConCapacidad", () => {
  it("el propietario tiene todas las sedes", async () => {
    expect(await sedesConCapacidad(actor("owner"), "agenda.configurar")).toBe("todas");
    expect(await sedesConCapacidad(actor("owner"), "agenda.operar")).toBe("todas");
  });

  it("el supervisor tiene las sedes que le devuelve listarSedes", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await sedesConCapacidad(actor("supervisor"), "agenda.configurar")).toEqual(["sede_poblado"]);
  });

  it("el operador y el profesional no tienen ninguna", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await sedesConCapacidad(actor("member"), "agenda.configurar")).toEqual([]);
    expect(await sedesConCapacidad(actor("profesional"), "agenda.operar")).toEqual([]);
  });
});

describe("perfilDelActor", () => {
  it("devuelve el perfil vinculado a la cuenta, o null", async () => {
    h.perfil = { id: "prof_ruiz", nombre: "Dra. Ruiz" };
    expect(await perfilDelActor(actor("profesional"))).toEqual({ id: "prof_ruiz", nombre: "Dra. Ruiz" });
    h.perfil = null;
    expect(await perfilDelActor(actor("profesional"))).toBeNull();
  });
});

describe("puedeConfigurarCatalogo", () => {
  it("lo hacen el propietario y el supervisor, no el operador ni el profesional", () => {
    expect(puedeConfigurarCatalogo(actor("owner"))).toBe(true);
    expect(puedeConfigurarCatalogo(actor("supervisor"))).toBe(true);
    expect(puedeConfigurarCatalogo(actor("member"))).toBe(false);
    expect(puedeConfigurarCatalogo(actor("profesional"))).toBe(false);
  });
});

describe("puedeConfigurarSede", () => {
  it("el supervisor de Poblado sí en Poblado y no en Laureles", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await puedeConfigurarSede(actor("supervisor"), "sede_poblado")).toBe(true);
    expect(await puedeConfigurarSede(actor("supervisor"), "sede_laureles")).toBe(false);
  });

  it("el propietario en cualquiera; el operador en ninguna", async () => {
    expect(await puedeConfigurarSede(actor("owner"), "sede_laureles")).toBe(true);
    expect(await puedeConfigurarSede(actor("member"), "sede_poblado")).toBe(false);
  });
});

describe("puedeEditarHorario", () => {
  it("el propietario edita directo", async () => {
    expect(await puedeEditarHorario(actor("owner"), "prof_ruiz", ["sede_laureles"])).toBe("directo");
  });

  it("el supervisor edita directo si todas las franjas son de sus sedes", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await puedeEditarHorario(actor("supervisor"), "prof_ruiz", ["sede_poblado"])).toBe("directo");
  });

  it("el supervisor con una franja en Laureles no edita directo", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await puedeEditarHorario(actor("supervisor"), "prof_ruiz", ["sede_poblado", "sede_laureles"])).toBe("no");
  });

  it("075 P3 el profesional edita solo su propio horario", async () => {
    h.perfil = { id: "prof_ruiz", nombre: "Dra. Ruiz" };
    expect(await puedeEditarHorario(actor("profesional"), "prof_ruiz", ["sede_poblado"])).toBe("propio");
    expect(await puedeEditarHorario(actor("profesional"), "prof_otro", ["sede_poblado"])).toBe("no");
  });

  it("el operador sin perfil no edita ninguno", async () => {
    expect(await puedeEditarHorario(actor("member"), "prof_ruiz", ["sede_poblado"])).toBe("no");
  });
});

describe("puedeGestionarCita", () => {
  it("el propietario gestiona cualquiera, también sin sede", async () => {
    expect(await puedeGestionarCita(actor("owner"), { sedeId: null })).toBe(true);
    expect(await puedeGestionarCita(actor("owner"), { sedeId: "sede_laureles" })).toBe(true);
  });

  it("el supervisor solo las de sus sedes; sin sede, no", async () => {
    h.sedes = [{ id: "sede_poblado" }];
    expect(await puedeGestionarCita(actor("supervisor"), { sedeId: "sede_poblado" })).toBe(true);
    expect(await puedeGestionarCita(actor("supervisor"), { sedeId: "sede_laureles" })).toBe(false);
    expect(await puedeGestionarCita(actor("supervisor"), { sedeId: null })).toBe(false);
  });

  it("el operador no gestiona ninguna", async () => {
    expect(await puedeGestionarCita(actor("member"), { sedeId: "sede_poblado" })).toBe(false);
  });
});
