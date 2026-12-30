/**
 * 080 — La ocupación de una semana (plan § 6.4, contrato § 2): en qué tramos
 * atiende cada profesional, resueltos por fecha, y qué tiempo está ocupado.
 *
 * SIN DATOS DE NADIE: ni nombres, ni teléfonos, ni ids de citas, ni tipos.
 * Puede traer tiempo de la cita de un profesional compartido en una sede que el
 * actor no ve: la pantalla solo lo resta de lo libre.
 *
 * `armarOcupacion` es pura.
 */
import type { SessionContext } from "@/lib/auth/session";
import { addDaysISO, dayIsoInTz, eachDateInRange, timeInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { cargarAgenda, type AgendaCargada } from "@/server/agenda/profesionales/carga";
import { recursosParaCalendario, sedesDelCalendario } from "@/server/agenda/profesionales/contexto";
import { ventanasDelDia, type IntervaloUtc } from "@/server/agenda/profesionales/motor";
import { getSettings } from "@/server/agenda/settings";

export type OcupacionSemana = {
  timezone: string;
  pasoMinutos: number;
  /** Nada se agenda antes de este instante (ahora + aviso mínimo). */
  desdeUtc: string;
  /** Último día agendable, en la zona del negocio. */
  hastaDia: string;
  /** `salaId`: el consultorio fijo de una fecha suelta (078), que durante ese tramo no sirve a nadie más. */
  ventanas: { profesionalId: string; sedeId: string; dia: string; inicio: string; fin: string; salaId: string | null }[];
  ocupado: {
    profesionales: Record<string, IntervaloUtc[]>;
    /** Con la limpieza ya sumada al final. */
    salas: Record<string, IntervaloUtc[]>;
    /** Bloqueos generales: ocupan a todos. */
    cierres: IntervaloUtc[];
  };
};

/** PURA. Solo salen los profesionales y las salas de las listas, y los tramos de las sedes que el actor ve. */
export function armarOcupacion(entrada: {
  agenda: AgendaCargada["agenda"];
  fromISO: string;
  toISO: string;
  profesionalIds: string[];
  salaIds: string[];
  sedes: "todas" | string[];
  ahoraMs: number;
  maxDiasAdelante: number;
}): OcupacionSemana {
  const { agenda, fromISO, toISO, profesionalIds, salaIds, sedes } = entrada;
  const { timezone } = agenda;
  const hora = (ms: number) => timeInTz(new Date(ms).toISOString(), timezone);

  const ventanas = eachDateInRange(fromISO, toISO).flatMap((dia) =>
    profesionalIds.flatMap((profesionalId) =>
      ventanasDelDia({
        diaISO: dia, timezone, servicioId: null, horarioNegocio: agenda.horarioNegocio,
        franjas: agenda.franjas.filter((f) => f.profesionalId === profesionalId),
      })
        .filter((t) => sedes === "todas" || sedes.includes(t.sedeId))
        .sort((a, b) => a.desdeMs - b.desdeMs)
        .map((t) => ({ profesionalId, sedeId: t.sedeId, dia, inicio: hora(t.desdeMs), fin: hora(t.hastaMs), salaId: t.salaId }))
    )
  );

  const desdeMs = zonedWallClockToUtc(fromISO, "00:00", timezone)?.getTime() ?? -Infinity;
  const hastaMs = zonedWallClockToUtc(addDaysISO(toISO, 1), "00:00", timezone)?.getTime() ?? Infinity;
  // Se copian solo los dos instantes: lo que traiga de más un intervalo no sale de aquí.
  const recortar = (intervalos: IntervaloUtc[] | undefined): IntervaloUtc[] =>
    (intervalos ?? []).flatMap(({ startUtc, endUtc }) => {
      const inicio = Math.max(Date.parse(startUtc), desdeMs);
      const fin = Math.min(Date.parse(endUtc), hastaMs);
      return inicio < fin ? [{ startUtc: new Date(inicio).toISOString(), endUtc: new Date(fin).toISOString() }] : [];
    });
  const soloDe = (ids: string[], mapa: Record<string, IntervaloUtc[]>) =>
    Object.fromEntries(ids.map((id) => [id, recortar(mapa[id])] as const).filter(([, lista]) => lista.length > 0));

  return {
    timezone,
    pasoMinutos: agenda.pasoMinutos,
    desdeUtc: new Date(agenda.minInicioMs).toISOString(),
    hastaDia: addDaysISO(dayIsoInTz(new Date(entrada.ahoraMs), timezone), entrada.maxDiasAdelante),
    ventanas,
    ocupado: {
      profesionales: soloDe(profesionalIds, agenda.ocupadoProfesional),
      salas: soloDe(salaIds, agenda.ocupadoSala),
      cierres: recortar(agenda.cierres),
    },
  };
}

/** La ocupación que ve el actor: los mismos profesionales y salas que `recursos` de `GET /api/bookings`. */
export async function ocupacionDeLaSemana(
  organizationId: string,
  actor: SessionContext,
  rango: { fromISO: string; toISO: string; now?: Date }
): Promise<OcupacionSemana> {
  const now = rango.now ?? new Date();
  const settings = await getSettings(organizationId);
  const [recursos, sedes, { agenda }] = await Promise.all([
    recursosParaCalendario(organizationId, actor, settings, { from: rango.fromISO, to: rango.toISO }),
    sedesDelCalendario(actor),
    cargarAgenda(organizationId, { fromISO: rango.fromISO, toISO: rango.toISO, now, settings }),
  ]);
  return armarOcupacion({
    agenda, fromISO: rango.fromISO, toISO: rango.toISO, sedes,
    profesionalIds: recursos.profesionales.map((p) => p.id),
    salaIds: recursos.salas.map((s) => s.id),
    ahoraMs: now.getTime(), maxDiasAdelante: settings.maxDaysAhead,
  });
}
