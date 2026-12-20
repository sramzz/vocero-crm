import { describe, expect, it } from "vitest";
import {
  CLAVES_HERRAMIENTA,
  HERRAMIENTAS,
  ROLES,
  herramientasEfectivas,
  rolDe,
} from "@/lib/agent-roles";
import { PERSONAS } from "@/server/lab/personas";
import { personasDelRol } from "@/server/lab/runner";

/** 034 — Roles como datos: el catálogo, el Calificador y sus personas. */
describe("el catálogo de herramientas", () => {
  it("las claves son contrato con el cerebro", () => {
    expect(CLAVES_HERRAMIENTA).toEqual(["ficha", "etapa", "agendar", "reprogramar", "salida", "enrutar", "repartir", "imagenes", "escalar"]);
  });

  it("escalar es fija y las de agenda lo dicen", () => {
    expect(HERRAMIENTAS.filter((h) => h.fija).map((h) => h.clave)).toEqual(["escalar"]);
    expect(HERRAMIENTAS.filter((h) => h.agenda).map((h) => h.clave)).toEqual(["agendar", "reprogramar"]);
  });

  it("null conserva las herramientas anteriores; enrutamiento y reparto se activan en el perfil", () => {
    expect(herramientasEfectivas(null)).toEqual(["ficha", "etapa", "agendar", "reprogramar", "salida", "escalar"]);
    expect(herramientasEfectivas(["repartir", "enrutar"])).toEqual(["enrutar", "repartir", "escalar"]);
    expect(herramientasEfectivas([])).toEqual(["escalar"]);
    expect(herramientasEfectivas(["salida", "ficha"])).toEqual(["ficha", "salida", "escalar"]);
  });
});

describe("076 la herramienta «Enviar imágenes»", () => {
  it("076 «Enviar imágenes» es optativa y va antes de escalar", () => {
    expect(HERRAMIENTAS.find((h) => h.clave === "imagenes")).toMatchObject({
      etiqueta: "Enviar imágenes",
      optativa: true,
    });
    expect(CLAVES_HERRAMIENTA.at(-2)).toBe("imagenes");
    expect(CLAVES_HERRAMIENTA.at(-1)).toBe("escalar");
  });

  it("076 un perfil sin configurar no la trae", () => {
    expect(herramientasEfectivas(null)).not.toContain("imagenes");
  });

  it("076 encendida, viaja con escalar", () => {
    expect(herramientasEfectivas(["imagenes"])).toEqual(["imagenes", "escalar"]);
  });

  it("076 «Cargar el rol» la enciende", () => {
    expect(ROLES.calificador.herramientas).toContain("imagenes");
  });
});

describe("el rol Calificador", () => {
  it("trae instrucciones, reglas de escalado y todas las herramientas", () => {
    const r = ROLES.calificador;
    expect(r.instrucciones.length).toBeGreaterThan(50);
    expect(r.reglasDeEscalado.length).toBeGreaterThan(20);
    expect([...r.herramientas]).toEqual([...CLAVES_HERRAMIENTA]);
  });

  it("sus personas existen todas en el Laboratorio", () => {
    expect(personasDelRol("calificador").map((p) => p.key)).toEqual([...ROLES.calificador.personas]);
    expect(personasDelRol("calificador")).toHaveLength(PERSONAS.length);
  });

  it("un rol desconocido cae al Calificador", () => {
    expect(rolDe("inventado").clave).toBe("calificador");
    expect(rolDe(null).clave).toBe("calificador");
  });
});
