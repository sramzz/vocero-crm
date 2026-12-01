import { z } from "zod";
import { isValidTimeZone, WEEKDAYS } from "@/lib/time/slots";
import { isIsoDate } from "@/lib/time/calendar";

const intervalo = z.object({
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
}).strict().refine((value) => value.start < value.end, "La hora final debe ser posterior a la inicial");

const weeklyHoursSchema = z.object({
  mon: z.array(intervalo),
  tue: z.array(intervalo),
  wed: z.array(intervalo),
  thu: z.array(intervalo),
  fri: z.array(intervalo),
  sat: z.array(intervalo),
  sun: z.array(intervalo),
}).strict().superRefine((weeklyHours, ctx) => {
  for (const dia of WEEKDAYS) {
    const intervalos = weeklyHours[dia];
    for (let index = 1; index < intervalos.length; index += 1) {
      const anterior = intervalos[index - 1];
      const actual = intervalos[index];
      if (anterior && actual && anterior.end > actual.start) {
        ctx.addIssue({ code: "custom", path: [dia, index, "start"], message: "Los intervalos no pueden solaparse" });
      }
    }
  }
});

const fechasCerradas = z.array(z.string().refine(isIsoDate, "Usa fechas reales en formato AAAA-MM-DD"))
  .max(100).refine((fechas) => new Set(fechas).size === fechas.length, "No repitas fechas cerradas");

export const horarioSchema = z.object({
  weeklyHours: weeklyHoursSchema,
  timezone: z.string().min(1).max(120).refine(isValidTimeZone, "Selecciona una zona horaria IANA válida"),
  umbralMinutos: z.number().int().min(1).max(1440),
  fechasCerradas,
}).strict();

export const configuracionSedeSchema = z.object({
  sedeId: z.string().trim().min(1).max(200),
  modoReparto: z.enum(["shared", "individual"]),
  cupo: z.number().int().min(1).max(1000),
  horario: horarioSchema,
}).strict();

export const configuracionRecepcionSchema = z.object({
  horario: horarioSchema,
}).strict();

export const operacionesResponseSchema = z.object({
  sedes: z.array(z.object({
    id: z.string(),
    nombre: z.string(),
    modoReparto: z.enum(["shared", "individual"]),
    cupo: z.number().int(),
    horario: horarioSchema,
  })),
  recepcion: z.object({
    phoneNumberId: z.string(),
    displayPhoneNumber: z.string().nullable(),
    horario: horarioSchema,
  }).nullable(),
});
