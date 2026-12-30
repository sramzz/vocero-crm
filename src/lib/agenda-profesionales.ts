import { formatMoneyCents } from "@/lib/money";
import { addDaysISO, dayIsoInTz, labelInTz, timeInTz, zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import type { OperacionFechas } from "@/lib/disponibilidad-fechas";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";

export const DIAS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const ETIQUETA_DIA: Record<WeekdayKey, string> = {
  mon: "Lunes", tue: "Martes", wed: "Miércoles", thu: "Jueves",
  fri: "Viernes", sat: "Sábado", sun: "Domingo",
};

export const LIMITES_075 = {
  duracionMinutos: { min: 5, max: 480 },
  limpiezaMinutos: { min: 0, max: 120 },
  porCatalogo: 60,
  nombre: 80,
  descripcion: 300,
  etiqueta: 40,
  etiquetasPorSala: 10,
  franjasPorProfesional: 60,
} as const;

/** 079 — Límites del precio, las sesiones y el peso en el reparto. */
export const LIMITES_079 = {
  precioCentavos: { min: 0, max: 100_000_000_000 },
  sesiones: { min: 1, max: 99 },
  peso: { min: 0, max: 100 },
} as const;

export type ReglaProfesional = "orden" | "menos_citas" | "azar" | "reparto";

/** Cómo se dice cada regla en las pantallas, en el orden en que se eligen. */
export const TEXTO_REGLA: Record<ReglaProfesional, string> = {
  orden: "Seguir el orden de la lista",
  menos_citas: "Quien tenga menos citas ese día",
  azar: "Repartir al azar",
  reparto: "Repartir por porcentaje",
};

/** Una franja tal como viaja entre pantalla y servidor. */
export type FranjaDto = {
  dia: WeekdayKey;
  inicio: string; // «HH:mm»
  fin: string;
  sedeId: string;
  servicioIds: string[] | null;
};

export type EspecialidadDto = { id: string; nombre: string };

export type ProfesionalDto = {
  id: string;
  nombre: string;
  orden: number;
  activo: boolean;
  /** Con su lugar y su peso en cada una (079): el menor `orden` se ofrece primero. */
  especialidades: (EspecialidadDto & { orden: number; peso: number })[];
  /** 079 — Ids de los servicios que NO atiende. */
  serviciosExcluidos: string[];
  /** Sedes donde tiene alguna franja o alguna fecha suelta por venir (078). */
  sedes: { id: string; nombre: string }[];
  cuenta: { memberId: string; nombre: string } | null;
  /** Hay una solicitud de cambio abierta. */
  solicitudPendiente: boolean;
};

export type SalaDto = {
  id: string;
  sedeId: string;
  sedeNombre: string;
  nombre: string;
  orden: number;
  equipamiento: string[];
  /** null ⇒ usa el valor del negocio. */
  limpiezaMinutos: number | null;
  activa: boolean;
};

export type ServicioDto = {
  id: string;
  nombre: string;
  descripcion: string | null;
  duracionMinutos: number;
  especialidad: EspecialidadDto | null;
  equipamientoRequerido: string | null;
  agendablePorAgente: boolean;
  predeterminado: boolean;
  activo: boolean;
  orden: number;
  /** 079 — Lo que cuesta, en centavos de la moneda del negocio; null ⇒ sin precio. Solo lo ve el equipo. */
  precioCentavos: number | null;
  /** 079 — Cuántas sesiones lleva; informativo: agendar crea una sola cita. */
  sesiones: number | null;
  /** 079 — Salas donde se puede hacer; null ⇒ cualquiera. */
  salaIds: string[] | null;
  /** 079 — El agente no sabe que existe: ni lo nombra ni lo agenda. */
  ocultoAlAgente: boolean;
};

export type PropuestaCambio =
  | { tipo: "horario"; franjas: FranjaDto[] }
  | { tipo: "ausencia"; desdeUtc: string; hastaUtc: string; motivo: string | null }
  /** 078 — `dias`: los días que la operación toca (candado de Y4 y resumen). */
  | { tipo: "fechas"; operacion: OperacionFechas; dias: string[] };

/**
 * 075 — Lo que la vista Día por recurso lee junto a las citas (contrato § 3.5,
 * `recursos` de `GET /api/bookings`). Solo viaja con el modo por profesional
 * encendido: `modoProfesional` es siempre `true`.
 */
export type RecursosCalendario = {
  modoProfesional: true;
  /** Los activos, con sus especialidades en un texto («Endodoncia, Diseño de sonrisa»). */
  profesionales: { id: string; nombre: string; especialidades: string }[];
  salas: { id: string; nombre: string; sedeId: string; sedeNombre: string }[];
  franjas: { profesionalId: string; sedeId: string; dia: WeekdayKey; inicio: string; fin: string }[];
  /** 078 — Las fechas sueltas del rango pedido, de los profesionales visibles. */
  fechas: { profesionalId: string; sedeId: string; fecha: string; inicio: string; fin: string; salaId: string | null }[];
  /** Los avisos de cambio salen solos (ajuste de la organización): las pantallas preeligen con él. */
  avisosAutomaticos: boolean;
  /** 080 — el actor puede agendar desde la semana (tiene `agenda.agendar`). */
  puedoAgendar: boolean;
};

export type TipoAvisoCambio = "cancelacion" | "reprogramacion" | "cambio_profesional";

export type DetallePendiente =
  | { tipo: "solicitud_cambio"; resumen: string; afectadas: number }
  | { tipo: "avisar_cliente"; aviso: TipoAvisoCambio; resumen: string; anteriorUtc: string | null }
  | { tipo: "cambio_aplicado"; resumen: string };

/** Por qué se ofrece ese profesional a esa hora (regla M2). */
export type MotivoOferta = "pedido" | "habitual" | "unico" | "orden" | "menos_citas" | "azar" | "reparto";

/** 079 — De dónde sale el doctor anterior: asistió (o se puso a mano), o su última cita. */
export type OrigenAnterior = "asistio" | "ultima_cita";

/** Lo que el personal tiene por resolver en la agenda (plan § 8). */
export type PendienteDto = {
  id: string;
  tipo: "solicitud_cambio" | "avisar_cliente" | "cambio_aplicado";
  sede: { id: string; nombre: string } | null;
  profesional: { id: string; nombre: string } | null;
  bookingId: string | null;
  solicitudId: string | null;
  /** Para «Abrir chat»; null si el actor no puede verlo. */
  conversationId: string | null;
  detalle: DetallePendiente;
  /**
   * El aviso por plantilla se puede enviar: la plantilla está lista Y aún no
   * hubo un intento para esa cita, ese tipo y ese horario (solo hay uno).
   */
  avisoDisponible: boolean;
  /**
   * Solo en `avisar_cliente`: `null` si `avisoDisponible`; si no, el motivo
   * legible por el que no se ofrece (sin plantilla aprobada, ya se intentó,
   * cita de prueba…). Un intento fallido también gasta la llave: ese aviso se
   * da por el chat, no con un botón. Los demás tipos no llevan la llave.
   */
  avisoMotivo?: string | null;
  createdAt: string;
};

/** El aviso de este cambio ya se intentó (salió o falló) y la llave de «una sola vez» está gastada. */
export const MOTIVO_AVISO_YA_INTENTADO = "Ya hubo un intento de aviso para este cambio, y no se repite";

/**
 * Un cambio de profesional a la hora en que la cita YA había cambiado de
 * profesional y a ese paciente SÍ se le avisó: el envío es uno por (cita, tipo,
 * horario) y no se repite, pero el aviso que salió era del cambio anterior. Se
 * dice tal cual, sin afirmar que este cambio ya se avisó.
 */
export const MOTIVO_YA_AVISADO_DE_OTRO_CAMBIO =
  "A este paciente ya se le avisó de otro cambio de profesional para esta misma cita. Este cambio no sale solo: avísale por el chat.";

/**
 * T62c — El texto de apoyo de la fila de un profesional que ya no atiende y
 * conserva una cuenta: esa cuenta ya no ve citas, pero entrar sí puede hasta
 * que el propietario la desactive en Equipo. `null` si no hay nada que avisar.
 */
export function avisoDeCuentaDeInactivo(p: Pick<ProfesionalDto, "activo" | "cuenta">): string | null {
  if (p.activo || !p.cuenta) return null;
  return `Su cuenta (${p.cuenta.nombre}) ya no ve citas. Para que no pueda entrar, el propietario la desactiva en Ajustes → Equipo.`;
}

/** Una cita que un cambio de horario deja sin horario. */
export type AfectadaDto = {
  bookingId: string;
  /** «lun 21 dic, 15:00» en la zona del negocio. */
  label: string;
  startUtc: string;
  contactoNombre: string;
  servicioNombre: string | null;
  sedeId: string | null;
};

/** Una solicitud de cambio de horario o de ausencia (contrato § 2.7). */
export type SolicitudDto = {
  id: string;
  profesional: { id: string; nombre: string };
  tipo: "horario" | "ausencia" | "fechas";
  estado: "pendiente" | "aprobada" | "rechazada" | "retirada";
  propuesta: PropuestaCambio;
  /** Una frase: «Deja el lunes de 14:00 a 18:00 en Poblado.» */
  resumen: string;
  autorNombre: string | null;
  createdAt: string;
  /** Las que SIGUEN afectadas ahora mismo (se recalcula en cada lectura). */
  afectadas: AfectadaDto[];
  puedoAprobar: boolean;
  puedoRetirar: boolean;
};

/** El aviso del editor de horario: cuántas citas deja fuera el cambio (singular con 1). */
export function textoCitasFuera(n: number): string {
  return n === 1 ? "1 cita queda fuera del nuevo horario" : `${n} citas quedan fuera del nuevo horario`;
}

/** Normaliza una etiqueta de equipamiento para compararla. */
export function claveEquipamiento(texto: string): string {
  return texto.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
}

/**
 * 079 — ¿Ese profesional atiende ese servicio? Su especialidad lo trae (o el
 * servicio no pide ninguna) y no lo tiene excluido. La usan el motor, las rutas
 * y las pantallas: «quién atiende qué» se decide solo aquí.
 */
export function atiendeServicio(
  profesional: { especialidadIds: string[]; serviciosExcluidos?: string[] },
  servicio: { id: string; especialidadId: string | null }
): boolean {
  if ((profesional.serviciosExcluidos ?? []).includes(servicio.id)) return false;
  return servicio.especialidadId === null || profesional.especialidadIds.includes(servicio.especialidadId);
}

/** 079 — ¿Esa sala sirve para ese servicio? Está en su lista (si tiene) y tiene el equipamiento (si exige). */
export function salaAdmiteServicio(
  sala: { id: string; equipamiento: string[] },
  servicio: { salaIds?: string[] | null; equipamientoRequerido: string | null }
): boolean {
  if (servicio.salaIds && !servicio.salaIds.includes(sala.id)) return false;
  if (servicio.equipamientoRequerido === null) return true;
  const exigido = claveEquipamiento(servicio.equipamientoRequerido);
  return sala.equipamiento.some((e) => claveEquipamiento(e) === exigido);
}

/** 079 — Activos que atienden el servicio, por el orden de su especialidad (o el general) y luego id. */
export function profesionalesDelServicio(
  servicio: { id: string; especialidad: { id: string } | null },
  profesionales: {
    id: string;
    orden: number;
    activo: boolean;
    especialidades: { id: string; orden?: number }[];
    serviciosExcluidos?: string[];
  }[]
): string[] {
  const especialidadId = servicio.especialidad?.id ?? null;
  return profesionales
    .filter((p) => p.activo && atiendeServicio(
      { especialidadIds: p.especialidades.map((e) => e.id), serviciosExcluidos: p.serviciosExcluidos },
      { id: servicio.id, especialidadId }
    ))
    .map((p) => ({
      id: p.id,
      orden: (especialidadId === null ? undefined : p.especialidades.find((e) => e.id === especialidadId)?.orden) ?? p.orden,
    }))
    .sort((a, b) => a.orden - b.orden || (a.id < b.id ? -1 : 1))
    .map((p) => p.id);
}

/**
 * 079 — Un grupo por especialidad (por nombre, también las que no tienen
 * servicios) con los suyos en el orden en que llegaron; al final, y solo si
 * hay, los que no tienen especialidad.
 */
export function agruparPorEspecialidad<S extends { especialidad: { id: string } | null }>(
  servicios: S[],
  especialidades: EspecialidadDto[]
): { especialidad: EspecialidadDto | null; servicios: S[] }[] {
  const conocidas = new Set(especialidades.map((e) => e.id));
  const grupos: { especialidad: EspecialidadDto | null; servicios: S[] }[] = [...especialidades]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    .map((especialidad) => ({
      especialidad,
      servicios: servicios.filter((s) => s.especialidad?.id === especialidad.id),
    }));
  const sueltos = servicios.filter((s) => !s.especialidad || !conocidas.has(s.especialidad.id));
  return sueltos.length > 0 ? [...grupos, { especialidad: null, servicios: sueltos }] : grupos;
}

/**
 * Ajustes → Agenda (T34): cómo se llaman el paso y la limpieza. Con «Agendar
 * por {profesional}» encendido el paso es cada cuánto empieza una cita (la
 * duración sale de cada tipo de cita) y la limpieza puede ser propia de cada
 * sala; apagado, las etiquetas de siempre y sin ayuda.
 */
export function etiquetasDelPaso(
  encendido: boolean,
  v: Pick<Vocabulario, "sala" | "servicio">
): { paso: string; pasoAyuda: string | null; limpieza: string; limpiezaAyuda: string | null } {
  if (!encendido) {
    return {
      paso: "Duración de la cita (min)",
      pasoAyuda: null,
      limpieza: "Respiro entre citas (min)",
      limpiezaAyuda: null,
    };
  }
  return {
    paso: "Cada cuánto empieza una cita",
    pasoAyuda: `La duración sale de cada ${enFrase(v.servicio.uno)}.`,
    limpieza: "Limpieza tras cada cita",
    limpiezaAyuda: `Cada ${enFrase(v.sala.uno)} puede tener la suya.`,
  };
}

/** El título y la ayuda del interruptor «Agendar por {profesional}». */
export function textoDelInterruptor(v: Vocabulario): { titulo: string; ayuda: string } {
  return {
    titulo: `Agendar por ${enFrase(v.profesional.uno)}`,
    ayuda: `Cada cita lleva ${enFrase(v.profesional.uno)}, ${enFrase(v.sala.uno)} y ${enFrase(v.servicio.uno)}.`,
  };
}

/** Lo que una hora del selector sabe de quién y dónde (modo por profesional). */
type HoraConLugar = {
  profesional?: { id: string; nombre: string } | null;
  sede?: { id: string; nombre: string } | null;
};

/** Las horas no son todas de la misma sede: solo entonces conviene decir cuál. */
export function hayVariasSedes(horas: readonly HoraConLugar[]): boolean {
  return new Set(horas.flatMap((h) => (h.sede ? [h.sede.id] : []))).size > 1;
}

/**
 * La línea bajo cada hora (T35a): «con Dra. Ruiz», y «con Dra. Ruiz · Poblado»
 * cuando las horas vienen de más de una sede. Sin profesional (el modo de
 * hoy) no hay línea.
 */
export function etiquetaDeHora(hora: HoraConLugar, variasSedes: boolean): string | null {
  if (!hora.profesional) return null;
  const quien = `con ${hora.profesional.nombre}`;
  return variasSedes && hora.sede ? `${quien} · ${hora.sede.nombre}` : quien;
}

/** `?a=1&b=2` para la consulta de horas; los valores vacíos no viajan y sin consulta no hay query. */
export function consultaAQuery(consulta: Record<string, string> | undefined): string {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(consulta ?? {})) {
    if (valor !== "") params.set(clave, valor);
  }
  const texto = params.toString();
  return texto ? `?${texto}` : "";
}

