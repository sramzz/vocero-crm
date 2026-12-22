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

/** Un nombre opcional: en blanco o ausente es «no hay». */
function nombreLimpio(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
}

/**
 * El título que se muestra. 075 — con el modo por profesional lleva, en este
 * orden y cada uno solo si existe: el servicio (como base, si nadie escribió
 * un título), y los sufijos ` · {profesional}`, ` · {sala}` y ` · {sede}`.
 * Quien no pasa los tres nombres nuevos obtiene el título de hoy.
 *
 * Ejemplo: `Valoración — Marta G. · Dra. Ruiz · Consultorio 1`.
 */
export function tituloDeCita(input: {
  titulo: string | null;
  contactName: string | null;
  sedeNombre: string | null;
  /** Solo con más de una sede activa: con una sola no distingue nada. */
  mostrarSede: boolean;
  servicioNombre?: string | null;
  profesionalNombre?: string | null;
  salaNombre?: string | null;
}): string {
  const servicio = nombreLimpio(input.servicioNombre);
  const deLaCita = input.contactName
    ? servicio
      ? `${servicio} — ${input.contactName}`
      : `Cita — ${input.contactName}`
    : (servicio ?? "Cita");
  const base = input.titulo?.trim() || deLaCita;
  return [
    base,
    nombreLimpio(input.profesionalNombre),
    nombreLimpio(input.salaNombre),
    sedeDelTitulo(input),
  ]
    .filter((parte): parte is string => parte !== null)
    .join(" · ");
}
