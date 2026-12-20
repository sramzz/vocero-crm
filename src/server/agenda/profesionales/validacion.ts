/**
 * 075 — Esquemas del catálogo (contrato § 2). Solo `zod` y `@/lib/*`: se
 * prueban sin base ni servidor y los comparten las rutas y las pantallas.
 */
import { z } from "zod";
import { claveEquipamiento, DIAS, LIMITES_075 } from "@/lib/agenda-profesionales";

export const nombreSchema = z.string().trim().min(1).max(LIMITES_075.nombre);

const ordenSchema = z.number().int().min(0).max(999);
const etiquetaSchema = z.string().trim().min(1).max(LIMITES_075.etiqueta);

export const especialidadSchema = z.object({ nombre: nombreSchema });

export const profesionalCrearSchema = z.object({
  nombre: nombreSchema,
  especialidadIds: z.array(z.string().min(1)).max(20)
    .refine((ids) => new Set(ids).size === ids.length, "especialidadIds: sin repetidos"),
  orden: ordenSchema.optional(),
  memberId: z.string().min(1).nullable().optional(),
});

export const profesionalEditarSchema = profesionalCrearSchema.partial().extend({
  activo: z.boolean().optional(),
  /** Desactivar aunque tenga citas por venir (las citas no se tocan). */
  confirmarConCitas: z.boolean().optional(),
});

export const salaCrearSchema = z.object({
  sedeId: z.string().min(1),
  nombre: nombreSchema,
  orden: ordenSchema.optional(),
  equipamiento: z.array(etiquetaSchema).max(LIMITES_075.etiquetasPorSala).optional(),
  limpiezaMinutos: z.number().int()
    .min(LIMITES_075.limpiezaMinutos.min).max(LIMITES_075.limpiezaMinutos.max).nullable().optional(),
});

export const salaEditarSchema = salaCrearSchema.omit({ sedeId: true }).partial().extend({
  activa: z.boolean().optional(),
  /** Desactivar aunque tenga citas por venir (las citas no se tocan). */
  confirmarConCitas: z.boolean().optional(),
});

export const servicioCrearSchema = z.object({
  nombre: nombreSchema,
  duracionMinutos: z.number().int()
    .min(LIMITES_075.duracionMinutos.min).max(LIMITES_075.duracionMinutos.max),
  descripcion: z.string().max(LIMITES_075.descripcion).nullable().optional(),
  especialidadId: z.string().min(1).nullable().optional(),
  equipamientoRequerido: z.string().trim().max(LIMITES_075.etiqueta).nullable().optional(),
  agendablePorAgente: z.boolean().optional(),
  predeterminado: z.boolean().optional(),
  orden: ordenSchema.optional(),
});

export const servicioEditarSchema = servicioCrearSchema.partial().extend({
  activo: z.boolean().optional(),
});

const hora = z.string().regex(/^\d{2}:\d{2}$/);

export const franjaSchema = z.object({
  dia: z.enum(DIAS as [(typeof DIAS)[number], ...(typeof DIAS)[number][]]),
  inicio: hora,
  fin: hora,
  sedeId: z.string().min(1),
  servicioIds: z.array(z.string().min(1)).min(1).max(60).nullable(),
});

export const franjasSchema = z.object({
  franjas: z.array(franjaSchema).max(LIMITES_075.franjasPorProfesional),
});

export const ausenciaSchema = z.object({
  profesionalId: z.string().min(1),
  desdeUtc: z.string().datetime(),
  hastaUtc: z.string().datetime(),
  motivo: z.string().max(120).optional(),
});

/**
 * Recorta, quita vacías y quita duplicadas comparando con `claveEquipamiento`.
 * Conserva la primera forma escrita.
 */
export function normalizarEquipamiento(lista: string[]): string[] {
  const vistas = new Set<string>();
  const salida: string[] = [];
  for (const crudo of lista) {
    const texto = crudo.trim();
    if (!texto) continue;
    const clave = claveEquipamiento(texto);
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    salida.push(texto);
  }
  return salida;
}
