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
  cuentaDeEquipo,
  encenderModo,
  guardias,
  navegador,
  ok,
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
  pacienteExtra,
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

/** `PUT …/orden`: quién va primero en una especialidad (y con qué peso). */
const guardarOrden = (especialidadId, profesionales, sesion) =>
  api(`/api/agenda/especialidades/${especialidadId}/orden`, { method: "PUT", body: { profesionales } }, sesion);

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

/**
 * La instancia es de UN negocio: el cerebro toma la única organización que
 * encuentra y la recuerda. La de control solo existe mientras se la necesita.
 */
async function quitarOtraOrganizacion() {
  await sql`DELETE FROM servicio WHERE organization_id = 'org_otra_079'`;
  await sql`DELETE FROM especialidad WHERE organization_id = 'org_otra_079'`;
  await sql`DELETE FROM organization WHERE id = 'org_otra_079'`;
}

/** `PATCH` del doctor con los tipos que NO atiende (reemplaza el conjunto). */
const excluir = (profesionalId, serviciosExcluidos) =>
  api(`/api/agenda/profesionales/${profesionalId}`, { method: "PATCH", body: { serviciosExcluidos } });

async function seccionExclusiones() {
  console.log("== exclusiones ==");
  await limpiarEstado079();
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

    // -- Duplicar (TC5) -------------------------------------------------------
    const copia = await crearTipo(`079 Copia ${CORRIDA}`, {
      duracionMinutos: 60, especialidadId: esp.sonrisa, copiarExclusionesDe: resina,
    });
    try {
      const doctores = (await api("/api/agenda/profesionales")).json?.profesionales ?? [];
      const deRuiz = doctores.find((d) => d.id === prof.ruiz)?.serviciosExcluidos ?? [];
      ok("TC5 duplicar copia las exclusiones", deRuiz.includes(copia.id), JSON.stringify(deRuiz));
    } finally {
      await desactivarTipo(copia.id);
    }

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
    await prepararOtraOrganizacion();
    const ajeno = await excluir(prof.ruiz, ["srv_otra_079"]);
    ok("RG2 excluir un tipo de otra organización responde 422", es(ajeno, 422, "servicio_invalido"), visto(ajeno));
    const ordenAjeno = await guardarOrden("esp_otra_079", [{ profesionalId: prof.ruiz }]);
    ok("RG2 la especialidad de otra organización responde 404 al guardar su orden", es(ordenAjeno, 404, "not_found"), visto(ordenAjeno));
  } finally {
    await quitarOtraOrganizacion();
    await excluir(prof.ruiz, []);
    await excluir(prof.gomez, []);
  }
}

// ---------------------------------------------------------------------------
// detalles
// ---------------------------------------------------------------------------

const editarTipo = (id, body) => api(`/api/agenda/servicios/${id}`, { method: "PATCH", body });

/** El tipo tal como lo lee el personal (también los inactivos). */
const leerTipo = async (id) => ((await api("/api/agenda/servicios?todos=1")).json?.servicios ?? []).find((s) => s.id === id) ?? null;

