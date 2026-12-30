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
import { atiendeServicio, claveEquipamiento, type MotivoOferta, type ReglaProfesional } from "@/lib/agenda-profesionales";
import { rangoPorReparto } from "@/server/agenda/profesionales/reparto";
import { eachDateInRange, tzOffsetMinutes, weekdayKeyOf, zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

export type IntervaloUtc = { startUtc: string; endUtc: string };

export type ProfesionalMotor = {
  id: string; nombre: string;
  /** Su lugar para EL SERVICIO de esta entrada: el de su especialidad o, si el servicio no tiene, el general (079). */
  orden: number;
  especialidadIds: string[];
  /** 079 — Servicios que NO atiende. Ausente = ninguno. */
  serviciosExcluidos?: string[];
  /** 079 — Su peso en el reparto para el servicio de esta entrada. Ausente = 1. */
  peso?: number;
};
export type FranjaMotor = {
  profesionalId: string; sedeId: string; dia: WeekdayKey;
  inicio: string; fin: string; servicioIds: string[] | null;
  /**
   * 078 — Fecha suelta: «YYYY-MM-DD». Ausente o null = franja semanal. Con
   * fecha, `dia` es su día de la semana.
   */
  fecha?: string | null;
  /** 078 — Solo con `fecha`: consultorio fijo. Ausente o null = cualquiera libre. */
  salaId?: string | null;
};
/** 078 — Un consultorio reservado para un profesional. */
export type ReservaSala = IntervaloUtc & { profesionalId: string };

export type SalaMotor = { id: string; sedeId: string; orden: number; equipamiento: string[]; limpiezaMinutos: number };
export type ServicioMotor = {
  id: string; duracionMinutos: number;
  especialidadId: string | null; equipamientoRequerido: string | null;
  /** 079 — Salas donde se puede hacer. Ausente o null = cualquiera. */
  salaIds?: string[] | null;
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
  /** 078 — salaId → reservas. Ausente = sin reservas. */
  reservasSala?: Record<string, ReservaSala[]>;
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
  /**
   * La sede preferida se decide por HORA y no sobre la ventana. Es lo que usa
   * quien CONFIRMA un instante exacto: ahí la preferencia solo desempata entre
   * sedes que tienen hueco a esa hora y nunca descarta una hora que otra
   * consulta, con otra ventana, sí ofreció (O1).
   */
  sedePreferidaPorHora?: boolean;
  /** Duración a usar en vez de la del servicio (al mover una cita ya creada). */
  duracionMinutos?: number;
  /** 079 — Persona + especialidad, para las reglas `azar` y `reparto`. Ausente o null = sin sorteo. */
  semilla?: string | null;
  /** 080 — Solo valen horas en ESTE consultorio. Un filtro más: no salta ninguna regla. */
  salaPedidaId?: string | null;
};

export type HuecoMotor = IntervaloUtc & {
  profesionalId: string; sedeId: string; salaId: string; motivo: MotivoOferta;
};

const MS_POR_MINUTO = 60_000;

/** Quién puede atender el servicio: los de su especialidad (todos si no exige) que no lo tienen excluido (079). */
export function profesionalesAptos(servicio: ServicioMotor, profesionales: ProfesionalMotor[]): ProfesionalMotor[] {
  return profesionales.filter((p) => atiendeServicio(p, servicio));
}

/** Un tramo atendible de un día, con el consultorio fijo si la fecha suelta lo trae. */
export type Tramo = { sedeId: string; desdeMs: number; hastaMs: number; salaId: string | null; deFecha: boolean };

/**
 * Tramos de un día en que el profesional puede atender ESE servicio:
 * cada franja de ese día de la semana —o de esa fecha exacta, si es una fecha
 * suelta (078 F1)— que admite el servicio, recortada al horario del negocio
 * de ese día. Devuelve milisegundos UTC.
 *
 * El recorte se hace contra CADA intervalo del negocio ese día (el mayor de
 * los inicios, el menor de los fines) y se descarta lo que queda vacío o con
 * una hora que no se puede convertir.
 */
export function ventanasDelDia(input: {
  diaISO: string; timezone: string;
  /** 080 — `null` = sin mirar el servicio (también las franjas «solo algunos»). */
  servicioId: string | null;
  franjas: FranjaMotor[];          // las de UN profesional
  horarioNegocio: WeeklyHours;
}): Tramo[] {
  const { diaISO, timezone, servicioId, franjas, horarioNegocio } = input;
  const dia = weekdayKeyOf(diaISO, timezone);
  if (dia === null) return [];
  const abierto = horarioNegocio[dia] ?? [];
  if (abierto.length === 0) return [];

  const tramos: Tramo[] = [];
  for (const franja of franjas) {
    const deFecha = franja.fecha != null;
    if (deFecha ? franja.fecha !== diaISO : franja.dia !== dia) continue;
    if (servicioId !== null && franja.servicioIds !== null && !franja.servicioIds.includes(servicioId)) continue;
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
      tramos.push({ sedeId: franja.sedeId, desdeMs, hastaMs, salaId: franja.salaId ?? null, deFecha });
    }
  }
  return tramos;
}

