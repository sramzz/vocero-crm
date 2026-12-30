import { describe, expect, it } from "vitest";
import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import type { Banda } from "@/lib/time/rejilla-recursos";
import {
  bajarAlPaso,
  franjasLibres,
  horaDeLaFranja,
  resumenDelDia,
  sombrasDelFoco,
  ventanasDelFoco,
  type Foco,
  type OcupacionSemana,
} from "@/lib/time/semana-recursos";
import { hhmm, wallClock } from "@/lib/time/calendar";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import { armarOcupacion } from "@/server/agenda/profesionales/ocupacion-semana";
import { calcularHuecos, type EntradaMotor, type FranjaMotor } from "@/server/agenda/profesionales/motor";

/** 080 T21 — Sombras y franjas libres del foco (V5, L1–L4). */

const ZONA = "America/Bogota";
const LUN = "2027-01-04";
const RUIZ: Foco = { tipo: "profesional", id: "ruiz" };
const C1: Foco = { tipo: "sala", id: "c1" };
const C2: Foco = { tipo: "sala", id: "c2" };
const NEGOCIO = { mon: [{ start: "08:00", end: "18:00" }] };
const SALAS: RecursosCalendario["salas"] = [
  { id: "c1", nombre: "Consultorio 1", sedeId: "poblado", sedeNombre: "Poblado" },
  { id: "c2", nombre: "Consultorio 2", sedeId: "poblado", sedeNombre: "Poblado" },
];
const instante = (hora: string, dia = LUN) => zonedWallClockToUtc(dia, hora, ZONA)!.toISOString();
const ocupa = (desde: string, hasta: string, dia = LUN) => ({ startUtc: instante(desde, dia), endUtc: instante(hasta, dia) });
const ventana = (profesionalId: string, inicio: string, fin: string, extra: Partial<OcupacionSemana["ventanas"][number]> = {}) =>
  ({ profesionalId, sedeId: "poblado", dia: LUN, inicio, fin, salaId: null, ...extra });

function ocupacion(cambios: Partial<OcupacionSemana> = {}, ocupado: Partial<OcupacionSemana["ocupado"]> = {}): OcupacionSemana {
  return {
    timezone: ZONA, pasoMinutos: 30, desdeUtc: instante("00:00", "2026-12-30"), hastaDia: "2027-02-01",
    ventanas: [ventana("ruiz", "08:00", "12:00"), ventana("ruiz", "14:00", "18:00"), ventana("gomez", "08:00", "13:00")],
    ocupado: { profesionales: {}, salas: {}, cierres: [], ...ocupado },
    ...cambios,
  };
}
const libres = (foco: Foco, o: OcupacionSemana, dia = LUN, salas = SALAS) =>
  franjasLibres({ ocupacion: o, foco, dia, salas, weeklyHours: NEGOCIO, timezone: ZONA });
const texto = (bandas: Banda[]) => bandas.map((b) => `${hhmm(b.startMin)}-${hhmm(b.endMin)}`);

describe("las sombras y la cabecera", () => {
  it("080 V5 sombrasDelFoco es lo que queda fuera de las ventanas", () => {
    const base = { ocupacion: ocupacion(), dia: LUN, weeklyHours: NEGOCIO };
    expect(sombrasDelFoco({ ...base, foco: RUIZ })).toEqual([
      { startMin: 0, endMin: 480 }, { startMin: 720, endMin: 840 }, { startMin: 1080, endMin: 1440 },
    ]);
    // Un consultorio no tiene horario propio: el del negocio.
    expect(sombrasDelFoco({ ...base, foco: C1 })).toEqual([{ startMin: 0, endMin: 480 }, { startMin: 1080, endMin: 1440 }]);
    // Un día en que no atiende, entero.
    expect(sombrasDelFoco({ ...base, foco: RUIZ, dia: "2027-01-09" })).toEqual([{ startMin: 0, endMin: 1440 }]);
  });

  it("080 V5 resumenDelDia dice No atiende, Sin espacio, libres y citas", () => {
    const base = { foco: RUIZ, dia: LUN, hoy: "2026-12-30", ventanas: [{ startMin: 480, endMin: 720 }], libres: [], citas: 1 };
    const de = (minutos: number) => resumenDelDia({ ...base, libres: [{ startMin: 480, endMin: 480 + minutos }] });
    expect(resumenDelDia({ ...base, ventanas: [] })).toBe("No atiende");
    expect(resumenDelDia(base)).toBe("Sin espacio");
    expect([de(150), de(60), de(30), de(120)]).toEqual(["2 h 30 libres", "1 h libre", "30 min libres", "2 h libres"]);
    // Un día que ya pasó, o sin foco: cuántas citas.
    expect(resumenDelDia({ ...base, hoy: "2027-01-05" })).toBe("1 cita");
    expect(resumenDelDia({ ...base, foco: null, citas: 3 })).toBe("3 citas");
  });
});