async function seccionDetalles() {
  console.log("== detalles ==");
  await limpiarEstado079();
  const { LUN } = FECHAS;
  const { resina, porcelana } = C79.srv;
  const [A, B] = [await pacienteNuevo(0), await pacienteNuevo(1)];
  const horas = (servicioId, paciente) => horasDe(`from=${LUN}&to=${LUN}&servicioId=${servicioId}&contactId=${paciente.contactId}`);
  const citasDe = async (contactId) =>
    (await sql`SELECT count(*)::int AS n FROM booking WHERE organization_id = ${C.organizationId} AND contact_id = ${contactId}`)[0].n;

  // -- Precio (TC1) y sesiones (TC2) ------------------------------------------
  const precio = await editarTipo(resina, { precioCentavos: 195000000 });
  const conPrecio = await leerTipo(resina);
  ok("TC1 el precio se guarda en centavos", es(precio, 200) && conPrecio?.precioCentavos === 195000000, `${visto(precio)} ${conPrecio?.precioCentavos}`);
  const grande = await editarTipo(resina, { precioCentavos: 2500000000 });
  const conGrande = await leerTipo(resina);
  ok("TC1 un precio de 25 millones cabe", es(grande, 200) && conGrande?.precioCentavos === 2500000000, `${visto(grande)} ${conGrande?.precioCentavos}`);
  const negativo = await editarTipo(resina, { precioCentavos: -1 });
  ok("TC1 un precio negativo responde 422", es(negativo, 422, "invalid_body"), visto(negativo));
  const sinPrecio = await editarTipo(resina, { precioCentavos: null });
  const quitado = await leerTipo(resina);
  ok("TC1 quitar el precio lo deja en null", es(sinPrecio, 200) && quitado?.precioCentavos === null, `${visto(sinPrecio)} ${quitado?.precioCentavos}`);
  const tres = await editarTipo(resina, { sesiones: 3 });
  const conTres = await leerTipo(resina);
  ok("TC2 las sesiones se guardan", es(tres, 200) && conTres?.sesiones === 3, `${visto(tres)} ${conTres?.sesiones}`);
  const cero = await editarTipo(resina, { sesiones: 0 });
  ok("TC2 cero sesiones responde 422", es(cero, 422, "invalid_body"), visto(cero));
  const { opciones } = await horas(resina, A);
  const dePorcelana = opciones?.servicios?.find((s) => s.id === porcelana) ?? null;
  ok(
    "TC1 recepción recibe precio, sesiones y moneda",
    /^[A-Z]{3}$/.test(opciones?.moneda ?? "") && dePorcelana?.precioCentavos === 450000000 && dePorcelana.sesiones === 3,
    JSON.stringify({ moneda: opciones?.moneda, dePorcelana })
  );

  // -- Una sola cita (AN4) ----------------------------------------------------
  const antes = await citasDe(A.contactId);
  const cita = await agendar(A, utcDe(LUN, "09:00"), { servicioId: resina });
  const despues = await citasDe(A.contactId);
  ok("AN4 agendar un tipo de varias sesiones crea una sola cita", es(cita, 201) && despues === antes + 1, `${visto(cita)} ${antes} → ${despues}`);

  // -- Paso de 20 minutos (TC6) -----------------------------------------------
  try {
    const paso = await api("/api/calendar/settings", { method: "PUT", body: { slotMinutes: 20 } });
    if (paso.status !== 200) throw new Error(`no se puso el paso en 20 minutos: ${visto(paso)}`);
    const { slots } = await horas(porcelana, B);
    // [ya pasa]
    ok(
      "TC6 con paso de 20 un tipo de 90 minutos ofrece horas de 90",
      slots.length > 0 &&
        slots.every((s) => Date.parse(s.endUtc) - Date.parse(s.startUtc) === 90 * 60000 && [0, 20, 40].includes(new Date(s.startUtc).getUTCMinutes())),
      JSON.stringify(slots.slice(0, 6).map((s) => [s.startUtc, s.endUtc]))
    );
    const larga = slots[0] ? await agendar(B, slots[0].startUtc, { servicioId: porcelana }) : null;
    const fila = await filaDeCita(larga?.json?.booking?.id);
    // [ya pasa]
    ok("TC6 la cita queda de 90 minutos", larga?.status === 201 && fila?.duration_minutes === 90, `${larga ? visto(larga) : "sin horas"} ${JSON.stringify(fila)}`);
  } finally {
    await api("/api/calendar/settings", { method: "PUT", body: { slotMinutes: 30 } });
  }
}

// ---------------------------------------------------------------------------
// salas
// ---------------------------------------------------------------------------

