/**
 * 075 — La fachada del motor (plan § 5 «Quién es el preferido» y «Carga y
 * fachada»): lo que el resto de la app llama para saber qué horas hay y con
 * quién. Solo LEE: no escribe nada en la base.
 *
 * `resolverPreferido` es pura. `huecosProfesional` carga la entrada, decide el
 * preferido y la sede, corre el motor y le pone a cada hora su etiqueta y los
 * nombres. `buscarHueco` recalcula una hora exacta (se llama AL CONFIRMAR).
 */
import { eq } from "drizzle-orm";
import type { MotivoOferta, OrigenAnterior } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addDaysISO, esDiaDelCalendario, labelInTz, normalizarVentana, todayInTz } from "@/lib/time/slots";
import type { AvailableSlot } from "@/server/agenda/availability";
import { cargarEntrada } from "@/server/agenda/profesionales/carga";
import { doctorAnterior, leerCitasConDoctor } from "@/server/agenda/profesionales/habitual";
import { calcularHuecos, profesionalesAptos } from "@/server/agenda/profesionales/motor";
import { semillaDeReparto } from "@/server/agenda/profesionales/reparto";
import { resolverSedeDeCita } from "@/server/agenda/sede";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";

/**
 * Quién es el preferido de una consulta (regla M2). Pura.
 *
 * | Caso | Resultado |
 * |---|---|
 * | `pedidoId` y está en `aptos` | el pedido, `"pedido"`, `solo: true` (aunque `cualquiera`) |
 * | `pedidoId` y no está en `aptos` | `pedidoNoApto: true`; quien llama responde sin horas |
 * | sin pedido, `habitualId` en `aptos`, `cualquiera: false` | el habitual, `"habitual"`, `solo: true` |
 * | sin pedido, `habitualId` en `aptos`, `cualquiera: true` | el habitual, `"habitual"`, `solo: false` (gana los empates) |
 * | lo demás | sin preferido |
 */
export function resolverPreferido(input: {
  pedidoId: string | null;      // el que la persona pidió
  habitualId: string | null;    // contact.profesional_habitual_id
  aptos: string[];              // ids de profesionales activos que hacen el servicio
  cualquiera: boolean;          // la persona quiere algo antes: abre a los demás
}): { preferidoId: string | null; motivo: "pedido" | "habitual" | null; solo: boolean; pedidoNoApto: boolean } {
  const { pedidoId, habitualId, aptos, cualquiera } = input;
  if (pedidoId) {
    if (aptos.includes(pedidoId)) return { preferidoId: pedidoId, motivo: "pedido", solo: true, pedidoNoApto: false };
    // No se cambia al pedido por el habitual en silencio.
    return { preferidoId: null, motivo: null, solo: false, pedidoNoApto: true };
  }
  if (habitualId && aptos.includes(habitualId)) {
    return { preferidoId: habitualId, motivo: "habitual", solo: !cualquiera, pedidoNoApto: false };
  }
  return { preferidoId: null, motivo: null, solo: false, pedidoNoApto: false };
}

export type HuecoProfesional = AvailableSlot & {   // AvailableSlot = { startUtc, endUtc, label }
  profesional: { id: string; nombre: string };
  sede: { id: string; nombre: string };
  salaId: string;
  /** 080 — La misma sala, con su nombre. */
  sala: { id: string; nombre: string };
  motivo: MotivoOferta;
};

export type ConsultaProfesional = {
  servicioId: string;
  profesionalId?: string | null;       // el pedido
  /** 080 — Solo horas en esta sala. No se valida aquí: con una que no existe no hay horas. */
  salaId?: string | null;
  contactId?: string | null;           // para leer el habitual y la sede
  conversationId?: string | null;      // para la sede del hilo
  sedeId?: string | null;              // sede elegida a mano
  cualquierProfesional?: boolean;
  fromISO?: string; toISO?: string;
  excludeBookingId?: string;
  duracionMinutos?: number;
  /**
   * Es la consulta de quien CONFIRMA un instante (`buscarHueco`): la sede
   * preferida se decide hora por hora y nunca descarta una hora (O1).
   */
  confirmando?: boolean;
  now?: Date; settings?: CalendarSettings;
};

async function leerHabitual(organizationId: string, contactId: string): Promise<string | null> {
  const { contact } = schema;
  const [fila] = await getDb()
    .select({ profesionalHabitualId: contact.profesionalHabitualId })
    .from(contact)
    .where(scoped(contact.organizationId, organizationId, eq(contact.id, contactId)))
    .limit(1);
  return fila?.profesionalHabitualId ?? null;
}

/**
 * 079 — El doctor anterior de una persona entre los que atienden el servicio
 * (`doctorAnterior`), leído de la base; `null` sin persona. Sus citas solo se
 * leen si su habitual no sirve.
 */
export async function leerDoctorAnterior(
  organizationId: string,
  contactId: string | null | undefined,
  aptos: string[]
): Promise<{ id: string; origen: OrigenAnterior } | null> {
  if (!contactId) return null;
  const habitualId = await leerHabitual(organizationId, contactId);
  const citas = habitualId && aptos.includes(habitualId) ? [] : await leerCitasConDoctor(organizationId, contactId);
  return doctorAnterior({ habitualId, aptos, citas });
}

