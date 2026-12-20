import { describe, expect, it, vi } from "vitest";
import { filtroDeAmbito, politicaDelRol, tieneCapacidad, type Politica } from "@/lib/auth/capacidades";
import { esSoloProfesional } from "@/lib/auth/roles";
import { ambitoEquipoSchema, crearCuentaSchema } from "@/server/equipo/validacion";

const { listarSedes, listarNumerosRecepcion, requireSession } = vi.hoisted(() => ({
  listarSedes: vi.fn(), listarNumerosRecepcion: vi.fn(), requireSession: vi.fn(),
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes, listarNumerosRecepcion }));
vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession,
}));

const lectorNorte = { "sedes.leer": "sedes" } satisfies Politica;

describe("capacidad y ámbito de Equipo", () => {
  it("permite al dueño crear y conserva el rechazo previo para admin y operador", () => {
    expect(politicaDelRol("owner")?.["equipo.crear"]).toBe("organizacion");
    for (const rol of ["admin", "member", "supervisor"]) {
      expect(politicaDelRol(rol)?.["equipo.crear"]).toBeUndefined();
    }
  });

  it("conserva el admin de configuración y limita las facultades de canal y marca al propietario", () => {
    const deNegocio = [
      "ia.configurar",
      "agente.perfil.editar",
      "agente.conocimiento.editar",
      "lab.configurar",
      "canales.leer",
      "negocio.configurar",
      "respuestas.editar",
    ] as const;
    for (const capacidad of deNegocio) {
      expect(tieneCapacidad("owner", capacidad)).toBe(true);
      expect(tieneCapacidad("admin", capacidad)).toBe(true);
      expect(tieneCapacidad("member", capacidad)).toBe(false);
      expect(tieneCapacidad("supervisor", capacidad)).toBe(false);
    }
    expect(tieneCapacidad("owner", "canales.editar")).toBe(true);
    expect(tieneCapacidad("admin", "canales.editar")).toBe(false);
    expect(tieneCapacidad("owner", "marca.editar")).toBe(true);
    expect(tieneCapacidad("admin", "marca.editar")).toBe(false);
  });

  it("acepta una política adicional de solo lectura sin agregar condiciones de rol al POST", async () => {
    const { POST: crearCuenta } = await import("@/app/api/settings/team/route");
    const { POST: crearSede } = await import("@/app/api/settings/sedes/route");
    const { PATCH: editarRecepcion } = await import("@/app/api/settings/team/recepcion/route");
    requireSession.mockResolvedValue({ role: "lector", politica: lectorNorte });

    expect(filtroDeAmbito(lectorNorte, "sedes.leer", "sedes")).toBe("vinculos");
    expect(filtroDeAmbito(lectorNorte, "recepcion.leer", "numeros")).toBe("ninguno");
    for (const handler of [crearCuenta, crearSede, editarRecepcion]) {
      const req = new Request("http://localhost", { method: "POST", body: "{}" });
      expect((await handler(req)).status).toBe(403);
    }
  });

  it("un rol desconocido no recibe facultades", () => {
    for (const rol of ["desconocido", "constructor", "__proto__", "member,owner"]) {
      expect(politicaDelRol(rol)).toBeUndefined();
      expect(filtroDeAmbito(politicaDelRol(rol), "sedes.leer", "sedes")).toBe("ninguno");
    }
  });
});

describe("075 — capacidades de agenda y rol profesional", () => {
  it("el rol profesional existe en el catálogo y no trae ninguna capacidad", () => {
    expect(politicaDelRol("profesional")).toEqual({});
  });

  it("el supervisor opera la agenda en sus sedes", () => {
    expect(politicaDelRol("supervisor")?.["agenda.operar"]).toBe("sedes");
    expect(politicaDelRol("supervisor")?.["agenda.configurar"]).toBe("sedes");
  });

  it("el dueño configura la agenda en toda la organización; member y admin no", () => {
    expect(tieneCapacidad("owner", "agenda.configurar")).toBe(true);
    expect(tieneCapacidad("owner", "agenda.operar")).toBe(true);
    expect(tieneCapacidad("member", "agenda.operar")).toBe(false);
    expect(tieneCapacidad("member", "agenda.configurar")).toBe(false);
    expect(tieneCapacidad("admin", "agenda.configurar")).toBe(false);
    expect(tieneCapacidad("admin", "agenda.operar")).toBe(false);
  });

  it("esSoloProfesional solo es true para el rol profesional", () => {
    expect(esSoloProfesional("profesional")).toBe(true);
    for (const r of ["owner", "admin", "member", "supervisor", "", null, undefined]) {
      expect(esSoloProfesional(r)).toBe(false);
    }
  });
});

describe("alcance de una membresía", () => {
  it("valida el número de sedes y conserva el alta anterior", () => {
    expect(ambitoEquipoSchema.safeParse({ role: "supervisor", sedeIds: ["centro", "norte"] }).success).toBe(true);
    for (const datos of [
      { role: "member", sedeIds: [] },
      { role: "member", sedeIds: ["centro", "norte"] },
      { role: "supervisor", sedeIds: ["centro", "centro"] },
      { role: "owner", sedeIds: ["norte"] },
      { role: "admin", sedeIds: [] },
    ]) {
      expect(ambitoEquipoSchema.safeParse(datos).success).toBe(false);
    }
    expect(crearCuentaSchema.safeParse({
      name: "Nombre anterior", email: "anterior@example.test", password: "temporal-pruebas",
    }).success).toBe(true);
  });
});
