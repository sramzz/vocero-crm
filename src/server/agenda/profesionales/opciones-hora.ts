/**
 * 080 — Quién y dónde puede atender UNA hora y un tipo de cita, con el motivo
 * cuando no (plan § 6.3, contrato § 3). Es lo que pinta el panel «Agendar cita».
 *
 * `opcionesDelInstante` es PURA y no copia ninguna regla del motor: llama a sus
 * mismas funciones, en su mismo orden, y solo añade el porqué. Lo que aquí
 * «puede» es exactamente lo que `calcularHuecos` ofrecería y lo que
 * `POST /api/bookings` confirmaría (R2). No reserva nada.
 */
import { eq } from "drizzle-orm";
import { claveEquipamiento } from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addDaysISO, dayIsoInTz, timeInTz, weekdayKeyOf, zonedWallClockToUtc } from "@/lib/time/slots";
import { contactoLegible } from "@/server/agenda/acceso";
import { sedesDondeAgenda } from "@/server/agenda/profesionales/acceso";
import { cargarEntrada } from "@/server/agenda/profesionales/carga";
import { recursosParaCalendario } from "@/server/agenda/profesionales/contexto";
import { leerDoctorAnterior, resolverPreferido } from "@/server/agenda/profesionales/disponibilidad";
import {
  elegirProfesional,
  elegirSala,
  estaLibre,
  mandaLaFechaSuelta,
  profesionalesAptos,
  rangoDeLaEntrada,
  reservadaParaOtro,
  ventanasDelDia,
  type EntradaMotor,
  type IntervaloUtc,
  type ProfesionalMotor,
  type SalaMotor,
  type Tramo,
} from "@/server/agenda/profesionales/motor";
import { semillaDeReparto } from "@/server/agenda/profesionales/reparto";
import { getSettings } from "@/server/agenda/settings";
import { conversacionRealDe } from "@/server/agenda/unir-chat";
import { impedimentoDeCita } from "@/server/recordatorios/planificar";
import type { MotivoOmision } from "@/server/recordatorios/tipos";

export type ProblemaDeHora =
  | { codigo: "ya_paso" }
  | { codigo: "aviso_minimo"; horas: number }
  | { codigo: "muy_lejos"; dias: number }
  | { codigo: "fuera_de_paso"; pasoMinutos: number }
  | { codigo: "cerrado" }
  | { codigo: "cierre" }
  | { codigo: "nadie_puede" };

export type MotivoProfesional =
  | { codigo: "no_hace_el_tipo" }
  | { codigo: "no_atiende_ese_dia" }
  | { codigo: "fuera_de_horario"; ventanas: { desde: string; hasta: string }[] }
  | { codigo: "otra_sede"; sede: string }
  | { codigo: "ocupado"; desde: string; hasta: string }
  | { codigo: "sin_sala" };

export type MotivoSala =
  | { codigo: "otra_sede"; profesional: string; sede: string }
  | { codigo: "sin_equipamiento"; equipamiento: string }
  | { codigo: "no_admite_el_tipo" }
  | { codigo: "fijada"; profesional: string; sala: string }
  | { codigo: "reservada"; profesional: string; desde: string; hasta: string }
  | { codigo: "ocupada"; desde: string; hasta: string };

export type OpcionesDeHora = {
  hora: { startUtc: string; endUtc: string; termina: string; problema: ProblemaDeHora | null };
  profesionales: { id: string; nombre: string; puede: boolean; sugerido: boolean; motivo: MotivoProfesional | null }[];
  /** Por qué el motor ofrecería al sugerido; `null` si no hay sugerido. */
  sugerencia: { motivo: string; origen: string | null } | null;
  salas: { id: string; nombre: string; sedeId: string; puede: boolean; sugerida: boolean; motivo: MotivoSala | null }[];
};

export type PedidoDeOpciones = {
  inicioMs: number;
  ahoraMs: number;
  /** Lo que está elegido en el panel. */
  profesionalId: string | null;
  salaId: string | null;
  /** Los consultorios que el actor puede usar. */
  salaIdsVisibles: string[];
  /** Las sedes del actor: el horario de un profesional en otra no se le cuenta ni se le dice. */
  sedes?: "todas" | string[];
  nombres: { profesional: Record<string, string>; sede: Record<string, string>; sala: Record<string, string> };
  maxDiasAdelante: number;
  /** 079 — de dónde sale el habitual; solo para `sugerencia`. */
  origenPreferido: string | null;
};

