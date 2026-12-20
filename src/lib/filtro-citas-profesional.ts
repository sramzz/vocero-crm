import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";

/**
 * 075 (V2) — El filtro por profesional de Semana, Mes y Lista. Puro: se aplica
 * en el cliente sobre las citas ya cargadas, así que cambiarlo no pide nada.
 */

export const FILTRO_TODOS = "todos";
export const FILTRO_SIN = "sin-profesional";
export const FILTRO_BAJA = "ya-no-atienden";

type ConProfesional = {
  kind: "session" | "block";
  profesional: { id: string; activo: boolean } | null;
  sala: { id: string } | null;
};

export type OpcionDeFiltro = { value: string; label: string };

/**
 * «Todos», cada profesional activo, «Sin {profesional}» y «Ya no atienden».
 * Las dos últimas solo si alguna cita cargada las cumple (un bloqueo no cuenta:
 * un cierre general no tiene profesional pero no es una cita sin él).
 */
export function opcionesDelFiltro(
  citas: readonly ConProfesional[],
  recursos: Pick<RecursosCalendario, "profesionales">,
  vocabulario: Vocabulario
): OpcionDeFiltro[] {
  const opciones: OpcionDeFiltro[] = [
    { value: FILTRO_TODOS, label: "Todos" },
    ...recursos.profesionales.map((p) => ({ value: p.id, label: p.nombre })),
  ];
  const citasReales = citas.filter((c) => c.kind === "session");
  if (citasReales.some((c) => c.profesional === null)) {
    opciones.push({ value: FILTRO_SIN, label: `Sin ${enFrase(vocabulario.profesional.uno)}` });
  }
  if (citasReales.some((c) => c.profesional?.activo === false)) {
    opciones.push({ value: FILTRO_BAJA, label: "Ya no atienden" });
  }
  return opciones;
}

/** Un filtro que ya no está entre las opciones (cambió el rango) vuelve a «Todos». */
export function filtroVigente(filtro: string, opciones: readonly OpcionDeFiltro[]): string {
  return opciones.some((o) => o.value === filtro) ? filtro : FILTRO_TODOS;
}

/**
 * Lo que deja pasar cada opción. Con un profesional: sus citas, sus ausencias
 * y los cierres de toda la agenda (un bloqueo sin profesional ni sala); no las
 * ausencias de otros ni un consultorio fuera de servicio.
 */
export function filtrarPorProfesional<T extends ConProfesional>(citas: T[], filtro: string): T[] {
  if (filtro === FILTRO_TODOS) return citas;
  if (filtro === FILTRO_SIN) return citas.filter((c) => c.kind === "session" && c.profesional === null);
  if (filtro === FILTRO_BAJA) return citas.filter((c) => c.kind === "session" && c.profesional?.activo === false);
  return citas.filter((c) =>
    c.kind === "block"
      ? c.profesional?.id === filtro || (c.profesional === null && c.sala === null)
      : c.profesional?.id === filtro
  );
}
