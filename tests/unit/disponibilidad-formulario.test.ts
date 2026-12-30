/**
 * 078 — El formulario de «Disponibilidad», lo puro: qué se edita de un día, las
 * frases de lo que se omite y cómo se deshace. Hoy es el martes 29 de diciembre
 * de 2026, en `America/Bogota` (UTC−5).
 */
import { describe, expect, it } from "vitest";
import type { DiaEvaluado, FranjaFechaDto, SerieFechaDto } from "@/lib/disponibilidad-fechas";
import {
  cosasDelDia, fraseDeFestivos, fraseDeHecho, fraseDeOmitidos, fraseDeSalaOcupada, pasosParaDeshacer, type CambioAplicado,
} from "@/lib/formulario-fechas";

const MAR9 = "2027-03-09";
const TZ = "America/Bogota";
const fecha = (id: string, dia: string, extra: Partial<FranjaFechaDto> = {}): FranjaFechaDto =>
  ({ id, profesionalId: "pr_1", sedeId: "s1", fecha: dia, inicio: "09:00", fin: "13:00", salaId: null, serieId: null, ...extra });
const ausencia = (id: string, desdeUtc: string, hastaUtc: string, motivo: string | null = null, serieId: string | null = null) =>
  ({ id, desdeUtc, hastaUtc, motivo, serieId });
const serie = (extra: Partial<SerieFechaDto> = {}): SerieFechaDto =>
  ({ id: "sf_1", clase: "atiende", repite: true, dias: ["tue"], desde: MAR9, hasta: "2027-03-23", omitirFestivos: true, ...extra });
const de = (extra: object) => ({ fechas: [], ausencias: [], series: [], timezone: TZ, ...extra });

describe("lo que se edita de un día", () => {
  it("las franjas de un mismo guardado van juntas y las de otro consultorio, aparte", () => {
    const cosas = cosasDelDia(MAR9, de({
      fechas: [
        fecha("ff_2", MAR9, { inicio: "14:00", fin: "16:00" }), fecha("ff_1", MAR9), fecha("ff_3", MAR9, { inicio: "16:00", fin: "17:00", salaId: "c2" }),
        fecha("ff_4", "2027-03-10"),
      ],
    }));
    expect(cosas.map((c) => c.ids)).toEqual([["ff_1", "ff_2"], ["ff_3"]]);
    expect(cosas[0]).toMatchObject({
      clase: "atiende", dias: [MAR9], rangos: [{ inicio: "09:00", fin: "13:00" }, { inicio: "14:00", fin: "16:00" }], serie: null, soloQuitar: false,
    });
  });

  it("una ausencia de todo el día trae su motivo y su serie", () => {
    const suya = serie({ id: "sf_2", clase: "no_atiende" });
    const [cosa] = cosasDelDia(MAR9, de({ ausencias: [ausencia("bk_1", "2027-03-09T05:00:00Z", "2027-03-10T05:00:00Z", "Congreso", "sf_2")], series: [suya] }));
    expect(cosa).toMatchObject({ clase: "no_atiende", todoElDia: true, rangos: [], motivo: "Congreso", ausenciaIds: ["bk_1"], serie: suya, soloQuitar: false });
  });

  it("una ausencia larga se abre con todos sus días; con horas a medias solo se quita", () => {
    const larga = ausencia("bk_1", "2027-03-09T05:00:00Z", "2027-03-12T05:00:00Z");
    expect(cosasDelDia("2027-03-10", de({ ausencias: [larga] }))[0])
      .toMatchObject({ dias: ["2027-03-09", "2027-03-10", "2027-03-11"], todoElDia: true, soloQuitar: false });
    const aMedias = ausencia("bk_2", "2027-03-09T19:00:00Z", "2027-03-10T15:00:00Z");
    expect(cosasDelDia(MAR9, de({ ausencias: [aMedias] }))[0]).toMatchObject({ dias: [MAR9, "2027-03-10"], soloQuitar: true });
  });
});

describe("las frases", () => {
  const dia = (f: string, detalle: string | null = null, sala: DiaEvaluado["sala"] = null): DiaEvaluado =>
    ({ fecha: f, estado: detalle ? "omitido" : "ok", motivo: detalle ? "festivo" : null, detalle, sala });

  it("lo omitido dice cuántos, cuáles y por qué", () => {
    expect(fraseDeOmitidos([dia(MAR9), dia("2027-03-10")])).toBeNull();
    expect(fraseDeOmitidos([dia(MAR9, "ya pasó")])).toBe("No se puede guardar: ya pasó.");
    expect(fraseDeOmitidos([dia(MAR9), dia("2027-03-10", "es festivo")])).toBe("Se omite 1 día: 10 mar (es festivo).");
    expect(fraseDeOmitidos([dia("2027-03-03", "ya atiende 09:00–13:00 cada semana"), dia("2027-03-10", "es festivo")]))
      .toBe("Se omiten 2 días: 3 mar (ya atiende 09:00–13:00 cada semana), 10 mar (es festivo).");
    const muchos = Array.from({ length: 10 }, (_, i) => dia(`2027-03-${10 + i}`, "es festivo"));
    expect(fraseDeOmitidos(muchos)).toMatch(/^Se omiten 10 días: 10 mar .* y 2 más\.$/);
  });

  it("el consultorio que no se pudo dejar fijo", () => {
    expect(fraseDeSalaOcupada("Consultorio 2", [dia(MAR9, null, "fija")])).toBeNull();
    expect(fraseDeSalaOcupada("Consultorio 2", [dia(MAR9, null, "cualquiera"), dia("2027-03-10", null, "fija")]))
      .toBe("Consultorio 2 está ocupado el 9 mar. Ese día queda con cualquiera libre.");
    expect(fraseDeSalaOcupada("Consultorio 2", [dia(MAR9, null, "cualquiera"), dia("2027-03-10", null, "cualquiera")]))
      .toBe("Consultorio 2 está ocupado en 2 días (9 mar, 10 mar). Cada uno queda con cualquiera libre.");
  });

  it("los festivos elegidos piden confirmar que el negocio abre", () => {
    const festivos = [{ fecha: "2027-01-01", nombre: "Año Nuevo" }, { fecha: "2027-01-11", nombre: "Reyes" }];
    expect(fraseDeFestivos([MAR9], festivos)).toBeNull();
    expect(fraseDeFestivos(["2027-01-01"], festivos)).toBe("El 1 de enero es festivo (Año Nuevo). Confirma que el negocio abre.");
    expect(fraseDeFestivos(["2027-01-01", "2027-01-11"], festivos))
      .toBe("Hay 2 festivos: el 1 de enero (Año Nuevo) y el 11 de enero (Reyes). Confirma que el negocio abre.");
  });
});