/**
 * Los parámetros con que el diálogo de agendar pide las horas (T35b): el tipo
 * de cita, el paciente y el hilo siempre; el profesional y la sede, solo si
 * se eligieron (vacío ⇒ «El que toque» / «Automática»).
 */
export function armarConsulta(c: {
  servicioId: string;
  profesionalId?: string;
  contactId: string;
  conversationId: string;
  sedeId?: string;
  /** «Ver con cualquiera»: no darle prioridad al profesional habitual. */
  cualquiera?: boolean;
}): Record<string, string> {
  return {
    servicioId: c.servicioId,
    ...(c.profesionalId ? { profesionalId: c.profesionalId } : {}),
    contactId: c.contactId,
    conversationId: c.conversationId,
    ...(c.sedeId ? { sedeId: c.sedeId } : {}),
    ...(c.cualquiera ? { cualquiera: "1" } : {}),
  };
}

/**
 * 075 T46c — Los parámetros con que «Mover a» pide las horas de una cita: las
 * de ESA cita (su tipo de cita y su duración, y su propio hueco cuenta como
 * libre) y, primero, las de su mismo profesional. `cualquiera` quita al
 * profesional para ver también las de los demás. Con el modo apagado, o una
 * cita sin profesional (de antes), no hay consulta: la de hoy.
 */
