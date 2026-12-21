import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 R03 — el motor de siempre (horario del negocio − lo ocupado) no cuenta
 * los BLOQUES de un recurso: la ausencia de un doctor o una sala fuera de
 * servicio son de ese doctor o de esa sala, no del negocio. Con el
 * interruptor apagado la agenda de siempre sigue ofreciendo esas horas.
 * Las CITAS con doctor siguen ocupando, y un bloque sin recursos sigue
 * cerrando la hora a todos.
 */

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

const { computeAvailability, findSlot } = await import("@/server/agenda/availability");

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const AHORA = new Date("2026-12-14T12:00:00.000Z");
const settings: CalendarSettings = {
  ...DEFAULT_CALENDAR_SETTINGS,
  timezone: TZ,
  weeklyHours: { mon: [{ start: "08:00", end: "12:00" }] } as CalendarSettings["weeklyHours"],
  slotMinutes: 60,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 14,
};

function en(hhmm: string): Date {
  const fecha = zonedWallClockToUtc(LUNES, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${hhmm}`);
  return fecha;
}

function fila(parcial: {
  id: string;
  kind: "session" | "block";
  de: string;
  minutos: number;
  profesionalId?: string | null;
  salaId?: string | null;
}) {
  return {
    id: parcial.id,
    kind: parcial.kind,
    scheduledAt: en(parcial.de),
    durationMinutes: parcial.minutos,
    profesionalId: parcial.profesionalId ?? null,
    salaId: parcial.salaId ?? null,
  };
}

const horas = async () =>
  (await computeAvailability("org_1", { fromISO: LUNES, toISO: LUNES, now: AHORA, settings })).map((s) => s.startUtc);
const enHoras = (...horasLocales: string[]) => horasLocales.map((h) => en(h).toISOString());

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.booking, []);
});

describe("075 R03 — lo ocupado en la agenda de siempre", () => {
  it("sin nada ocupado, las cuatro horas de la mañana", async () => {
    expect(await horas()).toEqual(enHoras("08:00", "09:00", "10:00", "11:00"));
  });

  it("la ausencia de un doctor (bloque con profesional) no quita huecos", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_aus", kind: "block", de: "08:00", minutos: 240, profesionalId: "pr_ruiz" })]);
    expect(await horas()).toEqual(enHoras("08:00", "09:00", "10:00", "11:00"));
  });

  it("una sala fuera de servicio (bloque con sala) tampoco", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_sala", kind: "block", de: "09:00", minutos: 120, salaId: "sa_c1" })]);
    expect(await horas()).toEqual(enHoras("08:00", "09:00", "10:00", "11:00"));
  });

  it("un bloque sin recursos sí cierra la hora a todos", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_cierre", kind: "block", de: "09:00", minutos: 120 })]);
    expect(await horas()).toEqual(enHoras("08:00", "11:00"));
  });

  it("una cita con doctor sigue ocupando la hora", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_cita", kind: "session", de: "10:00", minutos: 60, profesionalId: "pr_ruiz", salaId: "sa_c1" })]);
    expect(await horas()).toEqual(enHoras("08:00", "09:00", "11:00"));
  });

  it("una cita de antes (sin doctor) también", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_vieja", kind: "session", de: "08:00", minutos: 60 })]);
    expect(await horas()).toEqual(enHoras("09:00", "10:00", "11:00"));
  });

  it("reservar o mover (findSlot) no rechaza una hora por la ausencia de un doctor", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_aus", kind: "block", de: "08:00", minutos: 240, profesionalId: "pr_ruiz" })]);
    const hueco = await findSlot("org_1", en("10:00").toISOString(), { now: AHORA, settings });
    expect(hueco?.startUtc).toBe(en("10:00").toISOString());
  });

  it("y sí la rechaza por un bloque sin recursos", async () => {
    falsa.con(schema.booking, [fila({ id: "bk_cierre", kind: "block", de: "08:00", minutos: 240 })]);
    expect(await findSlot("org_1", en("10:00").toISOString(), { now: AHORA, settings })).toBeNull();
  });
});