/**
 * 078 — Los datos no deben traer una franja semanal cruzada con una fecha
 * suelta del mismo doctor (F3, Y6); si la traen, manda la fecha: ese rato del
 * tramo semanal no se ofrece. `tramosDelDia` son los del mismo profesional.
 */
export function mandaLaFechaSuelta(tramo: Tramo, tramosDelDia: Tramo[], inicioMs: number, finMs: number): boolean {
  return !tramo.deFecha && tramosDelDia.some((f) => f.deFecha && inicioMs < f.hastaMs && finMs > f.desdeMs);
}

/**
 * Inicios posibles dentro de un tramo: múltiplos de `pasoMinutos` contados
 * desde la medianoche local, con la cita entera dentro del tramo.
 *
 * Con `diaISO` y `timezone` (lo que usa el motor) se cuenta por la HORA DE
 * PARED: minutos desde las 00:00 del reloj local de ese día. El día del cambio
 * de horario pasan una hora más o menos que en un día normal; contar los
 * milisegundos transcurridos corría todos los inicios (paso 40 en New York:
 * `08:20 09:00` en lugar de `08:00 08:40 09:20`). Una hora que no existe
 * (el salto de primavera) no se ofrece, y una repetida (el retroceso) vale
 * una sola vez.
 *
 * Sin ellos (zona sin horario de verano, o una prueba) se cuenta desde
 * `medianocheMs`: el primero es el menor `medianocheMs + k · paso` que sea
 * `>= desdeMs`; se sigue sumando el paso mientras `inicio + duración <=
 * hastaMs`. Un paso o una duración que no son positivos no dan inicios (y no
 * cuelgan el cálculo).
 */