export function consultaDeReprogramar(c: {
  modoProfesional: boolean;
  citaId: string;
  profesionalId: string | null | undefined;
  cualquiera: boolean;
}): Record<string, string> | undefined {
  if (!c.modoProfesional || !c.profesionalId) return undefined;
  return c.cualquiera
    ? { excludeBookingId: c.citaId, cualquiera: "1" }
    : { excludeBookingId: c.citaId, profesionalId: c.profesionalId };
}

/**
 * La reprogramación que sale de elegir una hora. Solo cuando la hora es de
 * OTRO profesional viaja su id (y su nombre, para el diálogo): la cita pasa a él.
 */
export function reprogramacionDeHueco(
  hueco: { startUtc: string; profesional?: { id: string; nombre: string } },
  profesionalActualId: string | undefined
): { tipo: "reprogramacion"; startUtc: string; profesionalId?: string; profesionalNombre?: string } {
  const otro = hueco.profesional && hueco.profesional.id !== profesionalActualId ? hueco.profesional : undefined;
  return {
    tipo: "reprogramacion",
    startUtc: hueco.startUtc,
    ...(otro ? { profesionalId: otro.id, profesionalNombre: otro.nombre } : {}),
  };
}

/** Una opción de «Aplica a»: `""` es toda la agenda. */
export type OpcionBloqueo = { valor: string; etiqueta: string };

