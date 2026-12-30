import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { LIMITES_078 } from "@/lib/disponibilidad-fechas";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import { guardarFechas, simularFechas, type GuardadoFechas } from "@/server/agenda/profesionales/fechas";
import { respuestaDeFechas } from "@/server/agenda/profesionales/fechas-http";
import {
  profesionalesDisabledResponse,
  profesionalesEnabled,
} from "@/server/agenda/profesionales/flag";
import { buscarProfesional } from "@/server/agenda/profesionales/horario-http";

export const dynamic = "force-dynamic";

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const dia = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
const ids = z.array(z.string().min(1)).max(60).default([]);

const guardarSchema = z.object({
  profesionalId: z.string().min(1),
  clase: z.enum(["atiende", "no_atiende"]),
  dias: z.array(fecha).min(1).max(LIMITES_078.diasPorGuardado).nullish(),
  repetir: z.object({
    dias: z.array(dia).min(1).max(7),
    desde: fecha,
    hasta: fecha,
    omitirFestivos: z.boolean(),
  }).nullish(),
  rangos: z.array(z.object({ inicio: hora, fin: hora })).max(LIMITES_078.rangosPorDia).default([]),
  todoElDia: z.boolean().default(false),
  motivo: z.string().max(LIMITES_078.motivo).nullish(),
  sedeId: z.string().min(1).nullish(),
  salaId: z.string().min(1).nullish(),
  reemplaza: z.discriminatedUnion("alcance", [
    z.object({ alcance: z.literal("dia"), ids, ausenciaIds: ids }),
    z.object({ alcance: z.literal("serie"), serieId: z.string().min(1) }),
  ]).nullish(),
});

/**
 * 078 § 2.3 — Guarda horas de un profesional en uno o varios días, una serie, o
 * días en que no atiende. Los días que chocan se omiten y se listan. Con
 * `?simular=1` no escribe y dice qué pasaría con cada día.
 */
export const POST = withAuth(async (session, req: Request) => {
  if (!profesionalesEnabled()) return profesionalesDisabledResponse();
  const body = await parseBody(req, guardarSchema as z.ZodType<z.output<typeof guardarSchema>>);
  if (!body.ok) return body.response;
  const d = body.data;
  if (!(await buscarProfesional(session.organizationId, d.profesionalId))) return respuestaDeError("not_found");

  const entrada: GuardadoFechas = {
    profesionalId: d.profesionalId,
    clase: d.clase,
    dias: d.dias ?? null,
    repetir: d.repetir ?? null,
    rangos: d.rangos,
    todoElDia: d.todoElDia,
    motivo: d.motivo ?? null,
    sedeId: d.sedeId ?? null,
    salaId: d.salaId ?? null,
    reemplaza: d.reemplaza ?? null,
  };
  if (new URL(req.url).searchParams.get("simular") === "1") {
    return respuestaDeFechas(await simularFechas(session, entrada));
  }
  return respuestaDeFechas(await guardarFechas(session, entrada));
});
