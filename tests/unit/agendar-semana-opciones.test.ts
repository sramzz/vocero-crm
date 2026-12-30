/**
 * 080 T12 — `opcionesDelInstante`: quién y dónde puede atender una hora, con el
 * motivo cuando no. Pura, con la clínica de prueba en memoria (Bogotá). El lunes
 * 21 de diciembre de 2026 es el día por defecto; el jueves 24, la Dra. Pérez
 * tiene una fecha suelta de 09:00 a 11:00 con el Consultorio 2 fijo.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos,
  type EntradaMotor,
  type FranjaMotor,
  type IntervaloUtc,
  type ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { opcionesDelInstante, type PedidoDeOpciones } from "@/server/agenda/profesionales/opciones-hora";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const MARTES = "2026-12-22";
const JUEVES = "2026-12-24";

const ms = (hhmm: string, dia = LUNES) => zonedWallClockToUtc(dia, hhmm, TZ)!.getTime();
const ocupa = (desde: string, hasta: string, dia = LUNES): IntervaloUtc => ({
  startUtc: new Date(ms(desde, dia)).toISOString(),
  endUtc: new Date(ms(hasta, dia)).toISOString(),
});

const valoracion: ServicioMotor = { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const ortodoncia: ServicioMotor = { id: "sv_ort", duracionMinutos: 60, especialidadId: "es_orto", equipamientoRequerido: null };
const radiografia: ServicioMotor = { id: "sv_rx", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: "Rayos X" };

const franja = (profesionalId: string, sedeId: string, dia: WeekdayKey, inicio: string, fin: string, servicioIds: string[] | null = null): FranjaMotor =>
  ({ profesionalId, sedeId, dia, inicio, fin, servicioIds });
const franjas: FranjaMotor[] = [
  ...(["mon", "tue", "thu"] as const).flatMap((d) => [franja("ruiz", "poblado", d, "08:00", "12:00"), franja("ruiz", "poblado", d, "14:00", "18:00")]),
  franja("gomez", "poblado", "mon", "08:00", "13:00"),
  franja("gomez", "laureles", "tue", "09:00", "17:00"),
  franja("gomez", "laureles", "thu", "09:00", "17:00", ["sv_endo"]),
  { ...franja("perez", "poblado", "thu", "09:00", "11:00"), fecha: JUEVES, salaId: "c2" },
];
const NOMBRES = {
  profesional: { ruiz: "Dra. Ruiz", gomez: "Dr. Gómez", perez: "Dra. Pérez" },
  sede: { poblado: "Poblado", laureles: "Laureles" },
  sala: { c1: "Consultorio 1", c2: "Consultorio 2", l1: "Consultorio L1" },
};

function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: valoracion,
    profesionales: [
      { id: "gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_endo"] },
      { id: "ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_general"] },
      { id: "perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] },
    ],
    franjas,
    salas: [
      { id: "c2", sedeId: "poblado", orden: 2, equipamiento: [], limpiezaMinutos: 10 },
      { id: "c1", sedeId: "poblado", orden: 1, equipamiento: [], limpiezaMinutos: 10 },
      { id: "l1", sedeId: "laureles", orden: 3, equipamiento: ["rayos x"], limpiezaMinutos: 5 },
    ],
    ocupadoProfesional: {},
    ocupadoSala: {},
    reservasSala: { c2: [{ ...ocupa("09:00", "11:00", JUEVES), profesionalId: "perez" }] },
    cierres: [],
    horarioNegocio: Object.fromEntries((["mon", "tue", "wed", "thu", "fri", "sat"] as const).map((d) => [d, [{ start: "08:00", end: "18:00" }]])),
    timezone: TZ,
    pasoMinutos: 30,
    desdeISO: LUNES,
    hastaISO: JUEVES,
    minInicioMs: ms("07:00"),
    regla: "orden",
    citasPorDia: {},
    preferidoId: null,
    motivoPreferido: null,
    soloPreferido: false,
    sedePreferidaId: null,
    ...cambios,
  };
}

function opciones(hora: string, cambios: Partial<EntradaMotor> = {}, pedido: Partial<PedidoDeOpciones> & { dia?: string } = {}) {
  const { dia = LUNES, ...resto } = pedido;
  return opcionesDelInstante(entrada(cambios), {
    inicioMs: ms(hora, dia), ahoraMs: ms("06:00"), profesionalId: null, salaId: null,
    salaIdsVisibles: ["c1", "c2", "l1"], nombres: NOMBRES, maxDiasAdelante: 14, origenPreferido: null,
    ...resto,
  });
}
type Salida = ReturnType<typeof opciones>;
const doctor = (o: Salida, id: string) => o.profesionales.find((p) => p.id === id)!;
const sala = (o: Salida, id: string) => o.salas.find((s) => s.id === id)!;

describe("opcionesDelInstante — los doctores", () => {
  it("080 G5 cada motivo de doctor sale en su orden", () => {
    expect(opciones("09:00").profesionales.map((p) => p.id)).toEqual(["ruiz", "gomez", "perez"]);
    // 1. No hace el tipo (gana aunque además no atienda ese día), o su franja solo admite otros.
    expect(doctor(opciones("09:00", { servicio: ortodoncia }), "ruiz").motivo).toEqual({ codigo: "no_hace_el_tipo" });
    expect(doctor(opciones("09:00", { servicio: ortodoncia }, { dia: MARTES }), "gomez").motivo).toEqual({ codigo: "no_hace_el_tipo" });
    expect(doctor(opciones("09:00", {}, { dia: JUEVES }), "gomez").motivo).toEqual({ codigo: "no_hace_el_tipo" });
    // 2. No atiende ese día.
    expect(doctor(opciones("09:00"), "perez").motivo).toEqual({ codigo: "no_atiende_ese_dia" });
    // 3. Fuera de su horario, con sus tramos.
    expect(doctor(opciones("13:00"), "ruiz").motivo).toEqual({
      codigo: "fuera_de_horario", ventanas: [{ desde: "08:00", hasta: "12:00" }, { desde: "14:00", hasta: "18:00" }],
    });
    // 4. En otra sede que la del consultorio elegido (gana a «ocupado»).
    const enC1 = opciones("09:00", { ocupadoProfesional: { gomez: [ocupa("09:00", "10:00", MARTES)] } }, { dia: MARTES, salaId: "c1" });
    expect(doctor(enC1, "gomez").motivo).toEqual({ codigo: "otra_sede", sede: "Laureles" });
    // 5. Ocupado, de cuándo a cuándo.
    expect(doctor(opciones("10:00", { ocupadoProfesional: { ruiz: [ocupa("09:45", "10:30")] } }), "ruiz").motivo)
      .toEqual({ codigo: "ocupado", desde: "09:45", hasta: "10:30" });
    // 6. Sin consultorio libre: ninguno, o el elegido.
    const lleno = { c1: [ocupa("10:00", "11:00")], c2: [ocupa("10:00", "11:00")] };
    expect(doctor(opciones("10:00", { ocupadoSala: lleno }), "ruiz").motivo).toEqual({ codigo: "sin_sala" });
    expect(doctor(opciones("10:00", { ocupadoSala: { c1: lleno.c1 } }, { salaId: "c1" }), "ruiz").motivo).toEqual({ codigo: "sin_sala" });
    // Y sin ningún motivo, puede.
    expect(doctor(opciones("09:00"), "ruiz")).toMatchObject({ puede: true, motivo: null });
  });

  it("el horario de un doctor en una sede que el actor no ve no cuenta ni se dice", () => {
    const o = opciones("09:00", {}, { dia: MARTES, sedes: ["poblado"], salaIdsVisibles: ["c1", "c2"] });
    expect(doctor(o, "gomez")).toMatchObject({ puede: false, motivo: { codigo: "no_atiende_ese_dia" } });
    expect(JSON.stringify(o)).not.toContain("Laureles");
  });

  it("080 G5 el sugerido es el que elegirProfesional daría", () => {
    const sugeridos = (o: Salida) => o.profesionales.filter((p) => p.sugerido).map((p) => p.id);
    expect(sugeridos(opciones("09:00"))).toEqual(["ruiz"]);
    expect(sugeridos(opciones("09:00", { regla: "menos_citas", citasPorDia: { ruiz: { [LUNES]: 2 } } }))).toEqual(["gomez"]);
    expect(sugeridos(opciones("09:00", { preferidoId: "gomez", motivoPreferido: "habitual" }))).toEqual(["gomez"]);
    // Ruiz ocupada: el siguiente. Con lo que hay elegido en el panel no cambia.
    expect(sugeridos(opciones("09:00", { ocupadoProfesional: { ruiz: [ocupa("09:00", "09:30")] } }))).toEqual(["gomez"]);
    expect(sugeridos(opciones("09:00", {}, { profesionalId: "gomez" }))).toEqual(["ruiz"]);
  });

  it("080 G12 la sugerencia lleva el motivo de elegirProfesional y el origen solo del habitual", () => {
    expect(opciones("09:00").sugerencia).toEqual({ motivo: "orden", origen: null });
    expect(opciones("09:00", { servicio: ortodoncia }, { dia: JUEVES }).sugerencia).toEqual({ motivo: "unico", origen: null });
    const habitual = { preferidoId: "gomez", motivoPreferido: "habitual" as const };
    expect(opciones("09:00", habitual, { origenPreferido: "asistio" }).sugerencia).toEqual({ motivo: "habitual", origen: "asistio" });
    // El habitual no puede a esa hora: manda la regla y no hay origen que contar.
    expect(opciones("15:00", habitual, { origenPreferido: "asistio" }).sugerencia).toEqual({ motivo: "orden", origen: null });
    // Una hora con problema no sugiere a nadie.
    expect(opciones("19:00", habitual, { origenPreferido: "asistio" }).sugerencia).toBeNull();
  });
});

describe("opcionesDelInstante — los consultorios", () => {
  it("080 G6 cada motivo de consultorio sale en su orden", () => {
    expect(opciones("09:00").salas.map((s) => s.id)).toEqual(["c1", "c2", "l1"]);
    // 1. El doctor atiende en otra sede (gana al equipamiento).
    expect(sala(opciones("09:00", { servicio: radiografia }, { dia: MARTES, profesionalId: "gomez" }), "c1").motivo)
      .toEqual({ codigo: "otra_sede", profesional: "Dr. Gómez", sede: "Laureles" });
    // 2. Sin el equipamiento que el tipo exige (se dice aunque no haya doctor).
    expect(sala(opciones("09:00", { servicio: radiografia }), "c1").motivo).toEqual({ codigo: "sin_equipamiento", equipamiento: "Rayos X" });
    // 3. Fuera de la lista del tipo (gana a «ocupada»).
    expect(sala(opciones("09:00", { servicio: { ...valoracion, salaIds: ["c2"] }, ocupadoSala: { c1: [ocupa("09:00", "10:00")] } }), "c1").motivo)
      .toEqual({ codigo: "no_admite_el_tipo" });
    // 4. El doctor tiene otro consultorio fijo a esa hora.
    expect(sala(opciones("09:00", {}, { dia: JUEVES, profesionalId: "perez" }), "c1").motivo)
      .toEqual({ codigo: "fijada", profesional: "Dra. Pérez", sala: "Consultorio 2" });
    // 5. Con reserva para otro: también la limpieza de esta cita cuenta (08:30 + 30 + 10 > 09:00).
    const reservada = { codigo: "reservada", profesional: "Dra. Pérez", desde: "09:00", hasta: "11:00" };
    expect(sala(opciones("09:00", {}, { dia: JUEVES, profesionalId: "ruiz" }), "c2").motivo).toEqual(reservada);
    expect(sala(opciones("08:30", {}, { dia: JUEVES, profesionalId: "ruiz" }), "c2").motivo).toEqual(reservada);
    // 6. Ocupada, con la limpieza de la otra cita.
    const conC1 = opciones("10:00", { ocupadoSala: { c1: [ocupa("10:00", "10:40")] } });
    expect(sala(conC1, "c1")).toMatchObject({ puede: false, motivo: { codigo: "ocupada", desde: "10:00", hasta: "10:40" } });
    expect(sala(conC1, "c2")).toMatchObject({ puede: true, sugerida: true, motivo: null });
  });

  it("080 G6 la sugerida es la de elegirSala", () => {
    const sugeridas = (o: Salida) => o.salas.filter((s) => s.sugerida).map((s) => s.id);
    expect(sugeridas(opciones("09:00"))).toEqual(["c1"]);
    expect(sugeridas(opciones("09:00", {}, { salaId: "c2" }))).toEqual(["c1"]);
    expect(sugeridas(opciones("09:00", {}, { dia: JUEVES, profesionalId: "perez" }))).toEqual(["c2"]);
    expect(sugeridas(opciones("09:00", {}, { dia: MARTES, profesionalId: "gomez" }))).toEqual(["l1"]);
  });

  it("un consultorio elegido que no sirve no deja a los demás sin opción", () => {
    const o = opciones("10:00", { ocupadoSala: { c1: [ocupa("10:00", "10:40")] } }, { profesionalId: "ruiz", salaId: "c1" });
    expect(o.hora.problema).toBeNull();
    expect(doctor(o, "ruiz")).toMatchObject({ puede: false, motivo: { codigo: "sin_sala" } });
    expect(sala(o, "c2")).toMatchObject({ puede: true, sugerida: true });
  });
});

describe("opcionesDelInstante — la hora", () => {
  it("080 G7 cada problema de la hora sale en su orden", () => {
    const problema = (...a: Parameters<typeof opciones>) => opciones(...a).hora.problema;
    expect(problema("05:30")).toEqual({ codigo: "ya_paso" });
    expect(problema("08:00", { minInicioMs: ms("09:00") })).toEqual({ codigo: "aviso_minimo", horas: 3 });
    expect(problema("09:10", {}, { dia: JUEVES, maxDiasAdelante: 2 })).toEqual({ codigo: "muy_lejos", dias: 2 });
    expect(problema("19:10")).toEqual({ codigo: "fuera_de_paso", pasoMinutos: 30 });
    expect(problema("19:00", { cierres: [ocupa("18:00", "20:00")] })).toEqual({ codigo: "cerrado" });
    expect(problema("17:00", { cierres: [ocupa("17:00", "18:00")] })).toEqual({ codigo: "cierre" });
    expect(problema("09:00", { servicio: ortodoncia })).toEqual({ codigo: "nadie_puede" });
    expect(problema("09:00")).toBeNull();
    // Con un problema de la hora nadie puede y nadie da su motivo.
    const cerrado = opciones("19:00");
    expect(cerrado.profesionales.every((p) => !p.puede && p.motivo === null)).toBe(true);
    expect(cerrado.salas.every((s) => !s.puede && !s.sugerida)).toBe(true);
    expect(opciones("09:00", { servicio: ortodoncia }).hora.termina).toBe("10:00");
  });
});

describe("opcionesDelInstante y el motor", () => {
  it("080 R2 puede coincide con calcularHuecos en todo el día", () => {
    // Datos con de todo: ocupados, limpieza, un cierre, la reserva del jueves y una
    // franja semanal de Pérez cruzada con su fecha suelta (manda la fecha).
    const conTodo: Partial<EntradaMotor> = {
      franjas: [...franjas, franja("perez", "poblado", "thu", "08:00", "18:00")],
      ocupadoProfesional: { ruiz: [ocupa("10:00", "10:30"), ocupa("15:00", "16:00", JUEVES)], gomez: [ocupa("09:30", "10:15")] },
      ocupadoSala: { c1: [ocupa("10:00", "10:40"), ocupa("15:00", "16:10", JUEVES)], c2: [ocupa("11:00", "11:40")] },
      cierres: [ocupa("17:00", "18:00")],
    };
    let posibles = 0;
    for (const servicio of [valoracion, ortodoncia, radiografia]) {
      for (const dia of [LUNES, MARTES, JUEVES]) {
        for (const p of ["ruiz", "gomez", "perez"]) {
          for (const s of ["c1", "c2", "l1"]) {
            const e = entrada({ ...conTodo, servicio, desdeISO: dia, hastaISO: dia });
            const huecos = new Set(calcularHuecos({ ...e, preferidoId: p, motivoPreferido: "pedido", soloPreferido: true, salaPedidaId: s })
              .map((h) => Date.parse(h.startUtc)));
            for (let minuto = 0; minuto < 24 * 60; minuto += 30) {
              const hora = `${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`;
              const o = opciones(hora, { ...conTodo, servicio }, { dia, profesionalId: p, salaId: s });
              const puede = doctor(o, p).puede && sala(o, s).puede;
              expect({ dia, hora, p, s, puede }).toEqual({ dia, hora, p, s, puede: huecos.has(ms(hora, dia)) });
              if (puede) posibles++;
            }
          }
        }
      }
    }
    expect(posibles).toBeGreaterThan(50);
  });
});
