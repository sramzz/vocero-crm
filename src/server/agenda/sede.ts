import { eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { BookingError } from "@/server/agenda/service";
import { tramoVigente } from "@/server/inbox/tramos";

/**
 * 070 — La sede de una cita. Es de la cita y no del contacto: el contacto puede
 * cambiar de sede después y la cita sigue donde se agendó.
 */

/** Las sedes que se ofrecen y se asignan: una retirada ya no. */
export async function sedesActivas(
  organizationId: string
): Promise<{ id: string; nombre: string; predeterminada: boolean }[]> {
  const { sede } = schema;
  return getDb()
    .select({ id: sede.id, nombre: sede.nombre, predeterminada: sede.predeterminada })
    .from(sede)
    .where(scoped(sede.organizationId, organizationId, isNull(sede.retiradaAt)))
    .orderBy(sede.nombre, sede.id);
}

/**
 * La sede explícita manda, y si no está activa no se cambia por otra en
 * silencio; sin ella, la del hilo, la del contacto o la predeterminada. Pura.
 */
export function elegirSede(input: {
  explicita: string | null | undefined;
  activas: string[];
  sedeDelHilo: string | null;
  sedeDelContacto: string | null;
  predeterminada: string | null;
}): string | null | "invalida" {
  if (input.explicita) {
    return input.activas.includes(input.explicita) ? input.explicita : "invalida";
  }
  const heredada = [input.sedeDelHilo, input.sedeDelContacto].find(
    (sede) => sede !== null && input.activas.includes(sede)
  );
  return heredada ?? input.predeterminada;
}

/** La sede con la que nace una cita; una explícita que no sirve la rechaza. */
export async function resolverSedeDeCita(input: {
  organizationId: string;
  explicita?: string | null;
  conversationId?: string | null;
  contactId: string;
}): Promise<string | null> {
  const { contact } = schema;
  const [activas, tramo, [cliente]] = await Promise.all([
    sedesActivas(input.organizationId),
    input.conversationId ? tramoVigente(input.organizationId, input.conversationId) : null,
    getDb()
      .select({ sedeId: contact.sedeId })
      .from(contact)
      .where(scoped(contact.organizationId, input.organizationId, eq(contact.id, input.contactId))),
  ]);
  const elegida = elegirSede({
    explicita: input.explicita,
    activas: activas.map((s) => s.id),
    sedeDelHilo: tramo?.sedeId ?? null,
    sedeDelContacto: cliente?.sedeId ?? null,
    predeterminada: activas.find((s) => s.predeterminada)?.id ?? null,
  });
  if (elegida === "invalida") throw new BookingError("invalid", "Sede no válida");
  return elegida;
}
