import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { politicaDelRol, tieneCapacidad } from "@/lib/auth/capacidades";
import { schema } from "@/lib/db";
import { accesoDeSesion } from "@/server/auth/on-signup";
import { calcularBloqueos, dependenciasDeSede, type DependenciasSede } from "@/server/equipo/baja-sede";

const { requireSession, retirarSede, vistaPreviaBajaSede, retirarMiembro, cambiarSedeContactoSinHilo } = vi.hoisted(() => ({
  requireSession: vi.fn(), retirarSede: vi.fn(), vistaPreviaBajaSede: vi.fn(),
  retirarMiembro: vi.fn(), cambiarSedeContactoSinHilo: vi.fn(),
}));
vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession,
}));
vi.mock("@/server/equipo/baja-sede", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/equipo/baja-sede")>()),
  retirarSede, vistaPreviaBajaSede,
}));
vi.mock("@/server/equipo/baja-miembro", () => ({ retirarMiembro }));
vi.mock("@/server/inbox/sede-contacto", () => ({ cambiarSedeContactoSinHilo }));

const sinConteos: DependenciasSede["conteos"] = {
  numeroDedicado: 0, reglasTerritoriales: 0, personalActivo: 0, contactos: 0,
  contactosSinHilo: 0, trabajoPendiente: 0, citasPendientes: 0,
};

