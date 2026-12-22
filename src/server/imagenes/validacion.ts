import { z } from "zod";
import { LIMITES_BANCO } from "@/lib/banco-imagenes";

/**
 * 076 — Validación de lo que llega al banco de imágenes. Sin base de datos:
 * lo importan las rutas y las pruebas.
 */

/**
 * Texto opcional de hasta `max` caracteres, ya recortado. Una cadena vacía (o
 * solo espacios) y `null` son `null`. **`undefined` se queda `undefined`**: la
 * clave no llegó, y un `PATCH` que solo trae `activo` no debe borrar «Cuándo
 * enviarlas».
 */
function textoOpcional(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));
}

function alMenosUna(d: Record<string, unknown>): boolean {
  return Object.values(d).some((v) => v !== undefined);
}

export const albumCrearSchema = z.object({
  nombre: z.string().trim().min(1).max(LIMITES_BANCO.nombre),
  cuando: textoOpcional(LIMITES_BANCO.cuando),
});

export const albumEditarSchema = z
  .object({
    nombre: z.string().trim().min(1).max(LIMITES_BANCO.nombre).optional(),
    cuando: textoOpcional(LIMITES_BANCO.cuando),
    activo: z.boolean().optional(),
  })
  .refine(alMenosUna, { message: "Envía al menos un campo para cambiar" });

export const imagenEditarSchema = z
  .object({
    pie: textoOpcional(LIMITES_BANCO.pie),
    mover: z.enum(["arriba", "abajo"]).optional(),
  })
  .refine(alMenosUna, { message: "Envía el pie o el movimiento" });

export const envioSchema = z.object({
  conversationId: z.string().min(1),
  albumId: z.string().min(1),
  cantidad: z.number().int().min(1).max(LIMITES_BANCO.porEnvio).default(1),
});
