/**
 * 078 T16 — `GET /api/agenda/disponibilidad` y `…/profesionales` (contrato
 * §§ 2.1 y 2.2). La primera parte prueba las rutas con `fechas.ts` simulado; la
 * segunda, `listarParaDisponibilidad` y `sedesDelProfesional` con la base de mentira.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

const h = vi.hoisted(() => ({
  bandera: true,
  sesion: null as unknown,
  /** Con un valor, la ruta recibe eso; con `undefined`, corre la función de verdad. */
  disponibilidad: undefined as unknown,
  lista: undefined as unknown,
  llamadas: [] as unknown[],
}));

const dueño = {
  userId: "usr_1", memberId: "mem_1", organizationId: "org_1", role: "owner",
  politica: { "agenda.configurar": "organizacion" } as Record<string, string>,
};
const doctora = { ...dueño, memberId: "mem_dra", role: "profesional", politica: {} };

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => h.sesion,
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Bogota" }) }));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => [{ id: "sd_laureles", nombre: "Laureles" }] }));
vi.mock("@/server/agenda/profesionales/fechas", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/profesionales/fechas")>();
  return {
    ...original,
    leerDisponibilidad: async (_actor: unknown, consulta: unknown) => {
      h.llamadas.push(consulta);
      return h.disponibilidad;
    },
    listarParaDisponibilidad: async (actor: never, ahora?: Date) => h.lista ?? original.listarParaDisponibilidad(actor, ahora),
  };
});

import { GET } from "@/app/api/agenda/disponibilidad/route";
import { GET as GET_PANEL } from "@/app/api/agenda/disponibilidad/profesionales/route";
import { listarParaDisponibilidad, sedesDelProfesional } from "@/server/agenda/profesionales/fechas";

const pedir = (query: string) => GET(new Request(`http://localhost/api/agenda/disponibilidad${query}`));
const codigo = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;
const RANGO = "?profesionalId=pr_1&from=2027-01-01&to=2027-03-31";

beforeEach(() => {
  falsa.reset();
  h.bandera = true;
  h.sesion = dueño;
  h.disponibilidad = { profesional: { id: "pr_1", nombre: "Dra. Fechas" }, fechas: [] };
  h.lista = undefined;
  h.llamadas = [];
});

describe("GET /api/agenda/disponibilidad", () => {
  it("con la bandera apagada no existe", async () => {
    h.bandera = false;
    expect((await pedir(RANGO)).status).toBe(404);
    expect((await GET_PANEL()).status).toBe(404);
    expect(h.llamadas).toEqual([]);
  });

  it("devuelve lo que lee, tal cual", async () => {
    const r = await pedir(RANGO);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(h.disponibilidad);
    expect(h.llamadas).toEqual([{ profesionalId: "pr_1", from: "2027-01-01", to: "2027-03-31" }]);
  });

  it("078 RG5 quien no puede editar el horario no lee la disponibilidad", async () => {
    h.disponibilidad = "sin_permiso";
    const r = await pedir(RANGO);
    expect(r.status).toBe(403);
    expect(await codigo(r)).toBe("forbidden");
  });

  it("un profesional que no existe es 404", async () => {
    h.disponibilidad = "no_encontrado";
    expect((await pedir(RANGO)).status).toBe(404);
  });

  it("078 L2 un rango de más de 190 días se rechaza", async () => {
    // 190 días, los dos incluidos, sí; 191 no.
    expect((await pedir("?profesionalId=pr_1&from=2027-01-01&to=2027-07-09")).status).toBe(200);
    for (const q of ["from=2027-01-01&to=2027-07-10", "from=2027-03-02&to=2027-03-01", "from=2027-02-30&to=2027-03-01"]) {
      const r = await pedir(`?profesionalId=pr_1&${q}`);
      expect(r.status, q).toBe(422);
      expect(await codigo(r), q).toBe("rango_invalido");
    }
  });

  it("sin parámetros es 422, nunca 500", async () => {
    for (const q of ["", "?from=2027-01-01&to=2027-01-31", "?profesionalId=pr_1", "?profesionalId=pr_1&from=ayer&to=hoy"]) {
      expect((await pedir(q)).status, q).toBe(422);
    }
    expect(h.llamadas).toEqual([]);
  });
});