async function seccionSalas() {
  console.log("== salas ==");
  await limpiarEstado079();
  const { LUN } = FECHAS;
  const { salas } = C;
  const { resina, porcelana } = C79.srv;
  const [A, B] = [await pacienteNuevo(0), await pacienteNuevo(1)];
  const horas = (servicioId, paciente) => horasDe(`from=${LUN}&to=${LUN}&servicioId=${servicioId}&contactId=${paciente.contactId}`);

  const falsa = await editarTipo(resina, { salaIds: ["sala_no_existe"] });
  ok("TC3 un consultorio que no existe responde 422", es(falsa, 422, "sala_invalida"), visto(falsa));
  const vacia = await editarTipo(resina, { salaIds: [] });
  ok(
    "TC3 la lista vacía se guarda como cualquiera",
    es(vacia, 200) && vacia.json?.servicio?.salaIds === null,
    `${visto(vacia)} ${JSON.stringify(vacia.json?.servicio?.salaIds)}`
  );
  try {
    const baja = await api(`/api/agenda/salas/${salas.c2}`, { method: "PATCH", body: { activa: false, confirmarConCitas: true } });
    if (baja.status !== 200) throw new Error(`no se desactivó el Consultorio 2: ${visto(baja)}`);
    const { sinSala } = (await api("/api/agenda/servicios")).json ?? {};
    ok("TC3 sin consultorios activos en su lista sale en sinSala", Boolean(sinSala?.includes(porcelana)), JSON.stringify(sinSala));
  } finally {
    await api(`/api/agenda/salas/${salas.c2}`, { method: "PATCH", body: { activa: true } });
  }

  const cita = await agendar(A, utcDe(LUN, "09:00"), { servicioId: porcelana });
  const fila = await filaDeCita(cita.json?.booking?.id);
  ok("TC3 la cita queda en un consultorio de la lista", es(cita, 201) && fila?.sala_id === salas.c2, `${visto(cita)} ${JSON.stringify(fila)}`);

  // El Consultorio 2 está ocupado de 09:00 a 10:30 y se limpia hasta las 10:40; el 1 está libre.
  const ocupado = await horas(porcelana, B);
  const [desde, hasta] = [Date.parse(utcDe(LUN, "08:00")), Date.parse(utcDe(LUN, "10:30"))];
  const dentro = ocupado.slots.filter((s) => Date.parse(s.startUtc) >= desde && Date.parse(s.startUtc) <= hasta);
  ok(
    "TC3 con el consultorio de la lista ocupado esa hora no se ofrece",
    ocupado.slots.length > 0 && dentro.length === 0,
    `${ocupado.slots.length} horas; de 08:00 a 10:30: ${JSON.stringify(dentro.map((s) => s.startUtc))}`
  );
  const otra = await horas(resina, B);
  ok("TC3 otro tipo sin lista sí se ofrece a esa hora", Boolean(horaEn(otra.slots, LUN, "09:00")), `${otra.slots.length} horas`);
}

// ---------------------------------------------------------------------------
// oculto
// ---------------------------------------------------------------------------

/** Las llaves que el contrato del cerebro da a cada servicio (contrato § 4). */
const LLAVES_DE_SERVICIO = ["id", "name", "description", "durationMinutes", "bookable", "default", "especialidad"];