/**
 * 075 T48b — A qué puede aplicar un bloqueo: «Toda la agenda» (valor `""`, solo
 * el propietario: es lo de hoy) y cada sala de las sedes que el actor puede
 * configurar. Con el modo apagado no hay opciones: el diálogo es el de hoy.
 * Con salas de varias sedes, cada una dice de cuál es.
 */
export function opcionesDeBloqueo(
  c: {
    modoProfesional: boolean;
    esPropietario: boolean;
    sedesQueConfigura: "todas" | string[];
    salas: { id: string; nombre: string; sedeId: string; sedeNombre: string }[];
  },
  v: Pick<Vocabulario, "sala">
): OpcionBloqueo[] {
  if (!c.modoProfesional) return [];
  const propias = c.salas.filter((s) => c.sedesQueConfigura === "todas" || c.sedesQueConfigura.includes(s.sedeId));
  const variasSedes = new Set(propias.map((s) => s.sedeId)).size > 1;
  return [
    ...(c.esPropietario ? [{ valor: "", etiqueta: "Toda la agenda" }] : []),
    ...propias.map((s) => ({
      valor: s.id,
      etiqueta: `${v.sala.uno}: ${s.nombre}${variasSedes ? ` · ${s.sedeNombre}` : ""}`,
    })),
  ];
}

