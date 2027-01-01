import { eq } from "drizzle-orm";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  decidirInicio,
  TEXTO_DE_MOTIVO,
  type DecisionDeInicio,
  type MotivoDeInicio,
  type QuienAtiende,
  type SituacionDeInicio,
} from "@/lib/iniciar-conversacion";
import { despachoActivo } from "@/server/brains/config";
import { getContactById } from "@/server/contacts";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";
import { contactoVisible, tramoVisible } from "@/server/inbox/acceso-tramos";
import { escribirEnHilo, escrituraActual, publicarEnHilo } from "@/server/inbox/escritura-hilo";
import { getOrCreateConversation } from "@/server/inbox/ingest";
import { isWindowOpen } from "@/server/inbox/window";
import { leerTrabajo } from "@/server/trabajo/estado";
import { operarTrabajo } from "@/server/trabajo/operar";
import { sendTemplate } from "@/server/whatsapp/templates";

/**
 * 081 — Escribir primero a una persona desde Contactos, y quién atiende su
 * respuesta: el agente (la plantilla sale sin que nadie tome la conversación)
 * o quien la envía (la toma antes de enviar, como siempre).
 *
 * WhatsApp solo permite iniciar con plantilla aprobada; esa es una regla de
 * Meta, no del CRM. La conversación se crea AQUÍ y no al capturar el contacto:
 * un hilo vacío ensuciaría la Bandeja y rompería su orden por último mensaje.
 */

type Situacion = {
  decision: DecisionDeInicio;
  /** `version` es la del trabajo; 0 si no hay. */
  conversacion: { id: string; version: number } | null;
};

type FalloDeInicio = { ok: false; estado: 403 | 404 | 409 | 422; code: string; message: string };

export type ResultadoDeInicio =
  | {
      ok: true;
      messageId: string;
      conversationId: string;
      atiende: QuienAtiende;
      aviso?: "no_se_devolvio";
    }
  | FalloDeInicio;

const fallo = (estado: FalloDeInicio["estado"], code: string, message: string): FalloDeInicio => ({
  ok: false,
  estado,
  code,
  message,
});

export const FALLO_DE_LECTURA = {
  not_found: fallo(404, "not_found", "Contacto no encontrado"),
  no_identity: fallo(422, "no_identity", "Este contacto no tiene a dónde escribir"),
} as const;

const ATENCION_CAMBIO = fallo(
  409,
  "atencion_cambio",
  "Cambió la atención de esta conversación. Vuelve a abrir el formulario."
);

function falloDeMotivo(motivo: MotivoDeInicio): FalloDeInicio {
  const texto = TEXTO_DE_MOTIVO[motivo];
  if (motivo === "ventana_abierta") return fallo(409, "window_open", texto);
  if (motivo === "sin_permiso" || motivo === "la_lleva_otra_persona") return fallo(403, "forbidden", texto);
  return fallo(409, "agente_no_disponible", texto);
}

/** Deshace la escritura del hilo sin salir como excepción de `iniciarConversacion`. */
class InicioRechazado extends Error {
  constructor(readonly fallo: FalloDeInicio) {
    super(fallo.message);
  }
}

/** La situación de la conversación real del contacto; dentro del candado, con su transacción. */
async function calcular(
  actor: SessionContext,
  contacto: { id: string; aiPaused: boolean },
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()
): Promise<Situacion> {
  const { organizationId } = actor;
  const { conversation, agentProfile } = schema;
  const [conversacion] = await db
    .select({
      id: conversation.id,
      lastInboundAt: conversation.lastInboundAt,
      aiEnabled: conversation.aiEnabled,
      handoffAt: conversation.handoffAt,
    })
    .from(conversation)
    .where(
      scoped(
        conversation.organizationId,
        organizationId,
        eq(conversation.contactId, contacto.id),
        eq(conversation.isTest, false)
      )
    )
    .limit(1);
  const trabajo = conversacion ? await leerTrabajo(organizationId, conversacion.id, db) : null;
  const [perfil] = await db
    .select({ enabled: agentProfile.enabled })
    .from(agentProfile)
    .where(scoped(agentProfile.organizationId, organizationId));

  return {
    decision: decidirInicio({
      ventanaAbierta: conversacion ? isWindowOpen(conversacion.lastInboundAt) : false,
      conversacion: conversacion
        ? { aiEnabled: conversacion.aiEnabled, handoffAt: conversacion.handoffAt, trabajo }
        : null,
      actorMemberId: actor.memberId,
      puedeAsignar: Boolean(actor.politica["trabajo.asignar"]),
      agente: {
        despacho: despachoActivo(),
        encendido: Boolean(perfil?.enabled),
        contactoEnPausa: contacto.aiPaused,
      },
    }),
    conversacion: conversacion ? { id: conversacion.id, version: trabajo?.version ?? 0 } : null,
  };
}

async function leerContacto(actor: SessionContext, contactId: string) {
  const contacto = await getContactById(actor.organizationId, contactId, contactoVisible(actor, contactId));
  if (!contacto) return "not_found";
  return contacto.phone || contacto.waIdentity ? contacto : "no_identity";
}

/** Qué puede hacer quien abre el formulario. No envía ni cambia nada. */
export async function leerInicio(
  actor: SessionContext,
  contactId: string
): Promise<DecisionDeInicio | "not_found" | "no_identity"> {
  const contacto = await leerContacto(actor, contactId);
  return typeof contacto === "string" ? contacto : (await calcular(actor, contacto)).decision;
}

