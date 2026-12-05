/**
 * 070 — Qué recordatorios y avisos tiene una cita (plan §4): lo registrado en
 * `envio_cita` más lo que la lista vigente tiene por delante, anticipando lo que
 * el barrido hará con ello. Lo leen el detalle de la cita y el cerebro.
 */
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizarMinutos, textoAntelacion } from "@/lib/recordatorios";
import { leerAjustesRecordatorios, plantillaLista, type AjustesRecordatorios } from "./ajustes";
import { impedimentoDeCita, type CitaParaPlan } from "./planificar";
import type { EstadoEnvio, TipoEnvio } from "./tipos";

export type FilaEstadoEnvio = {
  tipo: TipoEnvio;
  /** Antelación en minutos; 0 en los avisos. */
  minutosAntes: number;
  /** «1 semana», «1 día»; vacío en los avisos. */
  antes: string;
  /** El horario de la cita al que corresponde, en ISO. */
  horario: string;
  /**
   * Lo registrado o, sin guardarse, lo que se deduce: `pendiente`, `ya_pasado`,
   * `no_se_enviara` (esta cita no puede recibirlo) y `en_pausa` (hoy el barrido
   * no manda ninguno en la organización).
   */
  estado: EstadoEnvio | "pendiente" | "ya_pasado" | "no_se_enviara" | "en_pausa";
  /**
   * El motivo registrado. En lo deducido: `al_agendar`, `antes_de_activar`,
   * `cita_empezada` o `recordatorios_apagados` en un `ya_pasado`; en un
   * `no_se_enviara`, el de la omisión que anotaría el barrido; en un
   * `en_pausa`, `recordatorios_apagados` o el texto de `plantillaLista`; y
   * `sin_reintento` en un `reintentar` que ningún barrido va a retomar.
   */
  motivo: string | null;
  enviadoAt: string | null;
  /** Quién disparó un aviso; null en los recordatorios. */
  actorNombre: string | null;
};

/** La cita como la mira el planificador. */
export type CitaParaEstado = Omit<CitaParaPlan, "id">;

