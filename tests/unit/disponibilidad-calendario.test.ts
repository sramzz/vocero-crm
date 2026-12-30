/**
 * 078 T23 — La vista «Disponibilidad», lo puro: meses, barras, el nombre de cada
 * día y la selección. Zona `America/Bogota`; hoy es el martes 29 de diciembre de 2026.
 */
import { describe, expect, it } from "vitest";
import {
  barrasDelDia, diasElegibles, entradasDelPanel, fraseDeEntrada, mesesVisibles, motivoNoElegible, rangoDeMeses, resumenDelDia,
  seleccionar, SIN_SELECCION, tituloDeMeses, type DatosDelCalendario, type Seleccion,
} from "@/lib/calendario-disponibilidad";
import type { FranjaFechaDto, SerieFechaDto } from "@/lib/disponibilidad-fechas";
import { VOCABULARIOS } from "@/lib/vocabulario";

const abierto = [{ start: "08:00", end: "18:00" }];
const LUN_A_SAB = { mon: abierto, tue: abierto, wed: abierto, thu: abierto, fri: abierto, sat: abierto };
const MAR9 = "2027-03-09";
const fecha = (id: string, dia: string, extra: Partial<FranjaFechaDto> = {}): FranjaFechaDto =>
  ({ id, profesionalId: "pr_1", sedeId: "s1", fecha: dia, inicio: "09:00", fin: "13:00", salaId: null, serieId: null, ...extra });
const ausencia = (id: string, desdeUtc: string, hastaUtc: string, motivo: string | null = null, serieId: string | null = null) =>
  ({ id, desdeUtc, hastaUtc, motivo, serieId });
const datos = (extra: Partial<DatosDelCalendario> = {}): DatosDelCalendario => ({
  timezone: "America/Bogota", hoy: "2026-12-29", weeklyHours: LUN_A_SAB,
  salas: [{ id: "c2", nombre: "Consultorio 2", sedeId: "s1" }],
  semanal: [], fechas: [], series: [], ausencias: [], solicitudes: [], citasPorDia: {}, festivos: [], ...extra,
});
const decir = (dia: string, d: DatosDelCalendario) => resumenDelDia(dia, d, VOCABULARIOS.clinica);

