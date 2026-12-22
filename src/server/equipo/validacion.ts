import { z } from "zod";
import { rolesDeEquipo } from "@/lib/equipo";
import { profesionalesEnabled } from "@/server/agenda/profesionales/flag";

const identificador = z.string().trim().min(1).max(200);
const nombrePersona = z.string().trim().min(1).max(120);

export const crearSedeSchema = z.object({
  nombre: z.string().trim().min(1).max(120),
}).strict();

/** 075 — Un texto opcional que, vacío, se guarda como null. */
const textoONulo = (max: number) =>
  z.string().trim().max(max).transform((texto) => (texto === "" ? null : texto)).nullable().optional();

/** 075 — Nombre, dirección y enlace de Google Maps de una sede (contrato § 2.11). */
export const editarSedeSchema = z.object({
  nombre: z.string().trim().min(1).max(120).optional(),
  direccion: textoONulo(200),
  mapsUrl: textoONulo(500).refine(
    (url) => url == null || url.startsWith("https://"),
    "El enlace de Maps debe empezar por https://"
  ),
}).strict().refine(
  (cambios) => Object.values(cambios).some((valor) => valor !== undefined),
  "Indica al menos un campo"
);

export const ambitoEquipoSchema = z.object({
  role: z.enum(rolesDeEquipo),
  sedeIds: z.array(identificador),
}).strict().superRefine(({ role, sedeIds }, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: "custom", path: ["sedeIds"], message });
  // 075 — El rol del doctor solo existe con la bandera; sin ella no se acepta ni
  // en un alta ni en un cambio de rol. No lleva sedes: las suyas salen de su horario.
  if (role === "profesional") {
    if (!profesionalesEnabled()) {
      ctx.addIssue({ code: "custom", path: ["role"], message: "Rol no disponible" });
      return;
    }
    if (sedeIds.length) error("Un profesional no lleva sedes: salen de su horario");
    return;
  }
  if (sedeIds.length !== new Set(sedeIds).size) error("Las sedes deben ser distintas");
  if (role === "member" && sedeIds.length !== 1) error("Un operador requiere una sede");
  if (role === "supervisor" && !sedeIds.length) error("Un supervisor requiere al menos una sede");
  if (role === "owner" && sedeIds.length) error("El propietario tiene acceso a todas las sedes");
});

const credenciales = {
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
};

export const crearCuentaSchema = z.union([
  ambitoEquipoSchema.safeExtend({
    ...credenciales,
    nombre: nombrePersona,
    apellido: nombrePersona,
  }),
  z.object({ ...credenciales, name: nombrePersona }).strict(),
]);

export const editarRecepcionSchema = z.object({
  memberId: identificador,
  phoneNumberId: identificador,
  permitir: z.boolean(),
}).strict();

const reglaWhatsappSchema = z.object({
  respuesta: z.string().trim().min(1).max(120),
  sedeId: identificador,
}).strict();

export const configuracionWhatsappSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("dedicated"),
    sedeId: identificador,
  }).strict(),
  z.object({
    mode: z.literal("shared"),
    pregunta: z.string().trim().min(1).max(500),
    respuestas: z.array(reglaWhatsappSchema).min(1).max(100),
  }).strict(),
]);