/** Lo que se dice cuando no hay horas que ofrecer con el modo por profesional. */
export function textoSinHoras(motivoVacio: string | null, profesionalNombre: string, v: Pick<Vocabulario, "servicio">): string {
  if (motivoVacio === "profesional_no_apto" && profesionalNombre) {
    return `${profesionalNombre} no atiende este ${enFrase(v.servicio.uno)}.`;
  }
  return "No hay horas con esos criterios.";
}

/** Una opción de la lista de tipos de cita: «Valoración · 30 min». */
export function textoServicioDeLista(s: { nombre: string; duracionMinutos: number }): string {
  return `${s.nombre} · ${s.duracionMinutos} min`;
}

/** 079 — «1 sesión», «2 sesiones»: cuántas lleva un tipo de cita. */
export const textoSesiones = (n: number): string => (n === 1 ? "1 sesión" : `${n} sesiones`);

/**
 * 079 — Lo que el equipo ve de un tipo de cita al agendarlo: «Precio: $ 1,800.00
 * · 2 sesiones», con lo que haya. `null` ⇒ no hay nada que decir.
 */
export function textoDelDetalleDelTipo(
  tipo: { precioCentavos?: number | null; sesiones?: number | null },
  moneda: string
): string | null {
  const precio = formatMoneyCents(tipo.precioCentavos, moneda);
  const partes = [
    precio === null ? null : `Precio: ${precio}`,
    typeof tipo.sesiones === "number" ? textoSesiones(tipo.sesiones) : null,
  ].filter((p) => p !== null);
  return partes.length ? partes.join(" · ") : null;
}

