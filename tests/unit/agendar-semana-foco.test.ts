import { describe, expect, it } from "vitest";
import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import {
  carrilesDeLaTira,
  esDelFoco,
  filasDelRiel,
  repartirPorFoco,
  textoDeContexto,
  textoDeTiempo,
  type CitaSemana,
  type Foco,
} from "@/lib/time/semana-recursos";
import { VOCABULARIOS } from "@/lib/vocabulario";

/** 080 — El foco, la tira y el riel de la semana (V2, V3, V4). */

const ZONA = "America/Bogota";
// Lunes 4 a domingo 10 de enero de 2027.
const DIAS = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
const RUIZ = { id: "prof_ruiz", nombre: "Dra. Ruiz", activo: true };
const GOMEZ = { id: "prof_gomez", nombre: "Dr. Gómez", activo: true };
const C1 = { id: "sala_1", nombre: "Consultorio 1" };
const C2 = { id: "sala_2", nombre: "Consultorio 2" };

const recursos: RecursosCalendario = {
  modoProfesional: true,
  profesionales: [
    { id: RUIZ.id, nombre: RUIZ.nombre, especialidades: "Odontología general, Diseño de sonrisa" },
    { id: GOMEZ.id, nombre: GOMEZ.nombre, especialidades: "Endodoncia" },
  ],
  salas: [
    { ...C1, sedeId: "sede_p", sedeNombre: "Poblado" },
    { ...C2, sedeId: "sede_p", sedeNombre: "Poblado" },
  ],
  franjas: [
    { profesionalId: RUIZ.id, sedeId: "sede_p", dia: "mon", inicio: "08:00", fin: "12:00" },
    { profesionalId: RUIZ.id, sedeId: "sede_p", dia: "tue", inicio: "08:00", fin: "12:00" },
    { profesionalId: GOMEZ.id, sedeId: "sede_p", dia: "mon", inicio: "08:00", fin: "13:00" },
  ],
  fechas: [
    { profesionalId: GOMEZ.id, sedeId: "sede_p", fecha: "2027-01-06", inicio: "09:00", fin: "11:00", salaId: null },
    { profesionalId: GOMEZ.id, sedeId: "sede_p", fecha: "2027-02-06", inicio: "09:00", fin: "11:00", salaId: null },
  ],
  avisosAutomaticos: false, puedoAgendar: true,
};

const cita = (id: string, extra: Partial<CitaSemana> = {}): CitaSemana => ({
  id, kind: "session", status: "agendada", scheduledAtUtc: "2027-01-04T14:00:00.000Z", durationMinutes: 30,
  isTest: false, limpiezaMinutos: 10, contact: { name: id }, servicio: null, sede: null,
  profesional: RUIZ, sala: C1, ...extra,
});
// Dos del foco (Ruiz), una de otro doctor en otra sala y un bloqueo de toda la agenda.
const A = cita("A");
const D = cita("D", { scheduledAtUtc: "2027-01-05T15:00:00.000Z" });
const B = cita("B", { profesional: GOMEZ, sala: C2 });
const CIERRE = cita("CIERRE", { kind: "block", contact: null, profesional: null, sala: null });
const TODAS = [A, B, CIERRE, D];
const EN_RUIZ: Foco = { tipo: "profesional", id: RUIZ.id };
const EN_C2: Foco = { tipo: "sala", id: C2.id };
const ids = (citas: { id: string }[]) => citas.map((c) => c.id);

describe("el foco", () => {
  it("080 V3 repartirPorFoco separa frente y tira", () => {
    const { frente, tira } = repartirPorFoco(TODAS, EN_RUIZ);
    expect(ids(frente)).toEqual(["A", "CIERRE", "D"]);
    expect(ids(tira)).toEqual(["B"]);
    const enSala = repartirPorFoco(TODAS, EN_C2);
    expect(ids(enSala.frente)).toEqual(["B", "CIERRE"]);
    expect(ids(enSala.tira)).toEqual(["A", "D"]);
  });

  it("sin foco todo está al frente", () => {
    expect(repartirPorFoco(TODAS, null)).toEqual({ frente: TODAS, tira: [] });
    expect(esDelFoco(B, null)).toBe(true);
  });

  it("la ausencia de otro doctor no es del foco; la suya sí", () => {
    expect(esDelFoco(cita("x", { kind: "block", sala: null, profesional: GOMEZ }), EN_RUIZ)).toBe(false);
    expect(esDelFoco(cita("x", { kind: "block", sala: null }), EN_RUIZ)).toBe(true);
  });
});

