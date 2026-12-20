import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import {
  enFrase,
  VOCABULARIO_POR_DEFECTO,
  VOCABULARIOS,
  vocabularioSchema,
} from "@/lib/vocabulario";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T13 — El vocabulario del negocio (C5): el modelo, cómo se guarda en
 * `organization.metadata` sin pisar nada más, y su ruta (contrato § 2.10).
 */

const h = vi.hoisted(() => ({ on: true, sesion: true, rol: "owner" }));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.on,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { guardarVocabulario, vocabularioDelNegocio } from "@/server/vocabulario";

const apariencia = { tema: "papel", letra: "inter", tamano: "grande", densidad: "compacta" };

beforeEach(() => {
  falsa.reset();
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
});

describe("el modelo", () => {
  it("el de por defecto es el general", () => {
    expect(VOCABULARIO_POR_DEFECTO).toEqual(VOCABULARIOS.general);
    expect(VOCABULARIOS.clinica.profesional).toEqual({ uno: "Doctor", varios: "Doctores" });
    expect(VOCABULARIOS.clinica.sala.varios).toBe("Consultorios");
    expect(VOCABULARIOS.clinica.servicio.varios).toBe("Tipos de cita");
  });

  it("enFrase pone la primera letra en minúscula", () => {
    expect(enFrase("Doctor")).toBe("doctor");
    expect(enFrase("Tipo de cita")).toBe("tipo de cita");
    expect(enFrase("Ñandú")).toBe("ñandú");
    expect(enFrase("")).toBe("");
  });

  it("cada texto se recorta y va de 1 a 30 caracteres", () => {
    const con = (uno: string) => ({ ...VOCABULARIOS.clinica, profesional: { uno, varios: "Doctores" } });
    expect(vocabularioSchema.parse(con("  Doctor "))).toEqual(VOCABULARIOS.clinica);
    expect(vocabularioSchema.safeParse(con("a".repeat(30))).success).toBe(true);
    expect(vocabularioSchema.safeParse(con("a".repeat(31))).success).toBe(false);
    expect(vocabularioSchema.safeParse(con("   ")).success).toBe(false);
    expect(vocabularioSchema.safeParse({ profesional: VOCABULARIOS.clinica.profesional }).success).toBe(false);
  });
});

describe("vocabularioDelNegocio", () => {
  it("metadata vacía o sin la clave → el de por defecto", async () => {
    falsa.con(schema.organization, [{ metadata: null }]);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIO_POR_DEFECTO);
    falsa.con(schema.organization, [{ metadata: JSON.stringify({ apariencia }) }]);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIO_POR_DEFECTO);
    falsa.con(schema.organization, []);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIO_POR_DEFECTO);
  });

  it("metadata que no es JSON, o con un vocabulario que no valida → el de por defecto", async () => {
    falsa.con(schema.organization, [{ metadata: "{no es json" }]);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIO_POR_DEFECTO);
    falsa.con(schema.organization, [{ metadata: JSON.stringify({ vocabulario: { profesional: { uno: "" } } }) }]);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIO_POR_DEFECTO);
  });

  it("devuelve el guardado", async () => {
    falsa.con(schema.organization, [{ metadata: JSON.stringify({ vocabulario: VOCABULARIOS.clinica }) }]);
    expect(await vocabularioDelNegocio("org_1")).toEqual(VOCABULARIOS.clinica);
  });
});

describe("guardarVocabulario", () => {
  it("075 C5 guardar el vocabulario conserva la apariencia", async () => {
    falsa.con(schema.organization, [{ metadata: JSON.stringify({ apariencia, otra: { clave: 1 } }) }]);
    const guardado = await guardarVocabulario("org_1", VOCABULARIOS.clinica);
    expect(guardado).toEqual(VOCABULARIOS.clinica);
    const [escritura] = falsa.de(schema.organization, "update");
    const metadata = JSON.parse((escritura?.valores as { metadata: string }).metadata);
    expect(metadata).toEqual({ apariencia, otra: { clave: 1 }, vocabulario: VOCABULARIOS.clinica });
  });

  it("con metadata vacía crea la clave", async () => {
    falsa.con(schema.organization, [{ metadata: null }]);
    await guardarVocabulario("org_1", VOCABULARIOS.general);
    const [escritura] = falsa.de(schema.organization, "update");
    expect(JSON.parse((escritura?.valores as { metadata: string }).metadata)).toEqual({ vocabulario: VOCABULARIOS.general });
  });

  it("con metadata ilegible la reemplaza sin lanzar", async () => {
    falsa.con(schema.organization, [{ metadata: "{roto" }]);
    await guardarVocabulario("org_1", VOCABULARIOS.clinica);
    const [escritura] = falsa.de(schema.organization, "update");
    expect(JSON.parse((escritura?.valores as { metadata: string }).metadata)).toEqual({ vocabulario: VOCABULARIOS.clinica });
  });

  it("un texto de 31 caracteres lanza y no escribe nada", async () => {
    falsa.con(schema.organization, [{ metadata: null }]);
    const largo = { ...VOCABULARIOS.clinica, sala: { uno: "a".repeat(31), varios: "Salas" } };
    await expect(guardarVocabulario("org_1", largo)).rejects.toThrow();
    expect(falsa.escrituras).toHaveLength(0);
  });
});
