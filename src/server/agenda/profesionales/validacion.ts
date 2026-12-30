/**
 * 075 — Esquemas del catálogo (contrato § 2). Solo `zod` y `@/lib/*`: se
 * prueban sin base ni servidor y los comparten las rutas y las pantallas.
 */
import { z } from "zod";
import { claveEquipamiento, DIAS, LIMITES_075, LIMITES_079 } from "@/lib/agenda-profesionales";

export const nombreSchema = z.string().trim().min(1).max(LIMITES_075.nombre);

const ordenSchema = z.number().int().min(0).max(999);
const etiquetaSchema = z.string().trim().min(1).max(LIMITES_075.etiqueta);

export const especialidadSchema = z.object({ nombre: nombreSchema });

/**
 * 079 — A quién se ofrece primero en una especialidad: el orden del arreglo es
 * el orden. Sin `peso`, el que ya tenía. Repartir exige que alguien pese algo.
 */
export const ordenDeEspecialidadSchema = z.object({
  profesionales: z.array(z.object({
    profesionalId: z.string().min(1),
    peso: z.number().int().min(LIMITES_079.peso.min).max(LIMITES_079.peso.max).optional(),
  })).min(1).max(LIMITES_075.porCatalogo)
    .refine((l) => new Set(l.map((x) => x.profesionalId)).size === l.length, "profesionales: sin repetidos")
    .refine((l) => l.some((x) => x.peso === undefined) || l.some((x) => (x.peso ?? 0) > 0),
      "profesionales: al menos un peso mayor que 0"),
});

export const profesionalCrearSchema = z.object({
  nombre: nombreSchema,
  especialidadIds: z.array(z.string().min(1)).max(20)
    .refine((ids) => new Set(ids).size === ids.length, "especialidadIds: sin repetidos"),
  orden: ordenSchema.optional(),
  memberId: z.string().min(1).nullable().optional(),
  /** 079 — Lo que NO atiende; reemplaza el conjunto. Ausente = no se toca. */
  serviciosExcluidos: z.array(z.string().min(1)).max(LIMITES_075.porCatalogo)
    .refine((ids) => new Set(ids).size === ids.length, "serviciosExcluidos: sin repetidos")
    .optional(),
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
  // 079
  precioCentavos: z.number().int()
    .min(LIMITES_079.precioCentavos.min).max(LIMITES_079.precioCentavos.max).nullable().optional(),
  sesiones: z.number().int()
    .min(LIMITES_079.sesiones.min).max(LIMITES_079.sesiones.max).nullable().optional(),
  /** `[]` se guarda como null: cualquiera. */
  salaIds: z.array(z.string().min(1)).max(LIMITES_075.porCatalogo)
    .refine((ids) => new Set(ids).size === ids.length, "salaIds: sin repetidos")
    .nullable().optional(),
  ocultoAlAgente: z.boolean().optional(),
});

/** 079 — Lo que acepta el alta: al duplicar, la copia nace sin los mismos doctores que el original. */
export const servicioCrearConCopiaSchema = servicioCrearSchema.extend({
  copiarExclusionesDe: z.string().min(1).optional(),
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

/**
 * 075 R04 — un «instante» que llega a una ruta: ISO 8601 con año de cuatro
 * dígitos, un día que existe, y (en UTC) entre 2000 y 2100. Fuera de ahí
 * Postgres lo rechaza (`+010000-01-01T…`) o la fecha ya no es de verdad, y sin
 * este filtro eso terminaba en un 500. Devuelve el texto tal cual.
 */
const INSTANTE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
export const AÑO_MINIMO_INSTANTE = 2000;
export const AÑO_MAXIMO_INSTANTE = 2100;

export function esInstanteValido(texto: string): boolean {
  const partes = INSTANTE_ISO.exec(texto);
  if (!partes) return false;
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  // Date.parse admite el 30 de febrero (lo pasa a marzo): el día se comprueba aparte.
  const calendario = new Date(Date.UTC(anio, mes - 1, dia));
  if (calendario.getUTCFullYear() !== anio || calendario.getUTCMonth() !== mes - 1 || calendario.getUTCDate() !== dia) {
    return false;
  }
  const instante = Date.parse(texto);
  if (Number.isNaN(instante)) return false;
  const delInstante = new Date(instante).getUTCFullYear();
  return delInstante >= AÑO_MINIMO_INSTANTE && delInstante <= AÑO_MAXIMO_INSTANTE;
}

export const MENSAJE_INSTANTE = `Indica una fecha y hora válidas (ISO 8601, año de ${AÑO_MINIMO_INSTANTE} a ${AÑO_MAXIMO_INSTANTE})`;

export const instanteSchema = z.string().max(40).refine(esInstanteValido, MENSAJE_INSTANTE);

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