const MS_POR_MINUTO = 60_000;

const porOrden = <T extends { orden: number; id: string }>(a: T, b: T) =>
  a.orden - b.orden || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** El primer intervalo (por inicio) que se cruza con [desdeMs, hastaMs). */
function primerCruce<T extends IntervaloUtc>(intervalos: T[] | undefined, desdeMs: number, hastaMs: number): T | undefined {
  return (intervalos ?? [])
    .filter((i) => Date.parse(i.startUtc) < hastaMs && Date.parse(i.endUtc) > desdeMs)
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc))[0];
}

/** ¿Algún intervalo del horario del negocio ese día contiene la cita entera? Un festivo no cierra nada (078 G4). */
function abierto(entrada: EntradaMotor, dia: string, inicioMs: number, finMs: number): boolean {
  const clave = weekdayKeyOf(dia, entrada.timezone);
  return (clave ? (entrada.horarioNegocio[clave] ?? []) : []).some((intervalo) => {
    const desde = zonedWallClockToUtc(dia, intervalo.start, entrada.timezone);
    const hasta = zonedWallClockToUtc(dia, intervalo.end, entrada.timezone);
    return desde !== null && hasta !== null && desde.getTime() <= inicioMs && finMs <= hasta.getTime();
  });
}

/** PURA. `entrada` es la del motor para ESE tipo y ESE día (`cargarEntrada`). */
export function opcionesDelInstante(entrada: EntradaMotor, pedido: PedidoDeOpciones): OpcionesDeHora {
  const { inicioMs, nombres } = pedido;
  const { servicio, timezone } = entrada;
  const duracion = entrada.duracionMinutos ?? servicio.duracionMinutos;
  const finMs = inicioMs + duracion * MS_POR_MINUTO;
  const dia = dayIsoInTz(new Date(inicioMs), timezone);
  const hora = (valor: number | string) => timeInTz(new Date(valor).toISOString(), timezone);
  const veSede = (sedeId: string) => !pedido.sedes || pedido.sedes === "todas" || pedido.sedes.includes(sedeId);

  const problemaDeLaHora = (): ProblemaDeHora | null => {
    if (inicioMs < pedido.ahoraMs) return { codigo: "ya_paso" };
    if (inicioMs < entrada.minInicioMs) {
      return { codigo: "aviso_minimo", horas: (entrada.minInicioMs - pedido.ahoraMs) / 3_600_000 };
    }
    const ultimo = addDaysISO(dayIsoInTz(new Date(pedido.ahoraMs), timezone), pedido.maxDiasAdelante);
    if (dia > ultimo) return { codigo: "muy_lejos", dias: pedido.maxDiasAdelante };
    const [horas = 0, minutos = 0] = hora(inicioMs).split(":").map(Number);
    if (inicioMs % MS_POR_MINUTO !== 0 || (horas * 60 + minutos) % entrada.pasoMinutos !== 0) {
      return { codigo: "fuera_de_paso", pasoMinutos: entrada.pasoMinutos };
    }
    if (!abierto(entrada, dia, inicioMs, finMs)) return { codigo: "cerrado" };
    if (!estaLibre(entrada.cierres, inicioMs, finMs)) return { codigo: "cierre" };
    return null;
  };
  const problemaPropio = problemaDeLaHora();

  // ── Los profesionales ───────────────────────────────────────────────────
  const aptos = profesionalesAptos(servicio, entrada.profesionales);
  const tramosDelDia = (profesionalId: string, servicioId: string | null) =>
    ventanasDelDia({
      diaISO: dia, timezone, servicioId, horarioNegocio: entrada.horarioNegocio,
      franjas: entrada.franjas.filter((f) => f.profesionalId === profesionalId),
    }).filter((t) => veSede(t.sedeId));
  const salaPara = (profesionalId: string, tramo: Tramo, pedida: string | null): SalaMotor | null => {
    if (pedida && tramo.salaId && tramo.salaId !== pedida) return null;
    return elegirSala({
      salas: entrada.salas, sedeId: tramo.sedeId, equipamientoRequerido: servicio.equipamientoRequerido,
      ocupadoSala: entrada.ocupadoSala, inicioMs, duracionMinutos: duracion,
      profesionalId, reservasSala: entrada.reservasSala, soloSalaId: tramo.salaId ?? pedida, salaIds: servicio.salaIds,
    });
  };

  const evaluados = [...entrada.profesionales].sort(porOrden).map((p) => {
    const fallo = (motivo: MotivoProfesional) => ({ p, tramos: [] as Tramo[], puede: false, puedeEnOtraSala: false, motivo });
    const conTipo = tramosDelDia(p.id, servicio.id);
    const sinTipo = tramosDelDia(p.id, null);
    if (!aptos.some((a) => a.id === p.id) || (sinTipo.length > 0 && conTipo.length === 0)) return fallo({ codigo: "no_hace_el_tipo" });
    if (sinTipo.length === 0) return fallo({ codigo: "no_atiende_ese_dia" });
    // Los tramos que contienen la cita entera, con la misma defensa que el motor (078).
    const tramos = conTipo.filter((t) =>
      t.desdeMs <= inicioMs && finMs <= t.hastaMs && !mandaLaFechaSuelta(t, conTipo, inicioMs, finMs));
    if (tramos.length === 0) {
      const ventanas = [...conTipo]
        .sort((a, b) => a.desdeMs - b.desdeMs)
        .map((t) => ({ desde: hora(t.desdeMs), hasta: hora(t.hastaMs) }));
      return fallo({ codigo: "fuera_de_horario", ventanas });
    }
    const sedePedida = pedido.salaId ? entrada.salas.find((s) => s.id === pedido.salaId)?.sedeId : undefined;
    const primero = tramos[0]!;
    if (sedePedida !== undefined && tramos.every((t) => t.sedeId !== sedePedida)) {
      const libre = estaLibre(entrada.ocupadoProfesional[p.id] ?? [], inicioMs, finMs);
      return {
        p, tramos, puede: false, puedeEnOtraSala: libre && tramos.some((t) => salaPara(p.id, t, null) !== null),
        motivo: { codigo: "otra_sede", sede: nombres.sede[primero.sedeId] ?? "" } as MotivoProfesional,
      };
    }
    const choque = primerCruce(entrada.ocupadoProfesional[p.id], inicioMs, finMs);
    if (choque) return fallo({ codigo: "ocupado", desde: hora(choque.startUtc), hasta: hora(choque.endUtc) });
    const puede = tramos.some((t) => salaPara(p.id, t, pedido.salaId) !== null);
    return {
      p, tramos, puede,
      puedeEnOtraSala: puede || tramos.some((t) => salaPara(p.id, t, null) !== null),
      motivo: puede ? null : ({ codigo: "sin_sala" } as MotivoProfesional),
    };
  });

  // Nadie puede ni cambiando de consultorio: el problema es de la hora. Si lo que
  // estorba es solo el consultorio elegido, lo dicen los motivos de cada uno.
  const problema = problemaPropio ?? (evaluados.some((e) => e.puedeEnOtraSala) ? null : ({ codigo: "nadie_puede" } as const));
  const conProblema = problemaPropio !== null;

  /** A quién ofrecería el motor entre estos: la misma llamada que hace `calcularHuecos` al agrupar por hora. */
  const ofrecer = (candidatos: ProfesionalMotor[]) =>
    conProblema || candidatos.length === 0
      ? null
      : elegirProfesional({
          candidatos,
          totalAptos: aptos.length,
          regla: entrada.regla,
          citasDelDia: Object.fromEntries(candidatos.map((c) => [c.id, entrada.citasPorDia[c.id]?.[dia] ?? 0])),
          preferidoId: entrada.preferidoId,
          motivoPreferido: entrada.motivoPreferido,
          rango: rangoDeLaEntrada(entrada, aptos),
        });
  const sugerido = ofrecer(evaluados.filter((e) => e.puede).map((e) => e.p));

  // ── Los consultorios, para el profesional que atendería ──────────────────
  // El elegido, si podría en alguno; si no hay nadie elegido, el sugerido. Que el
  // consultorio elegido no sirva no deja a los demás sin evaluar.
  const elegido = pedido.profesionalId
    ? evaluados.find((e) => e.p.id === pedido.profesionalId && e.puedeEnOtraSala)?.p
    : (sugerido ?? ofrecer(evaluados.filter((e) => e.puedeEnOtraSala).map((e) => e.p)))?.profesional;
  const efectivo = conProblema || !elegido ? null : evaluados.find((e) => e.p.id === elegido.id)!;
  const sugerida = efectivo
    ? efectivo.tramos.map((t) => salaPara(efectivo.p.id, t, null)).find((s) => s !== null) ?? null
    : null;

  const visibles = new Set(pedido.salaIdsVisibles);
  const salas = entrada.salas.filter((s) => visibles.has(s.id)).sort(porOrden).map((s) => {
    const motivo = conProblema ? null : motivoDeSala(s);
    return {
      id: s.id, nombre: nombres.sala[s.id] ?? "", sedeId: s.sedeId,
      puede: efectivo !== null && motivo === null, sugerida: sugerida?.id === s.id, motivo,
    };
  });

  function motivoDeSala(s: SalaMotor): MotivoSala | null {
    const quien = efectivo ? (nombres.profesional[efectivo.p.id] ?? efectivo.p.nombre) : "";
    const enLaSede = efectivo?.tramos.filter((t) => t.sedeId === s.sedeId) ?? [];
    if (efectivo && enLaSede.length === 0) {
      return { codigo: "otra_sede", profesional: quien, sede: nombres.sede[efectivo.tramos[0]!.sedeId] ?? "" };
    }
    const exigido = servicio.equipamientoRequerido;
    if (exigido !== null && !s.equipamiento.some((e) => claveEquipamiento(e) === claveEquipamiento(exigido))) {
      return { codigo: "sin_equipamiento", equipamiento: exigido };
    }
    if (servicio.salaIds && !servicio.salaIds.includes(s.id)) return { codigo: "no_admite_el_tipo" };
    const finSalaMs = finMs + s.limpiezaMinutos * MS_POR_MINUTO;
    if (efectivo) {
      const fija = enLaSede.every((t) => t.salaId !== null && t.salaId !== s.id) ? enLaSede[0]!.salaId : null;
      if (fija) return { codigo: "fijada", profesional: quien, sala: nombres.sala[fija] ?? "" };
      const ajenas = (entrada.reservasSala?.[s.id] ?? []).filter((r) => r.profesionalId !== efectivo.p.id);
      if (reservadaParaOtro(ajenas, efectivo.p.id, inicioMs, finSalaMs)) {
        const reserva = primerCruce(ajenas, inicioMs, finSalaMs)!;
        return {
          codigo: "reservada", profesional: nombres.profesional[reserva.profesionalId] ?? "",
          desde: hora(reserva.startUtc), hasta: hora(reserva.endUtc),
        };
      }
    }
    const choque = primerCruce(entrada.ocupadoSala[s.id], inicioMs, finSalaMs);
    return choque ? { codigo: "ocupada", desde: hora(choque.startUtc), hasta: hora(choque.endUtc) } : null;
  }

  return {
    hora: {
      startUtc: new Date(inicioMs).toISOString(), endUtc: new Date(finMs).toISOString(), termina: hora(finMs), problema,
    },
    profesionales: evaluados.map(({ p, puede, motivo }) => ({
      id: p.id, nombre: nombres.profesional[p.id] ?? p.nombre,
      puede: !conProblema && puede,
      sugerido: sugerido?.profesional.id === p.id,
      motivo: conProblema ? null : motivo,
    })),
    sugerencia: sugerido
      ? { motivo: sugerido.motivo, origen: sugerido.motivo === "habitual" ? pedido.origenPreferido : null }
      : null,
    salas,
  };
}