/**
 * La línea de «habitual primero» (T35c): solo con motivo `habitual` y mientras
 * no se haya pedido ver con cualquiera (el profesional elegido a mano ya la
 * calla porque el servidor deja de mandar `preferido`). 079: si nunca se marcó
 * que asistió, es el de su última cita y se dice así.
 */
export function textoHabitual(
  preferido: { id: string; nombre: string; motivo: string; origen?: string | null } | null | undefined,
  cualquiera: boolean
): string | null {
  if (!preferido || preferido.motivo !== "habitual" || cualquiera) return null;
  return preferido.origen === "ultima_cita"
    ? `Se ofrece primero a ${preferido.nombre}, con quien tuvo su última cita.`
    : `Se ofrece primero a ${preferido.nombre}, que le atendió la última vez.`;
}

const PORQUE: Record<MotivoOferta, string> = {
  pedido: "lo elegiste",
  habitual: "le atendió la última vez",
  unico: "nadie más lo atiende",
  orden: "va primero en el orden",
  menos_citas: "tiene menos citas ese día",
  azar: "le tocó al azar",
  reparto: "le tocó en el reparto",
};

/**
 * 079 (PF6) — Por qué se ofrece ese profesional a esa hora. `origen` es el de
 * `preferido` (contrato § 7). `null` ⇒ no hay nada que decir: la hora no trae
 * profesional o el motivo no se conoce.
 */
export function textoDelMotivo(
  hora: { motivo?: string; profesional?: { nombre: string } },
  origen: string | null | undefined
): string | null {
  const { motivo, profesional } = hora;
  if (!profesional || !motivo || !Object.hasOwn(PORQUE, motivo)) return null;
  const porque = motivo === "habitual" && origen === "ultima_cita"
    ? "tuvo con esa persona su última cita"
    : PORQUE[motivo as MotivoOferta];
  return `Se ofrece a ${profesional.nombre} porque ${porque}.`;
}

/**
 * Lo que `POST /api/bookings` gana en el modo por profesional (T35c): el tipo
 * de cita y el profesional **de la hora que se eligió** (no el del selector),
 * para reservar con quien se mostró. Con el modo apagado, nada.
 */
