import type { z } from "zod";

/**
 * Una lectura del cliente que no lanza: `null` si falla la red, si el servidor
 * responde con error o si la respuesta no tiene la forma esperada. La que se
 * aborta también es `null`: quien aborta ya no la espera.
 */
export async function leerJson<T extends z.ZodTypeAny>(ruta: string, esquema: T, signal?: AbortSignal): Promise<z.output<T> | null> {
  try {
    const respuesta = await fetch(ruta, { signal });
    if (!respuesta.ok) return null;
    const leido = esquema.safeParse(await respuesta.json());
    return leido.success ? leido.data : null;
  } catch {
    return null;
  }
}
