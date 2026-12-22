import { asc, count, eq, gt } from "drizzle-orm";
import { herramientasEfectivas } from "@/lib/agent-roles";
import { elegirImagenes, extensionDe, LIMITES_BANCO, textoDePrueba } from "@/lib/banco-imagenes";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { capabilitiesFor } from "@/server/channels/capabilities";
import { leerImagen } from "@/server/imagenes/banco";
import { EscrituraHiloError, escribirEnHilo } from "@/server/inbox/escritura-hilo";
import { MENSAJE_TIEMPO_AGOTADO, SendError, sendMediaMessage } from "@/server/inbox/send";
import { guardarRespuestaDePrueba } from "@/server/lab/sandbox";

/**
 * 076 — El cerebro envía imágenes de un álbum del banco a una conversación
 * (`POST /api/bot/images`).
 *
 * Las guardas, en este orden: la conversación existe y la IA no está en
 * pausa, la herramienta «Enviar imágenes» está encendida en el perfil, el
 * álbum está activo y tiene imágenes, el canal admite adjuntos, y el tope de
 * 10 imágenes por conversación en 24 h. Una imagen que la conversación ya
 * recibió en los últimos 30 días no se repite.
 *
 * Las imágenes salen una tras otra por `sendMediaMessage`, con una COPIA del
 * archivo (nunca el id del banco), dentro de `escribirEnHilo` con `bot: true`
 * y marcadas como mensaje de la IA. En una conversación de prueba no sale
 * nada: cada imagen queda como una línea de texto (el sender no se toca).
 */

export type ResultadoEnvioImagenes =
  | {
      ok: true;
      enviadas: { imagenId: string; messageId: string; pie: string | null }[];
      fallidas: number;
      restantes: number;
      motivo: null | "sin_nuevas";
    }
  | { ok: false; status: 404 | 409 | 502; code: string; message: string };

/** Los `SendError` que son un 409 tipado; los demás son un 502. */
const CODIGOS_409: ReadonlySet<string> = new Set(["window_closed", "message_limit", "sandbox_violation"]);

