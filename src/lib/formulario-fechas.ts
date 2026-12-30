/**
 * 078 — Lo PURO del formulario de la vista «Disponibilidad»: qué se puede editar
 * de un día, las frases de lo que se omite y cómo se deshace lo guardado. Sin
 * reloj, sin red y sin navegador.
 */
import {
  ausenciaEnDia,
  diasDeAusencia,
  esTodoElDia,
  type DatosDelCalendario,
} from "@/lib/calendario-disponibilidad";
import {
  diaCorto,
  diaLargo,
  diaYMes,
  enumerar,
  expandirSerie,
  type AusenciaDto,
  type DiaEvaluado,
  type FranjaFechaDto,
  type Rango,
  type SerieFechaDto,
} from "@/lib/disponibilidad-fechas";
import { addDaysISO } from "@/lib/time/slots";
import type { GuardadoFechas, QuitadoFechas } from "@/server/agenda/profesionales/fechas";

// ── lo que un día ya tiene ──────────────────────────────────────────────────

/** Los campos que un formulario puede traer llenos. */
export type CamposDeFechas = {
  clase: "atiende" | "no_atiende";
  rangos: Rango[];
  todoElDia: boolean;
  motivo: string | null;
  /** Solo `atiende`. */
  sedeId: string | null;
  salaId: string | null;
};

/** Algo de un día que se abre para editar: unas horas agregadas o una ausencia. */
export type CosaDelDia = CamposDeFechas & {
  /** Los días que cubre: más de uno solo en una ausencia larga de la 075. */
  dias: string[];
  ids: string[];
  ausenciaIds: string[];
  serie: SerieFechaDto | null;
  /** Una ausencia de varios días con horas sueltas no cabe en este formulario: solo se quita. */
  soloQuitar: boolean;
};

const CIERRE_DEL_DIA = "24:00";
const porInicio = (a: Rango, b: Rango) => a.inicio.localeCompare(b.inicio);
const agrupar = <T>(lista: readonly T[], llave: (x: T) => string): T[][] => {
  const grupos = new Map<string, T[]>();
  for (const x of lista) grupos.set(llave(x), [...(grupos.get(llave(x)) ?? []), x]);
  return [...grupos.values()];
};

/** Lo editable de un día: las franjas de una misma serie, sede y consultorio van juntas. */
export function cosasDelDia(dia: string, datos: Pick<DatosDelCalendario, "fechas" | "ausencias" | "series" | "timezone">): CosaDelDia[] {
  const serieDe = (id: string | null) => datos.series.find((s) => s.id === id) ?? null;
  const fechas = agrupar(
    datos.fechas.filter((f) => f.fecha === dia).sort(porInicio),
    (f) => `${f.serieId}|${f.sedeId}|${f.salaId}`
  ).map((filas): CosaDelDia => ({
    clase: "atiende",
    dias: [dia],
    ids: filas.map((f) => f.id),
    ausenciaIds: [],
    rangos: filas.map(({ inicio, fin }) => ({ inicio, fin })),
    todoElDia: false,
    motivo: null,
    sedeId: filas[0]!.sedeId,
    salaId: filas[0]!.salaId,
    serie: serieDe(filas[0]!.serieId),
    soloQuitar: false,
  }));

  const deEseDia = datos.ausencias.filter((a) => ausenciaEnDia(a, dia, datos.timezone) !== null);
  const ausencias = agrupar(deEseDia, (a) => a.serieId ?? a.id).map((filas): CosaDelDia => {
    const tramos = filas.flatMap((a) => diasDeAusencia(a, datos.timezone).map((d) => ausenciaEnDia(a, d, datos.timezone)!)).sort(porInicio);
    const dias = [...new Set(tramos.map((t) => t.fecha))].sort();
    const todoElDia = tramos.every(esTodoElDia);
    return {
      clase: "no_atiende",
      dias,
      ids: [],
      ausenciaIds: filas.map((a) => a.id),
      rangos: todoElDia ? [] : tramos.map(({ inicio, fin }) => ({ inicio, fin })),
      todoElDia,
      motivo: filas[0]!.motivo,
      sedeId: null,
      salaId: null,
      serie: serieDe(filas[0]!.serieId),
      soloQuitar: !todoElDia && (dias.length > 1 || tramos.some((t) => t.fin === CIERRE_DEL_DIA)),
    };
  });
  return [...fechas, ...ausencias];
}

