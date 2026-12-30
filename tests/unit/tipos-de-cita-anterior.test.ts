import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { DEFAULT_CALENDAR_SETTINGS } from "@/server/agenda/settings";
import type { EntradaMotor } from "@/server/agenda/profesionales/motor";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — El doctor anterior de una persona: el habitual o, si no hay, el de su
 * última cita (plan § 5.5). Y lo que `huecosProfesional` hace con él: se simulan
 * la carga y la base, y se mira qué entrada recibe el motor.
 */
const h = vi.hoisted(() => ({ entradas: [] as EntradaMotor[], lecturasDeCitas: 0 }));

vi.mock("@/server/agenda/profesionales/carga", () => ({
  cargarEntrada: async () => ({
    entrada: {
      servicio: { id: "sv_resina", duracionMinutos: 60, especialidadId: "es_diseno", equipamientoRequerido: null },
      profesionales: [
        { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] },
        { id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_diseno"] },
        { id: "pr_perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] },
      ],
    },
    nombres: { profesional: { pr_ruiz: "Dra. Ruiz", pr_gomez: "Dr. Gómez" }, sede: {} },
  }),
}));
vi.mock("@/server/agenda/profesionales/motor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/motor")>()),
  calcularHuecos: (entrada: EntradaMotor) => {
    h.entradas.push(entrada);
    return [];
  },
}));
vi.mock("@/server/agenda/sede", () => ({ resolverSedeDeCita: async () => null }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const db = dbFalsa() as { select: (...a: unknown[]) => { from: (t: unknown) => unknown } };
      return {
        ...db,
        select: (...a: unknown[]) => {
          const consulta = db.select(...a);
          const from = consulta.from;
          consulta.from = (tabla) => {
            if (tabla === original.schema.booking) h.lecturasDeCitas++;
            return from(tabla);
          };
          return consulta;
        },
      };
    },
  };
});

import { huecosProfesional } from "@/server/agenda/profesionales/disponibilidad";
import { doctorAnterior, type CitaConDoctor } from "@/server/agenda/profesionales/habitual";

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

describe("huecosProfesional", () => {
  const consultar = (extra: Partial<Parameters<typeof huecosProfesional>[1]> = {}) =>
    huecosProfesional("org_1", {
      servicioId: "sv_resina", contactId: "ct_1", now: new Date("2026-12-20T12:00:00Z"),
      settings: { ...DEFAULT_CALENDAR_SETTINGS, timezone: "America/Bogota" }, ...extra,
    });

  beforeEach(() => {
    falsa.reset();
    h.entradas = [];
    h.lecturasDeCitas = 0;
    falsa.con(schema.contact, [{ profesionalHabitualId: null }]);
    falsa.con(schema.booking, [cita(GOMEZ, "2026-12-01")]);
  });

  it("079 PF2 huecosProfesional usa al doctor de la última cita y dice su origen", async () => {
    const r = await consultar();
    expect(r.preferido).toEqual({ id: GOMEZ, nombre: "Dr. Gómez", motivo: "habitual", origen: "ultima_cita" });
    expect(h.entradas[0]).toMatchObject({ preferidoId: GOMEZ, motivoPreferido: "habitual", soloPreferido: true });
  });

  it("079 PF4 huecosProfesional pasa al motor la semilla de la persona", async () => {
    await consultar();
    await consultar({ contactId: undefined });
    expect(h.entradas.map((e) => e.semilla)).toEqual(["ct_1|es_diseno", null]);
    // Sin persona no hay a quién buscarle un doctor anterior.
    expect(h.entradas[1]).toMatchObject({ preferidoId: null });
  });

  it("con un habitual que atiende el servicio no se leen sus citas", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: RUIZ }]);
    expect((await consultar()).preferido).toMatchObject({ id: RUIZ, origen: "asistio" });
    expect(h.lecturasDeCitas).toBe(0);
    falsa.con(schema.contact, [{ profesionalHabitualId: PEREZ }]);
    expect((await consultar()).preferido).toMatchObject({ id: GOMEZ, origen: "ultima_cita" });
    expect(h.lecturasDeCitas).toBe(1);
  });

  it("el que la persona pide gana al anterior, y no trae origen", async () => {
    expect((await consultar({ profesionalId: RUIZ })).preferido).toMatchObject({ id: RUIZ, motivo: "pedido", origen: null });
  });
});
