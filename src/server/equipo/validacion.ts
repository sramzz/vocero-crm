import { z } from "zod";
import { rolesDeEquipo } from "@/lib/equipo";

const identificador = z.string().trim().min(1).max(200);
const nombrePersona = z.string().trim().min(1).max(120);

export const crearSedeSchema = z.object({
  nombre: z.string().trim().min(1).max(120),
}).strict();

export const ambitoEquipoSchema = z.object({
  role: z.enum(rolesDeEquipo),
  sedeIds: z.array(identificador),
}).strict().superRefine(({ role, sedeIds }, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: "custom", path: ["sedeIds"], message });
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