async function seccionOculto() {
  console.log("== oculto ==");
  await limpiarEstado079();
  const { LUN } = FECHAS;
  const { srv } = C;
  const { resina, porcelana } = C79.srv;
  const A = await pacienteNuevo(0);
  const pedirAlCerebro = (servicioId) =>
    cerebro(`/api/bot/availability?conversationId=${A.conversationId}&servicioId=${servicioId}`);
  const mostrarResina = async () => {
    const r = await editarTipo(resina, { ocultoAlAgente: false, agendablePorAgente: true });
    if (r.status !== 200) throw new Error(`la resina no volvió a verse: ${visto(r)}`);
  };

  // -- Lo que lee el cerebro (AN1, AN2) ---------------------------------------
  const contexto = await cerebro(`/api/bot/context?conversationId=${A.conversationId}`);
  const servicios = contexto.json?.booking?.servicios ?? [];
  const ids = servicios.map((s) => s.id);
  ok("AN2 el contexto no lista el tipo oculto", ids.includes(resina) && !ids.includes(porcelana), JSON.stringify(servicios.map((s) => s.name)));
  const deMas = [...new Set(servicios.flatMap((s) => Object.keys(s)))].filter((k) => !LLAVES_DE_SERVICIO.includes(k));
  ok("AN1 cada servicio del contexto tiene solo las llaves del contrato", servicios.length > 0 && deMas.length === 0, JSON.stringify(deMas));
  const texto = JSON.stringify(contexto.json ?? null);
  const colados = ["precio", "sesiones", "salaIds", "180000000", "450000000"].filter((t) => texto.includes(t));
  ok("AN1 el contexto no nombra precios ni sesiones", contexto.status === 200 && colados.length === 0, `status=${contexto.status} ${JSON.stringify(colados)}`);
  const delOculto = await pedirAlCerebro(porcelana);
  ok(
    "AN2 pedir horas del tipo oculto responde servicio_invalido",
    delOculto.status === 200 && igual(delOculto.json?.slots, []) && delOculto.json?.query?.motivoVacio === "servicio_invalido",
    `${visto(delOculto)} ${delOculto.json?.query?.motivoVacio}`
  );

  // -- Ocultar (TC4, AN2) -----------------------------------------------------
  try {
    const ocultar = await editarTipo(resina, { ocultoAlAgente: true });
    ok(
      "TC4 ocultar fuerza que lo agende el personal",
      es(ocultar, 200) && ocultar.json?.servicio?.agendablePorAgente === false,
      `${visto(ocultar)} ${ocultar.json?.servicio?.agendablePorAgente}`
    );
  } finally {
    await mostrarResina();
  }
  try {
    const ofrecidas = (await pedirAlCerebro(resina)).json?.slots ?? [];
    const antes = await sql`SELECT id FROM booking WHERE contact_id = ${A.contactId}`;
    await editarTipo(resina, { ocultoAlAgente: true });
    const reserva = ofrecidas[0]
      ? await cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: A.conversationId, startUtc: ofrecidas[0].startUtc } })
      : null;
    const despues = await sql`SELECT id FROM booking WHERE contact_id = ${A.contactId}`;
    ok(
      "AN2 el agente no reserva un tipo que se ocultó después de ofrecerlo",
      reserva?.status === 422 && despues.length === antes.length,
      `${ofrecidas.length} horas ${reserva ? visto(reserva) : "sin reserva"} citas ${antes.length} → ${despues.length}`
    );
  } finally {
    await mostrarResina();
  }
  const elDeSiempre = await editarTipo(srv.valoracion, { ocultoAlAgente: true });
  ok("TC4 el tipo por defecto no se puede ocultar", es(elDeSiempre, 409, "oculto_predeterminado"), visto(elDeSiempre));
  const porDefecto = await editarTipo(porcelana, { predeterminado: true });
  ok("TC4 un tipo oculto no puede ser el de por defecto", es(porDefecto, 409, "oculto_predeterminado"), visto(porDefecto));
  const agendable = await editarTipo(porcelana, { agendablePorAgente: true });
  ok("TC4 mostrar al agente un tipo oculto exige quitarle lo oculto", es(agendable, 409, "oculto_al_agente"), visto(agendable));

  // -- Recepción sí lo ve (TC4) -----------------------------------------------
  const { slots, opciones } = await horasDe(`from=${LUN}&to=${LUN}&servicioId=${porcelana}&contactId=${A.contactId}`);
  const cita = slots[0] ? await agendar(A, slots[0].startUtc, { servicioId: porcelana }) : null;
  ok(
    "TC4 recepción lo ve y lo agenda",
    Boolean(opciones?.servicios?.some((s) => s.id === porcelana)) && cita?.status === 201,
    `${slots.length} horas ${cita ? visto(cita) : "sin reserva"}`
  );
  const { agendaPreferida } = (await pedirAlCerebro(resina)).json?.query ?? {};
  ok(
    "RG6 agendaPreferida conserva sus llaves",
    agendaPreferida === null || igual(Object.keys(agendaPreferida ?? {}).sort(), ["id", "motivo", "name"]),
    JSON.stringify(agendaPreferida)
  );
}

// ---------------------------------------------------------------------------
// orden
// ---------------------------------------------------------------------------

/** `reglaProfesional` de los ajustes de la agenda, como propietario. */
const ponerRegla = (reglaProfesional, sesion) =>
  api("/api/calendar/settings", { method: "PUT", body: { reglaProfesional } }, sesion);

/** Lo que cada doctor tiene en una especialidad: `{ <id del doctor>: { orden, peso } }`. */
async function lugaresEn(especialidadId) {
  const doctores = (await api("/api/agenda/profesionales")).json?.profesionales ?? [];
  return Object.fromEntries(
    doctores.flatMap((d) => d.especialidades.filter((e) => e.id === especialidadId).map((e) => [d.id, { orden: e.orden, peso: e.peso }]))
  );
}

