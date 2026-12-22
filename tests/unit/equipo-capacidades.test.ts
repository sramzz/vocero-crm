import { describe, expect, it, vi } from "vitest";
import { filtroDeAmbito, politicaDelRol, tieneCapacidad, type Politica } from "@/lib/auth/capacidades";
import { esSoloProfesional } from "@/lib/auth/roles";
import { ambitoEquipoSchema, crearCuentaSchema } from "@/server/equipo/validacion";

const { listarSedes, listarNumerosRecepcion, requireSession, banderas } = vi.hoisted(() => ({
  listarSedes: vi.fn(), listarNumerosRecepcion: vi.fn(), requireSession: vi.fn(),
  banderas: { profesionales: true },
}));
// 075 — La bandera se simula, no se lee: la prueba vale igual con `PROFESIONALES=on pnpm test`.
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => banderas.profesionales,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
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

describe("075 — el rol Profesional en Equipo", () => {
  const cuenta = { email: "doctora@example.test", password: "temporal-pruebas", nombre: "Ana", apellido: "Ruiz" };

  it("la lista de roles de Equipo trae «Profesional» y su etiqueta", async () => {
    const { rolesDeEquipo, etiquetasDeRol } = await import("@/lib/equipo");
    expect(rolesDeEquipo).toEqual(["owner", "supervisor", "member", "profesional"]);
    expect(etiquetasDeRol.profesional).toBe("Profesional");
  });

  it("075 C1 un profesional no lleva sedes: con sedes se rechaza", () => {
    banderas.profesionales = true;
    const r = ambitoEquipoSchema.safeParse({ role: "profesional", sedeIds: ["centro"] });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.message)).toEqual(["Un profesional no lleva sedes: salen de su horario"]);
    const alta = crearCuentaSchema.safeParse({ ...cuenta, role: "profesional", sedeIds: ["centro"] });
    expect(alta.success).toBe(false);
  });

  it("075 C1 un profesional sin sedes se acepta con la bandera encendida", () => {
    banderas.profesionales = true;
    expect(ambitoEquipoSchema.safeParse({ role: "profesional", sedeIds: [] }).success).toBe(true);
    expect(crearCuentaSchema.safeParse({ ...cuenta, role: "profesional", sedeIds: [] }).success).toBe(true);
  });

  it("075 C1 con la bandera apagada el rol no se acepta: «Rol no disponible»", () => {
    banderas.profesionales = false;
    try {
      for (const sedeIds of [[], ["centro"]]) {
        const r = ambitoEquipoSchema.safeParse({ role: "profesional", sedeIds });
        expect(r.success).toBe(false);
        expect(r.error?.issues.map((i) => i.message)).toContain("Rol no disponible");
      }
      const alta = crearCuentaSchema.safeParse({ ...cuenta, role: "profesional", sedeIds: [] });
      expect(alta.success).toBe(false);
      expect(alta.error?.issues.map((i) => i.message)).toContain("Rol no disponible");
    } finally {
      banderas.profesionales = true;
    }
  });

  it("los demás roles no dependen de la bandera: la validación es la de siempre", () => {
    for (const encendida of [true, false]) {
      banderas.profesionales = encendida;
      expect(ambitoEquipoSchema.safeParse({ role: "member", sedeIds: ["centro"] }).success).toBe(true);
      expect(ambitoEquipoSchema.safeParse({ role: "supervisor", sedeIds: ["centro", "norte"] }).success).toBe(true);
      expect(ambitoEquipoSchema.safeParse({ role: "owner", sedeIds: [] }).success).toBe(true);
      expect(ambitoEquipoSchema.safeParse({ role: "member", sedeIds: [] }).success).toBe(false);
      expect(ambitoEquipoSchema.safeParse({ role: "admin", sedeIds: [] }).success).toBe(false);
    }
    banderas.profesionales = true;
  });
});
