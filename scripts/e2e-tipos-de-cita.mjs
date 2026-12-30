/**
 * Self-test E2E de comportamiento — 079: tipos de cita y preferencia entre
 * doctores, contra la app real y la base real (rutas, SQL, cerebro, permisos).
 * Diseño: specs/079-tipos-de-cita-y-preferencia/e2e.md § 4.1
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   grupos      — especialidades y tipos: crear, renombrar, borrar; quién
 *                 atiende cada tipo.
 *   exclusiones — un doctor deja de atender un tipo: motor, reserva, cerebro,
 *                 horario y avisos.
 *   detalles    — precio y sesiones, y que agendar crea una sola cita.
 *   salas       — un tipo que solo se hace en algunos consultorios.
 *   oculto      — un tipo que el agente no ve.
 *   orden       — quién se ofrece primero en cada especialidad, y permisos.
 *   anterior    — se ofrece primero al doctor de la última cita.
 *   reparto     — repartir al azar o por porcentaje, siempre igual para la
 *                 misma persona.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: cada sección empieza con
 * `limpiarEstado079()` y lo que crea además se desactiva en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-079 scripts/e2e-tipos-de-cita.mjs
 * Requiere la app local en :3290 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_079_e2e` (ver scratch/app-079.sh).
 */
import {
  C,
  CORRIDA,
  api,
  encenderModo,
  guardias,
  navegador,
  ok,
  omitir,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sql,
} from "./lib/profesionales-e2e.mjs";
import { semana } from "./lib/profesionales-fechas.mjs";
import {
  C79,
  horaEn,
  horasDe,
  limpiarEstado079,
  prepararCatalogo079,
} from "./lib/tipos-de-cita-e2e.mjs";

const SECCIONES = ["grupos", "exclusiones", "detalles", "salas", "oculto", "orden", "anterior", "reparto"];
const FECHAS = semana(new Date());

/** `409 en_uso` = estado Y código. */
const es = (r, status, code) => r.status === status && (code === undefined || r.json?.error?.code === code);

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A quién se ofrece esa hora y por qué, para el mensaje de un fallo. */
const quien = (hora) => (hora ? `${hora.profesional?.nombre} (${hora.motivo})` : "no hay hora");

/** Crea un tipo de cita (con la corrida en el nombre) o lanza. */
async function crearTipo(nombre, datos) {
  const r = await api("/api/agenda/servicios", { method: "POST", body: { nombre, ...datos } });
  if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${visto(r)}`);
  return r.json.servicio;
}

const desactivarTipo = (id) => api(`/api/agenda/servicios/${id}`, { method: "PATCH", body: { activo: false } });

// ---------------------------------------------------------------------------
// grupos
// ---------------------------------------------------------------------------

async function seccionGrupos() {
  console.log("== grupos ==");
  await limpiarEstado079();
  const { LUN, SAB } = FECHAS;
  const { esp, prof, srv } = C;
  const { resina, limpieza } = C79.srv;
  const A = await pacienteNuevo(0);
  const horas = (servicioId, dia = LUN) => horasDe(`from=${dia}&to=${dia}&servicioId=${servicioId}&contactId=${A.contactId}`);

  // -- Especialidades (ES2) ---------------------------------------------------
  const creada = await api("/api/agenda/especialidades", { method: "POST", body: { nombre: `079 Esp ${CORRIDA}` } });
  const idCreada = creada.json?.especialidad?.id ?? null;
  ok("ES2 crear una especialidad responde 201", es(creada, 201) && Boolean(idCreada), visto(creada));
  const renombrada = await api(`/api/agenda/especialidades/${idCreada}`, { method: "PATCH", body: { nombre: `079 Esp ${CORRIDA} b` } });
  ok("ES2 renombrarla responde 200", es(renombrada, 200), visto(renombrada));
  const enUso = await api(`/api/agenda/especialidades/${esp.sonrisa}`, { method: "DELETE" });
  // [ya pasa]
  ok("ES2 borrar una especialidad con tipos responde 409 en_uso", es(enUso, 409, "en_uso"), visto(enUso));
  const borrada = await api(`/api/agenda/especialidades/${idCreada}`, { method: "DELETE" });
  // [ya pasa]
  ok("ES2 borrar la vacía responde 200", es(borrada, 200), visto(borrada));

  // -- Tipos sin especialidad (ES3) -------------------------------------------
  const { sinEspecialidad } = (await api("/api/agenda/servicios")).json ?? {};
  ok(
    "ES3 los tipos sin especialidad salen en sinEspecialidad",
    Array.isArray(sinEspecialidad) && sinEspecialidad.includes(limpieza) && sinEspecialidad.includes(srv.valoracion) &&
      !sinEspecialidad.includes(resina),
    JSON.stringify(sinEspecialidad)
  );
  const sabado = await horas(limpieza, SAB);
  // [ya pasa]
  ok(
    "ES3 un tipo sin especialidad se ofrece con cualquier doctor",
    sabado.slots.length > 0 && sabado.slots.every((s) => s.profesional?.id === prof.perez),
    `${sabado.slots.length} horas de ${JSON.stringify([...new Set(sabado.slots.map((s) => s.profesional?.nombre))])}`
  );

  // -- Un tipo nuevo (ES4) ----------------------------------------------------
  const nuevo = await crearTipo(`079 Temporal ${CORRIDA}`, { duracionMinutos: 60, especialidadId: esp.sonrisa });
  try {
    const delNuevo = await horas(nuevo.id);
    ok(
      "ES4 un tipo nuevo lo atienden los doctores de su especialidad",
      horaEn(delNuevo.slots, LUN, "09:00")?.profesional?.id === prof.ruiz,
      `${delNuevo.slots.length} horas; a las 09:00 ${quien(horaEn(delNuevo.slots, LUN, "09:00"))}`
    );
  } finally {
    await desactivarTipo(nuevo.id);
  }

  // -- Quién atiende cada tipo (ES7) ------------------------------------------
  const tipos = (await horas(resina)).opciones?.servicios ?? [];
  const tipo = (id) => tipos.find((s) => s.id === id) ?? null;
  ok(
    "ES7 cada tipo dice quién lo atiende, en orden",
    igual(tipo(resina)?.profesionalIds, [prof.ruiz, prof.gomez]) &&
      igual(tipo(srv.ortodoncia)?.profesionalIds, [prof.perez]) &&
      igual(tipo(limpieza)?.profesionalIds, [prof.ruiz, prof.gomez, prof.perez]),
    JSON.stringify([resina, srv.ortodoncia, limpieza].map((id) => tipo(id)?.profesionalIds))
  );
  ok(
    "ES7 cada tipo trae su especialidad",
    tipo(resina)?.especialidad?.id === esp.sonrisa && tipo(limpieza)?.especialidad === null,
    JSON.stringify([tipo(resina)?.especialidad, tipo(limpieza)?.especialidad])
  );
}

// ---------------------------------------------------------------------------

const SECCION = {
  grupos: seccionGrupos,
  exclusiones: () => omitir("exclusiones: fase posterior"),
  detalles: () => omitir("detalles: fase posterior"),
  salas: () => omitir("salas: fase posterior"),
  oculto: () => omitir("oculto: fase posterior"),
  orden: () => omitir("orden: fase posterior"),
  anterior: () => omitir("anterior: fase posterior"),
  reparto: () => omitir("reparto: fase posterior"),
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  await prepararHorarios();
  await encenderModo();
  await prepararCatalogo079();
  try {
    for (const nombre of corren) await SECCION[nombre]();
  } finally {
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => resumen())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
