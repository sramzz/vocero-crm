/**
 * Un cambio que no falla en silencio: `null` si se guardó; si no, el motivo para
 * mostrarlo. Pensado para las pantallas que pintan el cambio antes de guardarlo:
 * sin el motivo, quien lo hizo solo ve que se deshace solo.
 */
export async function guardarCambio(ruta: string, cuerpo: unknown): Promise<string | null> {
  const res = await fetch(ruta, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).catch(() => null);
  if (!res) return "No se guardó: no hay conexión con el servidor.";
  if (res.ok) return null;
  const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return data?.error?.message ?? "No se guardó. Inténtalo de nuevo.";
}