// ── las frases ──────────────────────────────────────────────────────────────

/** Hasta cuántos días se nombran en una frase. */
const DIAS_NOMBRADOS = 8;

/** «3 mar (…), 10 mar (…)» o, si son muchos, «… y 4 más». */
function nombrar(partes: string[]): string {
  if (partes.length <= DIAS_NOMBRADOS) return partes.join(", ");
  return `${partes.slice(0, DIAS_NOMBRADOS).join(", ")} y ${partes.length - DIAS_NOMBRADOS} más`;
}

/** Lo que no entra y por qué (F6, E2), o `null` si entra todo. */
export function fraseDeOmitidos(dias: readonly DiaEvaluado[]): string | null {
  const omitidos = dias.filter((d) => d.estado === "omitido");
  if (omitidos.length === 0) return null;
  if (dias.length === 1) return `No se puede guardar: ${omitidos[0]!.detalle}.`;
  const cuales = nombrar(omitidos.map((d) => `${diaCorto(d.fecha)} (${d.detalle})`));
  return omitidos.length === 1 ? `Se omite 1 día: ${cuales}.` : `Se omiten ${omitidos.length} días: ${cuales}.`;
}

/** Los días que no quedaron en el consultorio pedido (K4), o `null`. */
export function fraseDeSalaOcupada(sala: string, dias: readonly DiaEvaluado[]): string | null {
  const cambiaron = dias.filter((d) => d.estado === "ok" && d.sala === "cualquiera").map((d) => diaCorto(d.fecha));
  if (cambiaron.length === 0) return null;
  return cambiaron.length === 1
    ? `${sala} está ocupado el ${cambiaron[0]}. Ese día queda con cualquiera libre.`
    : `${sala} está ocupado en ${cambiaron.length} días (${nombrar(cambiaron)}). Cada uno queda con cualquiera libre.`;
}

/** El aviso de los festivos elegidos (G2), o `null`. */
export function fraseDeFestivos(dias: readonly string[], festivos: readonly { fecha: string; nombre: string }[]): string | null {
  const elegidos = festivos.filter((f) => dias.includes(f.fecha));
  if (elegidos.length === 0) return null;
  const cuales = enumerar(elegidos.map((f) => `el ${diaYMes(f.fecha)} (${f.nombre})`));
  const [uno] = elegidos;
  return elegidos.length === 1
    ? `El ${diaYMes(uno!.fecha)} es festivo (${uno!.nombre}). Confirma que el negocio abre.`
    : `Hay ${elegidos.length} festivos: ${cuales}. Confirma que el negocio abre.`;
}

/** «Guardado: martes 9 de marzo.», «Se quitaron 3 días.»: lo que pasó de verdad. */
export function fraseDeHecho(cambio: CambioAplicado, timezone: string): string {
  const dias = (fechas: FranjaFechaDto[], ausencias: AusenciaDto[]) =>
    [...new Set([...fechas.map((f) => f.fecha), ...ausencias.flatMap((a) => diasDeAusencia(a, timezone))])];
  const puestos = dias(cambio.creadas, cambio.ausenciasCreadas);
  if (puestos.length > 0) return `Guardado: ${puestos.length === 1 ? diaLargo(puestos[0]!) : `${puestos.length} días`}.`;
  const quitados = dias(cambio.quitadas, cambio.ausenciasQuitadas);
  return quitados.length === 1 ? `Se quitó lo del ${diaLargo(quitados[0]!)}.` : `Se quitaron ${quitados.length} días.`;
}

// ── deshacer (L8) ───────────────────────────────────────────────────────────

/** Lo que devuelve guardar o quitar cuando aplicó. */
export type CambioAplicado = {
  creadas: FranjaFechaDto[];
  quitadas: FranjaFechaDto[];
  ausenciasCreadas: AusenciaDto[];
  ausenciasQuitadas: AusenciaDto[];
  serieId: string | null;
};
export type PasoInverso = { tipo: "guardar"; cuerpo: GuardadoFechas } | { tipo: "quitar"; cuerpo: QuitadoFechas };

/** Unos días con los mismos campos: lo que cabe en un solo guardado. */
type Juego = { campos: CamposDeFechas; dias: string[]; serieId: string | null };

