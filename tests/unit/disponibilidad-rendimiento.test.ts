/**
 * 078 — Abrir 120 días no vuelve lenta la agenda (T02). `estaLibre` responde
 * con un índice ordenado; aquí se compara con el recorrido de antes y se mide
 * el cálculo entero de una clínica con la agenda llena.
 */
import { describe, expect, it } from "vitest";
import { addDaysISO, zonedWallClockToUtc, weekdayKeyOf, type WeekdayKey } from "@/lib/time/slots";
import {
  calcularHuecos, estaLibre,
  type EntradaMotor, type FranjaMotor, type IntervaloUtc,
} from "@/server/agenda/profesionales/motor";

/** La versión anterior a la 078: es la referencia. */
function estaLibreDeAntes(intervalos: IntervaloUtc[], desdeMs: number, hastaMs: number): boolean {
  for (const intervalo of intervalos) {
    if (Date.parse(intervalo.startUtc) < hastaMs && Date.parse(intervalo.endUtc) > desdeMs) return false;
  }
  return true;
}

/** Azar con semilla fija: la prueba da siempre lo mismo. */
function mulberry32(semilla: number): () => number {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIN = 60_000;
const BASE = Date.parse("2027-01-04T13:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("estaLibre", () => {
  it("078 H5 estaLibre da lo mismo que el recorrido de antes", () => {
    const azar = mulberry32(78);
    const entero = (n: number) => Math.floor(azar() * n);
    let distintas = 0;
    let consultas = 0;
    for (let l = 0; l < 200; l++) {
      const lista: IntervaloUtc[] = Array.from({ length: entero(61) }, () => {
        const desde = BASE + entero(3000) * 5 * MIN;
        const hasta = desde + entero(40) * 5 * MIN; // a veces vacío
        const roto = entero(20);
        return {
          startUtc: roto === 0 ? "x" : iso(desde),
          endUtc: roto === 1 ? "x" : iso(hasta),
        };
      });
      for (let q = 0; q < 50; q++) {
        const desde = BASE + entero(3000) * 5 * MIN;
        const hasta = desde + (1 + entero(24)) * 5 * MIN;
        consultas++;
        if (estaLibre(lista, desde, hasta) !== estaLibreDeAntes(lista, desde, hasta)) distintas++;
      }
    }
    expect(consultas).toBe(10_000);
    expect(distintas).toBe(0);
  });

  it("ve un intervalo añadido después de la primera consulta", () => {
    const lista: IntervaloUtc[] = [{ startUtc: iso(BASE), endUtc: iso(BASE + 30 * MIN) }];
    expect(estaLibre(lista, BASE + 60 * MIN, BASE + 90 * MIN)).toBe(true);
    lista.push({ startUtc: iso(BASE + 60 * MIN), endUtc: iso(BASE + 75 * MIN) });
    expect(estaLibre(lista, BASE + 60 * MIN, BASE + 90 * MIN)).toBe(false);
  });
});

/** 120 días, 5 doctores (2 solo con fechas), 2 consultorios, paso 20 y 1.200 citas. */
function clinicaLlena(): EntradaMotor {
  const TZ = "America/Bogota";
  const hoy = "2027-01-04";
  const DIAS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat"];
  const abierto = [{ start: "08:00", end: "18:00" }];
  const franjas: FranjaMotor[] = ["p1", "p2", "p3"].flatMap((profesionalId) =>
    DIAS.map((dia) => ({ profesionalId, sedeId: "s1", dia, inicio: "08:00", fin: "18:00", servicioIds: null })));
  for (const [i, profesionalId] of ["p4", "p5"].entries()) {
    for (const n of [30, 60, 90]) {
      const fecha = addDaysISO(hoy, n + i);
      const dia = weekdayKeyOf(fecha, TZ)!;
      franjas.push({ profesionalId, sedeId: "s1", dia, inicio: "09:00", fin: "13:00", servicioIds: null, fecha } as FranjaMotor);
    }
  }
  const ocupadoProfesional: Record<string, IntervaloUtc[]> = {};
  const ocupadoSala: Record<string, IntervaloUtc[]> = { c1: [], c2: [] };
  for (let n = 0; n < 1200; n++) {
    const fecha = addDaysISO(hoy, n % 120);
    const enElDia = Math.floor(n / 120); // 0…9: una cita por hora
    const desde = zonedWallClockToUtc(fecha, `${String(8 + enElDia).padStart(2, "0")}:00`, TZ)!.getTime();
    const p = `p${1 + (n % 3)}`;
    (ocupadoProfesional[p] ??= []).push({ startUtc: iso(desde), endUtc: iso(desde + 30 * MIN) });
    ocupadoSala[n % 2 === 0 ? "c1" : "c2"]!.push({ startUtc: iso(desde), endUtc: iso(desde + 40 * MIN) });
  }
  return {
    servicio: { id: "srv", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null },
    profesionales: [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, nombre: `P${n}`, orden: n, especialidadIds: [] })),
    franjas,
    salas: ["c1", "c2"].map((id, i) => ({ id, sedeId: "s1", orden: i + 1, equipamiento: [], limpiezaMinutos: 10 })),
    ocupadoProfesional, ocupadoSala, cierres: [],
    horarioNegocio: { mon: abierto, tue: abierto, wed: abierto, thu: abierto, fri: abierto, sat: abierto },
    timezone: TZ, pasoMinutos: 20,
    desdeISO: hoy, hastaISO: addDaysISO(hoy, 120), minInicioMs: 0,
    regla: "orden", citasPorDia: {},
    preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
  };
}

describe("rendimiento", () => {
  // antes del índice: 2144 ms (la misma entrada, con el equipo cargado)
  it("078 H5 calcular 120 días tarda menos de 500 ms", () => {
    const entrada = clinicaLlena();
    let huecos = 0;
    const tiempos = Array.from({ length: 5 }, () => {
      const t0 = performance.now();
      huecos = calcularHuecos(entrada).length;
      return performance.now() - t0;
    }).sort((a, b) => a - b);
    if (process.env.MEDIR_078) console.log(`mediana ${Math.round(tiempos[2]!)} ms, ${huecos} huecos`);
    expect(huecos).toBeGreaterThan(1000);
    expect(tiempos[2]!).toBeLessThan(500);
  });
});