describe("la tira", () => {
  it("080 V3 la tira tiene una columna por consultorio", () => {
    const E = cita("E", { sala: C2 });
    const suelta = cita("S", { sala: null });
    const carriles = carrilesDeLaTira([suelta, B, A, E], recursos.salas);
    expect(carriles.map((c) => [c.salaId, c.abreviatura, ids(c.citas)])).toEqual([
      [C1.id, "C1", ["A"]],
      [C2.id, "C2", ["B", "E"]],
      [null, "—", ["S"]],
    ]);
  });

  it("una sala que ya no se lista va después de las demás; sin citas no hay columnas", () => {
    const retirada = cita("R", { sala: { id: "sala_9", nombre: "Consultorio 9" } });
    expect(carrilesDeLaTira([retirada, B], recursos.salas).map((c) => c.abreviatura)).toEqual(["C2", "C9"]);
    expect(carrilesDeLaTira([], recursos.salas)).toEqual([]);
  });
});

describe("el riel", () => {
  const filas = (citas: CitaSemana[], extra: Partial<RecursosCalendario> = {}) =>
    filasDelRiel({ recursos: { ...recursos, ...extra }, citas, dias: DIAS, hoy: "2027-01-04", timezone: ZONA });

  it("080 V2 filasDelRiel cuenta hoy y semana por doctor y por consultorio", () => {
    const { profesionales, salas } = filas([
      ...TODAS,
      cita("cancelada", { status: "cancelada" }),
      cita("no-asistio", { status: "no_show" }),
      cita("prueba", { isTest: true }),
      cita("realizada", { status: "realizada" }),
      cita("otra-semana", { scheduledAtUtc: "2027-01-12T15:00:00.000Z" }),
    ]);
    expect(profesionales.map((p) => [p.nombre, p.hoy, p.semana])).toEqual([["Dra. Ruiz", 2, 3], ["Dr. Gómez", 1, 1]]);
    expect(salas.map((s) => [s.nombre, s.hoy, s.semana])).toEqual([["Consultorio 1", 2, 3], ["Consultorio 2", 1, 1]]);
  });

  it("dice qué días atiende, contando las fechas sueltas de esa semana", () => {
    const { profesionales } = filas([]);
    expect(profesionales[0]!.dias).toEqual([true, true, false, false, false, false, false]);
    expect(profesionales[1]!.dias).toEqual([true, false, true, false, false, false, false]);
    expect(profesionales[0]!.detalle).toBe("Odontología general, Diseño de sonrisa");
  });

  it("la sede de cada consultorio solo sale si hay más de una", () => {
    expect(filas([]).salas.map((s) => s.detalle)).toEqual([null, null]);
    const dos = [...recursos.salas, { id: "sala_l", nombre: "Consultorio L1", sedeId: "sede_l", sedeNombre: "Laureles" }];
    expect(filas([], { salas: dos }).salas.map((s) => s.detalle)).toEqual(["Poblado", "Poblado", "Laureles"]);
  });

  it("el día de una cita es el del negocio, no el de UTC", () => {
    // Las 20:00 del lunes en Bogotá ya es martes en UTC.
    expect(filas([cita("noche", { scheduledAtUtc: "2027-01-05T01:00:00.000Z" })]).profesionales[0]!.hoy).toBe(1);
  });
});

describe("la franja de contexto", () => {
  const v = VOCABULARIOS.clinica;
  const texto = (foco: string | null, citas: number, minutosLibres: number | null) =>
    textoDeContexto({ foco: foco ? { nombre: foco } : null, citas, minutosLibres, v });

  it("080 V4 textoDeContexto sin foco, con foco y en singular", () => {
    expect(texto(null, 3, null)).toBe("3 citas esta semana. Elige doctor o consultorio para ver sus horas libres.");
    expect(texto(null, 1, null)).toBe("1 cita esta semana. Elige doctor o consultorio para ver sus horas libres.");
    expect(texto("Dra. Ruiz", 2, null)).toBe("Dra. Ruiz: 2 citas esta semana.");
    expect(texto("Dra. Ruiz", 1, 150)).toBe(
      "Dra. Ruiz: 1 cita y 2 h 30 libres esta semana. Toca una franja libre para agendar."
    );
    expect(texto("Dra. Ruiz", 0, 60)).toBe(
      "Dra. Ruiz: 0 citas y 1 h libre esta semana. Toca una franja libre para agendar."
    );
  });

  it("usa las palabras del negocio", () => {
    expect(textoDeContexto({ foco: null, citas: 2, minutosLibres: null, v: VOCABULARIOS.general })).toBe(
      "2 citas esta semana. Elige profesional o sala para ver sus horas libres."
    );
  });

  it.each([[150, "2 h 30"], [60, "1 h"], [30, "30 min"], [0, "0 min"], [480, "8 h"]])("%i minutos → «%s»", (min, t) => {
    expect(textoDeTiempo(min)).toBe(t);
  });
});