/** Lo quitado, en los menos guardados posibles. */
function juegosDe(cambio: CambioAplicado, timezone: string): Juego[] {
  const datos = { fechas: cambio.quitadas, ausencias: cambio.ausenciasQuitadas, series: [], timezone };
  const dias = [...new Set([
    ...cambio.quitadas.map((f) => f.fecha),
    ...cambio.ausenciasQuitadas.flatMap((a) => diasDeAusencia(a, timezone)),
  ])].sort();
  const serieDe = new Map<string, string | null>([...cambio.quitadas, ...cambio.ausenciasQuitadas].map((x) => [x.id, x.serieId]));
  const sueltos = dias.flatMap((dia) => cosasDelDia(dia, datos).map((c): Juego => {
    const { clase, motivo, sedeId, salaId } = c;
    // De una ausencia larga, solo lo de este día.
    const tramos = c.ausenciaIds.flatMap((id) => ausenciaEnDia(cambio.ausenciasQuitadas.find((a) => a.id === id)!, dia, timezone) ?? []);
    const todoElDia = clase === "no_atiende" && tramos.every(esTodoElDia);
    const rangos = clase === "atiende" ? c.rangos : todoElDia ? [] : tramos.map(({ inicio, fin }) => ({
      inicio, fin: fin === CIERRE_DEL_DIA ? "23:55" : fin,
    }));
    return { campos: { clase, rangos, todoElDia, motivo, sedeId, salaId }, dias: [dia], serieId: serieDe.get([...c.ids, ...c.ausenciaIds][0]!) ?? null };
  }));
  return agrupar(sueltos, (j) => JSON.stringify([j.serieId, j.campos])).map((iguales) => ({
    ...iguales[0]!,
    dias: iguales.flatMap((j) => j.dias),
  }));
}

/**
 * Los pasos que dejan todo como estaba, con las mismas rutas. Lo creado y lo
 * quitado se cambian en un solo guardado cuando se puede: así las citas de esas
 * horas no se ven solas entre un paso y el otro. Una repetición completa vuelve
 * como repetición; lo demás, como un grupo de días.
 */
export function pasosParaDeshacer(input: {
  profesionalId: string;
  cambio: CambioAplicado;
  /** Las series que se conocían antes del cambio. */
  series: readonly SerieFechaDto[];
  festivos: readonly { fecha: string }[];
  hoy: string;
  timezone: string;
}): PasoInverso[] {
  const { profesionalId, cambio, series, hoy } = input;
  const creo = cambio.creadas.length + cambio.ausenciasCreadas.length > 0;
  const lotes = juegosDe(cambio, input.timezone);
  const festivos = new Set(input.festivos.map((f) => f.fecha));

  if (lotes.length === 0) {
    if (!creo) return [];
    return [{
      tipo: "quitar",
      cuerpo: cambio.serieId !== null
        ? { profesionalId, alcance: "serie", ids: [], ausenciaIds: [], serieId: cambio.serieId }
        : { profesionalId, alcance: "dia", ids: cambio.creadas.map((f) => f.id), ausenciaIds: cambio.ausenciasCreadas.map((a) => a.id), serieId: null },
    }];
  }
  return lotes.map((lote, i): PasoInverso => {
    const regla = lotes.length === 1 ? series.find((s) => s.id === lote.serieId && s.repite) : undefined;
    const desde = regla && regla.desde <= hoy ? addDaysISO(hoy, 1) : regla?.desde;
    const repetir = regla && desde ? { dias: regla.dias, desde, hasta: regla.hasta, omitirFestivos: regla.omitirFestivos } : null;
    const completa = repetir !== null && JSON.stringify(expandirSerie(repetir, festivos).fechas) === JSON.stringify(lote.dias);
    return {
      tipo: "guardar",
      cuerpo: {
        profesionalId,
        ...lote.campos,
        dias: completa ? null : lote.dias,
        repetir: completa ? repetir : null,
        reemplaza: i > 0 || !creo ? null : cambio.serieId !== null
          ? { alcance: "serie", serieId: cambio.serieId }
          : { alcance: "dia", ids: cambio.creadas.map((f) => f.id), ausenciaIds: cambio.ausenciasCreadas.map((a) => a.id) },
      },
    };
  });
}
