import { z } from "zod";

/**
 * 075 — Las palabras del negocio (plan § 11). Cada negocio elige cómo llamar a
 * quien atiende, al lugar y a lo que se agenda: «Doctor» / «Consultorio» /
 * «Tipo de cita» en una clínica, «Profesional» / «Sala» / «Servicio» en
 * general. Se guarda en `organization.metadata.vocabulario`.
 *
 * Regla de redacción para no pelear con el género del español: nunca un
 * adjetivo o artículo pegado a la palabra. Sí: «Agregar doctor», «Sin doctor».
 * No: «Nuevo doctor», «el doctor».
 */
export type Palabra = { uno: string; varios: string };
export type Vocabulario = { profesional: Palabra; sala: Palabra; servicio: Palabra };

export const VOCABULARIOS = {
  general: {
    profesional: { uno: "Profesional", varios: "Profesionales" },
    sala: { uno: "Sala", varios: "Salas" },
    servicio: { uno: "Servicio", varios: "Servicios" },
  },
  clinica: {
    profesional: { uno: "Doctor", varios: "Doctores" },
    sala: { uno: "Consultorio", varios: "Consultorios" },
    servicio: { uno: "Tipo de cita", varios: "Tipos de cita" },
  },
} as const satisfies Record<string, Vocabulario>;

export const VOCABULARIO_POR_DEFECTO: Vocabulario = VOCABULARIOS.general;

const texto = z.string().trim().min(1).max(30);
const palabraSchema = z.object({ uno: texto, varios: texto });

/** Cada texto: recortado, de 1 a 30 caracteres. */
export const vocabularioSchema: z.ZodType<Vocabulario> = z.object({
  profesional: palabraSchema,
  sala: palabraSchema,
  servicio: palabraSchema,
});

/** En minúscula, para dentro de una frase: «Sin doctor». */
export function enFrase(palabra: string): string {
  return palabra.charAt(0).toLocaleLowerCase("es") + palabra.slice(1);
}
