// 078 — Lo que comparten los guiones `scripts/e2e-disponibilidad*.mjs`: los
// datos propios de la spec (e2e.md § 1, regla 6), los días lejanos y las
// llamadas a la API de fechas sueltas.
import { C, CORRIDA, api, sql } from "./profesionales-e2e.mjs";
import { diaLejano, sumarDias } from "./profesionales-fechas.mjs";

/** Días a más de 70 días: LEJ1, LEJ3 y LEJ4 son martes seguidos; LEJ2, el jueves tras LEJ1. */
export const LEJ1 = diaLejano("tue", 70);
export const LEJ2 = sumarDias(LEJ1, 2);
export const LEJ3 = sumarDias(LEJ1, 7);
export const LEJ4 = sumarDias(LEJ1, 14);

export const codigo = (r) => r.json?.error?.code ?? null;
/** `409 slot_taken` = estado Y código. */
export const es = (r, status, code) => r.status === status && (code === undefined || codigo(r) === code);
export const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

/** Lanza si no salió como se esperaba: es preparación, no la comprobación. */
export function exigir(r, estados, que) {
  if (!estados.includes(r.status)) throw new Error(`${que}: ${visto(r)}`);
  return r.json;
}

const NOMBRE = "Periodoncia 078";

/** Especialidad y tipo de cita «Periodoncia 078» (45 min) y «Dra. Fechas», sin horario semanal. */
export async function prepararFechas() {
  const buscar = async (ruta, llave, nombre) =>
    (exigir(await api(ruta), [200], `no se leyó ${ruta}`)[llave] ?? []).find((x) => x.nombre === nombre)?.id ?? null;
  const asegurar = async (ruta, todos, llave, singular, nombre, cuerpo, alEditar) => {
    const id = await buscar(`${ruta}${todos}`, llave, nombre);
    if (id && alEditar) exigir(await api(`${ruta}/${id}`, { method: "PATCH", body: { ...cuerpo, ...alEditar } }), [200], `no se dejó ${nombre} como estaba`);
    return id ?? exigir(await api(ruta, { method: "POST", body: { nombre, ...cuerpo } }), [201], `no se creó ${nombre}`)[singular].id;
  };
  C.esp.periodoncia = await asegurar("/api/agenda/especialidades", "", "especialidades", "especialidad", NOMBRE, {}, null);
  C.prof.fechas = await asegurar("/api/agenda/profesionales", "?todos=1", "profesionales", "profesional", "Dra. Fechas",
    { especialidadIds: [C.esp.periodoncia], orden: 9 }, { activo: true });
  C.srv.periodoncia = await asegurar("/api/agenda/servicios", "?todos=1", "servicios", "servicio", NOMBRE,
    { descripcion: null, duracionMinutos: 45, especialidadId: C.esp.periodoncia, equipamientoRequerido: null, agendablePorAgente: true, orden: 9 },
    { activo: true });
  await franjas("fechas", []);
}

/** `PUT …/franjas` de un doctor; lanza si no se aplica. */
export async function franjas(clave, lista) {
  exigir(await proponerFranjas(clave, lista), [200], `no se dejó el horario semanal de ${clave}`);
}
export const proponerFranjas = (clave, lista, simular = false, sesion) =>
  api(`/api/agenda/profesionales/${C.prof[clave]}/franjas${simular ? "?simular=1" : ""}`, { method: "PUT", body: { franjas: lista } }, sesion);
export const franja = (dia, inicio, fin, sede = "poblado") => ({ dia, inicio, fin, sedeId: C.sedes[sede], servicioIds: null });

/** Hasta qué día se ofrece. Quien lo sube lo devuelve a 14 en un `finally`. */
export async function horizonte(maxDaysAhead) {
  exigir(await api("/api/calendar/settings", { method: "PUT", body: { maxDaysAhead } }), [200], "no se cambió el horizonte");
}
export async function limpiezaDeDiez() {
  exigir(await api("/api/calendar/settings", { method: "PUT", body: { bufferMinutes: 10 } }), [200], "no se fijó la limpieza");
}

