/**
 * 075 — El motor de la agenda por profesional (plan § 5).
 *
 * PURO: sin base de datos, sin reloj, sin entorno. Todo entra por parámetro
 * (la hora actual como `minInicioMs`, la zona como `timezone`), así que cada
 * regla se prueba con datos en memoria. Quien lee la base y arma `EntradaMotor`
 * es `carga.ts`; quien etiqueta y pone nombres es `disponibilidad.ts`.
 *
 * Convenciones que valen para todo el archivo:
 * - Un intervalo es `[inicio, fin)`: el fin NO cuenta. Una cita que acaba a
 *   las 11:00 deja libre a quien empieza a las 11:00.
 * - Una cita cabe si cabe ENTERA en un solo tramo (una franja del profesional
 *   recortada al horario del negocio). Dos tramos pegados no se suman.
 * - Las horas redondas se cuentan desde la medianoche local, no desde el
 *   inicio del tramo.
 */
import { claveEquipamiento, type MotivoOferta, type ReglaProfesional } from "@/lib/agenda-profesionales";
import { weekdayKeyOf, zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

export type IntervaloUtc = { startUtc: string; endUtc: string };

export type ProfesionalMotor = { id: string; nombre: string; orden: number; especialidadIds: string[] };
export type FranjaMotor = {
  profesionalId: string; sedeId: string; dia: WeekdayKey;
  inicio: string; fin: string; servicioIds: string[] | null;
};
export type SalaMotor = { id: string; sedeId: string; orden: number; equipamiento: string[]; limpiezaMinutos: number };
export type ServicioMotor = {
  id: string; duracionMinutos: number;
  especialidadId: string | null; equipamientoRequerido: string | null;
};

export type EntradaMotor = {
  servicio: ServicioMotor;
  /** Solo activos. */
  profesionales: ProfesionalMotor[];
  /** Ya recortadas por la solicitud pendiente (`franjasOfrecibles`). */
  franjas: FranjaMotor[];
  /** Solo activas, con la limpieza ya resuelta (propia o la del negocio). */
  salas: SalaMotor[];
  /** Por profesional: citas, ausencias y ausencias en solicitud. */
  ocupadoProfesional: Record<string, IntervaloUtc[]>;
  /** Por sala: citas y bloqueos, con la limpieza YA sumada al final. */
  ocupadoSala: Record<string, IntervaloUtc[]>;
  /** Bloqueos generales: ocupan a todos. */
  cierres: IntervaloUtc[];
  horarioNegocio: WeeklyHours;
  timezone: string;
  pasoMinutos: number;
  /** Días en la zona del negocio, los dos incluidos. */
  desdeISO: string;
  hastaISO: string;
  /** Nada empieza antes de este instante (ahora + aviso mínimo). */
  minInicioMs: number;
  regla: ReglaProfesional;
  /** profesionalId → día ISO → citas activas ese día. */
  citasPorDia: Record<string, Record<string, number>>;
  preferidoId: string | null;
  motivoPreferido: "pedido" | "habitual" | null;
  /** true ⇒ solo se devuelven horas del preferido. */
  soloPreferido: boolean;
  sedePreferidaId: string | null;
  /** Duración a usar en vez de la del servicio (al mover una cita ya creada). */
  duracionMinutos?: number;
};

export type HuecoMotor = IntervaloUtc & {
  profesionalId: string; sedeId: string; salaId: string; motivo: MotivoOferta;
};

const MS_POR_MINUTO = 60_000;

/** Quién puede atender el servicio: todos si no exige especialidad. */
export function profesionalesAptos(servicio: ServicioMotor, profesionales: ProfesionalMotor[]): ProfesionalMotor[] {
  const exigida = servicio.especialidadId;
  if (exigida === null) return [...profesionales];
  return profesionales.filter((p) => p.especialidadIds.includes(exigida));
}

/**
 * Tramos de un día en que el profesional puede atender ESE servicio:
 * cada franja de ese día de la semana que admite el servicio, recortada al
 * horario del negocio de ese día. Devuelve milisegundos UTC.
 *
 * El recorte se hace contra CADA intervalo del negocio ese día (el mayor de
 * los inicios, el menor de los fines) y se descarta lo que queda vacío o con
 * una hora que no se puede convertir.
 */
export function ventanasDelDia(input: {
  diaISO: string; timezone: string; servicioId: string;
  franjas: FranjaMotor[];          // las de UN profesional
  horarioNegocio: WeeklyHours;
}): { sedeId: string; desdeMs: number; hastaMs: number }[] {
  const { diaISO, timezone, servicioId, franjas, horarioNegocio } = input;
  const dia = weekdayKeyOf(diaISO, timezone);
  if (dia === null) return [];
  const abierto = horarioNegocio[dia] ?? [];
  if (abierto.length === 0) return [];

  const tramos: { sedeId: string; desdeMs: number; hastaMs: number }[] = [];
  for (const franja of franjas) {
    if (franja.dia !== dia) continue;
    if (franja.servicioIds !== null && !franja.servicioIds.includes(servicioId)) continue;
    for (const intervalo of abierto) {
      const inicio = franja.inicio > intervalo.start ? franja.inicio : intervalo.start;
      const fin = franja.fin < intervalo.end ? franja.fin : intervalo.end;
      if (fin <= inicio) continue;
      const desde = zonedWallClockToUtc(diaISO, inicio, timezone);
      const hasta = zonedWallClockToUtc(diaISO, fin, timezone);
      if (desde === null || hasta === null) continue;
      const desdeMs = desde.getTime();
      const hastaMs = hasta.getTime();
      if (hastaMs <= desdeMs) continue;
      tramos.push({ sedeId: franja.sedeId, desdeMs, hastaMs });
    }
  }
  return tramos;
}

/**
 * Inicios posibles dentro de un tramo: múltiplos de `pasoMinutos` contados
 * desde la medianoche local, con la cita entera dentro del tramo.
 *
 * El primero es el menor `medianocheMs + k · paso` que sea `>= desdeMs`; se
 * sigue sumando el paso mientras `inicio + duración <= hastaMs`. Un paso o una
 * duración que no son positivos no dan inicios (y no cuelgan el cálculo).
 */
export function iniciosAlineados(input: {
  desdeMs: number; hastaMs: number; medianocheMs: number;
  pasoMinutos: number; duracionMinutos: number;
}): number[] {
  const { desdeMs, hastaMs, medianocheMs, pasoMinutos, duracionMinutos } = input;
  if (!(pasoMinutos > 0) || !(duracionMinutos > 0)) return [];
  const pasoMs = pasoMinutos * MS_POR_MINUTO;
  const duracionMs = duracionMinutos * MS_POR_MINUTO;
  const k = Math.ceil((desdeMs - medianocheMs) / pasoMs);
  const inicios: number[] = [];
  for (let inicio = medianocheMs + k * pasoMs; inicio + duracionMs <= hastaMs; inicio += pasoMs) {
    inicios.push(inicio);
  }
  return inicios;
}

/** ¿[desdeMs, hastaMs) no se cruza con ningún intervalo? */
export function estaLibre(intervalos: IntervaloUtc[], desdeMs: number, hastaMs: number): boolean {
  for (const intervalo of intervalos) {
    if (Date.parse(intervalo.startUtc) < hastaMs && Date.parse(intervalo.endUtc) > desdeMs) return false;
  }
  return true;
}

/** Comparación de texto estable: no depende de la configuración regional. */
function compararTexto(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * La sala que se asigna: de esa sede, con el equipamiento exigido, libre
 * durante la cita MÁS su limpieza. Gana la de menor `orden`; empate, menor id.
 *
 * `ocupadoSala` ya trae la limpieza de las citas anteriores sumada a su fin;
 * aquí se suma la limpieza de ESTA cita (la de la propia sala) a la ventana
 * pedida, para que una cita nueva no deje a la sala sin tiempo de limpieza
 * antes de la siguiente.
 */
export function elegirSala(input: {
  salas: SalaMotor[]; sedeId: string; equipamientoRequerido: string | null;
  ocupadoSala: Record<string, IntervaloUtc[]>;
  inicioMs: number; duracionMinutos: number;
}): SalaMotor | null {
  const { salas, sedeId, equipamientoRequerido, ocupadoSala, inicioMs, duracionMinutos } = input;
  const exigido = equipamientoRequerido === null ? null : claveEquipamiento(equipamientoRequerido);
  const ordenadas = salas
    .filter((s) => s.sedeId === sedeId)
    .filter((s) => exigido === null || s.equipamiento.some((e) => claveEquipamiento(e) === exigido))
    .sort((a, b) => a.orden - b.orden || compararTexto(a.id, b.id));
  for (const sala of ordenadas) {
    const finMs = inicioMs + (duracionMinutos + sala.limpiezaMinutos) * MS_POR_MINUTO;
    if (estaLibre(ocupadoSala[sala.id] ?? [], inicioMs, finMs)) return sala;
  }
  return null;
}

/**
 * A quién se ofrece una hora cuando varios pueden (regla M2), en este orden:
 * 1. el preferido, si está entre los candidatos, con su motivo;
 * 2. si el negocio tiene un solo apto, `"unico"`;
 * 3. regla `"menos_citas"`: menos citas ese día; empate, menor orden, luego id;
 * 4. regla `"orden"`: menor orden; empate, menor id.
 * No depende del orden en que lleguen los candidatos. Sin candidatos lanza:
 * quien llama solo pregunta por horas que alguien puede atender.
 */
export function elegirProfesional(input: {
  candidatos: ProfesionalMotor[];   // los que pueden a esa hora, ya con sala
  totalAptos: number;               // cuántos hacen ese servicio en el negocio
  regla: ReglaProfesional;
  citasDelDia: Record<string, number>;   // profesionalId → citas ese día
  preferidoId: string | null;
  motivoPreferido: "pedido" | "habitual" | null;
}): { profesional: ProfesionalMotor; motivo: MotivoOferta } {
  const { candidatos, totalAptos, regla, citasDelDia, preferidoId, motivoPreferido } = input;
  if (candidatos.length === 0) throw new Error("elegirProfesional: no hay candidatos");

  const porOrden = [...candidatos].sort((a, b) => a.orden - b.orden || compararTexto(a.id, b.id));

  if (preferidoId !== null && motivoPreferido !== null) {
    const preferido = porOrden.find((p) => p.id === preferidoId);
    if (preferido) return { profesional: preferido, motivo: motivoPreferido };
  }
  if (totalAptos === 1) return { profesional: porOrden[0]!, motivo: "unico" };

  if (regla === "menos_citas") {
    const citas = (p: ProfesionalMotor) => citasDelDia[p.id] ?? 0;
    // `porOrden` ya desempata por orden e id: el sort es estable.
    const elegido = [...porOrden].sort((a, b) => citas(a) - citas(b))[0]!;
    return { profesional: elegido, motivo: "menos_citas" };
  }
  return { profesional: porOrden[0]!, motivo: "orden" };
}