export function recursosDelPost(
  modoProfesional: boolean,
  servicioId: string | undefined,
  hora: { profesional?: { id: string } | null }
): { servicioId?: string; profesionalId?: string } {
  if (!modoProfesional || !servicioId) return {};
  return { servicioId, ...(hora.profesional ? { profesionalId: hora.profesional.id } : {}) };
}

/**
 * Lo que dice el diálogo de agendar cuando el servidor rechaza la cita. Igual
 * que siempre, salvo un `409 slot_taken` con el modo por profesional
 * encendido: ahí la hora se ocupó mientras se decidía.
 */
export function mensajeDeAgendar(r: {
  status: number;
  codigo?: string;
  mensaje?: string;
  modoProfesional: boolean;
}): string {
  if (r.modoProfesional && r.status === 409 && r.codigo === "slot_taken") return "Ese horario acaba de ocuparse.";
  if (r.status === 404) return "La conversación ya no está a tu cargo.";
  return r.mensaje ?? "No se pudo agendar la cita.";
}

/** El aviso del diálogo de una **ausencia**: cuántas citas caen en ella (singular con 1). */
export function textoCitasEnAusencia(n: number): string {
  return n === 1 ? "1 cita cae en esa ausencia" : `${n} citas caen en esa ausencia`;
}

export type RangoAusencia =
  | { ok: true; desde: { dia: string; hora: string }; hasta: { dia: string; hora: string } }
  | { ok: false; error: string };

/**
 * Del formulario de «No atiende» al rango de pared que se manda (T22d).
 * «Hasta el día» vacío es un solo día; con valor, los dos días cuentan. Con
 * «Todo el día», de las 00:00 del primero a las 24:00 del último; con horas,
 * de «Desde» del primero a «Hasta» del último. Los días son `YYYY-MM-DD`.
 */
export function rangoDeAusencia(f: {
  fecha: string;
  hastaDia: string;
  todoElDia: boolean;
  desde: string;
  hasta: string;
}): RangoAusencia {
  if (!f.fecha) return { ok: false, error: "Elige la fecha." };
  if (f.hastaDia && f.hastaDia < f.fecha) {
    return { ok: false, error: "El último día no puede ser anterior al primero." };
  }
  if (!f.todoElDia && (!f.desde || !f.hasta)) {
    return { ok: false, error: "Elige desde qué hora y hasta cuál, o marca «Todo el día»." };
  }
  const ultimo = f.hastaDia || f.fecha;
  return f.todoElDia
    ? { ok: true, desde: { dia: f.fecha, hora: "00:00" }, hasta: { dia: addDaysISO(ultimo, 1), hora: "00:00" } }
    : { ok: true, desde: { dia: f.fecha, hora: f.desde }, hasta: { dia: ultimo, hora: f.hasta } };
}

/**
 * Una ausencia en una línea, en la zona del negocio. Un día: «lun 21 dic, 10:00
 * a 12:00». Varios días enteros: «del lun 21 dic al vie 1 ene». Varios días con
 * horas: «del lun 28 dic, 14:00 al mié 30 dic, 10:00».
 */
export function textoDeAusencia(desdeUtc: string, hastaUtc: string, zona: string): string {
  const inicio = new Date(desdeUtc);
  // Un instante dentro del último día: una ausencia que acaba a las 00:00 acaba el día anterior.
  const ultimo = new Date(Date.parse(hastaUtc) - 1);
  const diaDesde = dayIsoInTz(inicio, zona);
  const diaHasta = dayIsoInTz(ultimo, zona);
  if (diaDesde === diaHasta) return `${labelInTz(desdeUtc, zona)} a ${timeInTz(hastaUtc, zona)}`;
  const empiezaALas00 = zonedWallClockToUtc(diaDesde, "00:00", zona)?.getTime() === inicio.getTime();
  const acabaALas24 = zonedWallClockToUtc(addDaysISO(diaHasta, 1), "00:00", zona)?.getTime() === Date.parse(hastaUtc);
  if (empiezaALas00 && acabaALas24) {
    const corto = (iso: string) => labelInTz(iso, zona).split(",")[0] ?? "";
    return `del ${corto(desdeUtc)} al ${corto(ultimo.toISOString())}`;
  }
  return `del ${labelInTz(desdeUtc, zona)} al ${labelInTz(hastaUtc, zona)}`;
}

