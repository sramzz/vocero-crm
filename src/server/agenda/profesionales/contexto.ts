/**
 * 075 — Lo que el cerebro lee del catálogo (contrato § 1.1, plan § 11): las
 * agendas (los profesionales activos), los servicios activos y el habitual del
 * contacto. Va dentro de `booking` en `GET /api/bot/context`.
 *
 * Solo LEE. Con el modo por profesional apagado devuelve `null` y ni toca el
 * catálogo: el contexto de hoy no cambia ni una llave.
 */
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { listarProfesionales } from "@/server/agenda/profesionales/profesionales";
import { listarServicios } from "@/server/agenda/profesionales/servicios";
import type { CalendarSettings } from "@/server/agenda/settings";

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
};

export type CatalogoParaCerebro = {
  agendas: AgendaEnContexto[];
  servicios: ServicioEnContexto[];
  agendaHabitual: { id: string; name: string } | null;
};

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
 * Solo salen los ACTIVOS. El habitual es `null` si no hay o si ya no atiende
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
    servicios: servicios.map((s) => ({
      id: s.id,
      name: s.nombre,
      description: s.descripcion?.trim() || null,
      durationMinutes: s.duracionMinutos,
      bookable: s.agendablePorAgente,
      default: s.predeterminado,
    })),
    agendaHabitual: habitual ? { id: habitual.id, name: habitual.nombre } : null,
  };
}
