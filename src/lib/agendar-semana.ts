/**
 * 080 — Los textos y las reglas del panel «Agendar cita» (plan § 8.2). Puro: el
 * panel solo pinta lo que esto devuelve, y las frases son las de `e2e.md` § 5.
 */
import { z } from "zod";
import { textoDelMotivo } from "@/lib/agenda-profesionales";
import { blockStartUtc, hhmm, workingBands } from "@/lib/time/calendar";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";
import type { WeeklyHours } from "@/server/agenda/settings";

/* -------------- lo que responde `GET /api/agenda/opciones-de-hora` (contrato § 3) */

const hora = z.string();
const motivoProfesional = z.discriminatedUnion("codigo", [
  z.object({ codigo: z.literal("no_hace_el_tipo") }),
  z.object({ codigo: z.literal("no_atiende_ese_dia") }),
  z.object({ codigo: z.literal("fuera_de_horario"), ventanas: z.array(z.object({ desde: hora, hasta: hora })) }),
  z.object({ codigo: z.literal("otra_sede"), sede: z.string() }),
  z.object({ codigo: z.literal("ocupado"), desde: hora, hasta: hora }),
  z.object({ codigo: z.literal("sin_sala") }),
]);
const motivoSala = z.discriminatedUnion("codigo", [
  z.object({ codigo: z.literal("otra_sede"), profesional: z.string(), sede: z.string() }),
  z.object({ codigo: z.literal("sin_equipamiento"), equipamiento: z.string() }),
  z.object({ codigo: z.literal("no_admite_el_tipo") }),
  z.object({ codigo: z.literal("fijada"), profesional: z.string(), sala: z.string() }),
  z.object({ codigo: z.literal("reservada"), profesional: z.string(), desde: hora, hasta: hora }),
  z.object({ codigo: z.literal("ocupada"), desde: hora, hasta: hora }),
]);
const problemaDeHora = z.discriminatedUnion("codigo", [
  z.object({ codigo: z.literal("ya_paso") }),
  z.object({ codigo: z.literal("aviso_minimo"), horas: z.number() }),
  z.object({ codigo: z.literal("muy_lejos"), dias: z.number() }),
  z.object({ codigo: z.literal("fuera_de_paso"), pasoMinutos: z.number() }),
  z.object({ codigo: z.literal("cerrado") }),
  z.object({ codigo: z.literal("cierre") }),
  z.object({ codigo: z.literal("nadie_puede") }),
]);

export const opcionesDeHoraSchema = z.object({
  hora: z.object({ startUtc: z.string(), endUtc: z.string(), termina: hora, problema: problemaDeHora.nullable() }),
  profesionales: z.array(z.object({
    id: z.string(), nombre: z.string(), puede: z.boolean(), sugerido: z.boolean(), motivo: motivoProfesional.nullable(),
  })),
  sugerencia: z.object({ motivo: z.string(), origen: z.string().nullable() }).nullable(),
  salas: z.array(z.object({
    id: z.string(), nombre: z.string(), sedeId: z.string(), puede: z.boolean(), sugerida: z.boolean(), motivo: motivoSala.nullable(),
  })),
  mensajes: z.object({ impedimento: z.string().nullable() }).nullable(),
});

export type OpcionesDeHora = z.infer<typeof opcionesDeHoraSchema>;
export type MotivoProfesional = z.infer<typeof motivoProfesional>;
export type MotivoSala = z.infer<typeof motivoSala>;
export type ProblemaDeHora = z.infer<typeof problemaDeHora>;

export type EstadoDelPanel = {
  contactId: string | null;
  /** `YYYY-MM-DD` y `HH:mm`, en la zona del negocio. */
  dia: string;
  hora: string;
  servicioId: string | null;
  profesionalId: string | null;
  salaId: string | null;
};

/** Lo que hay puesto en el panel. Vive en `BookingsClient`: la rejilla pinta con esto el bloque de la cita. */
export type Borrador = Omit<EstadoDelPanel, "contactId"> & {
  /** `nueva`: se acaba de crear aquí, así que todavía no tiene chat. */
  persona: { id: string; nombre: string; nueva?: boolean } | null;
  /**
   * De dónde salió cada elección. Lo que puso el foco no se cambia solo aunque no
   * pueda (se dice por qué); lo que puso la sugerencia no limita a los demás.
   */
  origen: { profesional: "foco" | "mano" | "sugerencia"; sala: "foco" | "mano" | "sugerencia" };
};

export const estadoDe = ({ persona, dia, hora, servicioId, profesionalId, salaId }: Borrador): EstadoDelPanel =>
  ({ contactId: persona?.id ?? null, dia, hora, servicioId, profesionalId, salaId });

/**
 * Lo que se le pregunta al servidor. Una sala que solo es la sugerida no se
 * manda: con ella puesta, quien atiende en otra sede saldría deshabilitado por
 * un consultorio que nadie pidió, y no se le podría elegir.
 */