const cuerpoDe = (clave, dias, rango, extra) => ({
  profesionalId: C.prof[clave], clase: "atiende", dias, sedeId: C.sedes.poblado,
  rangos: rango ? [{ inicio: rango[0], fin: rango[1] }] : [], ...extra,
});
const RUTA = "/api/agenda/disponibilidad/fechas";
/** `guardar("fechas", [LEJ1], ["09:00", "12:00"], { salaId })`. */
export const guardar = (clave, dias, rango, extra = {}, sesion) =>
  api(RUTA, { method: "POST", body: cuerpoDe(clave, dias, rango, extra) }, sesion);
export const simular = (clave, dias, rango, extra = {}, sesion) =>
  api(`${RUTA}?simular=1`, { method: "POST", body: cuerpoDe(clave, dias, rango, extra) }, sesion);
export const quitar = (clave, que, sesion) => api(`${RUTA}/quitar`, { method: "POST", body: { profesionalId: C.prof[clave], ...que } }, sesion);
/** Los campos de «No atiende». */
export const NO_ATIENDE = { clase: "no_atiende", sedeId: null };

/** Guarda y devuelve la respuesta; lanza si no se aplicó. */
export async function cargar(clave, dias, rango, extra = {}) {
  const r = await guardar(clave, dias, rango, extra);
  if (r.status !== 200) throw new Error(`no se cargó ${clave} ${dias}: ${visto(r)}`);
  return r.json;
}

/** Las horas que se ofrecen: `horas("periodoncia", LEJ1)`, `horas("valoracion", LUN, SAB)`. */
export async function horas(servicio, desde, hasta = desde, extra = "") {
  const r = await api(`/api/calendar/availability?from=${desde}&to=${hasta}&servicioId=${C.srv[servicio]}${extra}`);
  return exigir(r, [200], "no se leyeron las horas").slots ?? [];
}

let contactos = 0;
/** Un contacto suelto (sin hilo) de esta corrida, de una sede: es lo que decide qué supervisor lo ve. */
export async function contacto(sede = "poblado") {
  const n = contactos++;
  const id = `ct_078_${CORRIDA}_${n}`;
  await sql`INSERT INTO contact (id, organization_id, wa_identity, name, sede_id)
    VALUES (${id}, ${C.organizationId}, ${`57378${CORRIDA}${n}`}, ${`Fechas ${CORRIDA}-${n}`}, ${C.sedes[sede]}) ON CONFLICT (id) DO NOTHING`;
  return id;
}

/** `POST /api/bookings` de un contacto nuevo; `startUtc` en ISO. */
export const agendar = async (startUtc, clave, servicio) =>
  api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: await contacto(), startUtc, servicioId: C.srv[servicio], profesionalId: C.prof[clave], sedeId: C.sedes.poblado },
  });
/** Lo mismo, y devuelve el id: lanza si no se agendó. */
export const citaEn = async (startUtc, clave, servicio) => exigir(await agendar(startUtc, clave, servicio), [201], `no se agendó ${startUtc}`).booking.id;
/** Consultorio fuera de servicio. */
export async function bloquearSala(sala, startUtc, durationMinutes) {
  exigir(await api("/api/bookings", { method: "POST", body: { kind: "block", startUtc, durationMinutes, salaId: C.salas[sala], notes: "078" } }),
    [201], `no se bloqueó ${sala}`);
}

export const filaDeCita = async (id) =>
  (await sql`SELECT profesional_id, servicio_id, sala_id, status FROM booking WHERE id = ${id}`)[0] ?? null;
/** Las fechas sueltas de un doctor en la base, en orden. */
export const filasDe = (clave) =>
  sql`SELECT id, fecha::text AS fecha, inicio, fin, sala_id, serie_id FROM franja_fecha
    WHERE organization_id = ${C.organizationId} AND profesional_id = ${C.prof[clave]} ORDER BY fecha, inicio`;
export const filaDel = async (clave, dia) => (await filasDe(clave)).find((f) => f.fecha === dia) ?? null;
