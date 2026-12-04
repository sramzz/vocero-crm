export async function guardarEquipo(
  ruta: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  datos: object,
  mensaje: string
): Promise<string | null> {
  try {
    const respuesta = await fetch(ruta, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" && !Object.keys(datos).length ? undefined : JSON.stringify(datos),
    });
    if (respuesta.ok) return null;
    const cuerpo: { error?: { message?: string } } | null = await respuesta.json().catch(() => null);
    return cuerpo?.error?.message ?? mensaje;
  } catch {
    return mensaje;
  }
}