export async function enviarImagenesPorElCerebro(input: {
  organizationId: string;
  conversationId: string;
  albumId: string;
  cantidad: number;
}): Promise<ResultadoEnvioImagenes> {
  const db = getDb();
  const { organizationId, conversationId, albumId } = input;

  // 1. La conversación.
  const convRows = await db
    .select({
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      isTest: schema.conversation.isTest,
      channel: schema.conversation.channel,
    })
    .from(schema.conversation)
    .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, conversationId)))
    .limit(1);
  const conv = convRows[0];
  if (!conv) {
    return { ok: false, status: 404, code: "not_found", message: "Conversación no encontrada" };
  }
  // 2. Misma regla que `/api/bot/messages`: con una persona al frente, el
  // cerebro no toca la conversación.
  if (!conv.aiEnabled || conv.handoffAt) {
    return {
      ok: false,
      status: 409,
      code: "ai_paused",
      message: "La IA está en pausa en esta conversación",
    };
  }

  // 3. La herramienta. Sin perfil, como sin configurar: las optativas no cuentan.
  const perfiles = await db
    .select({ tools: schema.agentProfile.tools })
    .from(schema.agentProfile)
    .where(scoped(schema.agentProfile.organizationId, organizationId))
    .limit(1);
  if (!herramientasEfectivas(perfiles[0]?.tools).includes("imagenes")) {
    return {
      ok: false,
      status: 409,
      code: "herramienta_apagada",
      message: "La herramienta «Enviar imágenes» está apagada en el perfil del agente",
    };
  }

  // 4. El álbum activo y sus imágenes.
  const albumes = await db
    .select({ id: schema.albumImagenes.id, nombre: schema.albumImagenes.nombre })
    .from(schema.albumImagenes)
    .where(scoped(schema.albumImagenes.organizationId, organizationId, eq(schema.albumImagenes.id, albumId), eq(schema.albumImagenes.activo, true)))
    .limit(1);
  const album = albumes[0];
  if (!album) {
    return {
      ok: false,
      status: 404,
      code: "album_no_encontrado",
      message: "Ese álbum no existe o está en pausa. Vuelve a leer el perfil y usa un id de imagenes.albumes",
    };
  }
  const imagenes = await db
    .select({ id: schema.imagenBanco.id, pie: schema.imagenBanco.pie })
    .from(schema.imagenBanco)
    .where(scoped(schema.imagenBanco.organizationId, organizationId, eq(schema.imagenBanco.albumId, album.id)))
    .orderBy(asc(schema.imagenBanco.orden), asc(schema.imagenBanco.createdAt));
  if (imagenes.length === 0) {
    return { ok: false, status: 409, code: "album_vacio", message: "Ese álbum no tiene imágenes" };
  }

  // 5. El canal (en el Laboratorio no se mira: no sale nada).
  if (!conv.isTest && !capabilitiesFor(conv.channel).outboundMedia) {
    return {
      ok: false,
      status: 409,
      code: "canal_sin_imagenes",
      message: "Por este canal no se pueden enviar imágenes. Sigue con texto",
    };
  }

  // 6. El tope de 24 h.
  const [recientes] = await db
    .select({ n: count() })
    .from(schema.imagenEnvio)
    .where(scoped(schema.imagenEnvio.organizationId, organizationId, eq(schema.imagenEnvio.conversationId, conversationId), gt(schema.imagenEnvio.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000))));
  const en24h = Number(recientes?.n ?? 0);
  if (en24h >= LIMITES_BANCO.porConversacionEn24h) {
    return {
      ok: false,
      status: 409,
      code: "limite_imagenes",
      message: `Ya se enviaron ${LIMITES_BANCO.porConversacionEn24h} imágenes a esta conversación en las últimas 24 horas. Sigue con texto`,
    };
  }
  const cantidad = Math.min(input.cantidad, LIMITES_BANCO.porConversacionEn24h - en24h);

  // 7. Lo que esta conversación ya recibió en los últimos 30 días.
  const previas = await db
    .select({ imagenId: schema.imagenEnvio.imagenId })
    .from(schema.imagenEnvio)
    .where(scoped(schema.imagenEnvio.organizationId, organizationId, eq(schema.imagenEnvio.conversationId, conversationId), gt(schema.imagenEnvio.createdAt, new Date(Date.now() - LIMITES_BANCO.memoriaDias * 24 * 60 * 60 * 1000))));
  const { elegidas, restantes, motivo } = elegirImagenes({
    imagenes,
    yaEnviadas: new Set(previas.map((p) => p.imagenId)),
    cantidad,
  });

  // 8.
  if (elegidas.length === 0) {
    return { ok: true, enviadas: [], fallidas: 0, restantes: 0, motivo: "sin_nuevas" };
  }

  // 9. Una tras otra: deben llegar en orden. En cuanto sale una imagen, la
  // respuesta es 200: tras el primer fallo se deja de enviar y se cuenta lo
  // que salió y lo que no.
  const enviadas: { imagenId: string; messageId: string; pie: string | null }[] = [];
  let fallidas = 0;
  // La que quedó anotada por tiempo agotado cuenta como recibida: no vuelve a `restantes`.
  let anotadaPorTiempo = 0;
  for (const imagenId of elegidas) {
    const imagen = imagenes.find((i) => i.id === imagenId);
    if (!imagen) continue;
    try {
      let messageId: string;
      if (conv.isTest) {
        ({ messageId } = await guardarRespuestaDePrueba({
          organizationId,
          conversationId,
          text: textoDePrueba(album.nombre, imagen.pie),
        }));
      } else {
        const leida = await leerImagen(organizationId, imagen.id);
        if (!leida) {
          console.error("[076] falta el archivo", imagen.id);
          fallidas++;
          continue;
        }
        const { data, mimeType } = leida;
        ({ messageId } = await escribirEnHilo({ organizationId, conversationId, bot: true }, () =>
          sendMediaMessage({
            conversationId,
            organizationId,
            file: { data, mimeType, fileName: `imagen.${extensionDe(mimeType)}` },
            caption: imagen.pie ?? undefined,
            aiGenerated: true,
          })
        ));
      }
      // La imagen ya salió: si no se puede anotar, no se le dice al cerebro que falló (reintentaría y la
      // mandaría otra vez). Se registra con su causa y se cuenta como enviada.
      try {
        await db.insert(schema.imagenEnvio).values({
          id: newId("imagenEnvio"),
          organizationId,
          conversationId,
          imagenId: imagen.id,
          messageId,
        });
      } catch (errAnotar) {
        console.error("[076] la imagen salió pero no se pudo anotar el envío", imagen.id, messageId, errAnotar);
      }
      enviadas.push({ imagenId: imagen.id, messageId, pie: imagen.pie });
    } catch (err) {
      if (err instanceof SendError) {
        // Meta no contestó: la imagen pudo haber salido. Cuenta para el tope
        // y no se repite. Ningún otro `SendError` se anota.
        if (err.code === "meta_unavailable" && err.message === MENSAJE_TIEMPO_AGOTADO) {
          // Si tampoco se puede anotar, la respuesta sigue siendo la del
          // tiempo agotado («pudo haber salido»), no un 500 sin explicación.
          try {
            await db.insert(schema.imagenEnvio).values({
              id: newId("imagenEnvio"),
              organizationId,
              conversationId,
              imagenId: imagen.id,
              messageId: err.messageId ?? null,
            });
            anotadaPorTiempo = 1;
          } catch (errAnotar) {
            console.error("[076] la imagen en duda no se pudo anotar", imagen.id, errAnotar);
          }
        }
        if (enviadas.length === 0) {
          return {
            ok: false,
            status: CODIGOS_409.has(err.code) ? 409 : 502,
            code: err.code,
            message: err.message,
          };
        }
      } else {
        if (enviadas.length === 0) throw err;
        if (!(err instanceof EscrituraHiloError)) console.error("[076] error tras enviar", err);
      }
      fallidas++;
      break;
    }
  }

  return {
    ok: true,
    enviadas,
    fallidas,
    restantes: restantes + elegidas.length - enviadas.length - anotadaPorTiempo,
    motivo: motivo ?? null,
  };
}
