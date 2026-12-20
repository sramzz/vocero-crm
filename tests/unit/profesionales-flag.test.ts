import { afterEach, describe, expect, it } from "vitest";
import {
  parseProfesionalesFlag,
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";

/**
 * 075 — La bandera `PROFESIONALES`: apagada por defecto y siempre bajo
 * `AGENDA`. Lee `process.env` directo, igual que `agendaEnabled()`, así que
 * la prueba toca el entorno y lo restaura.
 */

const ENV_ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ENV_ORIGINAL };
});

function poner(agenda: string | undefined, profesionales: string | undefined) {
  if (agenda === undefined) delete process.env.AGENDA;
  else process.env.AGENDA = agenda;
  if (profesionales === undefined) delete process.env.PROFESIONALES;
  else process.env.PROFESIONALES = profesionales;
}

describe("parseProfesionalesFlag", () => {
  it("sin variable, apagada", () => {
    expect(parseProfesionalesFlag(undefined)).toBe(false);
    expect(parseProfesionalesFlag("")).toBe(false);
    expect(parseProfesionalesFlag("   ")).toBe(false);
  });

  it("acepta las mismas formas de decir que sí que AGENDA", () => {
    for (const v of ["on", "ON", " On ", "1", "true", "si", "sí", "yes"]) {
      expect(parseProfesionalesFlag(v)).toBe(true);
    }
  });

  it("cualquier otra cosa la deja apagada, incluido un typo", () => {
    for (const v of ["off", "false", "0", "no", "onn", "profesionales"]) {
      expect(parseProfesionalesFlag(v)).toBe(false);
    }
  });
});

describe("profesionalesEnabled", () => {
  it("(a) apagada sin variable", () => {
    poner("on", undefined);
    expect(profesionalesEnabled()).toBe(false);
    poner(undefined, undefined);
    expect(profesionalesEnabled()).toBe(false);
  });

  it("075 R3 PROFESIONALES sin AGENDA queda apagada", () => {
    // (b) Sin agenda no hay nada que agendar por profesional.
    poner(undefined, "on");
    expect(profesionalesEnabled()).toBe(false);
    poner("off", "on");
    expect(profesionalesEnabled()).toBe(false);
  });

  it("(c) con las dos encendidas, encendida", () => {
    poner("on", "on");
    expect(profesionalesEnabled()).toBe(true);
    poner("1", "true");
    expect(profesionalesEnabled()).toBe(true);
  });

  it("AGENDA encendida y PROFESIONALES con un typo, apagada", () => {
    poner("on", "onn");
    expect(profesionalesEnabled()).toBe(false);
  });
});

describe("profesionalesDisabledResponse", () => {
  it("(d) es un 404 sin cuerpo", async () => {
    const res = profesionalesDisabledResponse();
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
  });
});
