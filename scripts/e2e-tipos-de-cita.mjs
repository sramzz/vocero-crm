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
  cerebro,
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
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";
import {
  C79,
  agendar,
  filaDeCita,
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
// exclusiones
// ---------------------------------------------------------------------------

/** La organización de control (RG2): una especialidad y un tipo que no son del propietario. */
async function prepararOtraOrganizacion() {
  await sql`INSERT INTO organization (id, name, slug, created_at) VALUES ('org_otra_079', 'Otra 079', 'org-otra-079', now())
    ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO especialidad (id, organization_id, nombre) VALUES ('esp_otra_079', 'org_otra_079', 'Especialidad ajena')
    ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO servicio (id, organization_id, nombre, duracion_minutos, especialidad_id)
    VALUES ('srv_otra_079', 'org_otra_079', 'Tipo ajeno', 30, 'esp_otra_079') ON CONFLICT DO NOTHING`;
}

/** `PATCH` del doctor con los tipos que NO atiende (reemplaza el conjunto). */
const excluir = (profesionalId, serviciosExcluidos) =>
  api(`/api/agenda/profesionales/${profesionalId}`, { method: "PATCH", body: { serviciosExcluidos } });

async function seccionExclusiones() {
  console.log("== exclusiones ==");
  await limpiarEstado079();
  await prepararOtraOrganizacion();
  const { LUN } = FECHAS;
  const { esp, prof, sedes, srv } = C;
  const { resina, limpieza } = C79.srv;
  const [A, B] = [await pacienteNuevo(0), await pacienteNuevo(1)];
  const horas = (servicioId, paciente, extra = "") =>
    horasDe(`from=${LUN}&to=${LUN}&servicioId=${servicioId}&contactId=${paciente.contactId}${extra}`);
  const alas9 = (r) => horaEn(r.slots, LUN, "09:00");

  try {
    const antes = await horas(resina, A);
    ok("ES5 antes de excluir se ofrece a Ruiz", alas9(antes)?.profesional?.id === prof.ruiz, `a las 09:00 ${quien(alas9(antes))}`);

    // Una cita de resina con Ruiz, de antes de que deje de atenderla.
    const cita = await agendar(A, utcDe(LUN, "10:00"), { servicioId: resina, profesionalId: prof.ruiz });
    if (cita.status !== 201) throw new Error(`no se agendó la cita de A: ${visto(cita)}`);

    const excluida = await excluir(prof.ruiz, [resina]);
    ok(
      "ES5 excluir un tipo responde 200 y se lee de vuelta",
      es(excluida, 200) && igual(excluida.json?.profesional?.serviciosExcluidos, [resina]),
      `${visto(excluida)} ${JSON.stringify(excluida.json?.profesional?.serviciosExcluidos)}`
    );
    const sinRuiz = await horas(resina, B);
    ok(
      "ES5 el doctor excluido deja de ofrecerse",
      sinRuiz.slots.length > 0 && sinRuiz.slots.every((s) => s.profesional?.id !== prof.ruiz) &&
        alas9(sinRuiz)?.profesional?.id === prof.gomez,
      `${sinRuiz.slots.length} horas; a las 09:00 ${quien(alas9(sinRuiz))}`
    );
    const pedido = await horas(resina, B, `&profesionalId=${prof.ruiz}`);
    ok(
      "ES5 pedirlo a él responde profesional_no_apto",
      pedido.status === 200 && pedido.slots.length === 0 && pedido.motivoVacio === "profesional_no_apto",
      `status=${pedido.status} ${pedido.slots.length} horas ${pedido.motivoVacio}`
    );
    const conEl = await agendar(B, utcDe(LUN, "09:00"), { servicioId: resina, profesionalId: prof.ruiz });
    ok("ES5 reservar con él ese tipo responde 422", es(conEl, 422, "invalid_body"), visto(conEl));
    const otroTipo = await horas(srv.sonrisa, B);
    ok("ES5 sus otros tipos siguen igual", alas9(otroTipo)?.profesional?.id === prof.ruiz, `a las 09:00 ${quien(alas9(otroTipo))}`);
    const delCerebro = await cerebro(`/api/bot/availability?conversationId=${B.conversationId}&servicioId=${resina}&agendaId=${prof.ruiz}`);
    ok(
      "ES5 el cerebro tampoco lo ofrece con ese doctor",
      delCerebro.status === 200 && igual(delCerebro.json?.slots, []) && delCerebro.json?.query?.motivoVacio === "profesional_no_apto",
      `${visto(delCerebro)} ${delCerebro.json?.slots?.length} horas ${delCerebro.json?.query?.motivoVacio}`
    );
    const fila = await filaDeCita(cita.json.booking.id);
    ok("ES5 una cita ya agendada se conserva", fila?.profesional_id === prof.ruiz && fila.status === "agendada", JSON.stringify(fila));

    // -- El horario (ES6) -----------------------------------------------------
    const horario = await api(`/api/agenda/profesionales/${prof.ruiz}/franjas`);
    const atendidos = horario.json?.servicioIdsAtendidos ?? null;
    ok(
      "ES6 el horario dice qué atiende el doctor",
      es(horario, 200) && Boolean(atendidos?.includes(srv.sonrisa)) && !atendidos.includes(resina),
      `${visto(horario)} ${JSON.stringify(atendidos)}`
    );
    const conResina = await api(`/api/agenda/profesionales/${prof.ruiz}/franjas`, {
      method: "PUT",
      body: { franjas: [{ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: sedes.poblado, servicioIds: [resina] }] },
    });
    ok("ES6 una franja con un tipo que no atiende responde 422", es(conResina, 422, "franjas_invalidas"), visto(conResina));

    // -- Nadie lo atiende (ES8) -----------------------------------------------
    const tambienGomez = await excluir(prof.gomez, [resina]);
    if (tambienGomez.status !== 200) throw new Error(`no se excluyó la resina en Gómez: ${visto(tambienGomez)}`);
    const { sinProfesional } = (await api("/api/agenda/servicios")).json ?? {};
    const sinNadie = await horas(resina, B);
    ok(
      "ES8 un tipo que todos excluyeron sale en sinProfesional",
      Boolean(sinProfesional?.includes(resina)) && sinNadie.status === 200 && sinNadie.slots.length === 0,
      `${JSON.stringify(sinProfesional)} ${sinNadie.slots.length} horas`
    );

    await excluir(prof.gomez, []);
    await excluir(prof.ruiz, []);
    const deVuelta = await horas(resina, B);
    ok("ES5 volver a incluirlo lo devuelve", alas9(deVuelta)?.profesional?.id === prof.ruiz, `a las 09:00 ${quien(alas9(deVuelta))}`);

    await excluir(prof.ruiz, [limpieza]);
    const sinEsp = await horas(limpieza, B);
    ok(
      "ES5 un tipo sin especialidad también se puede excluir",
      alas9(sinEsp)?.profesional?.id === prof.gomez,
      `a las 09:00 ${quien(alas9(sinEsp))}`
    );

    // -- Otra organización (RG2) ----------------------------------------------
    const ajeno = await excluir(prof.ruiz, ["srv_otra_079"]);
    ok("RG2 excluir un tipo de otra organización responde 422", es(ajeno, 422, "servicio_invalido"), visto(ajeno));
    omitir("RG2 la especialidad de otra organización responde 404 al guardar su orden: fase posterior");
  } finally {
    await excluir(prof.ruiz, []);
    await excluir(prof.gomez, []);
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  grupos: seccionGrupos,
  exclusiones: seccionExclusiones,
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