export function iniciosAlineados(input: {
  desdeMs: number; hastaMs: number; medianocheMs: number;
  pasoMinutos: number; duracionMinutos: number;
  diaISO?: string; timezone?: string;
}): number[] {
  const { desdeMs, hastaMs, medianocheMs, pasoMinutos, duracionMinutos, diaISO, timezone } = input;
  if (!(pasoMinutos > 0) || !(duracionMinutos > 0)) return [];
  const pasoMs = pasoMinutos * MS_POR_MINUTO;
  const duracionMs = duracionMinutos * MS_POR_MINUTO;
  const inicios: number[] = [];

  const dia = diaISO !== undefined && timezone !== undefined ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaISO) : null;
  if (dia && diaISO !== undefined && timezone !== undefined) {
    // Minutos de pared desde las 00:00 local de `diaISO` hasta `desdeMs`.
    const paredDesde = desdeMs + tzOffsetMinutes(new Date(desdeMs), timezone) * MS_POR_MINUTO;
    const inicioDelDia = Date.UTC(Number(dia[1]), Number(dia[2]) - 1, Number(dia[3]));
    const minutosDesde = (paredDesde - inicioDelDia) / MS_POR_MINUTO;
    // Lo normal: el reloj no cambia de hora dentro del tramo, y los inicios son
    // el primer múltiplo del paso más el paso, sin consultar la zona por cada uno.
    if (tzOffsetMinutes(new Date(desdeMs), timezone) === tzOffsetMinutes(new Date(hastaMs), timezone)) {
      const primero = Math.ceil(minutosDesde / pasoMinutos) * pasoMinutos;
      for (let minuto = primero; ; minuto += pasoMinutos) {
        const instante = desdeMs + (minuto - minutosDesde) * MS_POR_MINUTO;
        if (instante + duracionMs > hastaMs) break;
        inicios.push(instante);
      }
      return inicios;
    }
    for (let minuto = Math.ceil(minutosDesde / pasoMinutos) * pasoMinutos; minuto < 24 * 60; minuto += pasoMinutos) {
      if (minuto < 0) continue;
      const hhmm = `${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`;
      const instante = zonedWallClockToUtc(diaISO, hhmm, timezone)?.getTime();
      if (instante === undefined) continue;
      // Una hora de pared que no existe (el salto de primavera) cae en otro minuto real: se salta.
      if ((instante + tzOffsetMinutes(new Date(instante), timezone) * MS_POR_MINUTO - inicioDelDia) / MS_POR_MINUTO !== minuto) continue;
      if (instante + duracionMs > hastaMs) break;
      if (instante < desdeMs) continue;
      inicios.push(instante);
    }
    return inicios;
  }

  const k = Math.ceil((desdeMs - medianocheMs) / pasoMs);
  for (let inicio = medianocheMs + k * pasoMs; inicio + duracionMs <= hastaMs; inicio += pasoMs) {
    inicios.push(inicio);
  }
  return inicios;
}

/**
 * 078 (H5) — El índice de una lista de intervalos: los inicios ordenados y, en
 * cada posición, el mayor fin visto hasta ahí. Se arma una vez por lista (y se
 * rehace si la lista crece), porque el motor pregunta por la misma lista en
 * cada inicio candidato de hasta 120 días.
 */
type Indice = { n: number; inicios: number[]; maxFin: number[] };
const INDICES = new WeakMap<IntervaloUtc[], Indice>();

function indiceDe(intervalos: IntervaloUtc[]): Indice {
  const guardado = INDICES.get(intervalos);
  if (guardado && guardado.n === intervalos.length) return guardado;
  const pares: { inicio: number; fin: number }[] = [];
  for (const intervalo of intervalos) {
    const inicio = Date.parse(intervalo.startUtc);
    const fin = Date.parse(intervalo.endUtc);
    // Un instante que no se entiende nunca cruza con nada.
    if (Number.isNaN(inicio) || Number.isNaN(fin)) continue;
    pares.push({ inicio, fin });
  }
  pares.sort((a, b) => a.inicio - b.inicio);
  const inicios: number[] = [];
  const maxFin: number[] = [];
  let mayor = -Infinity;
  for (const par of pares) {
    mayor = Math.max(mayor, par.fin);
    inicios.push(par.inicio);
    maxFin.push(mayor);
  }
  const indice = { n: intervalos.length, inicios, maxFin };
  INDICES.set(intervalos, indice);
  return indice;
}

/** ¿[desdeMs, hastaMs) no se cruza con ningún intervalo? */
export function estaLibre(intervalos: IntervaloUtc[], desdeMs: number, hastaMs: number): boolean {
  if (intervalos.length === 0) return true;
  const { inicios, maxFin } = indiceDe(intervalos);
  // Cuántos empiezan antes de `hastaMs` (búsqueda binaria): solo esos pueden
  // cruzar, y alguno cruza si el mayor de sus fines pasa de `desdeMs`.
  let bajo = 0;
  let alto = inicios.length;
  while (bajo < alto) {
    const medio = (bajo + alto) >>> 1;
    if (inicios[medio]! < hastaMs) bajo = medio + 1;
    else alto = medio;
  }
  return bajo === 0 || maxFin[bajo - 1]! <= desdeMs;
}

