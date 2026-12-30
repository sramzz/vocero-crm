/**
 * 075 — Lo que el cerebro lee del catálogo (contrato § 1.1, plan § 11): las
 * agendas (los profesionales activos), los servicios activos y el habitual del
 * contacto. Va dentro de `booking` en `GET /api/bot/context`.
 *
 * Solo LEE. Con el modo por profesional apagado devuelve `null` y ni toca el
 * catálogo: el contexto de hoy no cambia ni una llave.
 */
import { eq, inArray } from "drizzle-orm";
import type {
  FranjaDto,
  ProfesionalDto,
  RecursosCalendario,
  SalaDto,
} from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { FranjaFechaDto } from "@/lib/disponibilidad-fechas";
import { perfilDelActor } from "@/server/agenda/profesionales/acceso";
import { leerFechas } from "@/server/agenda/profesionales/fechas";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { listarSalas } from "@/server/agenda/profesionales/salas";
import { listarServicios } from "@/server/agenda/profesionales/servicios";
import type { CalendarSettings } from "@/server/agenda/settings";
import { listarSedes } from "@/server/equipo/acceso";

export type AgendaEnContexto = { id: string; name: string; description: string };

export type ServicioEnContexto = {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  /** `false` ⇒ el cerebro no lo agenda: pasa la conversación al equipo. */
  bookable: boolean;
  /** Exactamente uno: el que se agenda cuando no está claro qué necesita la persona. */
  default: boolean;
  /** 077 — La que debe tener quien lo atiende; `null` ⇒ lo hace cualquiera. */
  especialidad: { id: string; name: string } | null;
};

export type CatalogoParaCerebro = {
  agendas: AgendaEnContexto[];
  servicios: ServicioEnContexto[];
  agendaHabitual: { id: string; name: string } | null;
};

/** 077 — De qué servicio son las horas que la conversación tiene ofrecidas. */
export type OfertaVigente = {
  servicio: { id: string; name: string; durationMinutes: number };
};

/**
 * PURA (077 · A2): el servicio de la oferta vigente, o `null` si no hay nada que
 * decir: no quedan horas por venir, la oferta no recuerda servicio (es de antes
 * de encender el modo) o ese servicio ya no está entre los activos (el cerebro
 * no debe volver a pedir uno que el CRM rechazaría).
 *
 * Todas las horas de una oferta son del mismo servicio: `replaceOffers`
 * reemplaza el conjunto entero.
 */
export function ofertaVigenteDe(
  ofertas: { startUtc: string; servicioId?: string | null }[],
  servicios: ServicioEnContexto[],
  ahora: Date
): OfertaVigente | null {
  const servicioId = ofertas.find(
    (o) => o.servicioId && Date.parse(o.startUtc) > ahora.getTime()
  )?.servicioId;
  const servicio = servicioId ? servicios.find((s) => s.id === servicioId) : undefined;
  if (!servicio) return null;
  return { servicio: { id: servicio.id, name: servicio.name, durationMinutes: servicio.durationMinutes } };
}

/**
 * PURA: las especialidades por nombre, unidas con «, »; si hay sedes, « · » y
 * las sedes unidas con «, ». Sin nada, `""`. Sin especialidades pero con sedes,
 * el separador queda por delante («· Poblado»): así una sede nunca se lee como
 * una especialidad.
 */
export function descripcionDeAgenda(especialidades: string[], sedes: string[]): string {
  const delante = especialidades.join(", ");
  if (sedes.length === 0) return delante;
  return `${delante} · ${sedes.join(", ")}`.trim();
}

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
 * Agendas, servicios y habitual para el cerebro, o `null` si el modo por
 * profesional no corre en esta organización. `settings` es opcional: quien ya
 * los leyó evita una consulta más.
 *
 * Solo salen los ACTIVOS y, de los servicios, los que el negocio no ocultó al
 * agente (079 AN2). El habitual es `null` si no hay o si ya no atiende
 * (el cerebro no debe ofrecer a quien no está en `agendas`).
 */
export async function catalogoParaCerebro(
  organizationId: string,
  contactId: string,
  settings?: CalendarSettings
): Promise<CatalogoParaCerebro | null> {
  if (!(await modoProfesional(organizationId, settings))) return null;

  const [profesionales, servicios, habitualId] = await Promise.all([
    listarProfesionales(organizationId, { incluirInactivos: false }),
    listarServicios(organizationId, { incluirInactivos: false }),
    leerHabitual(organizationId, contactId),
  ]);

  const habitual = habitualId ? profesionales.find((p) => p.id === habitualId) : undefined;
  return {
    agendas: profesionales.map((p) => ({
      id: p.id,
      name: p.nombre,
      description: descripcionDeAgenda(
        p.especialidades.map((e) => e.nombre),
        p.sedes.map((s) => s.nombre)
      ),
    })),
    servicios: servicios.filter((s) => !s.ocultoAlAgente).map((s) => ({
      id: s.id,
      name: s.nombre,
      description: s.descripcion?.trim() || null,
      durationMinutes: s.duracionMinutos,
      bookable: s.agendablePorAgente,
      default: s.predeterminado,
      especialidad: s.especialidad ? { id: s.especialidad.id, name: s.especialidad.nombre } : null,
    })),
    agendaHabitual: habitual ? { id: habitual.id, name: habitual.nombre } : null,
  };
}

