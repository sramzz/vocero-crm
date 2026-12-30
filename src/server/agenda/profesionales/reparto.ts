/**
 * 079 — A quién se ofrece primero cada persona cuando el negocio reparte entre
 * varios profesionales (reglas `azar` y `reparto`, plan § 5.3). PURO: sin base,
 * sin reloj y sin azar de verdad. La misma persona ve siempre el mismo orden y,
 * entre muchas personas, el reparto se acerca a los pesos.
 */

/** Un número en (0, 1) que solo depende del texto. FNV-1a de 32 bits + mezcla final. */
export function fraccionDeSemilla(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) + 0.5) / 4294967296;
}

/**
 * id → puesto (0 = se ofrece primero) para UNA persona: muestreo ponderado sin
 * reemplazo (Efraimidis y Spirakis), así que la probabilidad de quedar primero
 * es `peso / suma de pesos`. Con `azar` todos pesan lo mismo. Los de peso 0 van
 * siempre al final.
 */
export function rangoPorReparto(input: {
  profesionales: { id: string; peso: number }[];
  semilla: string;
  regla: "azar" | "reparto";
}): Record<string, number> {
  const claves = input.profesionales.map(({ id, peso: suyo }) => {
    const peso = input.regla === "azar" ? 1 : suyo;
    const sorteo = -Math.log(fraccionDeSemilla(`${input.semilla}|${id}`));
    return { id, sinPeso: !(peso > 0), clave: peso > 0 ? sorteo / peso : sorteo };
  });
  claves.sort((a, b) =>
    Number(a.sinPeso) - Number(b.sinPeso) || a.clave - b.clave || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return Object.fromEntries(claves.map(({ id }, puesto) => [id, puesto]));
}

/** La semilla de una consulta: persona + especialidad. Sin persona no hay sorteo. */
export function semillaDeReparto(contactId: string | null | undefined, especialidadId: string | null): string | null {
  return contactId ? `${contactId}|${especialidadId ?? "sin"}` : null;
}