describe("078 L8 deshacer", () => {
  const cambio = (extra: Partial<CambioAplicado>): CambioAplicado =>
    ({ creadas: [], quitadas: [], ausenciasCreadas: [], ausenciasQuitadas: [], serieId: null, ...extra });
  const pasos = (c: CambioAplicado, series: SerieFechaDto[] = [], festivos: { fecha: string }[] = []) =>
    pasosParaDeshacer({ profesionalId: "pr_1", cambio: c, series, festivos, hoy: "2026-12-29", timezone: TZ });

  it("el aviso dice lo que pasó de verdad", () => {
    expect(fraseDeHecho(cambio({ creadas: [fecha("ff_1", MAR9), fecha("ff_2", MAR9)], quitadas: [fecha("ff_0", MAR9)] }), TZ)).toBe("Guardado: martes 9 de marzo.");
    expect(fraseDeHecho(cambio({ quitadas: [fecha("ff_1", MAR9), fecha("ff_2", "2027-03-10")] }), TZ)).toBe("Se quitaron 2 días.");
    expect(fraseDeHecho(cambio({ ausenciasQuitadas: [ausencia("bk_1", "2027-03-09T05:00:00Z", "2027-03-10T05:00:00Z")] }), TZ)).toBe("Se quitó lo del martes 9 de marzo.");
  });

  it("lo creado se quita: por sus ids si es un día, por su serie si son varios", () => {
    expect(pasos(cambio({ creadas: [fecha("ff_1", MAR9)] })))
      .toEqual([{ tipo: "quitar", cuerpo: { profesionalId: "pr_1", alcance: "dia", ids: ["ff_1"], ausenciaIds: [], serieId: null } }]);
    expect(pasos(cambio({ creadas: [fecha("ff_1", MAR9, { serieId: "sf_9" })], serieId: "sf_9" })))
      .toMatchObject([{ tipo: "quitar", cuerpo: { alcance: "serie", serieId: "sf_9" } }]);
  });

  it("un día editado vuelve en un solo guardado que reemplaza al nuevo", () => {
    expect(pasos(cambio({ creadas: [fecha("ff_2", MAR9, { fin: "11:00" })], quitadas: [fecha("ff_1", MAR9, { salaId: "c2" })] }))).toEqual([{
      tipo: "guardar",
      cuerpo: {
        profesionalId: "pr_1", clase: "atiende", rangos: [{ inicio: "09:00", fin: "13:00" }], todoElDia: false, motivo: null,
        sedeId: "s1", salaId: "c2", dias: [MAR9], repetir: null, reemplaza: { alcance: "dia", ids: ["ff_2"], ausenciaIds: [] },
      },
    }]);
  });

  it("una repetición quitada entera vuelve como repetición; si le faltaba un día, como grupo", () => {
    const martes = ["2027-03-09", "2027-03-16", "2027-03-23"];
    const filas = martes.map((d, i) => fecha(`ff_${i}`, d, { serieId: "sf_1" }));
    expect(pasos(cambio({ quitadas: filas }), [serie()])[0]!.cuerpo)
      .toMatchObject({ dias: null, repetir: { dias: ["tue"], desde: MAR9, hasta: "2027-03-23", omitirFestivos: true }, reemplaza: null });
    expect(pasos(cambio({ quitadas: filas.slice(1) }), [serie()])[0]!.cuerpo).toMatchObject({ dias: martes.slice(1), repetir: null });
  });

  it("días con horas distintas vuelven en varios guardados, y solo el primero reemplaza", () => {
    const hechos = pasos(cambio({
      creadas: [fecha("ff_9", MAR9, { serieId: "sf_1" })], serieId: "sf_1",
      quitadas: [fecha("ff_1", MAR9, { serieId: "sf_1" }), fecha("ff_2", "2027-03-16", { fin: "10:00", serieId: "sf_1" })],
    }), [serie()]);
    expect(hechos.map((p) => p.tipo === "guardar" && [p.cuerpo.dias, p.cuerpo.reemplaza]))
      .toEqual([[[MAR9], { alcance: "serie", serieId: "sf_1" }], [["2027-03-16"], null]]);
  });

  it("una ausencia larga vuelve día por día", () => {
    const [paso, ...mas] = pasos(cambio({ ausenciasQuitadas: [ausencia("bk_1", "2027-03-09T05:00:00Z", "2027-03-11T05:00:00Z", "Congreso")] }));
    expect(mas).toEqual([]);
    expect(paso!.cuerpo).toMatchObject({ clase: "no_atiende", dias: [MAR9, "2027-03-10"], todoElDia: true, motivo: "Congreso", sedeId: null });
  });
});