/** Comparación de texto estable: no depende de la configuración regional. */
function compararTexto(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * 078 (K3) — ¿El consultorio está reservado para OTRO en [desdeMs, hastaMs)?
 * Con `profesionalId` null no se sabe para quién se pregunta: cualquier
 * reserva que cruce cuenta como ajena.
 */
export function reservadaParaOtro(
  reservas: ReservaSala[] | undefined,
  profesionalId: string | null,
  desdeMs: number,
  hastaMs: number
): boolean {
  return (reservas ?? []).some((r) =>
    r.profesionalId !== profesionalId && Date.parse(r.startUtc) < hastaMs && Date.parse(r.endUtc) > desdeMs);
}

/**
 * La sala que se asigna: de esa sede, con el equipamiento exigido, libre
 * durante la cita MÁS su limpieza. Gana la de menor `orden`; empate, menor id.
 *
 * `ocupadoSala` ya trae la limpieza de las citas anteriores sumada a su fin;
 * aquí se suma la limpieza de ESTA cita (la de la propia sala) a la ventana
 * pedida, para que una cita nueva no deje a la sala sin tiempo de limpieza
 * antes de la siguiente. Con esa misma ventana se mira si está reservada para
 * otro (078 K3): la limpieza de una cita ajena tampoco entra en la reserva.
 */
export function elegirSala(input: {
  salas: SalaMotor[]; sedeId: string; equipamientoRequerido: string | null;
  ocupadoSala: Record<string, IntervaloUtc[]>;
  inicioMs: number; duracionMinutos: number;
  /** 078 — Para quién se busca. Sin él, toda reserva cuenta como ajena. */
  profesionalId?: string | null;
  /** 078 */
  reservasSala?: Record<string, ReservaSala[]>;
  /** 078 — Solo este consultorio sirve (consultorio fijo). null o ausente = cualquiera. */
  soloSalaId?: string | null;
  /** 079 — Los consultorios donde se puede hacer el servicio. null o ausente = cualquiera. */
  salaIds?: string[] | null;
}): SalaMotor | null {
  const { salas, sedeId, equipamientoRequerido, ocupadoSala, inicioMs, duracionMinutos } = input;
  const profesionalId = input.profesionalId ?? null;
  const soloSalaId = input.soloSalaId ?? null;
  const permitidas = input.salaIds ?? null;
  const exigido = equipamientoRequerido === null ? null : claveEquipamiento(equipamientoRequerido);
  const ordenadas = salas
    .filter((s) => s.sedeId === sedeId)
    .filter((s) => exigido === null || s.equipamiento.some((e) => claveEquipamiento(e) === exigido))
    .filter((s) => soloSalaId === null || s.id === soloSalaId)
    .filter((s) => permitidas === null || permitidas.includes(s.id))
    .sort((a, b) => a.orden - b.orden || compararTexto(a.id, b.id));
  for (const sala of ordenadas) {
    const finMs = inicioMs + (duracionMinutos + sala.limpiezaMinutos) * MS_POR_MINUTO;
    if (!estaLibre(ocupadoSala[sala.id] ?? [], inicioMs, finMs)) continue;
    if (reservadaParaOtro(input.reservasSala?.[sala.id], profesionalId, inicioMs, finMs)) continue;
    return sala;
  }
  return null;
}

/**
 * A quién se ofrece una hora cuando varios pueden (regla M2), en este orden:
 * 1. el preferido, si está entre los candidatos, con su motivo;
 * 2. si el negocio tiene un solo apto, `"unico"`;
 * 3. regla `"menos_citas"`: menos citas ese día; empate, menor orden, luego id;
 * 4. regla `"azar"` o `"reparto"` con `rango` (079): el de menor puesto para
 *    esa persona (sin puesto, al final); empate, menor orden, luego id;
 * 5. regla `"orden"`, o un reparto sin persona: menor orden; empate, menor id.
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
  /** 079 — id → puesto para esa persona (`rangoPorReparto`); 0 se ofrece primero. */
  rango?: Record<string, number> | null;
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
  const rango = input.rango;
  if ((regla === "azar" || regla === "reparto") && rango) {
    const puesto = (p: ProfesionalMotor) => rango[p.id] ?? Number.MAX_SAFE_INTEGER;
    return { profesional: [...porOrden].sort((a, b) => puesto(a) - puesto(b))[0]!, motivo: regla };
  }
  return { profesional: porOrden[0]!, motivo: "orden" };
}

