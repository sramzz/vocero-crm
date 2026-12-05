/**
 * 070 — Qué recordatorios y avisos tiene una cita (plan §4): lo registrado en
 * `envio_cita` más lo que la lista vigente todavía tiene por delante. Lo leen
 * el detalle de la cita y el cerebro.
 */
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizarMinutos, textoAntelacion } from "@/lib/recordatorios";
import { leerAjustesRecordatorios } from "./ajustes";
import type { EstadoEnvio, TipoEnvio } from "./tipos";

export type FilaEstadoEnvio = {
  tipo: TipoEnvio;
  /** Antelación en minutos; 0 en los avisos. */
  minutosAntes: number;
  /** «1 semana», «1 día»; vacío en los avisos. */
  antes: string;
  /** El horario de la cita al que corresponde, en ISO. */
  horario: string;
  /** `pendiente` y `ya_pasado` no se guardan: se deducen de la lista vigente. */
  estado: EstadoEnvio | "pendiente" | "ya_pasado";
  /**
   * El motivo registrado. En lo deducido: `al_agendar`, `antes_de_activar` o
   * `cita_empezada` en un `ya_pasado`, y `sin_reintento` en un `reintentar` que
   * ningún barrido va a retomar.
   */
  motivo: string | null;
  enviadoAt: string | null;
  /** Quién disparó un aviso; null en los recordatorios. */
  actorNombre: string | null;
};

/** Una fila de `envio_cita` con el nombre de quien la disparó. */
type EnvioRegistrado = {
  tipo: TipoEnvio;
  minutosAntes: number;
  horario: Date;
  estado: EstadoEnvio;
  motivo: string | null;
  updatedAt: Date;
  actorNombre: string | null;
};

type Cita = { scheduledAt: Date; horarioFijadoAt: Date };

/** Por qué ningún barrido mandaría ya el recordatorio de esa antelación; `null` si aún está por salir. */
function porQueNoSale(
  minutosAntes: number,
  cita: Cita,
  minutos: number[],
  vigentesDesde: Date | null,
  ahora: Date
) {
  if (!vigentesDesde || !minutos.includes(minutosAntes)) return "fuera_de_la_lista";
  const envioAt = cita.scheduledAt.getTime() - minutosAntes * 60_000;
  // La elegibilidad del planificador (plan §5), estricta como allá.
  if (envioAt <= cita.horarioFijadoAt.getTime()) return "al_agendar";
  if (envioAt <= vigentesDesde.getTime()) return "antes_de_activar";
  if (cita.scheduledAt.getTime() <= ahora.getTime()) return "cita_empezada";
  return null;
}

function filaRegistrada(envio: EnvioRegistrado): FilaEstadoEnvio {
  return {
    tipo: envio.tipo,
    minutosAntes: envio.minutosAntes,
    antes: envio.tipo === "recordatorio" ? textoAntelacion(envio.minutosAntes) : "",
    horario: envio.horario.toISOString(),
    estado: envio.estado,
    motivo: envio.motivo,
    // En una fila enviada, la última escritura es la del envío.
    enviadoAt: envio.estado === "enviado" ? envio.updatedAt.toISOString() : null,
    actorNombre: envio.actorNombre,
  };
}

/**
 * Los recordatorios del horario actual, del más lejano al más cercano a la cita,
 * y después los avisos en el orden en que pasaron. Pura. Un recordatorio de un
 * horario anterior no aparece; un aviso sí: es lo que se le dijo al paciente.
 */
export function filasDeEstado(
  minutos: number[],
  cita: Cita,
  envios: EnvioRegistrado[],
  vigentesDesde: Date | null,
  ahora: Date
): FilaEstadoEnvio[] {
  const registrados = new Map(
    envios
      .filter((e) => e.tipo === "recordatorio" && e.horario.getTime() === cita.scheduledAt.getTime())
      .map((e) => [e.minutosAntes, e])
  );
  // La lista vigente, más lo ya registrado de una antelación que salió de ella.
  const antelaciones = normalizarMinutos([...(vigentesDesde ? minutos : []), ...registrados.keys()]);
  const recordatorios = antelaciones.map((minutosAntes): FilaEstadoEnvio => {
    const impedimento = porQueNoSale(minutosAntes, cita, minutos, vigentesDesde, ahora);
    const envio = registrados.get(minutosAntes);
    if (envio) {
      const fila = filaRegistrada(envio);
      return envio.estado === "reintentar" && impedimento ? { ...fila, motivo: "sin_reintento" } : fila;
    }
    return {
      tipo: "recordatorio",
      minutosAntes,
      antes: textoAntelacion(minutosAntes),
      horario: cita.scheduledAt.toISOString(),
      estado: impedimento ? "ya_pasado" : "pendiente",
      motivo: impedimento,
      enviadoAt: null,
      actorNombre: null,
    };
  });
  const avisos = envios
    .filter((e) => e.tipo !== "recordatorio")
    .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
    .map(filaRegistrada);
  return [...recordatorios, ...avisos];
}

export async function enviosDeCita(
  organizationId: string,
  bookingId: string,
  ahora: Date = new Date()
): Promise<FilaEstadoEnvio[]> {
  const { booking, envioCita, user } = schema;
  const [cita] = await getDb()
    .select({
      kind: booking.kind,
      status: booking.status,
      isTest: booking.isTest,
      scheduledAt: booking.scheduledAt,
      horarioFijadoAt: booking.horarioFijadoAt,
    })
    .from(booking)
    .where(scoped(booking.organizationId, organizationId, eq(booking.id, bookingId)));
  if (!cita) return [];
  const [ajustes, envios] = await Promise.all([
    leerAjustesRecordatorios(organizationId),
    getDb()
      .select({
        tipo: envioCita.tipo,
        minutosAntes: envioCita.minutosAntes,
        horario: envioCita.horario,
        estado: envioCita.estado,
        motivo: envioCita.motivo,
        updatedAt: envioCita.updatedAt,
        actorNombre: user.name,
      })
      .from(envioCita)
      .leftJoin(user, eq(user.id, envioCita.actorUserId))
      .where(scoped(envioCita.organizationId, organizationId, eq(envioCita.bookingId, bookingId))),
  ]);
  // Solo una cita real, aún agendada y con los recordatorios encendidos tiene alguno por delante.
  const losEspera =
    ajustes.activos && cita.kind === "session" && cita.status === "agendada" && !cita.isTest;
  return filasDeEstado(losEspera ? ajustes.minutos : [], cita, envios, ajustes.vigentesDesde, ahora);
}

/** A cuáles recordatorios puede estar respondiendo el paciente: los que de verdad salieron. */
export async function recordatoriosEnviadosParaBot(
  organizationId: string,
  bookingId: string
): Promise<{ antes: string; enviadoAt: string }[]> {
  const { envioCita } = schema;
  const filas = await getDb()
    .select({ minutosAntes: envioCita.minutosAntes, updatedAt: envioCita.updatedAt })
    .from(envioCita)
    .where(
      scoped(
        envioCita.organizationId,
        organizationId,
        eq(envioCita.bookingId, bookingId),
        eq(envioCita.tipo, "recordatorio"),
        eq(envioCita.estado, "enviado")
      )
    )
    .orderBy(asc(envioCita.updatedAt));
  return filas.map((f) => ({ antes: textoAntelacion(f.minutosAntes), enviadoAt: f.updatedAt.toISOString() }));
}