describe("las franjas libres", () => {
  it("080 L1 franjasLibres de un doctor: horario menos ocupado y con sala libre", () => {
    expect(texto(libres(RUIZ, ocupacion()))).toEqual(["08:00-12:00", "14:00-18:00"]);
    // Lo ocupado se quita aunque no sea una cita de la pantalla (L2): no queda dentro de ninguna franja.
    const conCitas = ocupacion({}, { profesionales: { ruiz: [ocupa("10:00", "10:30"), ocupa("15:00", "15:30")] } });
    expect(texto(libres(RUIZ, conCitas))).toEqual(["08:00-10:00", "10:30-12:00", "14:00-15:00", "15:30-18:00"]);
    expect(libres(RUIZ, conCitas).some((b) => b.startMin < 930 && b.endMin > 900)).toBe(false);
    // Sin ninguna sala libre no hay franja; con una de las dos, sí.
    const llenas = ocupacion({}, { salas: { c1: [ocupa("09:00", "10:10")], c2: [ocupa("09:30", "11:00")] } });
    expect(texto(libres(RUIZ, llenas))).toEqual(["08:00-09:30", "10:10-12:00", "14:00-18:00"]);
    // Un bloqueo general cierra a todos.
    expect(texto(libres(RUIZ, ocupacion({}, { cierres: [ocupa("08:00", "16:00")] })))).toEqual(["16:00-18:00"]);
    // En una sede sin salas visibles no hay dónde.
    expect(libres(RUIZ, ocupacion({ ventanas: [ventana("ruiz", "08:00", "12:00", { sedeId: "laureles" })] }))).toEqual([]);
  });

  it("080 L1 franjasLibres de un consultorio exige un doctor libre", () => {
    expect(texto(libres(C2, ocupacion()))).toEqual(["08:00-13:00", "14:00-18:00"]);
    const conCita = ocupacion({}, { profesionales: { ruiz: [ocupa("10:00", "10:30"), ocupa("15:00", "15:30")] } });
    expect(texto(libres(C2, conCita))).toEqual(["08:00-13:00", "14:00-15:00", "15:30-18:00"]);
    // La limpieza de la cita anterior también la ocupa.
    expect(texto(libres(C1, ocupacion({}, { salas: { c1: [ocupa("08:00", "08:40")] } })))).toEqual(["08:40-13:00", "14:00-18:00"]);
    // Quien atiende en otra sede no cuenta.
    expect(libres(C1, ocupacion({ ventanas: [ventana("gomez", "08:00", "13:00", { sedeId: "laureles" })] }))).toEqual([]);
  });

  it("080 L1 no hay franjas antes de desdeUtc ni más cortas que el paso", () => {
    expect(texto(libres(RUIZ, ocupacion({ desdeUtc: instante("09:07") })))).toEqual(["09:30-12:00", "14:00-18:00"]);
    expect(libres(RUIZ, ocupacion({ desdeUtc: instante("08:00", "2027-01-05") }))).toEqual([]);
    expect(libres(RUIZ, ocupacion({ hastaDia: "2027-01-03" }))).toEqual([]);
    const casiLlena = ocupacion({}, { profesionales: { ruiz: [ocupa("08:20", "11:30"), ocupa("14:00", "17:40")] } });
    expect(texto(libres(RUIZ, casiLlena))).toEqual(["11:30-12:00"]);
  });

  it("080 L1 un consultorio fijado a otro doctor no cuenta", () => {
    // Pérez tiene el Consultorio 2 fijo de 09:00 a 11:00 y el 1 está ocupado de 09:00 a 10:00.
    const fijo = ocupacion(
      { ventanas: [ventana("ruiz", "08:00", "12:00"), ventana("perez", "09:00", "11:00", { salaId: "c2" })] },
      { salas: { c1: [ocupa("09:00", "10:00")] } }
    );
    // Ruiz no lo puede usar mientras dura, y antes y después sí.
    expect(texto(libres(RUIZ, fijo))).toEqual(["08:00-09:00", "10:00-12:00"]);
    // Pérez solo puede usar el suyo.
    expect(texto(libres({ tipo: "profesional", id: "perez" }, fijo))).toEqual(["09:00-11:00"]);
    // En el Consultorio 2, esas horas son de Pérez; las otras, de Ruiz.
    expect(texto(libres(C2, fijo))).toEqual(["08:00-12:00"]);
    const perezOcupada = { ...fijo, ocupado: { ...fijo.ocupado, profesionales: { perez: [ocupa("09:00", "11:00")] } } };
    expect(texto(libres(C2, perezOcupada))).toEqual(["08:00-09:00", "11:00-12:00"]);
  });

  it("un tramo que cruza la medianoche se recorta al día", () => {
    const cruza = ocupacion({}, { cierres: [{ startUtc: instante("20:00", "2027-01-03"), endUtc: instante("09:00") }] });
    expect(texto(libres(RUIZ, cruza))).toEqual(["09:00-12:00", "14:00-18:00"]);
    const sigue = ocupacion({}, { cierres: [{ startUtc: instante("17:00"), endUtc: instante("09:00", "2027-01-05") }] });
    expect(texto(libres(RUIZ, sigue))).toEqual(["08:00-12:00", "14:00-17:00"]);
  });

  it("080 L3 toda hora del motor cae dentro de una franja de su doctor y de su consultorio", () => {
    const franja = (profesionalId: string, dia: WeekdayKey, inicio: string, fin: string): FranjaMotor =>
      ({ profesionalId, sedeId: "poblado", dia, inicio, fin, servicioIds: null });
    const entrada: EntradaMotor = {
      servicio: { id: "val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
      profesionales: ["ruiz", "gomez", "perez"].map((id, i) => ({ id, nombre: id, orden: i + 1, especialidadIds: [] })),
      franjas: [
        franja("ruiz", "mon", "08:00", "12:00"), franja("ruiz", "mon", "14:00", "18:00"), franja("gomez", "mon", "08:00", "13:00"),
        { ...franja("perez", "mon", "09:00", "11:00"), fecha: LUN, salaId: "c2" },
      ],
      salas: [1, 2].map((n) => ({ id: `c${n}`, sedeId: "poblado", orden: n, equipamiento: [], limpiezaMinutos: 10 })),
      ocupadoProfesional: { ruiz: [ocupa("10:00", "10:30")], gomez: [ocupa("08:00", "09:00")] },
      ocupadoSala: { c1: [ocupa("10:00", "10:40"), ocupa("15:00", "16:10")] },
      reservasSala: { c2: [{ ...ocupa("09:00", "11:00"), profesionalId: "perez" }] },
      cierres: [ocupa("17:00", "18:00")],
      horarioNegocio: NEGOCIO, timezone: ZONA, pasoMinutos: 30, desdeISO: LUN, hastaISO: LUN,
      minInicioMs: Date.parse(instante("08:10")), regla: "orden", citasPorDia: {},
      preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
    };
    const armada = armarOcupacion({
      agenda: entrada, fromISO: LUN, toISO: LUN, profesionalIds: ["ruiz", "gomez", "perez"], salaIds: ["c1", "c2"],
      sedes: "todas", ahoraMs: Date.parse(instante("06:00")), maxDiasAdelante: 14,
    }) satisfies OcupacionSemana;

    const dentro = (foco: Foco, h: { startUtc: string; endUtc: string }) => {
      const [desde, hasta] = [wallClock(h.startUtc, ZONA).minutes, wallClock(h.endUtc, ZONA).minutes];
      return libres(foco, armada).some((b) => b.startMin <= desde && hasta <= b.endMin);
    };
    // Con cada doctor por separado, para mirar también las horas que el motor no elegiría.
    const huecos = entrada.profesionales.flatMap((p) => calcularHuecos({ ...entrada, profesionales: [p] }));
    expect(huecos.length).toBeGreaterThan(15);
    expect(new Set(huecos.map((h) => h.salaId))).toEqual(new Set(["c1", "c2"]));
    for (const h of huecos) {
      expect(dentro({ tipo: "profesional", id: h.profesionalId }, h), `${h.profesionalId} ${h.startUtc}`).toBe(true);
      expect(dentro({ tipo: "sala", id: h.salaId }, h), `${h.salaId} ${h.startUtc}`).toBe(true);
    }
  });

  it("080 L4 bajarAlPaso baja al múltiplo del paso", () => {
    expect([bajarAlPaso(580, 30), bajarAlPaso(570, 30), bajarAlPaso(599, 15), bajarAlPaso(0, 30)]).toEqual([570, 570, 585, 0]);
  });

  it("la hora de una franja nunca se sale de ella ni del paso", () => {
    const franja = { startMin: 640, endMin: 720 }; // 10:40–12:00, tras la limpieza
    expect(horaDeLaFranja(franja, 30, 645)).toBe(660);
    expect(horaDeLaFranja(franja, 30, 700)).toBe(690);
    expect(horaDeLaFranja(franja, 30, null)).toBe(660);
    expect(horaDeLaFranja({ startMin: 840, endMin: 900 }, 30, 842)).toBe(840);
  });

  it("ventanasDelFoco une los tramos pegados", () => {
    const pegados = ocupacion({ ventanas: [ventana("ruiz", "10:00", "12:00"), ventana("ruiz", "08:00", "10:00")] });
    expect(ventanasDelFoco({ ocupacion: pegados, foco: RUIZ, dia: LUN, weeklyHours: NEGOCIO })).toEqual([{ startMin: 480, endMin: 720 }]);
  });
});
