import type { RecursosCalendario } from "@/lib/agenda-profesionales";
import { z } from "zod";
import { bookingSegments, hhmm, longDayLabel, wallClock, weekdayKeyOfDate, workingBands } from "@/lib/time/calendar";
import { fueraDe, type Banda, type CitaRejilla } from "@/lib/time/rejilla-recursos";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";
import type { WeeklyHours } from "@/server/agenda/settings";

/**
 * 080 — La parte pura de la vista Semana con el modo por profesional (plan
 * § 8.1): qué cabe en cada bloque, qué queda en primer plano con el foco
 * puesto, qué dice el riel y qué horas están libres. `semana-recursos.tsx` y
 * `riel-recursos.tsx` solo pintan lo que esto devuelve.
 *
 * Todo en la zona del negocio: el día y el minuto de cada cita los decide
 * `bookingSegments`, no el reloj del navegador.
 */

/** Lo que la semana necesita de una cita (el `BookingListItem` lo cumple). */
export type CitaSemana = CitaRejilla & {
  contact: { name: string } | null;
  servicio: { nombre: string } | null;
  titulo?: string | null;
  notes?: string | null;
};

/** «Consultorio 2» → «C2»; «Sala azul» → «SA»; «Rayos» → «Ray»; vacío → «—». */
export function abreviarSala(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  const [primera, segunda] = palabras;
  if (!primera) return "—";
  const inicial = primera.charAt(0).toLocaleUpperCase("es");
  const numero = nombre.match(/\d+/g)?.at(-1);
  if (numero) return `${inicial}${numero}`;
  if (segunda) return `${inicial}${segunda.charAt(0).toLocaleUpperCase("es")}`;
  return primera.slice(0, 3);
}

const TRATAMIENTO = /^(?:dra?|lic)\.?\s+(?=\S)/i;

/** «Dra. Ruiz» → «RU» (sin el tratamiento); «Ana María Pérez» → «AP». */
export function inicialesDe(nombre: string): string {
  const palabras = nombre.trim().replace(TRATAMIENTO, "").split(/\s+/).filter(Boolean);
  const primera = palabras[0] ?? "";
  const ultima = palabras.at(-1) ?? "";
  const letras = palabras.length > 1 ? primera.charAt(0) + ultima.charAt(0) : primera.slice(0, 2);
  return letras.toLocaleUpperCase("es");
}

/**
 * Qué cabe en un bloque de `minutos` de alto (48 px por hora) repartido en
 * `columnas`. Lo primero que se recorta es el tipo y después el profesional; la
 * sala solo se abrevia: el tipo de retorno no deja ocultarla (V1).
 */
export function contenidoDeCita(input: { minutos: number; columnas: number }): {
  lineas: 1 | 2 | 3;
  servicio: boolean;
  profesional: "completo" | "iniciales" | "oculto";
  sala: "completa" | "corta";
} {
  const { minutos, columnas } = input;
  if (minutos >= 50 && columnas <= 2) {
    return { lineas: 3, servicio: true, profesional: "completo", sala: "completa" };
  }
  if (minutos >= 30) {
    return { lineas: 2, servicio: columnas === 1, profesional: "iniciales", sala: columnas >= 2 ? "corta" : "completa" };
  }
  return { lineas: 1, servicio: false, profesional: "oculto", sala: "corta" };
}

/** El nombre corto de una cita o de un bloqueo, para la primera línea de su bloque. */
export function personaDeCita(cita: Pick<CitaSemana, "kind" | "contact" | "profesional" | "titulo" | "notes" | "isTest">): string {
  if (cita.kind === "block") return cita.profesional ? "No atiende" : cita.notes?.trim() || "Bloqueo";
  const persona = cita.contact?.name || cita.titulo?.trim() || "Cita";
  return cita.isTest ? `Prueba · ${persona}` : persona;
}

/**
 * El nombre accesible de un bloque, siempre completo: «Ana, Valoración, con
 * Dra. Ruiz, Consultorio 1, lunes, 4 de enero de 10:00 a 10:30». Las partes que
 * falten no se nombran.
 */
export function nombreAccesibleDeCita(cita: CitaSemana, dia: string, timezone: string): string {
  const tramo = bookingSegments(cita.scheduledAtUtc, cita.durationMinutes, timezone).find((s) => s.day === dia);
  const horas = tramo ? ` de ${hhmm(tramo.startMin)} a ${hhmm(tramo.endMin)}` : "";
  return [
    personaDeCita(cita),
    cita.servicio?.nombre,
    cita.profesional && (cita.kind === "block" ? cita.profesional.nombre : `con ${cita.profesional.nombre}`),
    cita.sala?.nombre,
    `${longDayLabel(dia)}${horas}`,
  ].filter(Boolean).join(", ");
}

/* ------------------------------------------------------------ foco y riel */

