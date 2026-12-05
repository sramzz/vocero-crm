/**
 * 070 — El título de una cita, el mismo en Citas y en el evento de Calendar.
 * Pura.
 */

/** ¿El texto ya dice el nombre de la sede, como palabra aparte? */
function nombra(texto: string, sede: string): boolean {
  const literal = sede.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, "iu").test(texto);
}

/** La sede que `tituloDeCita` le agrega al título; null si no le agrega ninguna. */
export function sedeDelTitulo(input: {
  titulo: string | null;
  sedeNombre: string | null;
  /** Solo con más de una sede activa: con una sola no distingue nada. */
  mostrarSede: boolean;
}): string | null {
  const escrito = input.titulo?.trim();
  const sede = input.mostrarSede ? input.sedeNombre?.trim() : null;
  // Solo lo escrito a mano puede estar nombrando la sede: en «Cita — Luz
  // Norte», «Norte» es el apellido.
  if (!sede || (escrito && nombra(escrito, sede))) return null;
  return sede;
}

export function tituloDeCita(input: {
  titulo: string | null;
  contactName: string | null;
  sedeNombre: string | null;
  /** Solo con más de una sede activa: con una sola no distingue nada. */
  mostrarSede: boolean;
}): string {
  const base = input.titulo?.trim() || (input.contactName ? `Cita — ${input.contactName}` : "Cita");
  const sede = sedeDelTitulo(input);
  return sede ? `${base} · ${sede}` : base;
}