function sesionDe(role: string) {
  return { userId: "u", memberId: "m", organizationId: "org", role, politica: politicaDelRol(role) };
}
const ctxSede = { params: Promise.resolve({ id: "sede_1" }) };
const ctxMiembro = { params: Promise.resolve({ memberId: "member_1" }) };
const peticion = (metodo: string, cuerpo?: unknown) =>
  new Request("http://localhost", { method: metodo, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("S02a/S02b — bloqueos por dependencias actuales", () => {
  it("sin dependencias no bloquea (un vínculo solo histórico no cuenta)", () => {
    expect(calcularBloqueos(sinConteos)).toEqual([]);
  });

  it("cada categoría pasa de 0 a 1 y bloquea por sí sola", () => {
    const casos: [Partial<DependenciasSede["conteos"]>, string][] = [
      [{ numeroDedicado: 1 }, "configuracion"],
      [{ reglasTerritoriales: 1 }, "configuracion"],
      [{ personalActivo: 1 }, "personal"],
      [{ contactos: 1, contactosSinHilo: 1 }, "contactos"],
      [{ trabajoPendiente: 1 }, "trabajo"],
      [{ citasPendientes: 1 }, "citas"],
    ];
    for (const [parcial, esperado] of casos) {
      expect(calcularBloqueos({ ...sinConteos, ...parcial })).toEqual([esperado]);
      expect(calcularBloqueos(sinConteos)).toEqual([]);
    }
  });

  it("número dedicado y reglas se agrupan en una sola categoría", () => {
    expect(calcularBloqueos({ ...sinConteos, numeroDedicado: 1, reglasTerritoriales: 3 })).toEqual(["configuracion"]);
  });
});

describe("capacidades de baja: solo el propietario", () => {
  it("owner sí; admin, supervisor y operador no", () => {
    for (const capacidad of ["sedes.retirar", "equipo.retirar"] as const) {
      expect(tieneCapacidad("owner", capacidad)).toBe(true);
      for (const rol of ["admin", "supervisor", "member", "desconocido"]) {
        expect(tieneCapacidad(rol, capacidad)).toBe(false);
      }
    }
  });
});

describe("DELETE /api/settings/sedes/{id}", () => {
  it("sin sesión responde 401 y no toca nada", async () => {
    const { UnauthorizedError } = await import("@/lib/auth/session");
    requireSession.mockRejectedValue(new UnauthorizedError());
    const { DELETE } = await import("@/app/api/settings/sedes/[id]/route");
    expect((await DELETE(peticion("DELETE"), ctxSede)).status).toBe(401);
    expect(retirarSede).not.toHaveBeenCalled();
  });

  it("supervisor con acceso a todas las sedes, operador y admin reciben 403", async () => {
    const { DELETE } = await import("@/app/api/settings/sedes/[id]/route");
    for (const rol of ["supervisor", "member", "admin"]) {
      requireSession.mockResolvedValue(sesionDe(rol));
      expect((await DELETE(peticion("DELETE"), ctxSede)).status).toBe(403);
    }
    expect(retirarSede).not.toHaveBeenCalled();
  });

  it("mapea 404, 409 accionables y 200 idempotente", async () => {
    const { DELETE } = await import("@/app/api/settings/sedes/[id]/route");
    requireSession.mockResolvedValue(sesionDe("owner"));
    const fecha = new Date("2026-12-04T10:00:00.000Z");

    retirarSede.mockResolvedValueOnce({ estado: "sede_inexistente" });
    expect((await DELETE(peticion("DELETE"), ctxSede)).status).toBe(404);

    for (const [estado, codigo] of [
      ["ultima_sede", "ultima_sede"], ["sustituta_requerida", "sustituta_requerida"],
      ["sustituta_invalida", "sustituta_invalida"],
    ] as const) {
      retirarSede.mockResolvedValueOnce({ estado });
      const res = await DELETE(peticion("DELETE"), ctxSede);
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe(codigo);
    }

    const dependencias = { bloqueos: ["configuracion"], conteos: { ...sinConteos, reglasTerritoriales: 1 } };
    retirarSede.mockResolvedValueOnce({ estado: "dependencias", dependencias });
    const conflicto = await DELETE(peticion("DELETE"), ctxSede);
    expect(conflicto.status).toBe(409);
    const cuerpo = await conflicto.json();
    expect(cuerpo.error.code).toBe("sede_con_dependencias");
    expect(cuerpo.dependencias.conteos.reglasTerritoriales).toBe(1);

    retirarSede.mockResolvedValue({ estado: "ok", retiradaAt: fecha, yaRetirada: false });
    const primera = await (await DELETE(peticion("DELETE", { sustitutaId: "sede_2" }), ctxSede)).json();
    retirarSede.mockResolvedValue({ estado: "ok", retiradaAt: fecha, yaRetirada: true });
    const repetida = await DELETE(peticion("DELETE"), ctxSede);
    expect(repetida.status).toBe(200);
    expect((await repetida.json()).retiradaAt).toBe(primera.retiradaAt);
    expect(retirarSede).toHaveBeenLastCalledWith(expect.anything(), "sede_1", {});
  });

  it("rechaza un cuerpo inválido con 422", async () => {
    const { DELETE } = await import("@/app/api/settings/sedes/[id]/route");
    requireSession.mockResolvedValue(sesionDe("owner"));
    expect((await DELETE(peticion("DELETE", { otra: 1 }), ctxSede)).status).toBe(422);
    expect((await DELETE(new Request("http://localhost", { method: "DELETE", body: "no-json" }), ctxSede)).status).toBe(422);
    expect(retirarSede).not.toHaveBeenCalled();
  });
});

describe("GET /api/settings/sedes/{id}/dependencias", () => {
  it("403 para supervisor, 404 ajena y 200 para el propietario", async () => {
    const { GET } = await import("@/app/api/settings/sedes/[id]/dependencias/route");
    requireSession.mockResolvedValue(sesionDe("supervisor"));
    expect((await GET(peticion("GET"), ctxSede)).status).toBe(403);
    expect(vistaPreviaBajaSede).not.toHaveBeenCalled();

    requireSession.mockResolvedValue(sesionDe("owner"));
    vistaPreviaBajaSede.mockResolvedValueOnce("sede_inexistente");
    expect((await GET(peticion("GET"), ctxSede)).status).toBe(404);
    vistaPreviaBajaSede.mockResolvedValueOnce({ conteos: sinConteos, bloqueos: [] });
    const res = await GET(peticion("GET"), ctxSede);
    expect(res.status).toBe(200);
    expect((await res.json()).dependencias.conteos.contactos).toBe(0);
  });
});

describe("DELETE /api/settings/team/{memberId}", () => {
  it("401 sin sesión; 403 supervisor y operador", async () => {
    const { DELETE } = await import("@/app/api/settings/team/[memberId]/route");
    const { UnauthorizedError } = await import("@/lib/auth/session");
    requireSession.mockRejectedValueOnce(new UnauthorizedError());
    expect((await DELETE(peticion("DELETE"), ctxMiembro)).status).toBe(401);
    for (const rol of ["supervisor", "member", "admin"]) {
      requireSession.mockResolvedValue(sesionDe(rol));
      expect((await DELETE(peticion("DELETE"), ctxMiembro)).status).toBe(403);
    }
    expect(retirarMiembro).not.toHaveBeenCalled();
  });

  it("mapea activo 409, titularidad 409, ajeno 404 y éxito idempotente 200", async () => {
    const { DELETE } = await import("@/app/api/settings/team/[memberId]/route");
    requireSession.mockResolvedValue(sesionDe("owner"));
    const casos: [string, number][] = [
      ["miembro_activo", 409], ["titularidad_vigente", 409], ["miembro_inexistente", 404], ["sin_permiso", 403], ["ok", 200],
    ];
    for (const [resultado, status] of casos) {
      retirarMiembro.mockResolvedValueOnce(resultado);
      expect((await DELETE(peticion("DELETE"), ctxMiembro)).status).toBe(status);
    }
    retirarMiembro.mockResolvedValue("ok");
    expect((await DELETE(peticion("DELETE"), ctxMiembro)).status).toBe(200);
    expect((await DELETE(peticion("DELETE"), ctxMiembro)).status).toBe(200);
  });
});

describe("PATCH /api/contacts/{id}/sede (S03a)", () => {
  const ctx = { params: Promise.resolve({ id: "ct_1" }) };
  it("solo el propietario; el hilo existente devuelve la conversación a trasladar", async () => {
    const { PATCH } = await import("@/app/api/contacts/[id]/sede/route");
    requireSession.mockResolvedValue(sesionDe("supervisor"));
    expect((await PATCH(peticion("PATCH", { sedeId: "s" }), ctx)).status).toBe(403);

    requireSession.mockResolvedValue(sesionDe("owner"));
    cambiarSedeContactoSinHilo.mockResolvedValueOnce({ estado: "tiene_hilo", conversationId: "cv_1" });
    const conHilo = await PATCH(peticion("PATCH", { sedeId: "s" }), ctx);
    expect(conHilo.status).toBe(409);
    expect((await conHilo.json()).conversationId).toBe("cv_1");
    cambiarSedeContactoSinHilo.mockResolvedValueOnce({ estado: "sede_retirada" });
    expect((await PATCH(peticion("PATCH", { sedeId: "s" }), ctx)).status).toBe(409);
    cambiarSedeContactoSinHilo.mockResolvedValueOnce({ estado: "ok", sedeId: "s", movido: true });
    expect((await PATCH(peticion("PATCH", { sedeId: "s" }), ctx)).status).toBe(200);
    expect((await PATCH(peticion("PATCH", {}), ctx)).status).toBe(422);
  });
});

describe("070 — las citas pendientes que bloquean el retiro", () => {
  /** Ejecutor de mentira: filas por tabla y el WHERE del conteo de citas. */
  function ejecutor() {
    const captura: { whereCitas?: SQL } = {};
    const db = {
      select: () => {
        let tabla: unknown;
        const c: Record<string, unknown> = {};
        c.from = (t: unknown) => { tabla = t; return c; };
        for (const paso of ["innerJoin", "leftJoin", "orderBy", "limit"]) c[paso] = () => c;
        c.where = (w: SQL) => {
          if (tabla === schema.booking) captura.whereCitas = w;
          return c;
        };
        c.then = (resuelve: (filas: unknown[]) => unknown) => resuelve(
          tabla === schema.sede ? [{ id: "sede_norte", nombre: "Norte", predeterminada: false, retiradaAt: null }]
            : tabla === schema.booking ? [{ total: 2 }] : []
        );
        return c;
      },
    };
    return { db: db as unknown as Parameters<typeof dependenciasDeSede>[0], captura };
  }

  it("cuentan por la sede de la cita y, sin ella, por la del contacto", async () => {
    const { db, captura } = ejecutor();
    const dependencias = await dependenciasDeSede(db, "org", "sede_norte");
    const consulta = new PgDialect().sqlToQuery(captura.whereCitas!);
    expect(consulta.sql).toContain('coalesce("booking"."sede_id", "contact"."sede_id") = $');
    expect(consulta.params).toContain("sede_norte");
    expect(dependencias?.conteos.citasPendientes).toBe(2);
    expect(dependencias?.bloqueos).toContain("citas");
  });
});

describe("M03b — resolución de acceso con una membresía retirada", () => {
  const sesion = new Date("2026-12-04T12:00:00.000Z");
  it("una membresía retirada nunca concede acceso, aunque el resto de campos lo permitan", () => {
    expect(accesoDeSesion({ activo: true, accesoRevocadoAt: null, retiradoAt: new Date() }, sesion)).toBe(false);
    expect(accesoDeSesion({ activo: false, accesoRevocadoAt: null, retiradoAt: new Date() }, sesion)).toBe(false);
  });
  it("sin retiro conserva el comportamiento de 068", () => {
    expect(accesoDeSesion({ activo: true, accesoRevocadoAt: null, retiradoAt: null }, sesion)).toBe(true);
    expect(accesoDeSesion({ activo: true, accesoRevocadoAt: null }, sesion)).toBe(true);
  });
});