/**
 * Las horas que se pueden ofrecer, con quién y dónde. Ventana por defecto,
 * igual que `computeAvailability`: de hoy a `hoy + settings.maxDaysAhead`.
 * Sede preferida: `c.sedeId`, o la que devuelva `resolverSedeDeCita` cuando
 * hay `contactId`.
 *
 * 079 — Con `contactId`, el habitual es su doctor anterior: el guardado o, si
 * no hay uno que atienda el servicio, el de su última cita (`preferido.origen`
 * dice cuál; `null` cuando es el pedido). Y la persona es la semilla de las
 * reglas de reparto: ve siempre al mismo primero.
 *
 * `motivoVacio`: `"servicio_invalido"` (no existe o está inactivo) o
 * `"profesional_no_apto"` (el pedido no hace ese servicio); `null` si no hay
 * nada que explicar. («servicio_solo_personal» lo decide la ruta del cerebro.)
 */
export async function huecosProfesional(organizationId: string, c: ConsultaProfesional): Promise<{
  huecos: HuecoProfesional[];
  preferido: { id: string; nombre: string; motivo: "pedido" | "habitual"; origen: OrigenAnterior | null } | null;
  motivoVacio: string | null;
}> {
  const settings = c.settings ?? (await getSettings(organizationId));
  const now = c.now ?? new Date();
  // 075 R5: un día que no existe («2027-13-45») cuenta como ausente y una
  // ventana desmedida se recorta; una sola validación para ruta y motor.
  const { fromISO, toISO } = normalizarVentana({
    fromISO: c.fromISO, toISO: c.toISO, hoyISO: todayInTz(now, settings.timezone), maxDaysAhead: settings.maxDaysAhead,
  });

  const cargada = await cargarEntrada(organizationId, {
    servicioId: c.servicioId, fromISO, toISO, now, settings, excludeBookingId: c.excludeBookingId,
  });
  if (cargada === null) return { huecos: [], preferido: null, motivoVacio: "servicio_invalido" };
  const { entrada, nombres } = cargada;

  const aptos = profesionalesAptos(entrada.servicio, entrada.profesionales).map((p) => p.id);
  const anterior = await leerDoctorAnterior(organizationId, c.contactId, aptos);
  const preferido = resolverPreferido({
    pedidoId: c.profesionalId ?? null, habitualId: anterior?.id ?? null, aptos, cualquiera: c.cualquierProfesional === true,
  });
  if (preferido.pedidoNoApto) return { huecos: [], preferido: null, motivoVacio: "profesional_no_apto" };

  const sedePreferidaId = c.contactId
    ? await resolverSedeDeCita({
        organizationId, explicita: c.sedeId ?? null, conversationId: c.conversationId ?? null, contactId: c.contactId,
      })
    : (c.sedeId ?? null);

  const huecos = calcularHuecos({
    ...entrada,
    preferidoId: preferido.preferidoId,
    motivoPreferido: preferido.motivo,
    soloPreferido: preferido.solo,
    sedePreferidaId,
    sedePreferidaPorHora: c.confirmando === true,
    duracionMinutos: c.duracionMinutos,
    semilla: semillaDeReparto(c.contactId, entrada.servicio.especialidadId),
    salaPedidaId: c.salaId ?? null,
  });

  return {
    huecos: huecos.map((h) => ({
      startUtc: h.startUtc,
      endUtc: h.endUtc,
      label: labelInTz(h.startUtc, settings.timezone),
      profesional: { id: h.profesionalId, nombre: nombres.profesional[h.profesionalId] ?? "" },
      sede: { id: h.sedeId, nombre: nombres.sede[h.sedeId] ?? "" },
      salaId: h.salaId,
      sala: { id: h.salaId, nombre: nombres.sala[h.salaId] ?? "" },
      motivo: h.motivo,
    })),
    preferido: preferido.preferidoId !== null && preferido.motivo !== null
      ? {
          id: preferido.preferidoId,
          nombre: nombres.profesional[preferido.preferidoId] ?? "",
          motivo: preferido.motivo,
          origen: preferido.motivo === "habitual" ? (anterior?.origen ?? null) : null,
        }
      : null,
    motivoVacio: null,
  };
}

/**
 * El hueco exacto de un instante, o null (también si el instante no es
 * agendable: fuera del calendario). Recalcula el día local ±1, compara
 * por epoch y, si viene `profesionalId`, exige que sea de ese profesional (no
 * se le cambia de doctor en silencio). Se llama AL CONFIRMAR, nunca al ofrecer.
 *
 * Con `profesionalId` se pide `cualquierProfesional: true`, para que el filtro
 * «solo el habitual» no esconda al pedido.
 *
 * Propiedad (O1): toda hora que `huecosProfesional` devuelve para una consulta
 * es confirmable aquí con los mismos criterios, sea cual sea la ventana con
 * que se pidió. La sede preferida solo desempata entre sedes con hueco a esa
 * hora; no descarta ninguna (por eso `confirmando`).
 */
export async function buscarHueco(organizationId: string, whenISO: string, c: ConsultaProfesional): Promise<HuecoProfesional | null> {
  const objetivo = Date.parse(whenISO);
  if (Number.isNaN(objetivo)) return null;

  const settings = c.settings ?? (await getSettings(organizationId));
  const dia = todayInTz(new Date(objetivo), settings.timezone);
  // Un instante que Date entiende pero que cae fuera del calendario de cuatro
  // cifras no es agendable: nunca hay hueco (igual que con el modo apagado).
  if (!esDiaDelCalendario(dia)) return null;
  const { huecos } = await huecosProfesional(organizationId, {
    ...c,
    settings,
    fromISO: addDaysISO(dia, -1),
    toISO: addDaysISO(dia, 1),
    cualquierProfesional: c.profesionalId ? true : c.cualquierProfesional,
    confirmando: true,
  });
  return huecos.find((h) =>
    Date.parse(h.startUtc) === objetivo && (!c.profesionalId || h.profesional.id === c.profesionalId)
  ) ?? null;
}