/** Lo que decide, para toda la organización, si el barrido manda algo. */
export type EstadoDelBarrido = {
  /** Interruptor «Enviar recordatorios». */
  activos: boolean;
  /** Por qué la plantilla de recordatorio no está lista (`plantillaLista`); `null` si lo está. */
  plantillaPendiente: string | null;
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

function horaDeEnvio(cita: CitaParaEstado, minutosAntes: number): number {
  return cita.scheduledAt.getTime() - minutosAntes * 60_000;
}

/** Por qué el recordatorio de esa antelación ya no sale, se arregle lo que se arregle; `null` si aún puede. */
function porQueNoSale(
  minutosAntes: number,
  cita: CitaParaEstado,
  minutos: number[],
  vigentesDesde: Date | null,
  ahora: Date
) {
  if (!minutos.includes(minutosAntes)) return "fuera_de_la_lista";
  const envioAt = horaDeEnvio(cita, minutosAntes);
  // La elegibilidad del planificador (plan §5), estricta como allá.
  if (envioAt <= cita.horarioFijadoAt.getTime()) return "al_agendar";
  if (vigentesDesde && envioAt <= vigentesDesde.getTime()) return "antes_de_activar";
  if (cita.scheduledAt.getTime() <= ahora.getTime()) return "cita_empezada";
  return null;
}

/**
 * Lo que hoy impide mandar uno que aún puede salir. La baja, el canal y la
 * conversación pesan más que la pausa: reanudar los recordatorios no lo mandaría.
 */
function loQueLoFrena(
  cita: CitaParaEstado,
  encendidos: boolean,
  plantillaPendiente: string | null
): { estado: "no_se_enviara" | "en_pausa"; motivo: string } | null {
  const omision = impedimentoDeCita(cita);
  if (omision) return { estado: "no_se_enviara", motivo: omision };
  const pausa = encendidos ? plantillaPendiente : "recordatorios_apagados";
  return pausa ? { estado: "en_pausa", motivo: pausa } : null;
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
 * y después los avisos en el orden en que pasaron. Pura. `minutos` es la lista
 * que la cita espera (vacía si no espera ninguno). Un recordatorio de un
 * horario anterior no aparece; un aviso sí: es lo que se le dijo al paciente.
 */
export function filasDeEstado(
  minutos: number[],
  cita: CitaParaEstado,
  envios: EnvioRegistrado[],
  vigentesDesde: Date | null,
  ahora: Date,
  barrido: EstadoDelBarrido
): FilaEstadoEnvio[] {
  // La misma puerta del barrido: sin interruptor o sin fecha desde la que rige la lista, no planea nada.
  const encendidos = barrido.activos && vigentesDesde !== null;
  const registrados = new Map(
    envios
      .filter((e) => e.tipo === "recordatorio" && e.horario.getTime() === cita.scheduledAt.getTime())
      .map((e) => [e.minutosAntes, e])
  );
  // La lista, más lo ya registrado de una antelación que salió de ella.
  const antelaciones = normalizarMinutos([...minutos, ...registrados.keys()]);
  const recordatorios = antelaciones.map((minutosAntes): FilaEstadoEnvio => {
    const perdido = porQueNoSale(minutosAntes, cita, minutos, vigentesDesde, ahora);
    const envio = registrados.get(minutosAntes);
    if (envio) {
      const fila = filaRegistrada(envio);
      if (envio.estado !== "reintentar") return fila;
      // Apagados tampoco se retoma: al encenderlos, la lista vuelve a regir desde ese momento.
      if (perdido || !encendidos) return { ...fila, motivo: "sin_reintento" };
      return { ...fila, ...loQueLoFrena(cita, encendidos, barrido.plantillaPendiente) };
    }
    // Por lo mismo, lo que vence estando apagados queda atrás.
    const vencioApagado = !encendidos && horaDeEnvio(cita, minutosAntes) <= ahora.getTime();
    const atras = perdido ?? (vencioApagado ? "recordatorios_apagados" : null);
    const deducido = atras
      ? { estado: "ya_pasado" as const, motivo: atras }
      : (loQueLoFrena(cita, encendidos, barrido.plantillaPendiente) ?? { estado: "pendiente" as const, motivo: null });
    return {
      tipo: "recordatorio",
      minutosAntes,
      antes: textoAntelacion(minutosAntes),
      horario: cita.scheduledAt.toISOString(),
      ...deducido,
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

async function plantillaPendienteDe(organizationId: string, ajustes: AjustesRecordatorios): Promise<string | null> {
  const plantilla = await plantillaLista(
    organizationId,
    ajustes.plantillaRecordatorioId,
    ajustes.variablesRecordatorio,
    "recordatorio"
  );
  return plantilla.ok ? null : plantilla.motivo;
}

export async function enviosDeCita(
  organizationId: string,
  bookingId: string,
  ahora: Date = new Date()
): Promise<FilaEstadoEnvio[]> {
  const { booking, contact, envioCita, user } = schema;
  const [cita] = await getDb()
    .select({
      kind: booking.kind,
      status: booking.status,
      isTest: booking.isTest,
      scheduledAt: booking.scheduledAt,
      horarioFijadoAt: booking.horarioFijadoAt,
      sinRecordatorios: booking.sinRecordatorios,
      contactoSinRecordatorios: contact.sinRecordatorios,
      canal: contact.channel,
      conversationId: booking.conversationId,
    })
    .from(booking)
    // Como el barrido: sin contacto (un bloqueo) no hay a quién recordarle.
    .innerJoin(contact, scoped(contact.organizationId, organizationId, eq(contact.id, booking.contactId)))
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
  // Solo una cita real y aún agendada tiene alguno por delante.
  const losEspera = cita.kind === "session" && cita.status === "agendada" && !cita.isTest;
  return filasDeEstado(losEspera ? ajustes.minutos : [], cita, envios, ajustes.vigentesDesde, ahora, {
    activos: ajustes.activos,
    plantillaPendiente:
      losEspera && ajustes.activos ? await plantillaPendienteDe(organizationId, ajustes) : null,
  });
}

/**
 * A cuáles recordatorios puede estar respondiendo el paciente: los que de verdad
 * salieron para el horario que la cita tiene ahora.
 */
export async function recordatoriosEnviadosParaBot(
  organizationId: string,
  bookingId: string
): Promise<{ antes: string; enviadoAt: string }[]> {
  const { booking, envioCita } = schema;
  const filas = await getDb()
    .select({ minutosAntes: envioCita.minutosAntes, updatedAt: envioCita.updatedAt })
    .from(envioCita)
    .innerJoin(booking, scoped(booking.organizationId, organizationId, eq(booking.id, envioCita.bookingId)))
    .where(
      scoped(
        envioCita.organizationId,
        organizationId,
        eq(envioCita.bookingId, bookingId),
        eq(envioCita.tipo, "recordatorio"),
        eq(envioCita.estado, "enviado"),
        eq(envioCita.horario, booking.scheduledAt)
      )
    )
    .orderBy(asc(envioCita.updatedAt));
  return filas.map((f) => ({ antes: textoAntelacion(f.minutosAntes), enviadoAt: f.updatedAt.toISOString() }));
}
