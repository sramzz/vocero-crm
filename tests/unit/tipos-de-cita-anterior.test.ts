import { describe, expect, it } from "vitest";
import { doctorAnterior, type CitaConDoctor } from "@/server/agenda/profesionales/habitual";

/**
 * 079 — El doctor anterior de una persona: el habitual o, si no hay, el de su
 * última cita (plan § 5.5).
 */

const RUIZ = "pr_ruiz";
const GOMEZ = "pr_gomez";
const PEREZ = "pr_perez";
const cita = (profesionalId: string | null, dia: string, extra: Partial<CitaConDoctor> = {}): CitaConDoctor => ({
  profesionalId, scheduledAt: new Date(`${dia}T15:00:00Z`), status: "agendada", kind: "session", isTest: false, ...extra,
});
const anterior = (citas: CitaConDoctor[], habitualId: string | null = null) =>
  doctorAnterior({ habitualId, aptos: [RUIZ, GOMEZ], citas });

describe("doctorAnterior", () => {
  it("079 PF2 sin habitual vale el doctor de la última cita no cancelada que atienda el tipo", () => {
    expect(anterior([cita(GOMEZ, "2026-12-01")])).toEqual({ id: GOMEZ, origen: "ultima_cita" });
    // La más reciente, llegue en el orden que llegue; Pérez no atiende este tipo.
    const citas = [cita(RUIZ, "2026-11-01"), cita(GOMEZ, "2026-12-01"), cita(PEREZ, "2026-12-15")];
    expect(anterior(citas)).toEqual({ id: GOMEZ, origen: "ultima_cita" });
    expect(anterior([...citas].reverse())).toEqual({ id: GOMEZ, origen: "ultima_cita" });
    // No asistir también dice con quién se atiende; cancelar, no.
    expect(anterior([cita(RUIZ, "2026-11-01"), cita(GOMEZ, "2026-12-01", { status: "no_show" })])?.id).toBe(GOMEZ);
    expect(anterior([cita(RUIZ, "2026-11-01"), cita(GOMEZ, "2026-12-01", { status: "cancelada" })])?.id).toBe(RUIZ);
  });

  it("079 PF2 el habitual guardado gana a una cita más reciente", () => {
    expect(anterior([cita(GOMEZ, "2026-12-01")], RUIZ)).toEqual({ id: RUIZ, origen: "asistio" });
    // Un habitual que no atiende este tipo no sirve: vale el de la cita.
    expect(anterior([cita(GOMEZ, "2026-12-01")], PEREZ)).toEqual({ id: GOMEZ, origen: "ultima_cita" });
  });

  it("079 RG4 las citas de prueba no cuentan como última cita", () => {
    expect(anterior([cita(GOMEZ, "2026-12-01", { isTest: true })])).toBeNull();
    expect(anterior([cita(RUIZ, "2026-11-01"), cita(GOMEZ, "2026-12-01", { isTest: true })])?.id).toBe(RUIZ);
  });

  it("un bloqueo, una cita sin doctor o ninguna cita no dicen nada", () => {
    expect(anterior([cita(GOMEZ, "2026-12-01", { kind: "block" }), cita(null, "2026-12-02")])).toBeNull();
    expect(anterior([])).toBeNull();
  });
});
