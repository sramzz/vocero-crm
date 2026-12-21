import { describe, expect, it } from "vitest";
import { calcularHuecos, iniciosAlineados, type EntradaMotor } from "@/server/agenda/profesionales/motor";
import { timeInTz, zonedWallClockToUtc } from "@/lib/time/slots";

/**
 * 075 R07 — los inicios de cita se alinean por la HORA DE PARED local (minutos
 * desde las 00:00 del reloj del negocio), no por los milisegundos que pasaron
 * desde la medianoche: el día del cambio de hora esos milisegundos son una
 * hora de más o de menos y todos los inicios (paso 40) salían corridos.
 */

function entrada(dia: string, tz: string, paso: number, franja = { inicio: "08:00", fin: "10:00" }): EntradaMotor {
  const diaSemana = (["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[new Date(`${dia}T12:00:00Z`).getUTCDay()]!;
  return {
    servicio: { id: "s", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
    profesionales: [{ id: "p1", nombre: "A", orden: 1, especialidadIds: [] }],
    franjas: [{ profesionalId: "p1", sedeId: "sd", dia: diaSemana, inicio: franja.inicio, fin: franja.fin, servicioIds: null }],
    salas: [{ id: "sa", sedeId: "sd", orden: 1, equipamiento: [], limpiezaMinutos: 0 }],
    ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
    horarioNegocio: { [diaSemana]: [{ start: "00:00", end: "23:59" }] } as never,
    timezone: tz, pasoMinutos: paso, desdeISO: dia, hastaISO: dia, minInicioMs: 0, regla: "orden",
    citasPorDia: {}, preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
  };
}
const horas = (dia: string, tz: string, paso: number, franja?: { inicio: string; fin: string }) =>
  calcularHuecos(entrada(dia, tz, paso, franja)).map((h) => timeInTz(h.startUtc, tz));

describe("alineación por paso en un día con cambio de hora", () => {
  it("día de primavera (New York, 2026-03-08), paso 40: las mismas horas que un domingo normal", () => {
    const normal = horas("2026-03-01", "America/New_York", 40);
    expect(normal).toEqual(["08:00", "08:40", "09:20"]);
    expect(horas("2026-03-08", "America/New_York", 40)).toEqual(normal);
  });

  it("día de otoño (New York, 2026-11-01), paso 40: las mismas horas que un domingo normal", () => {
    const normal = horas("2026-10-25", "America/New_York", 40);
    expect(horas("2026-11-01", "America/New_York", 40)).toEqual(normal);
  });

  it("otros pasos y una franja que no arranca en un múltiplo del paso", () => {
    for (const dia of ["2026-03-08", "2026-11-01"]) {
      for (const paso of [20, 25, 40, 45, 60]) {
        const antes = horas(dia === "2026-03-08" ? "2026-03-01" : "2026-10-25", "America/New_York", paso, { inicio: "08:10", fin: "12:00" });
        expect(horas(dia, "America/New_York", paso, { inicio: "08:10", fin: "12:00" }), `${dia} paso ${paso}`).toEqual(antes);
      }
    }
  });

  it("Bogotá (sin cambio de hora) no cambia", () => {
    expect(horas("2026-03-08", "America/Bogota", 40)).toEqual(horas("2026-03-01", "America/Bogota", 40));
    expect(horas("2026-03-08", "America/Bogota", 40)).toEqual(["08:00", "08:40", "09:20"]);
  });

  it("una franja que cruza el salto de primavera (00:00–06:00) no repite ni pierde inicios", () => {
    // 02:00–03:00 no existe ese día: lo que se ofrece son horas de pared reales, sin duplicados, en orden.
    const lista = calcularHuecos(entrada("2026-03-08", "America/New_York", 30, { inicio: "00:00", fin: "06:00" })).map((h) => h.startUtc);
    expect(new Set(lista).size).toBe(lista.length);
    expect([...lista].sort()).toEqual(lista);
    const locales = lista.map((u) => timeInTz(u, "America/New_York"));
    expect(locales.slice(0, 4)).toEqual(["00:00", "00:30", "01:00", "01:30"]);
    expect(locales).toContain("03:00");
    expect(locales).not.toContain("02:00");
  });
});

describe("iniciosAlineados con la hora de pared (diaISO + timezone)", () => {
  const TZ = "America/New_York";
  const ms = (dia: string, hhmm: string) => zonedWallClockToUtc(dia, hhmm, TZ)!.getTime();

  it("sin diaISO ni timezone sigue contando desde la medianoche, como antes", () => {
    const medianocheMs = ms("2026-03-01", "00:00");
    const lista = iniciosAlineados({
      desdeMs: ms("2026-03-01", "08:10"), hastaMs: ms("2026-03-01", "10:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 30,
    });
    expect(lista.map((t) => timeInTz(new Date(t).toISOString(), TZ))).toEqual(["08:30", "09:00", "09:30"]);
  });

  it("con ellos, el día del cambio de hora, 08:00–10:00 paso 40 da 08:00 08:40 09:20", () => {
    const lista = iniciosAlineados({
      desdeMs: ms("2026-03-08", "08:00"), hastaMs: ms("2026-03-08", "10:00"), medianocheMs: ms("2026-03-08", "00:00"),
      pasoMinutos: 40, duracionMinutos: 30, diaISO: "2026-03-08", timezone: TZ,
    });
    expect(lista.map((t) => timeInTz(new Date(t).toISOString(), TZ))).toEqual(["08:00", "08:40", "09:20"]);
  });
});
