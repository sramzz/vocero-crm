import { describe, expect, it } from "vitest";
import { consultaDeReprogramar, filasDeDetalle, reprogramacionDeHueco } from "@/lib/agenda-profesionales";
import { VOCABULARIOS } from "@/lib/vocabulario";

/**
 * 075 T46 — El detalle de una cita en Citas: qué dice del tipo de cita, del
 * profesional y de la sala, y cuándo lo dice. Lo que decide qué filas salen
 * vive fuera del componente para poder fijarlo.
 */

const CITA = {
  kind: "session" as const,
  servicio: { nombre: "Valoración" },
  profesional: { nombre: "Dra. Ruiz", activo: true },
  sala: { nombre: "Consultorio 1" },
};

describe("filasDeDetalle (T46a)", () => {
  it("075 V3 el detalle muestra tipo, doctor y consultorio, con las palabras del negocio", () => {
    expect(filasDeDetalle(CITA, true, VOCABULARIOS.clinica)).toEqual([
      { clave: "servicio", etiqueta: "Tipo de cita", valor: "Valoración" },
      { clave: "profesional", etiqueta: "Doctor", valor: "Dra. Ruiz" },
      { clave: "sala", etiqueta: "Consultorio", valor: "Consultorio 1" },
    ]);
    expect(filasDeDetalle(CITA, true, VOCABULARIOS.general).map((f) => f.etiqueta)).toEqual([
      "Servicio",
      "Profesional",
      "Sala",
    ]);
  });

  it("con el modo apagado no hay filas, aunque la cita tenga profesional (el detalle de hoy)", () => {
    expect(filasDeDetalle(CITA, false, VOCABULARIOS.clinica)).toEqual([]);
  });

  it("una cita sin profesional (de antes de la 075, o del modo de hoy) no tiene filas", () => {
    expect(filasDeDetalle({ ...CITA, profesional: null }, true, VOCABULARIOS.clinica)).toEqual([]);
  });

  it("un bloqueo nunca tiene filas", () => {
    expect(filasDeDetalle({ ...CITA, kind: "block" }, true, VOCABULARIOS.clinica)).toEqual([]);
  });

  it("un profesional que ya no atiende lo dice junto a su nombre", () => {
    const filas = filasDeDetalle({ ...CITA, profesional: { nombre: "Dra. Pérez", activo: false } }, true, VOCABULARIOS.clinica);
    expect(filas.find((f) => f.clave === "profesional")?.valor).toBe("Dra. Pérez · Ya no atiende");
  });

  it("una fila sin dato no se inventa: sin sala o sin tipo de cita, esa fila falta", () => {
    expect(filasDeDetalle({ ...CITA, sala: null }, true, VOCABULARIOS.clinica).map((f) => f.clave)).toEqual([
      "servicio",
      "profesional",
    ]);
    expect(filasDeDetalle({ ...CITA, servicio: null }, true, VOCABULARIOS.clinica).map((f) => f.clave)).toEqual([
      "profesional",
      "sala",
    ]);
  });
});

describe("«Mover a» de una cita con profesional (T46c)", () => {
  const base = { modoProfesional: true, citaId: "bk_1", profesionalId: "pf_ruiz", cualquiera: false };

  it("075 V3 reprogramar pide las horas de ESA cita y del mismo profesional primero", () => {
    expect(consultaDeReprogramar(base)).toEqual({ excludeBookingId: "bk_1", profesionalId: "pf_ruiz" });
  });

  it("«Ver con cualquiera» quita al profesional pero sigue siendo la consulta de esa cita", () => {
    expect(consultaDeReprogramar({ ...base, cualquiera: true })).toEqual({ excludeBookingId: "bk_1", cualquiera: "1" });
  });

  it("con el modo apagado la consulta es la de hoy: ninguna", () => {
    expect(consultaDeReprogramar({ ...base, modoProfesional: false })).toBeUndefined();
  });

  it("una cita sin profesional conserva la consulta de hoy", () => {
    expect(consultaDeReprogramar({ ...base, profesionalId: null })).toBeUndefined();
  });

  it("elegir una hora del mismo profesional no cambia de profesional", () => {
    expect(
      reprogramacionDeHueco({ startUtc: "2026-12-21T15:00:00.000Z", profesional: { id: "pf_ruiz", nombre: "Dra. Ruiz" } }, "pf_ruiz")
    ).toEqual({ tipo: "reprogramacion", startUtc: "2026-12-21T15:00:00.000Z" });
  });

  it("elegir una hora de otro profesional la manda con su id y su nombre", () => {
    expect(
      reprogramacionDeHueco({ startUtc: "2026-12-21T15:00:00.000Z", profesional: { id: "pf_pena", nombre: "Dr. Peña" } }, "pf_ruiz")
    ).toEqual({
      tipo: "reprogramacion",
      startUtc: "2026-12-21T15:00:00.000Z",
      profesionalId: "pf_pena",
      profesionalNombre: "Dr. Peña",
    });
  });

  it("una hora sin profesional (el modo apagado) es la reprogramación de siempre", () => {
    expect(reprogramacionDeHueco({ startUtc: "2026-12-21T15:00:00.000Z" }, undefined)).toEqual({
      tipo: "reprogramacion",
      startUtc: "2026-12-21T15:00:00.000Z",
    });
  });
});