describe("GET /api/agenda/disponibilidad/profesionales", () => {
  const AHORA = new Date("2027-03-01T15:00:00Z");
  function catalogo() {
    falsa.con(schema.profesional, [
      { id: "pr_1", nombre: "Dra. Fechas", orden: 1, activo: true, memberId: null },
      { id: "pr_2", nombre: "Dra. Ruiz", orden: 2, activo: true, memberId: null },
    ]);
    falsa.con(schema.franjaProfesional, [
      { profesionalId: "pr_2", sedeId: "sd_poblado", dia: "wed", id: "sd_poblado", nombre: "Poblado" },
      { profesionalId: "pr_2", sedeId: "sd_poblado", dia: "mon", id: "sd_poblado", nombre: "Poblado" },
    ]);
    const suelta = { profesionalId: "pr_1", sedeId: "sd_laureles", fin: "12:00", salaId: null, serieId: null };
    falsa.con(schema.franjaFecha, [
      { ...suelta, id: "ff_0", fecha: "2027-03-01", inicio: "09:00" },
      { ...suelta, id: "ff_1", fecha: "2027-03-09", inicio: "09:00" },
      { ...suelta, id: "ff_2", fecha: "2027-03-09", inicio: "14:00" },
      { ...suelta, id: "ff_3", fecha: "2027-03-16", inicio: "09:00" },
    ]);
  }

  it("quien configura en toda la organización ve a todos, con sus días y cuántas fechas quedan", async () => {
    catalogo();
    expect(await listarParaDisponibilidad(dueño as never, AHORA)).toEqual([
      // Hoy no cuenta, y dos franjas el mismo día son un día.
      { id: "pr_1", nombre: "Dra. Fechas", especialidades: "", diasSemana: [], fechasFuturas: 2, puedo: "directo" },
      { id: "pr_2", nombre: "Dra. Ruiz", especialidades: "", diasSemana: ["mon", "wed"], fechasFuturas: 0, puedo: "directo" },
    ]);
  });

  it("un supervisor de sede solo ve a quien atiende en la suya, también por fechas", async () => {
    catalogo();
    const supervisor = { ...dueño, role: "supervisor", politica: { "agenda.configurar": "sedes" } };
    const lista = await listarParaDisponibilidad(supervisor as never, AHORA);
    expect((lista as { id: string }[]).map((p) => p.id)).toEqual(["pr_1"]);
  });

  it("la cuenta de un doctor recibe 200 con solo su perfil", async () => {
    catalogo();
    // `perfilDelActor` lee la primera fila de `profesional`; el catálogo, la siguiente lectura.
    falsa.conEnOrden(schema.profesional, [[{ id: "pr_1", nombre: "Dra. Fechas" }]]);
    h.sesion = doctora;
    const r = await GET_PANEL();
    expect(r.status).toBe(200);
    const { profesionales } = (await r.json()) as { profesionales: { id: string; puedo: string }[] };
    expect(profesionales.map((p) => [p.id, p.puedo])).toEqual([["pr_1", "propio"]]);
  });

  it("quien no configura ni es doctor recibe 403", async () => {
    h.sesion = { ...dueño, role: "operador", politica: { "agenda.operar": "sedes" } };
    expect((await GET_PANEL()).status).toBe(403);
  });

  it("las sedes de un profesional son las de su semana más las de sus fechas", async () => {
    falsa.con(schema.franjaProfesional, [{ sedeId: "sd_poblado", dia: "mon", inicio: "08:00", fin: "12:00", servicioIds: null }]);
    falsa.con(schema.franjaFecha, [{ sedeId: "sd_laureles" }, { sedeId: "sd_poblado" }]);
    expect((await sedesDelProfesional("org_1", "pr_1", "2027-03-01")).sort()).toEqual(["sd_laureles", "sd_poblado"]);
  });
});
