import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 T09 — El horario solo admite tipos de cita que esa persona atiende: la
 * comprobación del `PUT` y lo que el `GET` devuelve para el editor. La base es
 * de mentira; banderas y sesión, simuladas (reglas 4 y 5).
 */

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/auth/session", async () => {
  const { politicaDelRol } = await import("@/lib/auth/capacidades");
  return {
    UnauthorizedError: class UnauthorizedError extends Error {},
    requireSession: async () => ({
      userId: "u_1", memberId: "mem_1", organizationId: "org_1", role: "owner", politica: politicaDelRol("owner"),
    }),
  };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return {
    ...original,
    getSettings: async () => ({ ...original.DEFAULT_CALENDAR_SETTINGS, timezone: "America/Bogota" }),
  };
});
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  puedeEditarHorario: async () => "directo",
}));

import { GET } from "@/app/api/agenda/profesionales/[id]/franjas/route";
import { leerAtencion, serviciosAtendidosPor } from "@/server/agenda/profesionales/atencion";
import { referenciasInvalidas } from "@/server/agenda/profesionales/horario-http";

const NO_LO_ATIENDE = "Uno de los tipos de cita no lo atiende esta persona";

const franja = (servicioIds: string[] | null): FranjaDto => ({
  dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds,
});

/** Un doctor con Diseño de sonrisa y tres tipos activos: uno suyo, uno de Ortodoncia y uno sin especialidad. */
function clinica(opciones: { activo?: boolean; excluidos?: string[] } = {}) {
  falsa.con(schema.sede, [{ id: "sede_p" }]);
  falsa.con(schema.profesional, [{ id: "prof_1", nombre: "Dra. Ruiz", activo: opciones.activo ?? true }]);
  falsa.con(schema.profesionalEspecialidad, [{ especialidadId: "esp_sonrisa" }]);
  falsa.con(schema.profesionalServicioExcluido, (opciones.excluidos ?? []).map((servicioId) => ({ servicioId })));
  falsa.con(schema.servicio, [
    { id: "srv_sonrisa", especialidadId: "esp_sonrisa", activo: true },
    { id: "srv_orto", especialidadId: "esp_orto", activo: true },
    { id: "srv_libre", especialidadId: null, activo: true },
  ]);
}

beforeEach(() => falsa.reset());

describe("referenciasInvalidas", () => {
  it("079 ES6 una franja con un tipo que el doctor no atiende se rechaza", async () => {
    clinica();
    expect(await referenciasInvalidas("org_1", [franja(["srv_orto"])], "prof_1")).toBe(NO_LO_ATIENDE);
    // Basta con uno en cualquiera de las franjas.
    expect(await referenciasInvalidas("org_1", [franja(["srv_sonrisa"]), franja(["srv_libre", "srv_orto"])], "prof_1"))
      .toBe(NO_LO_ATIENDE);
    expect(await referenciasInvalidas("org_1", [franja(["srv_sonrisa"])], "prof_1")).toBeNull();
    expect(await referenciasInvalidas("org_1", [franja(["srv_libre"])], "prof_1")).toBeNull();
  });

  it("un tipo de su especialidad que tiene excluido también se rechaza", async () => {
    clinica({ excluidos: ["srv_sonrisa"] });
    expect(await referenciasInvalidas("org_1", [franja(["srv_sonrisa"])], "prof_1")).toBe(NO_LO_ATIENDE);
  });

  it("«todo» no depende de lo que atienda: no hay lista que comprobar", async () => {
    clinica({ excluidos: ["srv_sonrisa", "srv_libre"] });
    expect(await referenciasInvalidas("org_1", [franja(null)], "prof_1")).toBeNull();
  });

  it("un tipo que no existe conserva su mensaje de siempre", async () => {
    clinica();
    expect(await referenciasInvalidas("org_1", [franja(["srv_fantasma"])], "prof_1"))
      .toBe("Uno de los tipos de cita no existe o está desactivado");
  });
});

describe("GET …/franjas", () => {
  it("079 ES6 el horario devuelve los tipos que el doctor atiende", async () => {
    clinica({ excluidos: ["srv_libre"] });
    const res = await GET(
      new Request("http://localhost/api/agenda/profesionales/prof_1/franjas"),
      { params: Promise.resolve({ id: "prof_1" }) }
    );
    expect(res.status).toBe(200);
    expect((await res.json()).servicioIdsAtendidos).toEqual(["srv_sonrisa"]);
  });
});

describe("leerAtencion y serviciosAtendidosPor", () => {
  it("con un doctor inactivo no se reserva, pero su horario conserva lo que atiende", async () => {
    clinica({ activo: false });
    expect(await leerAtencion("org_1", "prof_1")).toBeNull();
    expect(await serviciosAtendidosPor("org_1", "prof_1")).toEqual(["srv_sonrisa", "srv_libre"]);
  });

  it("uno que no existe no atiende nada", async () => {
    expect(await leerAtencion("org_1", "prof_x")).toBeNull();
    expect(await serviciosAtendidosPor("org_1", "prof_x")).toEqual([]);
  });

  it("de uno activo se leen sus especialidades y sus exclusiones", async () => {
    clinica({ excluidos: ["srv_libre"] });
    expect(await leerAtencion("org_1", "prof_1")).toEqual({
      especialidadIds: ["esp_sonrisa"], serviciosExcluidos: ["srv_libre"],
    });
  });
});