/**
 * Los fallos del envío (`TemplateError`, `SendError`) y del hilo
 * (`EscrituraHiloError`) se propagan: los traduce la ruta. Los propios vuelven
 * como `{ ok: false }`.
 */
export async function iniciarConversacion(
  actor: SessionContext,
  entrada: {
    contactId: string;
    templateId: string;
    variables?: string[];
    atiende: QuienAtiende;
    /** La situación que vio el formulario: si ya no es esa, no se envía. */
    situacion?: SituacionDeInicio;
    tramoId?: string;
  }
): Promise<ResultadoDeInicio> {
  const { organizationId } = actor;
  const { contactId, templateId, variables, atiende, tramoId } = entrada;

  const contacto = await leerContacto(actor, contactId);
  if (typeof contacto === "string") return FALLO_DE_LECTURA[contacto];
  const { decision, conversacion } = await calcular(actor, contacto);
  const { situacion } = decision;
  if (entrada.situacion && entrada.situacion !== situacion) return ATENCION_CAMBIO;
  const { motivo } = decision.opciones[atiende];
  if (motivo) return falloDeMotivo(motivo);

  const conversationId = conversacion?.id ?? (await getOrCreateConversation(organizationId, contactId)).id;
  const plantilla = { organizationId, conversationId, templateId, variables };

  if (atiende === "yo" || situacion === "propia") {
    // `escribirEnHilo` con `actor` exige ser el responsable: se toma ANTES de
    // enviar. Si el envío falla después, la conversación queda tomada (A15).
    if (situacion !== "propia") {
      const toma = await operarTrabajo(actor, conversationId, {
        accion: "asumir",
        version: conversacion?.version ?? 0,
      });
      if (toma.estado !== "ok") {
        if (!conversacion) return fallo(409, "estado_incompatible", "No se pudo asumir la conversación");
        return toma.estado === "forbidden" ? falloDeMotivo("sin_permiso") : ATENCION_CAMBIO;
      }
    }
    const { messageId } = await escribirEnHilo(
      { organizationId, conversationId, actor, tramoId },
      () => sendTemplate(plantilla)
    );
    if (atiende === "yo") return { ok: true, messageId, conversationId, atiende };
    return (await devolverAlAgente(actor, conversationId))
      ? { ok: true, messageId, conversationId, atiende }
      : { ok: true, messageId, conversationId, atiende: "yo", aviso: "no_se_devolvio" };
  }

  // Atiende el agente y nadie lleva la conversación: se escribe SIN `actor`,
  // así que lo que `escribirEnHilo` comprueba del actor se comprueba aquí.
  try {
    const { messageId } = await escribirEnHilo({ organizationId, conversationId, tramoId }, async () => {
      const { tx, tramo } = escrituraActual()!;
      if (tramo && actor.politica["tramo.leer"] !== "organizacion") {
        const { tramoConversacion } = schema;
        const [visible] = await tx
          .select({ id: tramoConversacion.id })
          .from(tramoConversacion)
          .where(
            scoped(
              tramoConversacion.organizationId,
              organizationId,
              eq(tramoConversacion.id, tramo.id),
              tramoVisible(actor, tramo.id, true)
            )
          );
        if (!visible) throw new InicioRechazado(fallo(404, "not_found", "Conversación no encontrada"));
      }

      // Entre el cálculo y el candado alguien pudo tomarla, o la persona pudo
      // escribir. Una conversación recién creada ya se ve «con el agente».
      const { decision: ahora } = await calcular(actor, contacto, tx);
      if (ahora.situacion !== (situacion === "nueva" ? "con_agente" : situacion)) {
        throw new InicioRechazado(ATENCION_CAMBIO);
      }
      if (ahora.opciones.agente.motivo) {
        throw new InicioRechazado(falloDeMotivo(ahora.opciones.agente.motivo));
      }

      const enviado = await sendTemplate({ ...plantilla, authorUserId: actor.userId });
      if (situacion === "en_pausa") {
        // Lo mismo que pone «Devolver a la IA» (`operarTrabajo`), sin trabajo que soltar.
        await tx
          .update(schema.conversation)
          .set({ aiEnabled: true, handoffAt: null, handoffReason: null, updatedAt: new Date() })
          .where(
            scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId))
          );
      }
      publicarEnHilo(organizationId, {
        type: "conversation.updated",
        data: { conversation: { id: conversationId } },
      });
      return enviado;
    });
    return { ok: true, messageId, conversationId, atiende };
  } catch (err) {
    if (err instanceof InicioRechazado) return err.fallo;
    throw err;
  }
}

/**
 * «Devolver a la IA» una conversación propia, con la plantilla ya enviada: por
 * eso ningún fallo sale de aquí como error (quien envió la mandaría otra vez).
 */
async function devolverAlAgente(actor: SessionContext, conversationId: string): Promise<boolean> {
  try {
    for (let intento = 0; intento < 3; intento++) {
      const trabajo = await leerTrabajo(actor.organizationId, conversationId);
      const { estado } = await operarTrabajo(actor, conversationId, {
        accion: "devolver_ia",
        version: trabajo?.version ?? 0,
      });
      if (estado === "ok") return true;
      if (estado !== "version_obsoleta") return false;
    }
  } catch (err) {
    console.error("[inicio] la plantilla salió, pero no se pudo devolver la conversación al agente:", err);
  }
  return false;
}