/**
 * 079 — El puesto de cada uno para ESTA persona: una vez y sobre todos los
 * aptos, para que sea el mismo a todas las horas. `null` si la regla no reparte
 * o no se sabe quién es la persona.
 */
export function rangoDeLaEntrada(
  e: Pick<EntradaMotor, "regla" | "semilla">,
  aptos: ProfesionalMotor[]
): Record<string, number> | null {
  if ((e.regla !== "azar" && e.regla !== "reparto") || !e.semilla) return null;
  return rangoPorReparto({ profesionales: aptos.map((p) => ({ id: p.id, peso: p.peso ?? 1 })), semilla: e.semilla, regla: e.regla });
}

type Candidato = {
  t: number;
  /** Día local en que cae el inicio (para contar las citas de ese día). */
  diaISO: string;
  profesional: ProfesionalMotor;
  sedeId: string;
  sala: SalaMotor;
};

/**
 * Las horas que se pueden ofrecer, con quién y dónde (pasos del plan § 5):
 *
 * 1. los aptos del servicio; 2. la duración; 3. por día y por apto, cada
 * inicio alineado de cada tramo que no choque con el aviso mínimo, con las
 * citas o ausencias del profesional ni con un cierre general, y para el que
 * haya sala libre en la sede del tramo; 4. «solo el preferido»; 5. la sede
 * preferida (si no tiene ninguna hora, vale cualquiera; al confirmar, se
 * decide hora por hora); 6. un profesional por hora; 7. salida ordenada por
 * inicio.
 *
 * Con citas pegadas del mismo doctor no se exige hueco entre ellas: la
 * limpieza retiene la sala, no al doctor (M3).
 */