/** Lo que el actor recibe: las opciones y, con una persona que puede leer, si le llegarían los mensajes de su cita. */
export type RespuestaDeOpciones = OpcionesDeHora & { mensajes: { impedimento: MotivoOmision | null } | null };

/**
 * Las opciones de una hora para este actor. `null` ⇒ el tipo de cita no existe
 * o está inactivo. Un profesional o un consultorio que el actor no ve, y una
 * persona que no puede leer, se ignoran: como si no hubieran venido.
 */
export async function opcionesDeHora(
  organizationId: string,
  actor: SessionContext,
  consulta: {
    startUtc: string; servicioId: string;
    profesionalId?: string | null; salaId?: string | null; contactId?: string | null;
    now?: Date;
  }
): Promise<RespuestaDeOpciones | null> {
  const now = consulta.now ?? new Date();
  const inicioMs = Date.parse(consulta.startUtc);
  const settings = await getSettings(organizationId);
  const dia = dayIsoInTz(new Date(inicioMs), settings.timezone);
  const rango = { from: addDaysISO(dia, -1), to: addDaysISO(dia, 1) };

  const [cargada, recursos, sedes, legible] = await Promise.all([
    cargarEntrada(organizationId, { servicioId: consulta.servicioId, fromISO: rango.from, toISO: rango.to, now, settings }),
    recursosParaCalendario(organizationId, actor, settings, rango),
    sedesDondeAgenda(actor),
    consulta.contactId ? contactoLegible(actor, consulta.contactId) : Promise.resolve(false),
  ]);
  if (cargada === null) return null;
  const { entrada, nombres } = cargada;
  const contactId = legible && consulta.contactId ? consulta.contactId : null;

  const aptos = profesionalesAptos(entrada.servicio, entrada.profesionales).map((p) => p.id);
  const anterior = await leerDoctorAnterior(organizationId, contactId, aptos);
  // `cualquiera`: el habitual solo gana los empates; aquí se muestran todos.
  const preferido = resolverPreferido({ pedidoId: null, habitualId: anterior?.id ?? null, aptos, cualquiera: true });

  const visibles = new Set(recursos.profesionales.map((p) => p.id));
  const salaIdsVisibles = entrada.salas.filter((s) => sedes === "todas" || sedes.includes(s.sedeId)).map((s) => s.id);
  const opciones = opcionesDelInstante(
    {
      ...entrada,
      preferidoId: preferido.preferidoId,
      motivoPreferido: preferido.motivo,
      soloPreferido: false,
      sedePreferidaId: null,
      semilla: semillaDeReparto(contactId, entrada.servicio.especialidadId),
    },
    {
      inicioMs,
      ahoraMs: now.getTime(),
      profesionalId: consulta.profesionalId && visibles.has(consulta.profesionalId) ? consulta.profesionalId : null,
      salaId: consulta.salaId && salaIdsVisibles.includes(consulta.salaId) ? consulta.salaId : null,
      salaIdsVisibles,
      sedes,
      nombres,
      maxDiasAdelante: settings.maxDaysAhead,
      origenPreferido: anterior?.origen ?? null,
    }
  );

  return {
    ...opciones,
    // Se decide con todos (quién es el único que atiende un tipo no depende de quién mira) y se enseñan los suyos.
    profesionales: opciones.profesionales.filter((p) => visibles.has(p.id)),
    mensajes: contactId ? { impedimento: await impedimentoDeMensajes(organizationId, contactId) } : null,
  };
}

/** El motivo con que la 070 omitiría un recordatorio de la cita que se está agendando, o `null` si le llegaría. */
async function impedimentoDeMensajes(organizationId: string, contactId: string): Promise<MotivoOmision | null> {
  const { contact } = schema;
  const [[persona], conversationId] = await Promise.all([
    getDb()
      .select({ canal: contact.channel, sinRecordatorios: contact.sinRecordatorios })
      .from(contact)
      .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId)))
      .limit(1),
    conversacionRealDe(organizationId, contactId),
  ]);
  if (!persona) return null;
  return impedimentoDeCita({
    sinRecordatorios: false, contactoSinRecordatorios: persona.sinRecordatorios, conversationId, canal: persona.canal,
  });
}