export function consultaDelBorrador(borrador: Borrador, timezone: string): string | null {
  const estado = estadoDe(borrador);
  return consultaDeOpciones(borrador.origen.sala === "sugerencia" ? { ...estado, salaId: null } : estado, timezone);
}

/**
 * El borrador después de leer las opciones (G6): si el profesional o la sala que
 * había ya no pueden, los sugeridos; y una sala que nadie eligió va siempre con la
 * sugerencia. Se cambia uno solo por lectura, porque las salas vienen evaluadas
 * para el profesional que se preguntó.
 */
export function conLoQuePuede(borrador: Borrador, opciones: OpcionesDeHora): Borrador {
  let nuevo = borrador;
  const puede = opciones.profesionales.some((p) => p.id === borrador.profesionalId && p.puede);
  const sugerido = opciones.profesionales.find((p) => p.sugerido);
  if (!puede && sugerido && !(borrador.profesionalId && borrador.origen.profesional === "foco")) {
    nuevo = { ...nuevo, profesionalId: sugerido.id, origen: { ...nuevo.origen, profesional: "sugerencia" } };
    if (borrador.profesionalId) return nuevo;
  }
  const sirve = borrador.origen.sala !== "sugerencia" && opciones.salas.some((s) => s.id === borrador.salaId && s.puede);
  const sugerida = opciones.salas.find((s) => s.sugerida);
  if (!sirve && sugerida && !(borrador.salaId && borrador.origen.sala === "foco")) {
    nuevo = { ...nuevo, salaId: sugerida.id, origen: { ...nuevo.origen, sala: "sugerencia" } };
  }
  return nuevo;
}

/** ¿Se puede agendar justo lo que hay puesto, según lo último que dijo el servidor? */
export function sePuedeAgendar(borrador: Borrador, opciones: OpcionesDeHora | null): boolean {
  return opciones !== null && opciones.hora.problema === null &&
    opciones.profesionales.some((p) => p.id === borrador.profesionalId && p.puede) &&
    opciones.salas.some((s) => s.id === borrador.salaId && s.puede);
}

/* ------------------------------------------------------------- la persona */

/** Lo que se busca: con menos de dos caracteres, nada (G2). */
export function consultaDePersonas(texto: string): string | null {
  const limpio = texto.trim();
  return limpio.length < 2 ? null : limpio;
}

/** El teléfono sin espacios, «+», guiones ni paréntesis: `POST /api/contacts` solo admite dígitos. */
export function telefonoLimpio(texto: string): string {
  return texto.replace(/[\s+()-]/g, "");
}

export function telefonoValido(texto: string): boolean {
  return /^\d{7,15}$/.test(telefonoLimpio(texto));
}

/* ------------------------------------------------------------ día y hora */

/** Los días de la semana visible en que todavía se puede agendar. */
export function diasParaAgendar(dias: string[], hoy: string, hastaDia: string): string[] {
  return dias.filter((dia) => dia >= hoy && dia <= hastaDia);
}

/** Las horas en punto del paso, dentro del horario del negocio ese día. */
export function horasDelDia(input: { dia: string; weeklyHours: WeeklyHours; pasoMinutos: number }): string[] {
  const { pasoMinutos } = input;
  const horas = new Set<string>();
  for (const { startMin, endMin } of workingBands(input.weeklyHours, input.dia)) {
    for (let m = Math.ceil(startMin / pasoMinutos) * pasoMinutos; m < endMin; m += pasoMinutos) horas.add(hhmm(m));
  }
  return [...horas].sort();
}

/* --------------------------------------------------- lo que va al servidor */

/** La consulta de opciones de lo que hay elegido (G10). `null`: falta el tipo o la hora no existe. */
export function consultaDeOpciones(estado: EstadoDelPanel, timezone: string): string | null {
  const startUtc = blockStartUtc(estado.dia, estado.hora, timezone);
  if (!startUtc || !estado.servicioId) return null;
  const consulta = new URLSearchParams({ startUtc, servicioId: estado.servicioId });
  for (const llave of ["profesionalId", "salaId", "contactId"] as const) {
    const valor = estado[llave];
    if (valor) consulta.set(llave, valor);
  }
  return consulta.toString();
}

/** El cuerpo de `POST /api/bookings` (G8). `null` si falta algo por elegir. */
export function cuerpoDeAgendar(estado: EstadoDelPanel, timezone: string): Record<string, unknown> | null {
  const { contactId, servicioId, profesionalId, salaId } = estado;
  const startUtc = blockStartUtc(estado.dia, estado.hora, timezone);
  if (!startUtc || !contactId || !servicioId || !profesionalId || !salaId) return null;
  return { kind: "session", contactId, startUtc, servicioId, profesionalId, salaId };
}

/* ------------------------------------------------------------- los textos */

const y = (partes: string[]) =>
  partes.length < 2 ? partes.join("") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;