export function calcularHuecos(e: EntradaMotor): HuecoMotor[] {
  const aptos = profesionalesAptos(e.servicio, e.profesionales);
  if (aptos.length === 0) return [];
  const duracion = e.duracionMinutos ?? e.servicio.duracionMinutos;
  if (!(duracion > 0)) return [];
  const duracionMs = duracion * MS_POR_MINUTO;
  const salaPedida = e.salaPedidaId ?? null;

  const franjasDe = new Map<string, FranjaMotor[]>();
  for (const franja of e.franjas) {
    const lista = franjasDe.get(franja.profesionalId) ?? [];
    lista.push(franja);
    franjasDe.set(franja.profesionalId, lista);
  }

  // 3. Candidatos.
  let candidatos: Candidato[] = [];
  for (const diaISO of eachDateInRange(e.desdeISO, e.hastaISO)) {
    const medianoche = zonedWallClockToUtc(diaISO, "00:00", e.timezone);
    if (medianoche === null) continue;
    const medianocheMs = medianoche.getTime();
    for (const profesional of aptos) {
      const tramos = ventanasDelDia({
        diaISO, timezone: e.timezone, servicioId: e.servicio.id,
        franjas: franjasDe.get(profesional.id) ?? [], horarioNegocio: e.horarioNegocio,
      });
      const deFecha = tramos.filter((tramo) => tramo.deFecha);
      for (const tramo of tramos) {
        // 080 — El tramo fija un consultorio y se pidió otro: ahí no hay hora.
        if (salaPedida && tramo.salaId && tramo.salaId !== salaPedida) continue;
        const inicios = iniciosAlineados({
          desdeMs: tramo.desdeMs, hastaMs: tramo.hastaMs, medianocheMs,
          pasoMinutos: e.pasoMinutos, duracionMinutos: duracion,
          diaISO, timezone: e.timezone,
        });
        for (const t of inicios) {
          if (t < e.minInicioMs) continue;
          if (mandaLaFechaSuelta(tramo, deFecha, t, t + duracionMs)) continue;
          if (!estaLibre(e.ocupadoProfesional[profesional.id] ?? [], t, t + duracionMs)) continue;
          if (!estaLibre(e.cierres, t, t + duracionMs)) continue;
          const sala = elegirSala({
            salas: e.salas, sedeId: tramo.sedeId, equipamientoRequerido: e.servicio.equipamientoRequerido,
            ocupadoSala: e.ocupadoSala, inicioMs: t, duracionMinutos: duracion,
            profesionalId: profesional.id, reservasSala: e.reservasSala, soloSalaId: tramo.salaId ?? salaPedida,
            salaIds: e.servicio.salaIds,
          });
          if (sala === null) continue;
          candidatos.push({ t, diaISO, profesional, sedeId: tramo.sedeId, sala });
        }
      }
    }
  }

  // Orden total y estable: la salida no depende del orden de la entrada.
  candidatos.sort((a, b) =>
    a.t - b.t
    || a.profesional.orden - b.profesional.orden
    || compararTexto(a.profesional.id, b.profesional.id)
    || compararTexto(a.sedeId, b.sedeId)
    || a.sala.orden - b.sala.orden
    || compararTexto(a.sala.id, b.sala.id));

  // 4. Preferido.
  if (e.soloPreferido && e.preferidoId !== null) {
    candidatos = candidatos.filter((c) => c.profesional.id === e.preferidoId);
  }

  // 5. Sede preferida (regla O1): si no queda ninguna hora allí, valen todas.
  //    Al ofrecer se decide sobre toda la ventana; al confirmar un instante
  //    (`sedePreferidaPorHora`), hora por hora: gana la preferida donde tiene
  //    hueco y en las demás horas vale cualquier sede.
  if (e.sedePreferidaId !== null) {
    if (e.sedePreferidaPorHora) {
      const conPreferida = new Set(candidatos.filter((c) => c.sedeId === e.sedePreferidaId).map((c) => c.t));
      candidatos = candidatos.filter((c) => !conPreferida.has(c.t) || c.sedeId === e.sedePreferidaId);
    } else {
      const deLaSede = candidatos.filter((c) => c.sedeId === e.sedePreferidaId);
      if (deLaSede.length > 0) candidatos = deLaSede;
    }
  }

  const rango = rangoDeLaEntrada(e, aptos);

  // 6. Un profesional por hora.
  const porHora = new Map<number, Candidato[]>();
  for (const c of candidatos) {
    const grupo = porHora.get(c.t) ?? [];
    grupo.push(c);
    porHora.set(c.t, grupo);
  }
  const huecos: HuecoMotor[] = [];
  for (const [t, grupo] of porHora) {
    const citasDelDia: Record<string, number> = {};
    for (const c of grupo) citasDelDia[c.profesional.id] = e.citasPorDia[c.profesional.id]?.[c.diaISO] ?? 0;
    const { profesional, motivo } = elegirProfesional({
      candidatos: grupo.map((c) => c.profesional),
      totalAptos: aptos.length,
      regla: e.regla,
      citasDelDia,
      preferidoId: e.preferidoId,
      motivoPreferido: e.motivoPreferido,
      rango,
    });
    // El grupo ya viene ordenado: la primera sede y sala de ese profesional.
    const elegido = grupo.find((c) => c.profesional.id === profesional.id)!;
    huecos.push({
      startUtc: new Date(t).toISOString(),
      endUtc: new Date(t + duracionMs).toISOString(),
      profesionalId: profesional.id,
      sedeId: elegido.sedeId,
      salaId: elegido.sala.id,
      motivo,
    });
  }

  // 7. Orden de salida.
  return huecos.sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
}