/** El profesional o la sala elegidos en el riel. Sin foco se ve toda la semana. */
export type Foco = { tipo: "profesional" | "sala"; id: string };

/** Las que cuentan como «citas»: ni canceladas, ni «no asistió», ni de prueba, ni bloqueos. */
export function cuentaComoCita(cita: Pick<CitaRejilla, "kind" | "status" | "isTest">): boolean {
  return cita.kind === "session" && !cita.isTest && (cita.status === "agendada" || cita.status === "realizada");
}

type ConRecurso = {
  kind?: "session" | "block";
  profesional: { id: string } | null;
  sala: { id: string } | null;
};

/** ¿Es del foco? Un bloqueo de toda la agenda es de todos: también lo suyo. */
export function esDelFoco(cita: ConRecurso, foco: Foco | null): boolean {
  if (foco === null) return true;
  if (cita.kind === "block" && cita.profesional === null && cita.sala === null) return true;
  return cita[foco.tipo]?.id === foco.id;
}

/** Con foco, lo suyo queda al frente y lo demás pasa a la tira. */
export function repartirPorFoco<T extends ConRecurso>(citas: readonly T[], foco: Foco | null): { frente: T[]; tira: T[] } {
  const frente: T[] = [];
  const tira: T[] = [];
  for (const cita of citas) (esDelFoco(cita, foco) ? frente : tira).push(cita);
  return { frente, tira };
}

/**
 * La tira: una columna por sala con citas, en el orden de `recursos.salas`. Una
 * sala que ya no está en la lista va después, y lo que no tiene sala, al final.
 */
export function carrilesDeLaTira<T extends { sala: { id: string; nombre: string } | null }>(
  citas: readonly T[],
  salas: RecursosCalendario["salas"]
): { salaId: string | null; abreviatura: string; citas: T[] }[] {
  const porSala = new Map<string | null, { nombre: string; citas: T[] }>(
    salas.map((s) => [s.id, { nombre: s.nombre, citas: [] }])
  );
  const sinSala: T[] = [];
  for (const cita of citas) {
    if (!cita.sala) {
      sinSala.push(cita);
      continue;
    }
    const carril = porSala.get(cita.sala.id) ?? { nombre: cita.sala.nombre, citas: [] };
    carril.citas.push(cita);
    porSala.set(cita.sala.id, carril);
  }
  if (sinSala.length > 0) porSala.set(null, { nombre: "", citas: sinSala });
  return [...porSala]
    .filter(([, carril]) => carril.citas.length > 0)
    .map(([salaId, carril]) => ({ salaId, abreviatura: abreviarSala(carril.nombre), citas: carril.citas }));
}

export type FilaProfesional = {
  id: string;
  nombre: string;
  detalle: string;
  /** Uno por día de `dias`: si atiende ese día. */
  dias: boolean[];
  hoy: number;
  semana: number;
};
export type FilaSala = { id: string; nombre: string; detalle: string | null; hoy: number; semana: number };
export type FilasDelRiel = { profesionales: FilaProfesional[]; salas: FilaSala[] };

/** Las filas del riel (V2): cada profesional y cada sala con sus citas de hoy y de la semana visible. */
export function filasDelRiel(input: {
  recursos: RecursosCalendario;
  citas: readonly CitaRejilla[];
  /** Los días visibles, `YYYY-MM-DD`. */
  dias: string[];
  hoy: string;
  timezone: string;
}): FilasDelRiel {
  const { recursos, dias, hoy, timezone } = input;
  const cuentas = new Map<string, { hoy: number; semana: number }>();
  const sumar = (id: string | undefined, dia: string) => {
    if (id === undefined) return;
    const cuenta = cuentas.get(id) ?? { hoy: 0, semana: 0 };
    if (dia === hoy) cuenta.hoy++;
    if (dias.includes(dia)) cuenta.semana++;
    cuentas.set(id, cuenta);
  };
  for (const cita of input.citas) {
    if (!cuentaComoCita(cita)) continue;
    const { day } = wallClock(cita.scheduledAtUtc, timezone);
    sumar(cita.profesional?.id, day);
    sumar(cita.sala?.id, day);
  }
  const cuentaDe = (id: string) => cuentas.get(id) ?? { hoy: 0, semana: 0 };
  const variasSedes = new Set(recursos.salas.map((s) => s.sedeId)).size > 1;

  return {
    profesionales: recursos.profesionales.map((p) => {
      const semanales = new Set(recursos.franjas.filter((f) => f.profesionalId === p.id).map((f) => f.dia));
      const sueltas = new Set(recursos.fechas.filter((f) => f.profesionalId === p.id).map((f) => f.fecha));
      return {
        id: p.id,
        nombre: p.nombre,
        detalle: p.especialidades,
        dias: dias.map((dia) => semanales.has(weekdayKeyOfDate(dia)) || sueltas.has(dia)),
        ...cuentaDe(p.id),
      };
    }),
    salas: recursos.salas.map((s) => ({
      id: s.id,
      nombre: s.nombre,
      detalle: variasSedes ? s.sedeNombre : null,
      ...cuentaDe(s.id),
    })),
  };
}

