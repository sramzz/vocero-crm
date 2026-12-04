import { z } from "zod";

/**
 * Edición de una entrada del conocimiento (069 · B01). Los campos válidos
 * dependen del tipo GUARDADO, no de lo que mande el cliente: una P/R solo
 * cambia `question`/`answer`; un bloque, solo `content`. `.strict()` rechaza
 * cualquier otra propiedad en vez de ignorarla en silencio.
 */
const textoPR = {
  question: z.string().trim().min(1, "La pregunta no puede ir vacía").max(500),
  answer: z.string().trim().min(1, "La respuesta no puede ir vacía").max(4000),
};

const cambioQa = z
  .object({ question: textoPR.question.optional(), answer: textoPR.answer.optional() })
  .strict()
  .refine((v) => v.question !== undefined || v.answer !== undefined, {
    message: "Envía la pregunta, la respuesta o ambas",
  });

const cambioBloque = z
  .object({ content: z.string().trim().min(1, "El texto no puede ir vacío").max(8000) })
  .strict();

export type CambioKb =
  | { kind: "qa"; question?: string; answer?: string }
  | { kind: "block"; content: string };

export function validarCambioKb(
  kind: "qa" | "block",
  raw: unknown
): { ok: true; cambio: CambioKb } | { ok: false; detalle: string } {
  const parsed = (kind === "qa" ? cambioQa : cambioBloque).safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      detalle: parsed.error.issues
        .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
        .join("; "),
    };
  }
  return { ok: true, cambio: { kind, ...parsed.data } as CambioKb };
}
