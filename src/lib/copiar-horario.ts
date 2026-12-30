import type { FranjaDto } from "@/lib/agenda-profesionales";
import type { WeekdayKey } from "@/lib/time/slots";

/**
 * 078 · X1, X2 — Copiar en el editor semanal. Puro: devuelve las franjas que
 * quedarían en el formulario; guardar es otro paso.
 */

/** Quita las franjas de `destinos` y pone copias de las de `origen`, que no se toca. */
export function copiarDia(franjas: FranjaDto[], origen: WeekdayKey, destinos: WeekdayKey[]): FranjaDto[] {
  const dias = destinos.filter((d) => d !== origen);
  const deOrigen = franjas.filter((f) => f.dia === origen);
  return [...franjas.filter((f) => !dias.includes(f.dia)), ...dias.flatMap((dia) => deOrigen.map((f) => ({ ...f, dia })))];
}

/** Las franjas de sedes que quien copia no configura se dejan fuera y se cuentan. */
export function copiarHorario(deOtro: FranjaDto[], sedesPermitidas: "todas" | string[]): { franjas: FranjaDto[]; fuera: number } {
  const franjas = sedesPermitidas === "todas" ? deOtro : deOtro.filter((f) => sedesPermitidas.includes(f.sedeId));
  return { franjas, fuera: deOtro.length - franjas.length };
}
