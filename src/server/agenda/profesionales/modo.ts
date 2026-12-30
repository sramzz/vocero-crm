/**
 * 075 — El modo «Agendar por doctor» (plan § 4): cuándo corre el motor por
 * profesional en una organización y qué falta para poder encenderlo.
 *
 * Son dos interruptores distintos: la bandera de despliegue `PROFESIONALES`
 * (que las pantallas existan) y el ajuste de la organización
 * `agendarPorProfesional` (que el motor cambie). Con la bandera apagada el
 * ajuste se ignora: la agenda es la de siempre.
 */
import { eq, gte, inArray, sql } from "drizzle-orm";
import { LIMITES_075 } from "@/lib/agenda-profesionales";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dayIsoInTz } from "@/lib/time/slots";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";

/**
 * Las dos restricciones de exclusión de la migración 0047 (M5). Se buscan en el
 * catálogo del sistema (`pg_constraint`), que no tiene tenant: no hay
 * `organization_id` que filtrar.
 */
const RESTRICCIONES = ["booking_profesional_sin_cruce_ex", "booking_sala_sin_cruce_ex"] as const;

/** ¿Corre el motor por profesional en esta organización? */
export async function modoProfesional(organizationId: string, settings?: CalendarSettings): Promise<boolean> {
  if (!profesionalesEnabled()) return false;
  return (settings ?? (await getSettings(organizationId))).agendarPorProfesional;
}

/** ¿Existen en la base las dos restricciones de exclusión de la migración 0047? */
export async function restriccionesListas(): Promise<boolean> {
  const filas = await getDb().execute(
    sql`select count(*)::int as n from pg_constraint where conname in (${sql.join(
      RESTRICCIONES.map((nombre) => sql`${nombre}`),
      sql`, `
    )})`
  );
  // El controlador entrega `n` como número (por el `::int`); `Number` también
  // entiende el texto «2» por si algún día se quita el cast.
  return Number((filas as unknown as { n?: unknown }[])[0]?.n) === RESTRICCIONES.length;
}

/**
 * Lo que falta para poder encender el interruptor, en frases listas para
 * mostrar bajo él (palabras neutras: la ruta las devuelve tal cual). Vacío ⇒
 * se puede encender.
 */
export async function requisitosDelModo(organizationId: string): Promise<string[]> {
  const db = getDb();
  const faltan: string[] = [];

  if (!(await restriccionesListas())) {
    faltan.push("La base de datos no tiene las restricciones de la agenda por profesional. Revisa el arranque de la app.");
  }

  // «Profesional activo con horario»: al menos uno activo con alguna
  // franja semanal o alguna fecha suelta por venir (078).
  const { profesional, franjaProfesional, franjaFecha, sala, servicio } = schema;
  const activos = await db
    .select({ id: profesional.id })
    .from(profesional)
    .where(scoped(profesional.organizationId, organizationId, eq(profesional.activo, true)))
    .limit(LIMITES_075.porCatalogo);
  let conHorario = false;
  if (activos.length > 0) {
    const ids = activos.map((p) => p.id);
    const franjas = await db
      .select({ id: franjaProfesional.id })
      .from(franjaProfesional)
      .where(
        scoped(
          franjaProfesional.organizationId,
          organizationId,
          inArray(franjaProfesional.profesionalId, ids)
        )
      )
      .limit(1);
    conHorario = franjas.length > 0;
    if (!conHorario) {
      const { timezone } = await getSettings(organizationId);
      const fechas = await db
        .select({ id: franjaFecha.id })
        .from(franjaFecha)
        .where(
          scoped(
            franjaFecha.organizationId,
            organizationId,
            inArray(franjaFecha.profesionalId, ids),
            gte(franjaFecha.fecha, dayIsoInTz(new Date(), timezone))
          )
        )
        .limit(1);
      conHorario = fechas.length > 0;
    }
  }
  if (!conHorario) faltan.push("Falta un profesional activo con horario.");

  const salas = await db
    .select({ id: sala.id })
    .from(sala)
    .where(scoped(sala.organizationId, organizationId, eq(sala.activa, true)))
    .limit(1);
  if (salas.length === 0) faltan.push("Falta una sala activa.");

  const porDefecto = await db
    .select({ id: servicio.id })
    .from(servicio)
    .where(scoped(servicio.organizationId, organizationId, eq(servicio.predeterminado, true), eq(servicio.activo, true)))
    .limit(1);
  if (porDefecto.length === 0) faltan.push("Falta marcar el servicio que se agenda por defecto.");

  return faltan;
}