/**
 * PURA — qué columnas recibe un actor (plan § 12, mockup A).
 *
 * - `sedes`: las sedes que el actor puede leer, o `"todas"`. Un profesional
 *   solo aparece si atiende en alguna (tiene ahí una franja o una fecha suelta
 *   por venir) y de él solo salen las franjas y fechas de esas sedes; solo
 *   salen las salas de esas sedes. Un profesional sin nada cargado solo lo ven
 *   quienes leen todas las sedes.
 * - `soloPerfilId`: el rol `profesional` recibe únicamente su propio perfil,
 *   sin salas. `null` (cuenta sin perfil activo) no recibe nada; `undefined`
 *   no restringe.
 */
export function armarRecursos(entrada: {
  profesionales: ProfesionalDto[];
  salas: SalaDto[];
  franjas: (FranjaDto & { profesionalId: string })[];
  /** 078 — Las fechas sueltas del rango pedido. */
  fechas: FranjaFechaDto[];
  sedes: "todas" | string[];
  soloPerfilId: string | null | undefined;
  avisosAutomaticos: boolean;
  /** 080 — El actor agenda desde la semana. */
  puedoAgendar: boolean;
}): RecursosCalendario {
  const { sedes, soloPerfilId } = entrada;
  const veSede = (sedeId: string) => sedes === "todas" || sedes.includes(sedeId);
  const soloPerfil = soloPerfilId !== undefined;

  const profesionales = entrada.profesionales.filter((p) => {
    if (soloPerfil) return p.id === soloPerfilId;
    return sedes === "todas" || p.sedes.some((s) => veSede(s.id));
  });
  const visibles = new Set(profesionales.map((p) => p.id));

  return {
    modoProfesional: true,
    profesionales: profesionales.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      especialidades: p.especialidades.map((e) => e.nombre).join(", "),
    })),
    salas: soloPerfil
      ? []
      : entrada.salas
          .filter((s) => veSede(s.sedeId))
          .map((s) => ({ id: s.id, nombre: s.nombre, sedeId: s.sedeId, sedeNombre: s.sedeNombre })),
    franjas: entrada.franjas
      .filter((f) => visibles.has(f.profesionalId) && (soloPerfil || veSede(f.sedeId)))
      .map((f) => ({
        profesionalId: f.profesionalId, sedeId: f.sedeId, dia: f.dia, inicio: f.inicio, fin: f.fin,
      })),
    fechas: entrada.fechas
      .filter((f) => visibles.has(f.profesionalId) && (soloPerfil || veSede(f.sedeId)))
      .map((f) => ({
        profesionalId: f.profesionalId, sedeId: f.sedeId, fecha: f.fecha, inicio: f.inicio, fin: f.fin, salaId: f.salaId,
      })),
    avisosAutomaticos: entrada.avisosAutomaticos,
    puedoAgendar: entrada.puedoAgendar,
  };
}

/**
 * Qué sedes ve el actor en el calendario lo dice su política (`sedes.leer` /
 * `tramo.leer`), la misma que ya limita las citas. El rol `profesional` no se
 * limita por sede: solo recibe su perfil.
 */
export async function sedesDelCalendario(actor: SessionContext): Promise<"todas" | string[]> {
  return esSoloProfesional(actor.role)
    || actor.politica["tramo.leer"] === "organizacion" || actor.politica["sedes.leer"] === "organizacion"
    ? "todas"
    : (await listarSedes(actor)).map((s) => s.id);
}

/**
 * Lo que la vista Día por recurso necesita junto a las citas: profesionales
 * activos, salas activas, todas las franjas, las fechas sueltas de `rango` (días
 * ISO en la zona de la agenda, los dos incluidos) y `avisosAutomaticos` (los ajustes
 * de la organización: quien no es propietario no puede leer
 * `GET /api/calendar/settings`). Se llama solo con el modo por profesional
 * encendido (la ruta lo decide).
 *
 * Qué sedes lee el actor lo dice `sedesDelCalendario`. El rol `profesional`
 * recibe solo su perfil. `puedoAgendar` (080): tiene `agenda.agendar`.
 */
export async function recursosParaCalendario(
  organizationId: string,
  actor: SessionContext,
  settings: Pick<CalendarSettings, "avisosAutomaticos">,
  rango: { from: string; to: string }
): Promise<RecursosCalendario> {
  const soloProfesional = esSoloProfesional(actor.role);
  const perfil = soloProfesional ? await perfilDelActor(actor) : undefined;

  const [profesionales, salas] = await Promise.all([
    listarProfesionales(organizationId, { incluirInactivos: false }),
    soloProfesional ? Promise.resolve([] as SalaDto[]) : listarSalas(organizationId, { incluirInactivas: false }),
  ]);

  const sedes = await sedesDelCalendario(actor);

  const { franjaProfesional } = schema;
  const ids = profesionales.map((p) => p.id);
  const franjas = ids.length === 0 ? [] : await getDb()
    .select({
      profesionalId: franjaProfesional.profesionalId,
      sedeId: franjaProfesional.sedeId,
      dia: franjaProfesional.dia,
      inicio: franjaProfesional.inicio,
      fin: franjaProfesional.fin,
      servicioIds: franjaProfesional.servicioIds,
    })
    .from(franjaProfesional)
    .where(scoped(franjaProfesional.organizationId, organizationId, inArray(franjaProfesional.profesionalId, ids)))
    .orderBy(franjaProfesional.inicio);
  const fechas = ids.length === 0 ? [] : await leerFechas(organizationId, { desde: rango.from, hasta: rango.to });

  return armarRecursos({
    profesionales,
    salas,
    franjas,
    fechas,
    sedes,
    soloPerfilId: soloProfesional ? (perfil?.id ?? null) : undefined,
    avisosAutomaticos: settings.avisosAutomaticos === true,
    puedoAgendar: !soloProfesional && actor.politica["agenda.agendar"] !== undefined,
  });
}
