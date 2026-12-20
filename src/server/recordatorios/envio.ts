/**
 * 070 — Reclamar y enviar un recordatorio o un aviso, como máximo una vez
 * (ADR-003, plan §1):
 *
 *   T1  la fila de `envio_cita` se reclama en `enviando` (la clave única deja
 *       pasar a uno solo) y se confirma sola, ANTES de hablar con Meta;
 *   T2  con el hilo y la cita bloqueados se vuelve a comprobar la cita, las
 *       bajas y que haya a quién mandarle; sale la plantilla y se anota;
 *   T3  si T2 falla, se anota el desenlace. Aquí nada se repite: solo un
 *       recordatorio puede quedar `reintentar`, para un barrido posterior.
 */
import { eq, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { destinatarioMeta } from "@/lib/meta/destinatario";
import type { VariableCita } from "@/lib/recordatorios";
import { modoProfesional } from "@/server/agenda/profesionales/modo";
import { getSettings } from "@/server/agenda/settings";
import { dbDelHilo, escribirEnHilo, EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import { sendTemplate, TemplateError } from "@/server/whatsapp/templates";
import { nombreDelNegocio, type AjustesRecordatorios } from "./ajustes";
import { clasificarFalloEnvio, comoQuedo } from "./fallos";
import type { ClaveEnvio, MotivoOmision, ResultadoEnvio } from "./tipos";
import { valoresDePlantilla } from "./variables";

type EnvioReclamado = {
  organizationId: string;
  envioId: string;
  clave: ClaveEnvio;
  plantillaId: string;
  variables: VariableCita[];
  /** El horario que tenía la cita antes de moverla; solo en la reprogramación. */
  anteriorAt: Date | null;
  ajustes: AjustesRecordatorios;
};

function filaNueva(organizationId: string, clave: ClaveEnvio) {
  const { bookingId, tipo, minutosAntes, horario } = clave;
  return { id: newId("envioCita"), organizationId, bookingId, tipo, minutosAntes, horario };
}

/** Las columnas del índice único `envio_cita_clave_uq`. */
function columnasDeLaClave() {
  const { organizationId, bookingId, tipo, minutosAntes, horario } = schema.envioCita;
  return [organizationId, bookingId, tipo, minutosAntes, horario];
}

function filaPorId(organizationId: string, envioId: string, condicion?: SQL) {
  const { envioCita } = schema;
  return scoped(envioCita.organizationId, organizationId, eq(envioCita.id, envioId), condicion);
}

function filaDeLaClave(organizationId: string, clave: ClaveEnvio, condicion?: SQL) {
  const { envioCita } = schema;
  return scoped(
    envioCita.organizationId,
    organizationId,
    eq(envioCita.bookingId, clave.bookingId),
    eq(envioCita.tipo, clave.tipo),
    eq(envioCita.minutosAntes, clave.minutosAntes),
    eq(envioCita.horario, clave.horario),
    condicion
  );
}

/**
 * T1. Devuelve el id de la fila si quedó a cargo de quien llama, o `null` si
 * otro ya la tiene. Es una sola sentencia fuera de la transacción del hilo:
 * queda confirmada al volver.
 */
export async function reclamarEnvio(
  organizationId: string,
  clave: ClaveEnvio,
  accion: "enviar" | "reintentar",
  actorUserId?: string | null
): Promise<string | null> {
  const { envioCita } = schema;
  if (accion === "enviar") {
    const [nueva] = await getDb()
      .insert(envioCita)
      .values({
        ...filaNueva(organizationId, clave),
        estado: "enviando",
        intentos: 1,
        actorUserId: actorUserId ?? null,
      })
      .onConflictDoNothing({ target: columnasDeLaClave() })
      .returning({ id: envioCita.id });
    return nueva?.id ?? null;
  }
  const [retomada] = await getDb()
    .update(envioCita)
    .set({ estado: "enviando", motivo: null, intentos: sql`${envioCita.intentos} + 1`, updatedAt: new Date() })
    .where(filaDeLaClave(organizationId, clave, eq(envioCita.estado, "reintentar")))
    .returning({ id: envioCita.id });
  return retomada?.id ?? null;
}

/** La fila que ya tiene esa clave, para contar qué pasó con ella (`comoQuedo`). */
export async function envioDeLaClave(organizationId: string, clave: ClaveEnvio) {
  const { envioCita, message } = schema;
  const [fila] = await getDb()
    .select({ id: envioCita.id, estado: envioCita.estado, motivo: envioCita.motivo, estadoDelMensaje: message.status })
    .from(envioCita)
    .leftJoin(message, scoped(message.organizationId, organizationId, eq(message.id, envioCita.messageId)))
    .where(filaDeLaClave(organizationId, clave));
  return fila ? { id: fila.id, estado: comoQuedo(fila, fila.estadoDelMensaje).estado } : null;
}

/**
 * Deja escrito por qué un envío no sale. Si la clave ya tiene fila, solo se
 * pisa una que esperaba reintento: lo enviado o en curso no se toca.
 */
export async function registrarOmision(
  organizationId: string,
  clave: ClaveEnvio,
  motivo: MotivoOmision
): Promise<void> {
  const { envioCita } = schema;
  await getDb()
    .insert(envioCita)
    .values({ ...filaNueva(organizationId, clave), estado: "omitido", motivo })
    .onConflictDoUpdate({
      target: columnasDeLaClave(),
      set: { estado: "omitido", motivo, updatedAt: new Date() },
      setWhere: eq(envioCita.estado, "reintentar"),
    });
}

/**
 * ¿La cita sigue como cuando se decidió el envío? Pura. El aviso de
 * cancelación sale de una cita cancelada; lo demás, de una agendada.
 */
export function verificarCitaParaEnvio(
  cita: { status: string; isTest: boolean; scheduledAt: Date },
  clave: ClaveEnvio
): "cita_cambio" | null {
  const estado = clave.tipo === "cancelacion" ? "cancelada" : "agendada";
  const sigueIgual =
    !cita.isTest && cita.status === estado && cita.scheduledAt.getTime() === clave.horario.getTime();
  return sigueIgual ? null : "cita_cambio";
}

/** Cierra sin enviar una fila que `reclamarEnvio` entregó. */
export async function omitir(
  organizationId: string,
  envioId: string,
  motivo: MotivoOmision
): Promise<ResultadoEnvio> {
  await dbDelHilo()
    .update(schema.envioCita)
    .set({ estado: "omitido", motivo, updatedAt: new Date() })
    .where(filaPorId(organizationId, envioId));
  return { estado: "omitido", envioId, motivo };
}

/** T2. */
async function enviarBajoCandado(input: EnvioReclamado): Promise<ResultadoEnvio> {
  const { organizationId, envioId, clave, ajustes } = input;
  const { booking, contact, conversation, envioCita, profesional, sede } = schema;
  const laCita = scoped(booking.organizationId, organizationId, eq(booking.id, clave.bookingId));

  // El candado del hilo va antes que el de la cita: primero hay que saber cuál es.
  const [destino] = await getDb()
    .select({ conversationId: booking.conversationId, canal: conversation.channel })
    .from(booking)
    .leftJoin(
      conversation,
      scoped(conversation.organizationId, organizationId, eq(conversation.id, booking.conversationId))
    )
    .where(laCita);
  if (!destino) return omitir(organizationId, envioId, "cita_cambio");
  const { conversationId, canal } = destino;
  if (!conversationId) return omitir(organizationId, envioId, "sin_conversacion");
  // Solo WhatsApp tiene plantillas, y `sendTemplate` no mira el canal.
  if (canal !== "whatsapp") return omitir(organizationId, envioId, "sin_whatsapp");

  const [negocio, ajustesDeAgenda] = await Promise.all([
    nombreDelNegocio(organizationId),
    getSettings(organizationId),
  ]);
  const { timezone } = ajustesDeAgenda;
  // 075 — quién atiende y la dirección de la sede solo existen con el modo por
  // profesional encendido (la bandera Y el interruptor). Apagado cualquiera de
  // los dos, las variables dicen lo de siempre y no se consulta a nadie.
  const conProfesionales = await modoProfesional(organizationId, ajustesDeAgenda);

  // Sin actor: es un envío del sistema. No exige ser responsable del hilo ni lo
  // frena que la IA esté en pausa.
  return escribirEnHilo({ organizationId, conversationId }, async () => {
    const db = dbDelHilo();
    // Cancelar y mover escriben esta fila: esperan a que el envío termine.
    const [cita] = await db.select().from(booking).where(laCita).for("update");
    if (!cita || cita.conversationId !== conversationId || verificarCitaParaEnvio(cita, clave)) {
      return omitir(organizationId, envioId, "cita_cambio");
    }

    const [paciente] = cita.contactId
      ? await db
          .select({
            name: contact.name,
            phone: contact.phone,
            waUserId: contact.waUserId,
            sinRecordatorios: contact.sinRecordatorios,
          })
          .from(contact)
          .where(scoped(contact.organizationId, organizationId, eq(contact.id, cita.contactId)))
      : [];
    // El barrido ya miró las bajas al planear, pero pudieron marcarse después.
    // Solo frenan recordatorios: un aviso de cambio sale igual.
    if (clave.tipo === "recordatorio") {
      if (cita.sinRecordatorios) return omitir(organizationId, envioId, "cita_sin_recordatorios");
      if (paciente?.sinRecordatorios) return omitir(organizationId, envioId, "contacto_sin_recordatorios");
    }
    // Sin teléfono ni BSUID no hay a quién mandarle: la misma regla de `sendTemplate`.
    if (!destinatarioMeta(paciente?.phone ?? null, paciente?.waUserId ?? null)) {
      return omitir(organizationId, envioId, "sin_identidad");
    }
    const [lugar] = cita.sedeId
      ? await db
          .select({ nombre: sede.nombre, direccion: sede.direccion })
          .from(sede)
          .where(scoped(sede.organizationId, organizationId, eq(sede.id, cita.sedeId)))
      : [];
    const [quien] = conProfesionales && cita.profesionalId
      ? await db
          .select({ nombre: profesional.nombre })
          .from(profesional)
          .where(scoped(profesional.organizationId, organizationId, eq(profesional.id, cita.profesionalId)))
      : [];
    const valores = valoresDePlantilla(
      input.variables,
      {
        contactName: paciente?.name ?? "",
        scheduledAt: cita.scheduledAt,
        anteriorAt: input.anteriorAt,
        sedeNombre: lugar?.nombre ?? null,
        ubicacion: cita.ubicacion,
        profesionalNombre: quien?.nombre ?? null,
        sedeDireccion: conProfesionales ? (lugar?.direccion ?? null) : null,
        negocio,
        timezone,
      },
      { nombreRespaldo: ajustes.nombreRespaldo, ubicacionPorDefecto: ajustes.ubicacionPorDefecto }
    );

    const { messageId } = await sendTemplate({
      organizationId,
      conversationId,
      templateId: input.plantillaId,
      variables: valores,
      origin: "automatico",
      bizOpaqueCallbackData: envioId,
    });
    await db
      .update(envioCita)
      .set({ estado: "enviado", messageId, updatedAt: new Date() })
      .where(filaPorId(organizationId, envioId));
    return { estado: "enviado", envioId, messageId };
  });
}

/** Lo que queda en `motivo`: el código de nuestros errores de envío. */
function codigoDeError(err: unknown): string {
  if (err instanceof EscrituraHiloError) return err.codigo;
  if (err instanceof SendError || err instanceof TemplateError) return err.code;
  return "error_desconocido";
}

/** Cómo quedó la fila en la base; `null` si ya no existe. */
async function resultadoAnotado(organizationId: string, envioId: string): Promise<ResultadoEnvio | null> {
  const { envioCita } = schema;
  const [fila] = await getDb()
    .select({ estado: envioCita.estado, motivo: envioCita.motivo, messageId: envioCita.messageId })
    .from(envioCita)
    .where(filaPorId(organizationId, envioId));
  if (!fila) return null;
  return {
    estado: fila.estado,
    envioId,
    motivo: fila.motivo ?? undefined,
    messageId: fila.messageId ?? undefined,
  };
}

/**
 * T2 y T3 sobre una fila que `reclamarEnvio` le entregó a quien llama. Un envío
 * que falla no lanza: devuelve el desenlace que quedó anotado. Solo lanza si ni
 * eso se puede escribir o leer; si no se escribió, la fila se queda en `enviando`.
 */
export async function enviarEnvio(input: EnvioReclamado): Promise<ResultadoEnvio> {
  const { organizationId, envioId, clave } = input;
  try {
    return await enviarBajoCandado(input);
  } catch (err) {
    const clase = clasificarFalloEnvio(err);
    // Un aviso es de una sola vez: el barrido no relee avisos, y quien lo disparó ve el fallo.
    const estado = clase === "reintentar" && clave.tipo !== "recordatorio" ? "fallido" : clase;
    const motivo = codigoDeError(err);
    const nombre = err instanceof Error ? err.name : typeof err;
    // El texto de Meta («(#132001) Template name does not exist…») es lo único
    // que dice por qué no salió: `motivo` solo guarda el código nuestro.
    const detalle = err instanceof SendError || err instanceof TemplateError ? `: ${err.message}` : "";
    console.warn(`[recordatorios] envío ${envioId} de la cita ${clave.bookingId}: ${estado} (${nombre}, ${motivo}${detalle})`);
    // T2 dio error; esto se confirma aparte y solo sobre una fila aún abierta.
    const [cerrada] = await getDb()
      .update(schema.envioCita)
      .set({ estado, motivo, updatedAt: new Date() })
      .where(filaPorId(organizationId, envioId, eq(schema.envioCita.estado, "enviando")))
      .returning({ id: schema.envioCita.id });
    const desenlace: ResultadoEnvio = { estado, envioId, motivo };
    if (cerrada) return desenlace;
    // La cerró otro, o el COMMIT de T2 sí entró: manda lo que dice la fila.
    return (await resultadoAnotado(organizationId, envioId)) ?? desenlace;
  }
}

export async function enviarRecordatorio(input: {
  organizationId: string;
  bookingId: string;
  minutosAntes: number;
  horario: Date;
  accion: "enviar" | "reintentar";
  ajustes: AjustesRecordatorios;
}): Promise<ResultadoEnvio> {
  const { organizationId, bookingId, minutosAntes, horario, accion, ajustes } = input;
  const plantillaId = ajustes.plantillaRecordatorioId;
  // Antes de reclamar: sin plantilla no hay qué mandar y la clave no se gasta.
  if (!plantillaId) throw new Error("No hay plantilla de recordatorio elegida");

  const clave: ClaveEnvio = { bookingId, tipo: "recordatorio", minutosAntes, horario };
  const envioId = await reclamarEnvio(organizationId, clave, accion);
  if (!envioId) return { estado: "ya_reclamado", envioId: null };
  return enviarEnvio({
    organizationId,
    envioId,
    clave,
    plantillaId,
    variables: ajustes.variablesRecordatorio,
    anteriorAt: null,
    ajustes,
  });
}