async function seccionOrden() {
  console.log("== orden ==");
  await limpiarEstado079();
  const { LUN } = FECHAS;
  const { esp, prof, sedes } = C;
  const { resina, limpieza } = C79.srv;
  const supervisor = await cuentaDeEquipo("supervisor079@prueba.test", "supervisor", [sedes.poblado]);
  const operador = await cuentaDeEquipo("operador079@prueba.test", "member", [sedes.poblado]);
  const A = await pacienteNuevo(0);
  const horas = (servicioId) => horasDe(`from=${LUN}&to=${LUN}&servicioId=${servicioId}&contactId=${A.contactId}`);
  const alas9 = (r) => horaEn(r.slots, LUN, "09:00");
  const gomezPrimero = [{ profesionalId: prof.gomez }, { profesionalId: prof.ruiz }];

  try {
    const inicial = alas9(await horas(resina));
    // [ya pasa]
    ok("PF3 con el orden inicial se ofrece al primero", inicial?.profesional?.id === prof.ruiz && inicial.motivo === "orden", quien(inicial));

    const guardado = await guardarOrden(esp.sonrisa, gomezPrimero);
    ok(
      "PF3 guardar el orden responde 200 y numera desde 1",
      es(guardado, 200) &&
        igual(guardado.json?.profesionales?.map((p) => [p.profesionalId, p.orden]), [[prof.gomez, 1], [prof.ruiz, 2]]),
      `${visto(guardado)} ${JSON.stringify(guardado.json?.profesionales)}`
    );
    const nuevo = await horas(resina);
    ok(
      "PF3 ahora se ofrece al nuevo primero de esa especialidad",
      alas9(nuevo)?.profesional?.id === prof.gomez && alas9(nuevo).motivo === "orden",
      quien(alas9(nuevo))
    );
    const sinEsp = await horas(limpieza);
    ok("PF3 los tipos sin especialidad siguen el orden general", alas9(sinEsp)?.profesional?.id === prof.ruiz, quien(alas9(sinEsp)));
    const atienden = nuevo.opciones?.servicios?.find((s) => s.id === resina)?.profesionalIds;
    ok("ES7 la lista de quién atiende sigue el orden nuevo", igual(atienden, [prof.gomez, prof.ruiz]), JSON.stringify(atienden));

    const incompleta = await guardarOrden(esp.sonrisa, [{ profesionalId: prof.gomez }]);
    ok("PF3 una lista incompleta responde 409", es(incompleta, 409, "lista_desactualizada"), visto(incompleta));

    // -- Editar las especialidades no mueve a nadie ---------------------------
    const editado = await api(`/api/agenda/profesionales/${prof.ruiz}`, { method: "PATCH", body: { especialidadIds: [esp.general, esp.sonrisa] } });
    const trasEditar = await lugaresEn(esp.sonrisa);
    ok(
      "PF3 editar las especialidades de un doctor conserva su lugar",
      es(editado, 200) && trasEditar[prof.gomez]?.orden === 1 && trasEditar[prof.ruiz]?.orden === 2,
      `${visto(editado)} ${JSON.stringify(trasEditar)}`
    );
    try {
      const sumada = await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { especialidadIds: [esp.ortodoncia, esp.sonrisa] } });
      const conPerez = await lugaresEn(esp.sonrisa);
      ok(
        "PF3 un doctor nuevo en la especialidad entra al final",
        es(sumada, 200) && conPerez[prof.perez]?.orden === 3 && conPerez[prof.perez].peso === 1,
        `${visto(sumada)} ${JSON.stringify(conPerez)}`
      );
    } finally {
      await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { especialidadIds: [esp.ortodoncia] } });
    }

    // -- Permisos (RG7) y regla (PF7) -----------------------------------------
    const delOperador = await guardarOrden(esp.sonrisa, gomezPrimero, operador.sesion);
    ok("RG7 un operador no puede guardar el orden", es(delOperador, 403, "forbidden"), visto(delOperador));
    const delSupervisor = await guardarOrden(esp.sonrisa, gomezPrimero, supervisor.sesion);
    ok("RG7 un supervisor sí puede", es(delSupervisor, 200), visto(delSupervisor));
    const excluyeOperador = await api(
      `/api/agenda/profesionales/${prof.ruiz}`, { method: "PATCH", body: { serviciosExcluidos: [resina] } }, operador.sesion
    );
    // [ya pasa]
    ok("RG7 un operador no puede excluir tipos", es(excluyeOperador, 403, "forbidden"), visto(excluyeOperador));
    const azar = await ponerRegla("azar");
    const reparto = await ponerRegla("reparto");
    const leida = (await api("/api/calendar/settings")).json?.settings?.reglaProfesional;
    ok("PF7 la regla admite azar y reparto", es(azar, 200) && es(reparto, 200) && leida === "reparto", `${visto(azar)} ${visto(reparto)} ${leida}`);
    const loteria = await ponerRegla("loteria");
    // [ya pasa]
    ok("PF7 una regla desconocida responde 422", es(loteria, 422, "invalid_body"), visto(loteria));
    const reglaDelSupervisor = await ponerRegla("orden", supervisor.sesion);
    // [ya pasa]
    ok("RG7 un supervisor no cambia la regla", es(reglaDelSupervisor, 403), visto(reglaDelSupervisor));
  } finally {
    await ponerRegla("orden");
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// anterior
// ---------------------------------------------------------------------------

async function seccionAnterior() {
  console.log("== anterior ==");
  await limpiarEstado079();
  const { LUN, MIE } = FECHAS;
  const { prof } = C;
  const { resina } = C79.srv;
  const [A, B, Cc, D] = [await pacienteNuevo(0), await pacienteNuevo(1), await pacienteNuevo(2), await pacienteNuevo(3)];
  const horasMIE = (paciente, extra = "") => horasDe(`from=${MIE}&to=${MIE}&servicioId=${resina}&contactId=${paciente.contactId}${extra}`);
  const agendarOLanzar = async (paciente, hora, profesionalId) => {
    const r = await agendar(paciente, utcDe(LUN, hora), { servicioId: resina, profesionalId });
    if (r.status !== 201) throw new Error(`no se agendó a las ${hora}: ${visto(r)}`);
    return r.json.booking.id;
  };
  const ponerHabitual = (paciente, profesionalId) => sql`UPDATE contact SET profesional_habitual_id = ${profesionalId}
    WHERE organization_id = ${C.organizationId} AND id = ${paciente.contactId}`;
  const dePrueba = `bk_079_${CORRIDA}`;

  try {
    const sinHistoria = await horasMIE(A);
    // [ya pasa]
    ok("PF2 sin historia no hay doctor anterior", sinHistoria.slots.length > 0 && sinHistoria.preferido === null, JSON.stringify(sinHistoria.preferido));

    const cita = await agendarOLanzar(A, "10:00", prof.gomez);
    const conCita = await horasMIE(A);
    ok(
      "PF2 una cita agendada hace de doctor anterior",
      conCita.preferido?.id === prof.gomez && conCita.preferido.motivo === "habitual" && conCita.preferido.origen === "ultima_cita" &&
        conCita.slots.length > 0 && conCita.slots.every((s) => s.profesional?.id === prof.gomez),
      `${JSON.stringify(conCita.preferido)} ${JSON.stringify([...new Set(conCita.slots.map((s) => s.profesional?.nombre))])}`
    );
    const delCerebro = await cerebro(`/api/bot/availability?conversationId=${A.conversationId}&servicioId=${resina}`);
    const preferida = delCerebro.json?.query?.agendaPreferida ?? null;
    ok("PF2 el cerebro recibe motivo habitual", preferida?.id === prof.gomez && preferida.motivo === "habitual", `${visto(delCerebro)} ${JSON.stringify(preferida)}`);
    const contexto = await cerebro(`/api/bot/context?conversationId=${A.conversationId}`);
    ok(
      "PF2 agendaHabitual del contexto sigue vacío",
      contexto.status === 200 && contexto.json?.booking?.agendaHabitual === null,
      JSON.stringify(contexto.json?.booking?.agendaHabitual)
    );
    const pedido = await horasMIE(A, `&profesionalId=${prof.ruiz}`);
    ok(
      "PF1 el doctor pedido gana al anterior",
      pedido.preferido?.id === prof.ruiz && pedido.preferido.motivo === "pedido" && pedido.preferido.origen === null,
      JSON.stringify(pedido.preferido)
    );
    const cancelada = await api(`/api/bookings/${cita}`, { method: "PATCH", body: { action: "cancel" } });
    const sinCita = await horasMIE(A);
    ok("PF2 una cita cancelada deja de contar", es(cancelada, 200) && sinCita.preferido === null, `${visto(cancelada)} ${JSON.stringify(sinCita.preferido)}`);

    // -- Una cita del Laboratorio no cuenta (RG4) -----------------------------
    await sql`INSERT INTO booking (id, organization_id, kind, status, contact_id, scheduled_at, duration_minutes, profesional_id, servicio_id, is_test)
      VALUES (${dePrueba}, ${C.organizationId}, 'session', 'agendada', ${B.contactId}, ${utcDe(LUN, "16:00")}, 60, ${prof.gomez}, ${resina}, true)`;
    const conPrueba = await horasMIE(B);
    ok("RG4 una cita de prueba no cuenta", conPrueba.slots.length > 0 && conPrueba.preferido === null, JSON.stringify(conPrueba.preferido));

    // -- El habitual guardado y la última cita --------------------------------
    await ponerHabitual(Cc, prof.ruiz);
    await agendarOLanzar(Cc, "11:00", prof.gomez);
    const conHabitual = await horasMIE(Cc);
    ok(
      "PF2 el habitual guardado gana a una cita más reciente",
      conHabitual.preferido?.id === prof.ruiz && conHabitual.preferido.origen === "asistio",
      JSON.stringify(conHabitual.preferido)
    );
    await ponerHabitual(D, prof.perez);
    const noAtiende = await horasMIE(D);
    ok("PF2 un anterior que no atiende ese tipo no cuenta", noAtiende.slots.length > 0 && noAtiende.preferido === null, JSON.stringify(noAtiende.preferido));
    await agendarOLanzar(D, "09:00", prof.gomez);
    const conUltima = await horasMIE(D);
    ok(
      "PF2 con un habitual que no atiende el tipo vale la última cita",
      conUltima.preferido?.id === prof.gomez && conUltima.preferido.origen === "ultima_cita",
      JSON.stringify(conUltima.preferido)
    );
  } finally {
    await sql`DELETE FROM booking WHERE id = ${dePrueba}`;
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// reparto
// ---------------------------------------------------------------------------

async function seccionReparto() {
  console.log("== reparto ==");
  await limpiarEstado079();
  const { LUN } = FECHAS;
  const { esp, prof } = C;
  const { resina } = C79.srv;
  const P = [await pacienteExtra(0), await pacienteExtra(1), await pacienteExtra(2)];
  const horas = (paciente) => horasDe(`from=${LUN}&to=${LUN}&servicioId=${resina}&contactId=${paciente.contactId}`);
  const pesos = (ruiz, gomez) =>
    guardarOrden(esp.sonrisa, [{ profesionalId: prof.ruiz, peso: ruiz }, { profesionalId: prof.gomez, peso: gomez }]);
  const alas9 = (r) => horaEn(r.slots, LUN, "09:00");

  try {
    const regla = await ponerRegla("reparto");
    if (regla.status !== 200) throw new Error(`no se puso la regla del reparto: ${visto(regla)}`);
    const guardados = await pesos(100, 0);
    const leidos = await lugaresEn(esp.sonrisa);
    ok(
      "PF5 guardar pesos responde 200",
      es(guardados, 200) && leidos[prof.ruiz]?.peso === 100 && leidos[prof.gomez]?.peso === 0,
      `${visto(guardados)} ${JSON.stringify(leidos)}`
    );
    const todas = [await horas(P[0]), await horas(P[1]), await horas(P[2])];
    ok(
      "PF5 con pesos 100 y 0 todas las personas ven al de 100",
      todas.every((r) => alas9(r)?.profesional?.id === prof.ruiz && alas9(r).motivo === "reparto"),
      JSON.stringify(todas.map((r) => quien(alas9(r))))
    );
    const alas12 = horaEn(todas[0].slots, LUN, "12:00");
    ok("PF5 al de peso 0 se le ofrece cuando nadie más puede", alas12?.profesional?.id === prof.gomez, `a las 12:00 ${quien(alas12)}`);
    const alReves = await pesos(0, 100);
    const otras = [await horas(P[0]), await horas(P[1]), await horas(P[2])];
    ok(
      "PF5 al cambiar los pesos cambia a quién ven",
      es(alReves, 200) && otras.every((r) => alas9(r)?.profesional?.id === prof.gomez),
      `${visto(alReves)} ${JSON.stringify(otras.map((r) => quien(alas9(r))))}`
    );
    const ceros = await pesos(0, 0);
    ok("PF5 todos los pesos en 0 responde 422", es(ceros, 422, "invalid_body"), visto(ceros));

    // -- Al azar (PF4, AN5) ---------------------------------------------------
    const alAzar = await ponerRegla("azar");
    if (alAzar.status !== 200) throw new Error(`no se puso la regla del azar: ${visto(alAzar)}`);
    const pares = (r) => r.slots.map((s) => [s.startUtc, s.profesional?.id]);
    const [una, dos] = [await horas(P[0]), await horas(P[0])];
    ok(
      "PF4 la misma persona ve lo mismo al preguntar dos veces",
      una.slots.length > 0 && igual(pares(una), pares(dos)),
      `${una.slots.length} y ${dos.slots.length} horas`
    );
    ok("PF4 el motivo es azar", alas9(una)?.motivo === "azar", quien(alas9(una)));
    // El cerebro recibe una muestra repartida de las horas, no todas: vale la primera que traiga.
    const oferta = await cerebro(`/api/bot/availability?conversationId=${P[0].conversationId}&servicioId=${resina}&date=${LUN}`);
    const ofrecida = oferta.json?.slots?.[0] ?? null;
    const laDeRecepcion = una.slots.find((s) => s.startUtc === ofrecida?.startUtc) ?? null;
    ok(
      "PF4 el cerebro ofrece al mismo doctor que recepción",
      Boolean(ofrecida?.agenda?.id) && ofrecida.agenda.id === laDeRecepcion?.profesional?.id,
      `${visto(oferta)} ${JSON.stringify(ofrecida?.agenda)} / ${quien(laDeRecepcion)}`
    );
    const delAgente = ofrecida
      ? await cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: P[0].conversationId, startUtc: ofrecida.startUtc } })
      : null;
    const filaDelAgente = await filaDeCita(delAgente?.json?.bookingId);
    ok(
      "AN5 la cita del agente queda con el doctor ofrecido",
      delAgente?.status === 201 && Boolean(filaDelAgente) && filaDelAgente.profesional_id === ofrecida.agenda.id,
      `${delAgente ? visto(delAgente) : "sin horas"} ${JSON.stringify(filaDelAgente)}`
    );
    const suya = (await horas(P[1])).slots[0] ?? null;
    const deRecepcion = suya
      ? await agendar(P[1], suya.startUtc, { servicioId: resina, profesionalId: suya.profesional.id })
      : null;
    const filaDeRecepcion = await filaDeCita(deRecepcion?.json?.booking?.id);
    ok(
      "AN5 la cita de recepción queda con el doctor de la hora",
      deRecepcion?.status === 201 && Boolean(filaDeRecepcion) && filaDeRecepcion.profesional_id === suya.profesional.id,
      `${deRecepcion ? visto(deRecepcion) : "sin horas"} ${JSON.stringify(filaDeRecepcion)}`
    );
    // Sin persona no hay sorteo. La agenda de P0 y P1 puede ocupar las 09:00: se cancelan antes.
    await sql`UPDATE booking SET status = 'cancelada' WHERE organization_id = ${C.organizationId}
      AND contact_id IN (${P[0].contactId}, ${P[1].contactId})`;
    const sinPersona = alas9(await horasDe(`from=${LUN}&to=${LUN}&servicioId=${resina}`));
    ok("PF4 sin persona se usa el orden", sinPersona?.profesional?.id === prof.ruiz && sinPersona.motivo === "orden", quien(sinPersona));
  } finally {
    await ponerRegla("orden");
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  grupos: seccionGrupos,
  exclusiones: seccionExclusiones,
  detalles: seccionDetalles,
  salas: seccionSalas,
  oculto: seccionOculto,
  orden: seccionOrden,
  anterior: seccionAnterior,
  reparto: seccionReparto,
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