/** Por qué no puede un profesional (G5). `diaDeLaSemana`: «lunes», en minúscula. */
export function textoDelMotivoProfesional(m: MotivoProfesional, v: Pick<Vocabulario, "sala">, diaDeLaSemana: string): string {
  switch (m.codigo) {
    case "no_hace_el_tipo": return "No atiende lo que elegiste.";
    case "no_atiende_ese_dia": return `No atiende el ${diaDeLaSemana}.`;
    case "fuera_de_horario": return `Atiende ${y(m.ventanas.map((t) => `de ${t.desde} a ${t.hasta}`))}.`;
    case "otra_sede": return `A esa hora atiende en ${m.sede}.`;
    case "ocupado": return `Tiene ocupado de ${m.desde} a ${m.hasta}.`;
    case "sin_sala": return `Sin ${enFrase(v.sala.uno)} libre a esa hora.`;
  }
}

/** Por qué no se puede usar una sala (G6). */
export function textoDelMotivoSala(m: MotivoSala): string {
  switch (m.codigo) {
    case "otra_sede": return `${m.profesional} atiende en ${m.sede} a esa hora.`;
    case "sin_equipamiento": return `No tiene ${m.equipamiento}.`;
    case "no_admite_el_tipo": return "Ahí no se atiende lo que elegiste.";
    case "fijada": return `${m.profesional} atiende en ${m.sala} ese día.`;
    case "reservada": return `Con reserva para ${m.profesional} de ${m.desde} a ${m.hasta}.`;
    case "ocupada": return `No está libre de ${m.desde} a ${m.hasta}.`;
  }
}

/** Qué pasa con la hora (G7). */
export function textoDelProblema(p: ProblemaDeHora): string {
  switch (p.codigo) {
    case "ya_paso": return "Esa hora ya pasó. Elige una desde ahora.";
    case "aviso_minimo": return `Falta menos de ${Number(p.horas.toFixed(1))} h para esa hora. Elige una más adelante.`;
    case "muy_lejos": return `Solo se agenda hasta ${p.dias} días adelante.`;
    case "fuera_de_paso": return `Las citas empiezan cada ${p.pasoMinutos} min.`;
    case "cerrado": return "A esa hora el negocio está cerrado.";
    case "cierre": return "Hay un bloqueo a esa hora.";
    case "nadie_puede": return "Nadie puede a esa hora. Prueba con otra hora.";
  }
}

/** Lo que no le va a llegar a la persona (M2, plan § 9.3); `null` si no hay impedimento. */
export function avisoDeMensajes(impedimento: string | null, nombre: string): string | null {
  switch (impedimento) {
    case "sin_conversacion":
      return `Todavía no hay chat con ${nombre}: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.`;
    case "sin_whatsapp":
      return `${nombre} no escribe por WhatsApp: los recordatorios y avisos solo salen por WhatsApp.`;
    case "contacto_sin_recordatorios":
      return `${nombre} pidió no recibir recordatorios.`;
    default:
      return null;
  }
}

/** Por qué se sugiere al profesional elegido (G12), con la frase de la 079; `null` si se eligió a otro. */
export function textoDeLaSugerencia(
  opciones: Pick<OpcionesDeHora, "profesionales" | "sugerencia">,
  elegidoId: string | null
): string | null {
  const sugerido = opciones.profesionales.find((p) => p.sugerido);
  if (!sugerido || !opciones.sugerencia || sugerido.id !== elegidoId) return null;
  const { motivo, origen } = opciones.sugerencia;
  return textoDelMotivo({ motivo, profesional: { nombre: sugerido.nombre } }, origen);
}

export function textoDeCitaAgendada(input: {
  persona: string; diaLargo: string; hora: string; profesional: string; sala: string;
}): string {
  return `Cita agendada: ${input.persona}, ${input.diaLargo} a las ${input.hora}, con ${input.profesional} en ${input.sala}.`;
}

/* ----------------------------------------------------------- Buscar hueco */

export type Jornada = "todo" | "manana" | "tarde";

/** Las primeras horas que se enseñan (H2, H3): de las sedes de quien mira y de esa parte del día. */
export function huecosDeLaLista<T extends { startUtc: string; time: string; sede: { id: string } }>(
  slots: readonly T[],
  filtro: { jornada: Jornada; sedeIds: string[]; max: number }
): T[] {
  const { jornada } = filtro;
  return slots
    .filter((s) => filtro.sedeIds.includes(s.sede.id))
    .filter((s) => jornada === "todo" || (s.time < "12:00") === (jornada === "manana"))
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc))
    .slice(0, filtro.max);
}

export function textoSinHuecos(servicio: string, jornada: Jornada): string {
  if (jornada === "todo") return `No quedan huecos de ${servicio} esta semana.`;
  return `No quedan huecos de ${servicio} en la ${jornada === "manana" ? "mañana" : "tarde"} esta semana. Prueba con todo el día.`;
}

/** Lo que dice la franja de contexto mientras hay huecos en la rejilla. */
export function textoDeHuecos(servicio: string, n: number): string {
  return `${servicio}: ${n === 1 ? "1 hueco" : `${n} huecos`} esta semana. ${n === 1 ? "Tócalo" : "Toca uno"} para agendar.`;
}