/** «2 h 30», «1 h», «30 min». */
export function textoDeTiempo(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto}`;
}

/** «7 h libres», «1 h libre». */
export function textoDeLibres(minutos: number): string {
  return `${textoDeTiempo(minutos)} ${minutos === 60 || minutos === 1 ? "libre" : "libres"}`;
}

/** «1 cita», «3 citas». */
export function textoDeCitas(n: number): string {
  return n === 1 ? "1 cita" : `${n} citas`;
}

/** La franja de contexto sobre la rejilla (V4). `minutosLibres` es `null` sin la ocupación de la semana. */
export function textoDeContexto(input: {
  foco: { nombre: string } | null;
  citas: number;
  minutosLibres: number | null;
  /** Con el panel abierto, tocar otra franja solo cambia la hora. */
  conPanel?: boolean;
  v: Pick<Vocabulario, "profesional" | "sala">;
}): string {
  const { foco, minutosLibres, v } = input;
  const citas = textoDeCitas(input.citas);
  if (!foco) {
    return `${citas} esta semana. Elige ${enFrase(v.profesional.uno)} o ${enFrase(v.sala.uno)} para ver sus horas libres.`;
  }
  if (minutosLibres === null) return `${foco.nombre}: ${citas} esta semana.`;
  return `${foco.nombre}: ${citas} y ${textoDeLibres(minutosLibres)} esta semana. ${
    input.conPanel ? "Toca otra franja para cambiar la hora." : "Toca una franja libre para agendar."
  }`;
}

/* ------------------------------------------- sombras y franjas libres (fase 2) */

/**
 * Lo que responde `GET /api/agenda/ocupacion` (contrato § 2), sin datos de nadie.
 * Se declara aquí para que una biblioteca de cliente no importe de `@/server`;
 * la prueba comprueba que lo que arma el servidor cabe en este tipo.
 */
const tramosUtc = z.array(z.object({ startUtc: z.string(), endUtc: z.string() }));
export const ocupacionSemanaSchema = z.object({
  timezone: z.string(),
  pasoMinutos: z.number().positive(),
  desdeUtc: z.string(),
  hastaDia: z.string(),
  ventanas: z.array(z.object({
    profesionalId: z.string(), sedeId: z.string(), dia: z.string(), inicio: z.string(), fin: z.string(), salaId: z.string().nullable(),
  })),
  ocupado: z.object({ profesionales: z.record(z.string(), tramosUtc), salas: z.record(z.string(), tramosUtc), cierres: tramosUtc }),
});
export type OcupacionSemana = z.infer<typeof ocupacionSemanaSchema>;

const minutoDe = (hora: string) => {
  const [h = 0, m = 0] = hora.split(":").map(Number);
  return h * 60 + m;
};

/** Lo que tienen en común dos listas. Cada una va ordenada y sin tramos que se crucen entre sí. */
function cruzar(a: Banda[], b: Banda[]): Banda[] {
  return a.flatMap((x) =>
    b.map((y) => ({ startMin: Math.max(x.startMin, y.startMin), endMin: Math.min(x.endMin, y.endMin) }))
      .filter((c) => c.startMin < c.endMin)
  );
}

/** Los tramos pegados o cruzados, en uno solo y en orden. */
const unir = (bandas: Banda[]): Banda[] => fueraDe(fueraDe(bandas));

const restar = (bandas: Banda[], ocupadas: Banda[]): Banda[] => cruzar(unir(bandas), fueraDe(ocupadas));

/** Tramos en UTC → minutos de ese día en la zona del negocio; lo que cruza la medianoche se recorta. */
function enElDia(tramos: z.infer<typeof tramosUtc> | undefined, dia: string, timezone: string): Banda[] {
  const minuto = (instante: string) => {
    const reloj = wallClock(instante, timezone);
    return reloj.day < dia ? 0 : reloj.day > dia ? 1440 : reloj.minutes;
  };
  return (tramos ?? [])
    .map((t) => ({ startMin: minuto(t.startUtc), endMin: minuto(t.endUtc) }))
    .filter((b) => b.startMin < b.endMin);
}

type DelFoco = { ocupacion: OcupacionSemana; foco: Foco; dia: string; weeklyHours: WeeklyHours };

const bandaDe = (v: { inicio: string; fin: string }): Banda => ({ startMin: minutoDe(v.inicio), endMin: minutoDe(v.fin) });

/** Cuándo atiende el foco ese día. Una sala no tiene horario propio: el del negocio. */
export function ventanasDelFoco({ ocupacion, foco, dia, weeklyHours }: DelFoco): Banda[] {
  if (foco.tipo === "sala") return unir(workingBands(weeklyHours, dia));
  return unir(ocupacion.ventanas.filter((v) => v.profesionalId === foco.id && v.dia === dia).map(bandaDe));
}

/** Lo que se sombrea con foco (V5). */
export function sombrasDelFoco(input: DelFoco): Banda[] {
  return fueraDe(ventanasDelFoco(input));
}

/**
 * Las horas libres del foco (L1): de un profesional, cuando atiende, no tiene
 * nada y hay una sala que pueda usar; de una sala, cuando está libre y hay un
 * profesional que atienda en su sede. Sale de la ocupación, no de las citas que
 * hay en pantalla (L2), y nunca deja fuera una hora que el motor ofrecería (L3).
 */
export function franjasLibres(
  input: DelFoco & { salas: RecursosCalendario["salas"]; timezone: string }
): Banda[] {
  const { ocupacion, foco, dia, salas, timezone } = input;
  const { ocupado, pasoMinutos } = ocupacion;
  const ventanas = ocupacion.ventanas.filter((v) => v.dia === dia);

  /** Cuándo puede usar `profesionalId` esa sala: ni ocupada, ni fija de otro en una fecha suelta (078). */
  const salaLibre = (salaId: string, profesionalId: string): Banda[] =>
    fueraDe([
      ...enElDia(ocupado.salas[salaId], dia, timezone),
      ...ventanas.filter((v) => v.salaId === salaId && v.profesionalId !== profesionalId).map(bandaDe),
    ]);
  /** Los ratos de una ventana en que su profesional está libre y tiene dónde atender. */
  const conSala = (v: (typeof ventanas)[number], posibles: string[]): Banda[] =>
    cruzar(
      restar([bandaDe(v)], enElDia(ocupado.profesionales[v.profesionalId], dia, timezone)),
      unir(posibles.flatMap((id) => salaLibre(id, v.profesionalId)))
    );

  const libres = foco.tipo === "profesional"
    ? ventanas
        .filter((v) => v.profesionalId === foco.id)
        .flatMap((v) => conSala(v, v.salaId ? [v.salaId] : salas.filter((s) => s.sedeId === v.sedeId).map((s) => s.id)))
    : cruzar(
        ventanasDelFoco(input),
        unir(ventanas
          .filter((v) => (v.salaId ? v.salaId === foco.id : salas.some((s) => s.id === foco.id && s.sedeId === v.sedeId)))
          .flatMap((v) => conSala(v, [foco.id])))
      );

  // Lo pasado y el aviso mínimo: la franja empieza en la primera hora que se puede pedir.
  const desde = wallClock(ocupacion.desdeUtc, timezone);
  if (dia < desde.day || dia > ocupacion.hastaDia) return [];
  const primerMinuto = dia === desde.day ? Math.ceil(desde.minutes / pasoMinutos) * pasoMinutos : 0;
  return cruzar(
    restar(libres, enElDia(ocupado.cierres, dia, timezone)),
    [{ startMin: primerMinuto, endMin: 1440 }]
  ).filter((b) => b.endMin - b.startMin >= pasoMinutos);
}

export const minutosDe = (bandas: readonly Banda[]): number => bandas.reduce((n, b) => n + b.endMin - b.startMin, 0);

/** Lo que dice la cabecera de cada día (V5). */
export function resumenDelDia(input: {
  foco: Foco | null;
  dia: string;
  hoy: string;
  ventanas: Banda[];
  libres: Banda[];
  citas: number;
}): string {
  if (!input.foco || input.dia < input.hoy) return textoDeCitas(input.citas);
  if (input.ventanas.length === 0) return "No atiende";
  const minutos = minutosDe(input.libres);
  return minutos === 0 ? "Sin espacio" : textoDeLibres(minutos);
}

/** 580 con paso de 30 → 570 (L4). */
export function bajarAlPaso(minuto: number, pasoMinutos: number): number {
  return Math.floor(minuto / pasoMinutos) * pasoMinutos;
}

/**
 * La hora que se pide al tocar una franja: el punto tocado bajado al paso, sin
 * salirse de la franja. Una que empieza a las 10:40 (la limpieza de la cita
 * anterior) no puede pedir las 10:30, ni las 10:40 si se agenda cada 30 min.
 * Sin punto (con teclado), la primera hora de la franja.
 */
export function horaDeLaFranja(franja: Banda, pasoMinutos: number, minuto: number | null): number {
  const primera = Math.ceil(franja.startMin / pasoMinutos) * pasoMinutos;
  const inicio = primera < franja.endMin ? primera : franja.startMin;
  return minuto === null ? inicio : Math.max(inicio, bajarAlPaso(minuto, pasoMinutos));
}