describe("los meses", () => {
  it("078 L2 solo aparecen los días que el negocio abre", () => {
    const meses = mesesVisibles("2027-01-15", 3, LUN_A_SAB);
    expect(meses.map((m) => m.nombre)).toEqual(["enero de 2027", "febrero de 2027", "marzo de 2027"]);
    for (const m of meses) {
      expect(m.columnas).toEqual(["mon", "tue", "wed", "thu", "fri", "sat"]);
      expect(m.semanas.flat().filter((d) => d !== null).every((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0)).toBe(true);
    }
    // Marzo de 2027 empieza en lunes; enero, en viernes.
    expect(meses[2]!.semanas[0]).toEqual(["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06"]);
    expect(meses[0]!.semanas[0]).toEqual([null, null, null, null, "2027-01-01", "2027-01-02"]);
    expect(meses[2]!.semanas.flat().filter(Boolean)).toHaveLength(27);
    // Un mes que empieza en domingo no trae una primera semana vacía.
    expect(mesesVisibles("2027-08-01", 1, LUN_A_SAB)[0]!.semanas[0]![0]).toBe("2027-08-02");
  });

  it("el rango que se pide y su título", () => {
    expect(rangoDeMeses("2027-01-15", 3)).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(tituloDeMeses("2027-01-15", 3)).toBe("ene – mar 2027");
    expect(tituloDeMeses("2026-12-29", 3)).toBe("dic 2026 – feb 2027");
  });
});

describe("un día", () => {
  it("cada barra va en su sitio de la jornada", () => {
    expect(barrasDelDia(MAR9, datos({ fechas: [fecha("ff_1", MAR9, { salaId: "c2" })] })))
      .toEqual([{ clase: "fija", desdePct: 10, hastaPct: 50, texto: "Consultorio 2" }]);
  });

  it("los seis tipos, y un consultorio que ya no está es «cualquiera»", () => {
    const barras = barrasDelDia(MAR9, datos({
      semanal: [{ dia: "tue", inicio: "14:00", fin: "18:00", sedeId: "s1", servicioIds: null }],
      fechas: [fecha("ff_1", MAR9, { fin: "10:00", salaId: "c2" }), fecha("ff_2", MAR9, { inicio: "10:00", fin: "11:00", salaId: "c_vieja" })],
      ausencias: [ausencia("a1", "2027-03-09T17:00:00Z", "2027-03-09T19:00:00Z", "Congreso")],
      festivos: [{ fecha: MAR9, nombre: "Festivo de prueba" }],
      solicitudes: [{ tipo: "fechas", dias: [MAR9] }],
    }));
    expect(barras.map((b) => [b.clase, b.desdePct, b.hastaPct])).toEqual([
      ["semanal", 60, 100], ["fija", 10, 20], ["cualquiera", 20, 30], ["no-atiende", 40, 60], ["festivo", 0, 100], ["pendiente", 0, 100],
    ]);
  });

  it("una ausencia de varios días cubre cada uno; el siguiente a su medianoche, no", () => {
    const d = datos({ ausencias: [ausencia("a1", "2027-03-09T05:00:00Z", "2027-03-11T05:00:00Z")] });
    expect(barrasDelDia(MAR9, d)).toEqual([{ clase: "no-atiende", desdePct: 0, hastaPct: 100, texto: "No atiende" }]);
    expect(barrasDelDia("2027-03-10", d)).toHaveLength(1);
    expect(barrasDelDia("2027-03-11", d)).toEqual([]);
  });

  it("078 L3 el resumen del día dice lo que tiene", () => {
    const d = datos({
      semanal: [{ dia: "tue", inicio: "14:00", fin: "18:00", sedeId: "s1", servicioIds: null }],
      fechas: [fecha("ff_1", MAR9, { salaId: "c2" })],
      citasPorDia: { [MAR9]: 2 },
    });
    expect(decir(MAR9, d)).toBe("martes 9 de marzo: atiende 09:00–13:00 en Consultorio 2; cada semana 14:00–18:00; 2 citas");
    expect(decir(MAR9, datos({ fechas: [fecha("ff_1", MAR9)] }))).toContain("atiende 09:00–13:00 en cualquier consultorio libre");
    expect(decir(MAR9, datos({ ausencias: [ausencia("a1", "2027-03-09T05:00:00Z", "2027-03-10T05:00:00Z", "Congreso")] })))
      .toBe("martes 9 de marzo: no atiende en todo el día (Congreso)");
    expect(decir(MAR9, datos({ festivos: [{ fecha: MAR9, nombre: "Festivo de prueba" }], solicitudes: [{ tipo: "fechas", dias: [MAR9] }] })))
      .toBe("martes 9 de marzo: festivo, Festivo de prueba; tiene un cambio en Pendientes");
    expect(decir("2027-03-10", datos())).toBe("miércoles 10 de marzo: sin horario");
  });
});

describe("elegir días", () => {
  const semana = ["2027-03-08", MAR9, "2027-03-10", "2027-03-11", "2027-03-12", "2027-03-13", "2027-03-14", "2027-03-15"];
  const elegibles = diasElegibles(semana, datos());
  const elegir = (s: Seleccion, accion: Parameters<typeof seleccionar>[1]) => seleccionar(s, accion, elegibles);

  it("078 F5 hoy y los días pasados no son elegibles", () => {
    expect(diasElegibles(["2026-12-28", "2026-12-29", "2026-12-30"], datos())).toEqual(["2026-12-30"]);
    expect(motivoNoElegible("2026-12-28", datos())).toBe("ya pasó");
    expect(decir("2026-12-29", datos())).toContain("hoy ya está en curso");
    // El domingo no abre, y a más de un año tampoco.
    expect(elegibles).not.toContain("2027-03-14");
    expect(motivoNoElegible("2028-01-03", datos())).toBe("está a más de un año");
  });

  it("un clic elige ese día; con varios, lo agrega o lo quita", () => {
    const uno = elegir(SIN_SELECCION, { tipo: "clic", fecha: MAR9 });
    expect(uno).toEqual({ dias: [MAR9], ancla: MAR9, varios: false });
    expect(elegir(uno, { tipo: "clic", fecha: "2027-03-11" }).dias).toEqual(["2027-03-11"]);
    const varios = elegir({ ...uno, varios: true }, { tipo: "clic", fecha: "2027-03-08" });
    expect(varios).toEqual({ dias: ["2027-03-08", MAR9], ancla: "2027-03-08", varios: true });
    expect(elegir(varios, { tipo: "clic", fecha: MAR9 }).dias).toEqual(["2027-03-08"]);
    expect(elegir(varios, { tipo: "limpiar" })).toEqual(SIN_SELECCION);
  });

  it("078 L6 mayús + clic elige el rango desde el ancla", () => {
    const uno = elegir(SIN_SELECCION, { tipo: "clic", fecha: "2027-03-12" });
    const rango = elegir(uno, { tipo: "mayus_clic", fecha: "2027-03-15" });
    expect(rango).toEqual({ dias: ["2027-03-12", "2027-03-13", "2027-03-15"], ancla: "2027-03-12", varios: true });
    // Otra vez, hacia atrás, desde la misma ancla.
    expect(elegir(rango, { tipo: "mayus_clic", fecha: "2027-03-10" }).dias).toEqual(["2027-03-10", "2027-03-11", "2027-03-12"]);
    expect(elegir(SIN_SELECCION, { tipo: "mayus_clic", fecha: MAR9 }).dias).toEqual([MAR9]);
  });

  it("078 L6 arrastrar elige el rango entre los dos días", () => {
    const r = elegir(SIN_SELECCION, { tipo: "arrastre", desde: "2027-03-15", hasta: "2027-03-12" });
    expect(r).toEqual({ dias: ["2027-03-12", "2027-03-13", "2027-03-15"], ancla: "2027-03-12", varios: true });
    expect(elegir(SIN_SELECCION, { tipo: "arrastre", desde: MAR9, hasta: MAR9 })).toMatchObject({ dias: [MAR9], varios: false });
  });

  it("un día que no se puede elegir no cambia nada", () => {
    const uno = elegir(SIN_SELECCION, { tipo: "clic", fecha: MAR9 });
    expect(elegir(uno, { tipo: "clic", fecha: "2027-03-14" })).toBe(uno);
    expect(elegir(uno, { tipo: "mayus_clic", fecha: "2027-03-14" })).toBe(uno);
    expect(elegir(uno, { tipo: "arrastre", desde: "2027-03-14", hasta: "2027-03-14" })).toBe(uno);
  });
});

describe("lo que lista el panel", () => {
  const serie: SerieFechaDto = { id: "sf_1", clase: "atiende", repite: true, dias: ["tue"], desde: "2027-03-02", hasta: "2027-03-30", omitirFestivos: true };

  it("agrupa por serie, deja los días sueltos aparte y no trae lo pasado", () => {
    const d = datos({
      series: [serie],
      fechas: [
        fecha("ff_3", "2027-03-16", { serieId: "sf_1" }), fecha("ff_1", "2027-03-02", { serieId: "sf_1" }),
        fecha("ff_2", "2027-02-01"), fecha("ff_4", "2027-02-01", { inicio: "14:00", fin: "15:00", salaId: "c2" }), fecha("ff_0", "2026-12-28"),
      ],
      ausencias: [ausencia("a1", "2027-01-05T05:00:00Z", "2027-01-07T05:00:00Z", "Congreso")],
    });
    const entradas = entradasDelPanel(d);
    expect(entradas.map((e) => [e.clase, e.dias, e.ids, e.horas])).toEqual([
      ["no_atiende", ["2027-01-05", "2027-01-06"], ["a1"], ["Todo el día"]],
      ["atiende", ["2027-02-01"], ["ff_2", "ff_4"], ["09:00–13:00", "14:00–15:00"]],
      ["atiende", ["2027-03-02", "2027-03-16"], ["ff_1", "ff_3"], ["09:00–13:00"]],
    ]);
    expect(entradas[1]!.salaIds).toEqual([null, "c2"]);
  });

  it("la frase de una serie cuenta los días que ya no tiene, sin los festivos", () => {
    const d = datos({
      series: [serie], festivos: [{ fecha: "2027-03-23", nombre: "Festivo de prueba" }],
      fechas: ["2027-03-02", "2027-03-16", "2027-03-30"].map((dia, i) => fecha(`ff_${i}`, dia, { serieId: "sf_1" })),
    });
    const [e] = entradasDelPanel(d);
    expect(fraseDeEntrada(e!, d, rangoDeMeses("2027-01-01", 3))).toBe("Cada martes, hasta el 30 de marzo. Sin 1 día que se quitó o se cambió aparte.");
    expect(fraseDeEntrada({ ...e!, serie: { ...serie, repite: false } }, d, rangoDeMeses("2027-01-01", 3))).toBeNull();
  });
});
