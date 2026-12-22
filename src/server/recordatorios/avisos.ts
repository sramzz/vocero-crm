/**
 * 070 — Avisos de cancelación y reprogramación (historias A1 y A2): si a esa
 * cita se le puede avisar y, hecha la acción, mandarle la plantilla como máximo
 * una vez por horario.
 *
 * Un aviso nunca lanza: la cita ya quedó cancelada o movida, y lo que le pase
 * al mensaje se devuelve para contárselo a quien lo pidió.
 */
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { CAMPOS_DE_TIPO } from "@/lib/recordatorios";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { leerAjustesRecordatorios, plantillaLista, type AjustesRecordatorios } from "./ajustes";
import { enviarEnvio, envioDeLaClave, omitir, reclamarEnvio } from "./envio";
import type { ClaveEnvio, MotivoDeAviso, ResultadoEnvio, TipoEnvio } from "./tipos";

export type DisponibilidadAviso = { disponible: boolean; motivo: string | null };

/** Cancelar, mover y (075) cambiar de profesional a la misma hora. */
type TipoAviso = Exclude<TipoEnvio, "recordatorio">;

/** Por qué no se le puede avisar de esa cita, lo primero que aplique. Pura. */
export function disponibilidad(input: {
  plantilla: { ok: true } | { ok: false; motivo: string };
  canal: string;
  conversationId: string | null;
  isTest: boolean;
}): DisponibilidadAviso {
  const no = (motivo: string) => ({ disponible: false, motivo });
  if (input.isTest) return no("Cita del Laboratorio: no se avisa por WhatsApp");
  if (!input.plantilla.ok) return no(input.plantilla.motivo);
  if (!input.conversationId) return no("La cita no tiene conversación");
  if (input.canal !== "whatsapp") return no("El paciente no está en WhatsApp");
  return { disponible: true, motivo: null };
}

async function citaDelAviso(organizationId: string, bookingId: string) {
  const { booking, conversation } = schema;
  const [cita] = await getDb()
    .select({
      scheduledAt: booking.scheduledAt,
      isTest: booking.isTest,
      conversationId: booking.conversationId,
      canal: conversation.channel,
    })
    .from(booking)
    .leftJoin(
      conversation,
      scoped(conversation.organizationId, organizationId, eq(conversation.id, booking.conversationId))
    )
    .where(scoped(booking.organizationId, organizationId, eq(booking.id, bookingId)));
  return cita ?? null;
}

function plantillaDelAviso(organizationId: string, ajustes: AjustesRecordatorios, tipo: TipoAviso) {
  const { plantilla, variables } = CAMPOS_DE_TIPO[tipo];
  // Los campos de la cuarta plantilla solo existen con la bandera (075): sin ellos, «sin elegir».
  return plantillaLista(organizationId, ajustes[plantilla] ?? null, ajustes[variables] ?? [], tipo);
}

/**
 * Lo que la pantalla ofrece antes de cancelar o mover. La llave
 * `cambio_profesional` (075) solo existe con el modo por profesional encendido
 * (la bandera `PROFESIONALES` y el interruptor de la organización): con
 * cualquiera de los dos apagado, la respuesta es la de siempre, con sus dos
 * llaves.
 */
export async function disponibilidadDeAvisos(
  organizationId: string,
  bookingId: string
): Promise<{
  cancelacion: DisponibilidadAviso;
  reprogramacion: DisponibilidadAviso;
  cambio_profesional?: DisponibilidadAviso;
}> {
  const [cita, ajustes] = await Promise.all([
    citaDelAviso(organizationId, bookingId),
    leerAjustesRecordatorios(organizationId),
  ]);
  const de = async (tipo: TipoAviso) =>
    disponibilidad({
      plantilla: await plantillaDelAviso(organizationId, ajustes, tipo),
      canal: cita?.canal ?? "",
      conversationId: cita?.conversationId ?? null,
      isTest: cita?.isTest ?? false,
    });
  const [cancelacion, reprogramacion] = await Promise.all([de("cancelacion"), de("reprogramacion")]);
  if (!(await modoProfesional(organizationId))) return { cancelacion, reprogramacion };
  return { cancelacion, reprogramacion, cambio_profesional: await de("cambio_profesional") };
}

const sinSalir = (motivo: MotivoDeAviso | "cita_cambio"): ResultadoEnvio => ({
  estado: "omitido",
  envioId: null,
  motivo,
});

/**
 * La clave ya tiene dueño: un doble clic, o la cita volvió a un horario del que
 * ya hubo aviso. Se dice si aquel salió, para no afirmar lo que no consta.
 */
async function yaReclamado(organizationId: string, clave: ClaveEnvio): Promise<ResultadoEnvio> {
  const previo = await envioDeLaClave(organizationId, clave);
  const motivo: MotivoDeAviso = previo?.estado === "enviado" ? "ya_avisado" : "aviso_ya_intentado";
  return { estado: "ya_reclamado", envioId: previo?.id ?? null, motivo };
}

/**
 * Avisa de una cita que ya quedó cancelada o movida. `actorUserId` queda en el
 * registro del envío: el mensaje sale como automático, así que no exige llevar
 * el hilo.
 */
export async function avisarCambioDeCita(input: {
  organizationId: string;
  bookingId: string;
  tipo: TipoAviso;
  anteriorAt: Date | null;
  actorUserId: string;
}): Promise<ResultadoEnvio> {
  const { organizationId, bookingId, tipo, anteriorAt, actorUserId } = input;
  let envioId: string | null = null;
  try {
    const [cita, ajustes] = await Promise.all([
      citaDelAviso(organizationId, bookingId),
      leerAjustesRecordatorios(organizationId),
    ]);
    if (!cita) return sinSalir("cita_cambio");
    // El sandbox del Laboratorio: ni reclama.
    if (cita.isTest) return sinSalir("cita_de_prueba");
    const plantilla = await plantillaDelAviso(organizationId, ajustes, tipo);

    const clave: ClaveEnvio = { bookingId, tipo, minutosAntes: 0, horario: cita.scheduledAt };
    envioId = await reclamarEnvio(organizationId, clave, "enviar", actorUserId);
    if (!envioId) return await yaReclamado(organizationId, clave);
    // La pantalla lo ofreció, pero la plantilla pudo dejar de servir entretanto.
    if (!plantilla.ok) return await omitir(organizationId, envioId, "plantilla_no_lista");
    return await enviarEnvio({
      organizationId,
      envioId,
      clave,
      plantillaId: plantilla.template.id,
      variables: ajustes[CAMPOS_DE_TIPO[tipo].variables] ?? [],
      anteriorAt,
      ajustes,
    });
  } catch (err) {
    // Con la fila ya reclamada no se sabe si salió; sin ella, seguro que no.
    const estado = envioId ? "incierto" : "fallido";
    const nombre = err instanceof Error ? err.name : typeof err;
    console.warn(`[recordatorios] aviso de ${tipo} de la cita ${bookingId}: ${estado} (${nombre})`);
    const motivo: MotivoDeAviso = "error_desconocido";
    return { estado, envioId, motivo };
  }
}