/** Una línea del detalle de la cita: «Doctor: Dra. Ruiz». */
export type FilaDeDetalle = {
  clave: "servicio" | "profesional" | "sala";
  etiqueta: string;
  valor: string;
};

/**
 * Lo que el detalle de una cita dice de qué es, con quién y dónde (T46a).
 * Solo con el modo por profesional encendido y solo para una cita que tiene
 * profesional: el detalle de hoy no gana nada. Una fila sin dato no se
 * inventa. La sede no va aquí: ya tiene su línea («Sede: …») desde la 070.
 */
export function filasDeDetalle(
  cita: {
    kind: "session" | "block";
    servicio: { nombre: string } | null;
    profesional: { nombre: string; activo: boolean } | null;
    sala: { nombre: string } | null;
  },
  modoProfesional: boolean,
  v: Pick<Vocabulario, "profesional" | "sala" | "servicio">
): FilaDeDetalle[] {
  if (!modoProfesional || cita.kind !== "session" || !cita.profesional) return [];
  const filas: FilaDeDetalle[] = [];
  if (cita.servicio) filas.push({ clave: "servicio", etiqueta: v.servicio.uno, valor: cita.servicio.nombre });
  filas.push({
    clave: "profesional",
    etiqueta: v.profesional.uno,
    valor: cita.profesional.activo ? cita.profesional.nombre : `${cita.profesional.nombre} · Ya no atiende`,
  });
  if (cita.sala) filas.push({ clave: "sala", etiqueta: v.sala.uno, valor: cita.sala.nombre });
  return filas;
}

/**
 * 075 — Las cuentas a las que se puede vincular un profesional: de rol
 * `profesional`, activas y que ningún otro profesional tenga ya. Al editar a
 * uno que ya tiene cuenta, la suya sigue en la lista. Por nombre.
 */
export function cuentasParaVincular(entrada: {
  miembros: { id: string; role: string; name: string; activo?: boolean }[];
  profesionales: { id: string; cuenta: { memberId: string } | null }[];
  actual: { id: string; memberId: string | null } | null;
}): { id: string; name: string }[] {
  const enUso = new Set(
    entrada.profesionales
      .filter((p) => p.id !== entrada.actual?.id && p.cuenta !== null)
      .map((p) => p.cuenta!.memberId)
  );
  return entrada.miembros
    .filter((m) => m.role === "profesional" && m.activo !== false && !enUso.has(m.id))
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** El `403` de siempre al cambiar una cita: también con la bandera apagada, para el administrador y la cuenta del doctor. */
export const SIN_LA_CONVERSACION =
  "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.";
export const SIN_EL_CHAT =
  "Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.";
export const DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.";
export const RESULTADO_DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.";

/**
 * 080 P9 — Qué decirle a quien lee la cita y no la puede cambiar. PURA. No recibe
 * la sede: quien agenda desde Citas y llega al `403` con una cita SIN conversación
 * es porque no es de una sede suya (si lo fuera, la gestionaría).
 */
export function textoSinPermiso(input: {
  /** La bandera `PROFESIONALES` está encendida y el actor tiene `agenda.agendar`. */
  agendaDesdeCitas: boolean;
  action: string;
  conversationId: string | null;
}): string {
  const { agendaDesdeCitas, action, conversationId } = input;
  if (!agendaDesdeCitas) return SIN_LA_CONVERSACION;
  if (action === "cancel" || action === "reschedule" || action === "reassign") {
    return conversationId === null ? DE_OTRA_SEDE : SIN_EL_CHAT;
  }
  // El resultado de una cita CON chat lo marca quien lleva el chat, no el supervisor: el texto de siempre.
  return action === "status" && conversationId === null ? RESULTADO_DE_OTRA_SEDE : SIN_LA_CONVERSACION;
}
