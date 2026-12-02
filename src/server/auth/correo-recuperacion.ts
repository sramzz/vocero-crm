import { z } from "zod";
import { getEnv, isMockEnabled } from "@/lib/env";

const relaySchema = z.object({
  url: z.url(),
  token: z.string().min(16),
});

function relay() {
  const env = getEnv();
  if (env.CORREO_RECUPERACION !== "on") return null;
  const config = relaySchema.safeParse({
    url: env.CORREO_RECUPERACION_URL,
    token: env.CORREO_RECUPERACION_TOKEN,
  });
  if (!config.success) return null;
  const url = new URL(config.data.url);
  if (url.username || url.password || url.hash) return null;
  if (url.protocol !== "https:" &&
    !(isMockEnabled() && url.protocol === "http:" && url.hostname === "127.0.0.1")) return null;
  return { url, token: config.data.token };
}

export function correoDeRecuperacionActivo() {
  return relay() !== null;
}

export async function enviarCorreoDeRecuperacion(to: string, enlace: URL) {
  const config = relay();
  if (!config) return;
  try {
    const respuesta = await fetch(config.url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to,
        subject: "Restablece tu contraseña",
        text: `Abre este enlace para elegir una contraseña nueva. Caduca en 30 minutos.\n\n${enlace.href}`,
      }),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    if (!respuesta.ok) console.warn("[correo] El relay rechazó el envío", respuesta.status);
  } catch {
    console.warn("[correo] No se pudo entregar la solicitud al relay");
  }
}
