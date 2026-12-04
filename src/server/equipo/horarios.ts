import { eq, inArray, isNull } from "drizzle-orm";
import {
  addDaysISO,
  dayIsoInTz,
  isValidTimeZone,
  weekdayKeyOf,
  zonedWallClockToUtc,
  type Interval,
  type WeekdayKey,
} from "@/lib/time/slots";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";

export type HorarioSemanal = Record<WeekdayKey, Interval[]>;

export type ConfiguracionHorario = {
  weeklyHours: HorarioSemanal;
  timezone: string;
  umbralMinutos: number;
  fechasCerradas: string[];
};

export type PoliticaSede = {
  id: string;
  nombre: string;
  modoReparto: "shared" | "individual";
  cupo: number;
  horario: ConfiguracionHorario;
};

export async function configuracionDeOperacion(organizationId: string) {
  const db = getDb();
  const sedes = await db.select({
    id: schema.sede.id,
    nombre: schema.sede.nombre,
    modoReparto: schema.sede.modoReparto,
    cupo: schema.sede.cupo,
  }).from(schema.sede)
    .where(scoped(schema.sede.organizationId, organizationId, isNull(schema.sede.retiradaAt)))
    .orderBy(schema.sede.nombre, schema.sede.id);
  const schedules = sedes.length
    ? await db.select().from(schema.horarioSede)
      .where(scoped(schema.horarioSede.organizationId, organizationId,
        inArray(schema.horarioSede.sedeId, sedes.map(({ id }) => id))))
    : [];
  const porSede = new Map(schedules.map((fila) => [fila.sedeId, configuracionDeFila(fila)]));
  return sedes.map((sede) => ({
    ...sede,
    horario: porSede.get(sede.id) ?? HORARIO_PREDETERMINADO,
  }));
}

export async function configuracionDeRecepcion(organizationId: string) {
  const db = getDb();
  const [numero] = await db.select({
    phoneNumberId: schema.metaCredentials.phoneNumberId,
    displayPhoneNumber: schema.metaCredentials.displayPhoneNumber,
  }).from(schema.metaCredentials)
    .where(scoped(schema.metaCredentials.organizationId, organizationId))
    .limit(1);
  if (!numero) return null;
  return {
    ...numero,
    horario: await horarioDeRecepcion(organizationId, numero.phoneNumberId),
  };
}

export async function guardarConfiguracionSede(
  organizationId: string,
  input: { sedeId: string; modoReparto: "shared" | "individual"; cupo: number; horario: ConfiguracionHorario }
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    await bloquearEquipo(tx, organizationId);
    const [sede] = await tx.select({ id: schema.sede.id })
      .from(schema.sede)
      .where(scoped(schema.sede.organizationId, organizationId,
        eq(schema.sede.id, input.sedeId), isNull(schema.sede.retiradaAt)))
      .for("update");
    if (!sede) return false;
    await tx.update(schema.sede).set({
      modoReparto: input.modoReparto,
      cupo: input.cupo,
    }).where(scoped(schema.sede.organizationId, organizationId,
      eq(schema.sede.id, input.sedeId)));
    await tx.insert(schema.horarioSede).values({
      organizationId,
      sedeId: input.sedeId,
      ...input.horario,
    }).onConflictDoUpdate({
      target: [schema.horarioSede.organizationId, schema.horarioSede.sedeId],
      set: input.horario,
    });
    return true;
  });
}

export async function guardarConfiguracionRecepcion(
  organizationId: string,
  horario: ConfiguracionHorario
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    await bloquearEquipo(tx, organizationId);
    const [numero] = await tx.select({
      phoneNumberId: schema.metaCredentials.phoneNumberId,
    }).from(schema.metaCredentials)
      .where(scoped(schema.metaCredentials.organizationId, organizationId))
      .limit(1);
    if (!numero) return false;
    await tx.insert(schema.horarioRecepcion).values({
      organizationId,
      phoneNumberId: numero.phoneNumberId,
      ...horario,
    }).onConflictDoUpdate({
      target: [schema.horarioRecepcion.organizationId, schema.horarioRecepcion.phoneNumberId],
      set: horario,
    });
    return true;
  });
}

export const HORARIO_PREDETERMINADO: ConfiguracionHorario = {
  weeklyHours: {
    mon: [{ start: "09:00", end: "18:00" }],
    tue: [{ start: "09:00", end: "18:00" }],
    wed: [{ start: "09:00", end: "18:00" }],
    thu: [{ start: "09:00", end: "18:00" }],
    fri: [{ start: "09:00", end: "18:00" }],
    sat: [],
    sun: [],
  },
  timezone: "America/Bogota",
  umbralMinutos: 25,
  fechasCerradas: [],
};

