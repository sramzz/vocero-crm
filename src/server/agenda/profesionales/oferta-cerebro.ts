/**
 * 075 — Las horas de un `409` para el cerebro (contrato § 1.3).
 *
 * La oferta que el servicio guarda recuerda profesional, servicio y sede de
 * cada hora (`OfferedSlot`), pero eso es interno: el cerebro lee
 * `{ startUtc, label }` y, con el modo por profesional, además `agenda` y
 * `lugar` — los mismos nombres que en `GET /api/bot/availability`. Esta
 * traducción es la única puerta: sin ella, el `409` de hoy mostraría
 * `profesionalId`, `servicioId` y `sedeId` (con valor `null` incluso con el
 * modo apagado).
 */
import { inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { OfferedSlot } from "@/server/agenda/offers";
import { modoProfesional } from "@/server/agenda/profesionales/modo";

export type HoraParaCerebro = {
  startUtc: string;
  label: string;
  /** Solo con el modo por profesional y si se pudo leer a quién es. */
  agenda?: { id: string; name: string };
  /** Solo con el modo por profesional y si se pudo leer dónde es. */
  lugar?: { name: string; address: string | null; mapsUrl: string | null };
};

/**
 * Con el modo apagado, o con una oferta de antes de encenderlo (sin
 * profesional), la hora es la de siempre: `startUtc` y `label`. Un fallo al
 * leer nombres no esconde la re-oferta: las horas salen sin `agenda` ni `lugar`.
 */
export async function ofertaParaCerebro(
  organizationId: string,
  slots: OfferedSlot[]
): Promise<HoraParaCerebro[]> {
  const simples = slots.map(({ startUtc, label }) => ({ startUtc, label }));
  if (!slots.some((s) => s.profesionalId)) return simples;

  try {
    if (!(await modoProfesional(organizationId))) return simples;
    const profesionalIds = [...new Set(slots.flatMap((s) => (s.profesionalId ? [s.profesionalId] : [])))];
    const sedeIds = [...new Set(slots.flatMap((s) => (s.sedeId ? [s.sedeId] : [])))];
    const { profesional, sede } = schema;
    const db = getDb();
    const [profesionales, sedes] = await Promise.all([
      db
        .select({ id: profesional.id, nombre: profesional.nombre })
        .from(profesional)
        .where(scoped(profesional.organizationId, organizationId, inArray(profesional.id, profesionalIds))),
      sedeIds.length === 0
        ? Promise.resolve([] as { id: string; nombre: string; direccion: string | null; mapsUrl: string | null }[])
        : db
            .select({ id: sede.id, nombre: sede.nombre, direccion: sede.direccion, mapsUrl: sede.mapsUrl })
            .from(sede)
            .where(scoped(sede.organizationId, organizationId, inArray(sede.id, sedeIds))),
    ]);
    const nombres = new Map(profesionales.map((p) => [p.id, p.nombre]));
    const lugares = new Map(sedes.map((s) => [s.id, s]));
    return slots.map((s) => {
      const nombre = s.profesionalId ? nombres.get(s.profesionalId) : undefined;
      const lugar = s.sedeId ? lugares.get(s.sedeId) : undefined;
      return {
        startUtc: s.startUtc,
        label: s.label,
        ...(s.profesionalId && nombre !== undefined ? { agenda: { id: s.profesionalId, name: nombre } } : {}),
        ...(lugar ? { lugar: { name: lugar.nombre, address: lugar.direccion ?? null, mapsUrl: lugar.mapsUrl ?? null } } : {}),
      };
    });
  } catch (err) {
    console.warn(
      `[agenda] no pude leer los nombres de las horas del 409 para el cerebro: ${err instanceof Error ? err.name : typeof err}`
    );
    return simples;
  }
}
