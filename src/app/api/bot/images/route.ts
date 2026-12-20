import { apiError, parseBody } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { enviarImagenesPorElCerebro } from "@/server/imagenes/envio";
import { envioSchema } from "@/server/imagenes/validacion";
import { errorEscrituraHilo } from "@/server/inbox/escritura-hilo";

export const dynamic = "force-dynamic";

/**
 * 076 — El cerebro envía imágenes de un álbum del banco a una conversación.
 *
 * Cuerpo: `{ conversationId, albumId, cantidad? }` (cantidad de 1 a 3, 1 por
 * defecto). El archivo nunca viaja: el CRM lo lee de su banco y lo manda por
 * el mismo camino que un adjunto de la bandeja, marcado como IA. Reglas en
 * `src/server/imagenes/envio.ts`.
 *
 * 200 `{ enviadas, fallidas, restantes, motivo }`: en cuanto sale una imagen
 * la respuesta es 200, con lo que salió y lo que no. `motivo: "sin_nuevas"`
 * con `enviadas: []` no es un error.
 *
 * Errores (contrato § 1.2): 401 · 404 `not_found`, `album_no_encontrado` ·
 * 409 `ai_paused`, `herramienta_apagada`, `album_vacio`, `canal_sin_imagenes`,
 * `limite_imagenes`, `window_closed`, `message_limit`, `sandbox_violation`,
 * `no_org` · 422 `invalid_body` · 502 el código del `SendError`
 * (`meta_error`, `upload_failed`, `not_connected`, `reconnect_required`,
 * `meta_unavailable`). Un 502 `meta_unavailable` con el mensaje de tiempo
 * agotado quiere decir que la imagen pudo haber salido: el CRM la anota como
 * enviada. El peor caso tarda unos 4 minutos (tres imágenes lentas).
 */
export async function POST(req: Request) {
  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }

  const body = await parseBody(req, envioSchema);
  if (!body.ok) return body.response;

  let res;
  try {
    res = await enviarImagenesPorElCerebro({ organizationId, ...body.data });
  } catch (err) {
    const alcance = errorEscrituraHilo(err);
    if (alcance) return alcance;
    throw err;
  }
  if (!res.ok) return apiError(res.status, res.code, res.message);

  return Response.json({
    enviadas: res.enviadas,
    fallidas: res.fallidas,
    restantes: res.restantes,
    motivo: res.motivo,
  });
}
