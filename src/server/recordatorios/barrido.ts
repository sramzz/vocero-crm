/**
 * 070 — El barrido de recordatorios (plan §1, ADR-003): de las citas, los
 * ajustes y el reloj deriva qué toca a la hora `ahora` y lo pasa por `envio.ts`.
 *
 * Repetirlo no duplica nada: lo ya intentado está en `envio_cita`, y su clave
 * única deja pasar a uno solo aunque dos barridos se crucen.
 */
import { asc, eq, gt, inArray, lt, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { leerAjustesRecordatorios, plantillaLista } from "./ajustes";
import { enviarRecordatorio, registrarOmision } from "./envio";
import { planificarRecordatorios } from "./planificar";
import type { ResultadoEnvio } from "./tipos";

/** Cuánto puede una fila seguir `enviando` antes de darla por sin confirmar. */
export const LEASE_ENVIO_MS = 600_000;
/** Tope de envíos de un barrido, entre todas las organizaciones; el resto sale en el siguiente. */
export const MAX_ENVIOS_POR_BARRIDO = 50;

export type ResumenBarrido = {
  /** Con los recordatorios encendidos y la plantilla lista. */
  organizaciones: number;
  enviados: number;
  omitidos: number;
  fallidos: number;
  /** Incluye las filas `enviando` que este barrido dio por sin confirmar. */
  inciertos: number;
  reintentar: number;
};

/** En qué cuenta cae cada desenlace; lo que otro ya reclamó no es de este barrido. */
const CUENTA: Partial<Record<ResultadoEnvio["estado"], keyof ResumenBarrido>> = {
  enviado: "enviados",
  omitido: "omitidos",
  fallido: "fallidos",
  incierto: "inciertos",
  reintentar: "reintentar",
};

/** Un fallo no detiene el barrido. Solo IDs y el nombre del error: el mensaje puede traer datos del paciente. */
function avisarFallo(donde: string, err: unknown) {
  const nombre = err instanceof Error ? err.name : typeof err;
  console.error(`[recordatorios] ${donde}: falló (${nombre})`);
}

/**
 * Una fila que sigue `enviando` pasado el lease quedó de un proceso que murió
 * entre reclamar y anotar: pudo haber salido, así que queda `incierto` y no se
 * repite.
 */
async function cerrarSinConfirmar(organizationId: string, ahora: Date, resumen: ResumenBarrido) {
  const { envioCita } = schema;
  const vencidas = await getDb()
    .update(envioCita)
    .set({ estado: "incierto", motivo: "sin_confirmacion", updatedAt: new Date() })
    .where(
      scoped(
        envioCita.organizationId,
        organizationId,
        eq(envioCita.estado, "enviando"),
        lt(envioCita.updatedAt, new Date(ahora.getTime() - LEASE_ENVIO_MS))
      )
    )
    .returning({ id: envioCita.id });
  resumen.inciertos += vencidas.length;
}

/**
 * Las citas reales que aún no empiezan y caben en la antelación más larga (un
 * rango sobre `booking_org_when_idx`), las próximas primero, con los
 * recordatorios que ya se intentaron.
 */
async function leerCandidatas(organizationId: string, ahora: Date, hasta: Date) {
  const { booking, contact, envioCita } = schema;
  const citas = await getDb()
    .select({
      id: booking.id,
      scheduledAt: booking.scheduledAt,
      horarioFijadoAt: booking.horarioFijadoAt,
      sinRecordatorios: booking.sinRecordatorios,
      contactoSinRecordatorios: contact.sinRecordatorios,
      canal: contact.channel,
      conversationId: booking.conversationId,
    })
    .from(booking)
    .innerJoin(contact, scoped(contact.organizationId, organizationId, eq(contact.id, booking.contactId)))
    .where(
      scoped(
        booking.organizationId,
        organizationId,
        eq(booking.kind, "session"),
        eq(booking.status, "agendada"),
        eq(booking.isTest, false),
        gt(booking.scheduledAt, ahora),
        lte(booking.scheduledAt, hasta)
      )
    )
    .orderBy(asc(booking.scheduledAt));
  if (citas.length === 0) return { citas, envios: [] };
  const envios = await getDb()
    .select({
      bookingId: envioCita.bookingId,
      minutosAntes: envioCita.minutosAntes,
      horario: envioCita.horario,
      estado: envioCita.estado,
    })
    .from(envioCita)
    .where(
      scoped(
        envioCita.organizationId,
        organizationId,
        eq(envioCita.tipo, "recordatorio"),
        inArray(envioCita.bookingId, citas.map((c) => c.id))
      )
    );
  return { citas, envios };
}

async function barrerOrganizacion(
  organizationId: string,
  ahora: Date,
  resumen: ResumenBarrido,
  cupo: { envios: number },
  transcurrido: () => number
) {
  const ajustes = await leerAjustesRecordatorios(organizationId);
  const { activos, minutos, vigentesDesde } = ajustes;
  // Encender siempre deja la fecha: sin ella no se sabría qué envío está atrasado.
  if (!activos || !vigentesDesde) return;
  const plantilla = await plantillaLista(
    organizationId,
    ajustes.plantillaRecordatorioId,
    ajustes.variablesRecordatorio,
    "recordatorio"
  );
  // Sin plantilla que sirva no se toca nada: al arreglarla sale lo que siga vigente.
  if (!plantilla.ok) return;
  resumen.organizaciones++;

  const hasta = new Date(ahora.getTime() + Math.max(0, ...minutos) * 60_000);
  const { citas, envios } = await leerCandidatas(organizationId, ahora, hasta);
  const decisiones = planificarRecordatorios({ ahora, minutos, vigentesDesde, citas, envios });

  // Tras un `reintentar` (WhatsApp sin conectar) los demás de esta organización fallarían igual.
  let sinConexion = false;
  // 072: tras un `incierto` por Meta sin respuesta, los demás de esta organización esperarían lo mismo.
  let metaSinResponder = false;
  // Uno por uno: cada envío bloquea su hilo y su cita mientras habla con Meta.
  for (const decision of decisiones) {
    const { bookingId, minutosAntes, horario } = decision;
    try {
      if (decision.accion === "omitir") {
        await registrarOmision(
          organizationId,
          { bookingId, tipo: "recordatorio", minutosAntes, horario },
          decision.motivo
        );
        resumen.omitidos++;
      } else if (sinConexion || metaSinResponder || cupo.envios <= 0) {
        continue;
      } else if (horario.getTime() <= ahora.getTime() + transcurrido()) {
        // La cita empezó mientras el barrido esperaba a Meta: ya no se manda, ni se reclama.
        continue;
      } else {
        cupo.envios--;
        const { estado, motivo } = await enviarRecordatorio({
          organizationId,
          bookingId,
          minutosAntes,
          horario,
          accion: decision.accion,
          ajustes,
        });
        const cuenta = CUENTA[estado];
        if (cuenta) resumen[cuenta]++;
        if (estado === "reintentar") sinConexion = true;
        if (estado === "incierto" && motivo === "meta_unavailable") metaSinResponder = true;
      }
    } catch (err) {
      avisarFallo(`organización ${organizationId}, cita ${bookingId}, ${minutosAntes} min`, err);
    }
  }
}

export async function barrerRecordatorios(ahora: Date): Promise<ResumenBarrido> {
  const resumen: ResumenBarrido = {
    organizaciones: 0,
    enviados: 0,
    omitidos: 0,
    fallidos: 0,
    inciertos: 0,
    reintentar: 0,
  };
  // La lista de inquilinos; todo lo demás se consulta y escribe por organización.
  const organizaciones = await getDb().select({ id: schema.organization.id }).from(schema.organization);

  // Primero y en todas: un aviso puede quedar `enviando` con los recordatorios apagados.
  for (const { id } of organizaciones) {
    try {
      await cerrarSinConfirmar(id, ahora, resumen);
    } catch (err) {
      avisarFallo(`organización ${id}, envíos sin confirmar`, err);
    }
  }

  const cupo = { envios: MAX_ENVIOS_POR_BARRIDO };
  const inicio = Date.now();
  const transcurrido = () => Date.now() - inicio;
  for (const { id } of organizaciones) {
    try {
      await barrerOrganizacion(id, ahora, resumen, cupo, transcurrido);
    } catch (err) {
      avisarFallo(`organización ${id}`, err);
    }
  }
  return resumen;
}