export async function horarioDeSede(organizationId: string, sedeId: string,
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()) {
  const [fila] = await db.select().from(schema.horarioSede)
    .where(scoped(schema.horarioSede.organizationId, organizationId,
      eq(schema.horarioSede.sedeId, sedeId)));
  return fila ? configuracionDeFila(fila) : HORARIO_PREDETERMINADO;
}

export async function horarioDeRecepcion(organizationId: string, phoneNumberId: string,
  db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()) {
  const [fila] = await db.select().from(schema.horarioRecepcion)
    .where(scoped(schema.horarioRecepcion.organizationId, organizationId,
      eq(schema.horarioRecepcion.phoneNumberId, phoneNumberId)));
  return fila ? configuracionDeFila(fila) : HORARIO_PREDETERMINADO;
}

function configuracionDeFila(fila: {
  weeklyHours: Partial<HorarioSemanal>;
  timezone: string;
  umbralMinutos: number;
  fechasCerradas: string[];
}): ConfiguracionHorario {
  const { mon = [], tue = [], wed = [], thu = [], fri = [], sat = [], sun = [] } = fila.weeklyHours;
  return {
    weeklyHours: { mon, tue, wed, thu, fri, sat, sun },
    timezone: fila.timezone,
    umbralMinutos: fila.umbralMinutos,
    fechasCerradas: fila.fechasCerradas,
  };
}

export function estaEnHorario(instante: Date, horario: ConfiguracionHorario): boolean {
  if (!Number.isFinite(instante.getTime()) || !isValidTimeZone(horario.timezone)) return false;
  const fecha = dayIsoInTz(instante, horario.timezone);
  if (horario.fechasCerradas.includes(fecha)) return false;
  const dia = weekdayKeyOf(fecha, horario.timezone);
  if (!dia) return false;
  return (horario.weeklyHours[dia] ?? []).some((intervalo) => {
    const apertura = zonedWallClockToUtc(fecha, intervalo.start, horario.timezone);
    const cierre = zonedWallClockToUtc(fecha, intervalo.end, horario.timezone);
    return apertura !== null && cierre !== null &&
      instante >= apertura && instante < cierre && cierre > apertura;
  });
}

export function minutosDeServicio(input: {
  desde: Date;
  hasta: Date;
  horario: ConfiguracionHorario;
}): number {
  const { desde, hasta, horario } = input;
  if (!Number.isFinite(desde.getTime()) || !Number.isFinite(hasta.getTime()) ||
      hasta <= desde || !isValidTimeZone(horario.timezone)) return 0;

  const primerDia = dayIsoInTz(desde, horario.timezone);
  const ultimoDia = dayIsoInTz(hasta, horario.timezone);
  const cerradas = new Set(horario.fechasCerradas);
  let fecha = primerDia;
  let minutos = 0;
  for (let recorridos = 0; fecha <= ultimoDia && recorridos < 36600; recorridos++) {
    if (!cerradas.has(fecha)) {
      const dia = weekdayKeyOf(fecha, horario.timezone);
      for (const intervalo of dia ? horario.weeklyHours[dia] ?? [] : []) {
        const apertura = zonedWallClockToUtc(fecha, intervalo.start, horario.timezone);
        const cierre = zonedWallClockToUtc(fecha, intervalo.end, horario.timezone);
        if (!apertura || !cierre || cierre <= apertura) continue;
        const inicioEfectivo = Math.max(desde.getTime(), apertura.getTime());
        const finEfectivo = Math.min(hasta.getTime(), cierre.getTime());
        minutos += Math.max(0, finEfectivo - inicioEfectivo) / 60_000;
      }
    }
    fecha = addDaysISO(fecha, 1);
  }
  return minutos;
}

export function superaUmbral(input: {
  desde: Date;
  hasta: Date;
  horario: ConfiguracionHorario;
}): boolean {
  return minutosDeServicio(input) > input.horario.umbralMinutos;
}

export function proximaApertura(
  desde: Date,
  horario: ConfiguracionHorario
): Date | null {
  if (!Number.isFinite(desde.getTime()) || !isValidTimeZone(horario.timezone)) return null;
  if (estaEnHorario(desde, horario)) return desde;

  const cerradas = new Set(horario.fechasCerradas);
  let fecha = dayIsoInTz(desde, horario.timezone);
  for (let offset = 0; offset < 370; offset++, fecha = addDaysISO(fecha, 1)) {
    if (cerradas.has(fecha)) continue;
    const dia = weekdayKeyOf(fecha, horario.timezone);
    for (const intervalo of dia ? horario.weeklyHours[dia] ?? [] : []) {
      const apertura = zonedWallClockToUtc(fecha, intervalo.start, horario.timezone);
      if (apertura && apertura >= desde) return apertura;
    }
  }
  return null;
}
