/**
 * Self-test E2E de comportamiento — 075: el catálogo y el horario de la agenda
 * por profesional, contra la app real y la base real (rutas, SQL, permisos).
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.2
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   catalogo — especialidades, doctores, consultorios, tipos de cita, sedes,
 *              vocabulario, permisos y baja con citas.
 *   horario  — franjas de cada doctor, ausencias, y los cambios que dejan
 *              citas fuera (solicitud y pendientes del supervisor).
 *   modo     — el interruptor «Agendar por doctor»: lo que falta para
 *              encenderlo, el paso de las horas y el servicio por defecto.
 *   motor    — qué horas ofrece el motor (doctor, consultorio, sede, regla,
 *              ausencias) y qué se agenda cuando faltan consultorios.
 *   carrera  — dos reservas a la vez por el último consultorio o por el mismo
 *              doctor: una gana y la otra recibe alternativas.
 *   laboratorio — una cita del Laboratorio no quita la hora a un paciente real
 *              ni llega al conector.
 *   agendar  — lo que guarda una cita por doctor, mover una cita, el doctor
 *              habitual y la agenda de siempre con el interruptor apagado.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: lo que crea lleva nombres
 * fijos o el sufijo de la corrida, y lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e` (ver scratch/app-075.sh).
 */
import { randomUUID } from "node:crypto";
import {
  C,
  CORRIDA,
  DATOS,
  BASE,
  api,
  asumir,
  cerebro,
  cuentaDeEquipo,
  elegir,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["catalogo", "horario", "modo", "motor", "carrera", "laboratorio", "agendar"];
const FECHAS = semana(new Date());

/** Las cuentas que usan las secciones; las crea `main` una sola vez. */
const cuentas = { supervisor: null, operador: null };

/** El código de error de una respuesta: `json.error.code`. */
const codigo = (r) => r.json?.error?.code ?? null;

/** `409 slot_taken` = estado Y código (e2e.md regla 1). */
const es = (r, status, code) => r.status === status && (code === undefined || codigo(r) === code);

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

// ---------------------------------------------------------------------------
// catalogo
// ---------------------------------------------------------------------------

async function seccionCatalogo() {
  console.log("== catalogo ==");
  await limpiarEstado();
  const { supervisor, operador } = cuentas;
  const orgOtra = `org_otra_${CORRIDA}`;
  const contacto = `ct_075_cat_${CORRIDA}`;
  const cita = `bk_075_cat_${CORRIDA}`;

  try {
    // -- Especialidades y doctores --------------------------------------------
    const duplicada = await api("/api/agenda/especialidades", { method: "POST", body: { nombre: DATOS.especialidades.endodoncia } });
    ok("C1 especialidades: crear la misma dos veces da 409 duplicada", es(duplicada, 409, "duplicada"), visto(duplicada));

    const doctores = (await api("/api/agenda/profesionales")).json?.profesionales ?? [];
    const ruiz = elegir(doctores, DATOS.profesionales.ruiz.nombre);
    const especialidadesDeRuiz = ruiz.especialidades.map((e) => e.nombre).sort();
    ok(
      "C1 la Dra. Ruiz tiene sus dos especialidades y no tiene cuenta",
      JSON.stringify(especialidadesDeRuiz) === JSON.stringify([DATOS.especialidades.sonrisa, DATOS.especialidades.general].sort()) &&
        ruiz.cuenta === null,
      JSON.stringify({ especialidadesDeRuiz, cuenta: ruiz.cuenta })
    );
    const orden = doctores.map((d) => d.nombre);
    ok(
      "C1 los profesionales salen en el orden de la clínica",
      JSON.stringify(orden.slice(0, 3)) ===
        JSON.stringify([DATOS.profesionales.ruiz.nombre, DATOS.profesionales.gomez.nombre, DATOS.profesionales.perez.nombre]),
      orden.join(" | ")
    );

    // -- Consultorios ---------------------------------------------------------
    const salasRespuesta = (await api("/api/agenda/salas")).json ?? {};
    const salas = salasRespuesta.salas ?? [];
    const c1 = elegir(salas, DATOS.salas.c1.nombre);
    ok(
      "C2 el Consultorio 1 usa la limpieza de la clínica",
      c1.limpiezaMinutos === null && salasRespuesta.limpiezaPorDefecto === 10,
      JSON.stringify({ limpiezaMinutos: c1.limpiezaMinutos, limpiezaPorDefecto: salasRespuesta.limpiezaPorDefecto })
    );
    const l1 = elegir(salas, DATOS.salas.l1.nombre);
    ok(
      "C2 el L1 tiene su equipamiento y 5 min propios",
      (l1.equipamiento ?? []).includes("Rayos X panorámico") && l1.limpiezaMinutos === 5,
      JSON.stringify({ equipamiento: l1.equipamiento, limpiezaMinutos: l1.limpiezaMinutos })
    );

    // -- Tipos de cita --------------------------------------------------------
    const marcados = async () =>
      ((await api("/api/agenda/servicios")).json?.servicios ?? []).filter((s) => s.predeterminado).map((s) => s.nombre);
    const pordefecto = await marcados();
    ok(
      "C3 hay exactamente un servicio por defecto y es Valoración",
      pordefecto.length === 1 && pordefecto[0] === DATOS.servicios.valoracion.nombre,
      pordefecto.join(" | ")
    );
    let tras = [];
    try {
      const marcar = await api(`/api/agenda/servicios/${C.srv.ortodoncia}`, { method: "PATCH", body: { predeterminado: true } });
      const trasMarcar = await marcados();
      ok(
        "C3 marcar otro por defecto quita el anterior",
        marcar.status === 200 && trasMarcar.length === 1 && trasMarcar[0] === DATOS.servicios.ortodoncia.nombre,
        `${visto(marcar)} ${trasMarcar.join(" | ")}`
      );
    } finally {
      // Lo devuelve a Valoración aunque la comprobación haya fallado.
      const devolver = await api(`/api/agenda/servicios/${C.srv.valoracion}`, { method: "PATCH", body: { predeterminado: true } });
      tras = await marcados();
      if (devolver.status !== 200 || tras.length !== 1 || tras[0] !== DATOS.servicios.valoracion.nombre) {
        throw new Error(`la Valoración no volvió a ser la de por defecto: ${visto(devolver)} ${tras.join(" | ")}`);
      }
    }
    const endodoncia = elegir((await api("/api/agenda/servicios")).json?.servicios ?? [], DATOS.servicios.endodoncia.nombre);
    ok("C3 Endodoncia no la agenda el agente", endodoncia.agendablePorAgente === false, JSON.stringify(endodoncia.agendablePorAgente));

    // -- Sedes ----------------------------------------------------------------
    const sedes = (await api("/api/settings/sedes")).json?.sedes ?? [];
    const poblado = elegir(sedes, DATOS.sedes.poblado.nombre);
    ok(
      "C4 Poblado guarda dirección y enlace de Maps",
      poblado.direccion === DATOS.sedes.poblado.direccion && poblado.mapsUrl === DATOS.sedes.poblado.mapsUrl,
      JSON.stringify({ direccion: poblado.direccion, mapsUrl: poblado.mapsUrl })
    );
    const sinHttps = await api(`/api/settings/sedes/${C.sedes.poblado}`, { method: "PATCH", body: { mapsUrl: "http://x" } });
    ok("C4 un enlace de Maps sin https se rechaza", es(sinHttps, 422), visto(sinHttps));

    // -- Vocabulario ----------------------------------------------------------
    const clinica = {
      profesional: { uno: "Doctor", varios: "Doctores" },
      sala: { uno: "Consultorio", varios: "Consultorios" },
      servicio: { uno: "Tipo de cita", varios: "Tipos de cita" },
    };
    const guardado = await api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario: clinica } });
    const leido = await api("/api/settings/vocabulario");
    ok(
      "C5 el vocabulario Clínica se guarda y se lee",
      guardado.status === 200 && leido.status === 200 && leido.json?.vocabulario?.profesional?.uno === "Doctor",
      `${visto(guardado)} ${JSON.stringify(leido.json?.vocabulario?.profesional)}`
    );
    const larga = await api("/api/settings/vocabulario", {
      method: "PUT",
      body: { vocabulario: { ...clinica, profesional: { uno: "x".repeat(31), varios: "Doctores" } } },
    });
    ok("C5 una palabra de 31 letras se rechaza", es(larga, 422, "invalid_body"), visto(larga));
    const delOperador = await api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario: clinica } }, operador.sesion);
    ok("C5 el operador no cambia el vocabulario", es(delOperador, 403), visto(delOperador));

    // -- Permisos del catálogo ------------------------------------------------
    const escrituras = await Promise.all([
      api("/api/agenda/especialidades", { method: "POST", body: { nombre: `Esp op ${CORRIDA}` } }, operador.sesion),
      api("/api/agenda/profesionales", { method: "POST", body: { nombre: `Dr. Op ${CORRIDA}`, especialidadIds: [] } }, operador.sesion),
      api("/api/agenda/salas", { method: "POST", body: { sedeId: C.sedes.poblado, nombre: `Sala op ${CORRIDA}` } }, operador.sesion),
      api("/api/agenda/servicios", { method: "POST", body: { nombre: `Tipo op ${CORRIDA}`, duracionMinutos: 30 } }, operador.sesion),
    ]);
    ok("C1 el operador no escribe en el catálogo", escrituras.every((r) => r.status === 403), escrituras.map((r) => r.status).join(" "));
    const lecturas = await Promise.all(
      ["especialidades", "profesionales", "salas", "servicios"].map((x) => api(`/api/agenda/${x}`, {}, operador.sesion))
    );
    ok("C1 el operador lee el catálogo", lecturas.every((r) => r.status === 200), lecturas.map((r) => r.status).join(" "));
    const inactivos = await api("/api/agenda/profesionales?todos=1", {}, operador.sesion);
    ok("C1 el operador no lee los inactivos", es(inactivos, 403), visto(inactivos));

    // -- El supervisor y las salas de su sede ---------------------------------
    const nombreSala = `Sala sup ${CORRIDA}`;
    const salaDelSupervisor = await api(
      "/api/agenda/salas",
      { method: "POST", body: { sedeId: C.sedes.poblado, nombre: nombreSala } },
      supervisor.sesion
    );
    ok("C2 el supervisor crea una sala en su sede", es(salaDelSupervisor, 201), visto(salaDelSupervisor));
    // Dejarla activa estorbaría a las demás corridas: se da de baja como propietario (limpieza, no comprobación).
    const idSala = salaDelSupervisor.json?.sala?.id;
    if (idSala) {
      const baja = await api(`/api/agenda/salas/${idSala}`, { method: "PATCH", body: { activa: false } });
      if (baja.status !== 200) throw new Error(`no se dio de baja ${nombreSala}: ${visto(baja)}`);
    }
    const salaAjena = await api(
      "/api/agenda/salas",
      { method: "POST", body: { sedeId: C.sedes.laureles, nombre: `Sala sup L ${CORRIDA}` } },
      supervisor.sesion
    );
    ok("C2 el supervisor no crea una sala en otra sede", es(salaAjena, 403), visto(salaAjena));

    // -- Baja con citas (C6) --------------------------------------------------
    await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
      VALUES (${contacto}, ${C.organizationId}, ${`57300${CORRIDA}9`}, ${`Paciente cat ${CORRIDA}`})`;
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes,
                                   profesional_id, servicio_id, sede_id)
      VALUES (${cita}, ${C.organizationId}, 'session', 'agendada', 'manual', ${contacto},
              ${utcDe(FECHAS.SAB, "09:00")}::timestamp, 60, ${C.prof.perez}, ${C.srv.ortodoncia}, ${C.sedes.poblado})`;
    const pide = await api(`/api/agenda/profesionales/${C.prof.perez}`, { method: "PATCH", body: { activo: false } });
    ok("C6 desactivar a un doctor con citas pide confirmar", es(pide, 409, "con_citas") && pide.json?.citas === 1, `${visto(pide)} citas=${pide.json?.citas}`);
    const confirma = await api(`/api/agenda/profesionales/${C.prof.perez}`, {
      method: "PATCH",
      body: { activo: false, confirmarConCitas: true },
    });
    const [filaCita] = await sql`SELECT status FROM booking WHERE id = ${cita}`;
    ok(
      "C6 confirmar lo desactiva y la cita sigue agendada",
      es(confirma, 200) && confirma.json?.profesional?.activo === false && filaCita?.status === "agendada",
      `${visto(confirma)} cita=${filaCita?.status}`
    );
    const activa = await api(`/api/agenda/profesionales/${C.prof.perez}`, { method: "PATCH", body: { activo: true } });
    ok("C6 activar lo devuelve", es(activa, 200) && activa.json?.profesional?.activo === true, visto(activa));

    // -- Otra organización (R6) -----------------------------------------------
    const idEspOtra = `esp_otra_${CORRIDA}`;
    await sql`INSERT INTO organization (id, name, slug) VALUES (${orgOtra}, ${`Otra ${CORRIDA}`}, ${`otra-${CORRIDA}`})`;
    await sql`INSERT INTO especialidad (id, organization_id, nombre) VALUES (${idEspOtra}, ${orgOtra}, ${`Ajena ${CORRIDA}`})`;
    const lista = (await api("/api/agenda/especialidades")).json?.especialidades ?? [];
    ok("R6 una especialidad de otra organización no se lista", !lista.some((e) => e.id === idEspOtra), lista.map((e) => e.nombre).join(" | "));
    const editar = await api(`/api/agenda/especialidades/${idEspOtra}`, { method: "PATCH", body: { nombre: `Cambiada ${CORRIDA}` } });
    ok("R6 ni se puede editar", es(editar, 404), visto(editar));

    // -- Un byte nulo (R05): Zod lo acepta y Postgres no; es un 422, nunca un 500 --------
    const conNulo = await api("/api/agenda/especialidades", { method: "POST", body: { nombre: `Nulo${CORRIDA}\u0000x` } });
    const [creada] = await sql`SELECT count(*)::int AS n FROM especialidad WHERE nombre LIKE ${`Nulo${CORRIDA}%`}`;
    ok(
      "R05 un byte nulo en un POST es 422 invalid_body, no 500, y no escribe nada",
      es(conNulo, 422, "invalid_body") && creada.n === 0,
      `${visto(conNulo)} filas=${creada.n}`
    );
    const getNulo = await api("/api/bookings/ct%00x");
    const cerebroNulo = await cerebro(`/api/bot/context?conversationId=cv%00x`);
    ok(
      "R05 un byte nulo en un GET (la sesión y el cerebro) es 422 invalid_body, no 500",
      es(getNulo, 422, "invalid_body") && es(cerebroNulo, 422, "invalid_body"),
      `sesión: ${visto(getNulo)} cerebro: ${visto(cerebroNulo)}`
    );
  } finally {
    // La cita del doctor y la otra organización no deben quedar en la base.
    await sql`DELETE FROM contact WHERE id = ${contacto}`;
    await sql`DELETE FROM booking WHERE id = ${cita}`;
    await sql`DELETE FROM organization WHERE id = ${orgOtra}`;
    await api(`/api/agenda/profesionales/${C.prof.perez}`, { method: "PATCH", body: { activo: true } });
  }
}

// ---------------------------------------------------------------------------
// horario
// ---------------------------------------------------------------------------

/** Las franjas de un doctor tal como las guarda hoy la clínica de prueba. */
const franjasDe = async (profesionalId, sesion) => (await api(`/api/agenda/profesionales/${profesionalId}/franjas`, {}, sesion)).json;

/** `[inicio–fin]` de un día, para comparar. */
const delDia = (franjas, dia) => (franjas ?? []).filter((f) => f.dia === dia).map((f) => `${f.inicio}-${f.fin}`).sort();

async function seccionHorario() {
  console.log("== horario ==");
  await limpiarEstado();
  await prepararHorarios();
  const { supervisor, operador } = cuentas;
  const contacto = `ct_075_hor_${CORRIDA}`;
  const cita = `bk_075_hor_${CORRIDA}`;

  try {
    // -- Lo que guarda el horario ---------------------------------------------
    const deRuiz = await franjasDe(C.prof.ruiz);
    const lunesRuiz = (deRuiz?.franjas ?? []).filter((f) => f.dia === "mon").sort((a, b) => a.inicio.localeCompare(b.inicio));
    ok(
      "D1 el turno partido de la Dra. Ruiz se guarda",
      JSON.stringify(lunesRuiz.map((f) => `${f.inicio}-${f.fin}`)) === JSON.stringify(["08:00-12:00", "14:00-18:00"]) &&
        lunesRuiz.every((f) => f.sedeId === C.sedes.poblado),
      JSON.stringify(lunesRuiz)
    );
    const deGomez = await franjasDe(C.prof.gomez);
    const lunesGomez = (deGomez?.franjas ?? []).filter((f) => f.dia === "mon");
    const martesGomez = (deGomez?.franjas ?? []).filter((f) => f.dia === "tue");
    ok(
      "D1 el Dr. Gómez atiende en dos sedes",
      lunesGomez.length > 0 && lunesGomez.every((f) => f.sedeId === C.sedes.poblado) &&
        martesGomez.length > 0 && martesGomez.every((f) => f.sedeId === C.sedes.laureles),
      JSON.stringify({ lunesGomez, martesGomez })
    );

    const franja = (dia, inicio, fin, sedeId = C.sedes.poblado, servicioIds = null) => ({ dia, inicio, fin, sedeId, servicioIds });
    const cruzadas = await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`, {
      method: "PUT",
      body: { franjas: [franja("mon", "08:00", "12:00"), franja("mon", "11:00", "13:00")] },
    });
    ok("D1 dos franjas cruzadas se rechazan", es(cruzadas, 422, "franjas_invalidas"), visto(cruzadas));
    const alReves = await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`, {
      method: "PUT",
      body: { franjas: [franja("mon", "12:00", "08:00")] },
    });
    ok("D1 una franja que acaba antes de empezar se rechaza", es(alReves, 422, "franjas_invalidas"), visto(alReves));

    const juevesGomez = (deGomez?.franjas ?? []).filter((f) => f.dia === "thu");
    ok(
      "D2 el jueves de Gómez solo admite Endodoncia",
      juevesGomez.length > 0 && juevesGomez.every((f) => JSON.stringify(f.servicioIds) === JSON.stringify([C.srv.endodoncia])),
      JSON.stringify(juevesGomez)
    );

    // -- Una franja que se sale del horario del negocio (D4) -------------------
    const franjasDePerez = [franja("sat", "07:00", "12:00")];
    try {
      const fuera = await api(`/api/agenda/profesionales/${C.prof.perez}/franjas`, { method: "PUT", body: { franjas: franjasDePerez } });
      ok(
        "D4 una franja de 07:00 se guarda y avisa lo que queda fuera",
        es(fuera, 200) && JSON.stringify(fuera.json?.fueraDelHorarioDelNegocio) === JSON.stringify([{ dia: "sat", inicio: "07:00", fin: "08:00" }]),
        `${visto(fuera)} ${JSON.stringify(fuera.json)}`
      );
    } finally {
      await prepararHorarios();
    }

    // -- Ausencias (D3) --------------------------------------------------------
    const desdeUtc = utcDe(FECHAS.LUN, "10:00");
    const hastaUtc = utcDe(FECHAS.LUN, "12:00");
    const ausencia = await api("/api/agenda/ausencias", { method: "POST", body: { profesionalId: C.prof.ruiz, desdeUtc, hastaUtc } });
    const trasAusencia = await franjasDe(C.prof.ruiz);
    const enLista = (trasAusencia?.ausencias ?? []).find((a) => a.desdeUtc === desdeUtc && a.hastaUtc === hastaUtc);
    ok(
      "D3 una ausencia sin citas se aplica",
      es(ausencia, 200) && ausencia.json?.estado === "aplicado" && Boolean(enLista),
      `${visto(ausencia)} ${JSON.stringify(ausencia.json)} enLista=${Boolean(enLista)}`
    );
    const quitada = enLista ? await api(`/api/agenda/ausencias/${enLista.id}`, { method: "DELETE" }) : null;
    const trasQuitar = await franjasDe(C.prof.ruiz);
    ok(
      "D3 quitar la ausencia la borra de la lista",
      quitada?.status === 200 && !(trasQuitar?.ausencias ?? []).some((a) => a.id === enLista.id),
      `${quitada ? visto(quitada) : "no había ausencia que quitar"}`
    );
    const invertida = await api("/api/agenda/ausencias", { method: "POST", body: { profesionalId: C.prof.ruiz, desdeUtc: hastaUtc, hastaUtc: desdeUtc } });
    ok("D3 una ausencia al revés se rechaza", es(invertida, 422, "rango_invalido"), visto(invertida));

    // Una ausencia puede empezar en el pasado: si choca con una cita que ya empezó
    // o ya se realizó, el rechazo dice que es una cita (no «otra ausencia»).
    const contactoM6 = `ct_075_aus_${CORRIDA}`;
    const citaM6 = `bk_075_aus_${CORRIDA}`;
    await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
      VALUES (${contactoM6}, ${C.organizationId}, ${`57365${CORRIDA}7`}, 'Ausencia con cita')`;
    try {
      const hace = (min) => new Date(Date.now() - min * 60_000).toISOString();
      await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes, is_test, profesional_id)
        VALUES (${citaM6}, ${C.organizationId}, 'session', 'realizada', 'manual', ${contactoM6}, ${hace(90)}::timestamp, 60, false, ${C.prof.ruiz})`;
      const sobreCita = await api("/api/agenda/ausencias", {
        method: "POST",
        body: { profesionalId: C.prof.ruiz, desdeUtc: hace(180), hastaUtc: new Date(Date.now() + 180 * 60_000).toISOString() },
      });
      ok(
        "M6 una ausencia que choca con una cita ya realizada dice que es una cita",
        es(sobreCita, 422, "rango_invalido") && /cita/i.test(sobreCita.json?.error?.message ?? ""),
        `${visto(sobreCita)} ${JSON.stringify(sobreCita.json)}`
      );
    } finally {
      await sql`DELETE FROM booking WHERE id = ${citaM6}`;
      await sql`DELETE FROM contact WHERE id = ${contactoM6}`;
    }

    // -- El supervisor y el horario de otros -----------------------------------
    const mismoHorarioDeRuiz = (await franjasDe(C.prof.ruiz))?.franjas ?? [];
    const delSupervisor = await api(
      `/api/agenda/profesionales/${C.prof.ruiz}/franjas`,
      { method: "PUT", body: { franjas: mismoHorarioDeRuiz } },
      supervisor.sesion
    );
    ok("D1 el supervisor edita el horario de quien solo atiende en su sede", es(delSupervisor, 200), visto(delSupervisor));
    const deOtraSede = await api(
      `/api/agenda/profesionales/${C.prof.gomez}/franjas`,
      { method: "PUT", body: { franjas: deGomez?.franjas ?? [] } },
      supervisor.sesion
    );
    ok("D1 el supervisor no edita a quien atiende en otra sede", es(deOtraSede, 403), visto(deOtraSede));

    // -- Un cambio que deja una cita fuera (S2) --------------------------------
    await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
      VALUES (${contacto}, ${C.organizationId}, ${`57300${CORRIDA}8`}, ${`Paciente hor ${CORRIDA}`})`;
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes,
                                   profesional_id, servicio_id, sede_id)
      VALUES (${cita}, ${C.organizationId}, 'session', 'agendada', 'manual', ${contacto},
              ${utcDe(FECHAS.LUN, "15:00")}::timestamp, 30, ${C.prof.ruiz}, ${C.srv.valoracion}, ${C.sedes.poblado})`;
    const sinLaTardeDelLunes = [
      ...mismoHorarioDeRuiz.filter((f) => f.dia !== "mon"),
      franja("mon", "08:00", "12:00"),
    ];
    const simulado = await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas?simular=1`, {
      method: "PUT",
      body: { franjas: sinLaTardeDelLunes },
    });
    ok(
      "S2 simular un cambio que deja una cita fuera la lista",
      es(simulado, 200) && simulado.json?.afectadas?.length === 1,
      `${visto(simulado)} ${JSON.stringify(simulado.json)}`
    );
    const propuesto = await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`, { method: "PUT", body: { franjas: sinLaTardeDelLunes } });
    ok(
      "S2 el cambio que deja una cita fuera queda pendiente",
      es(propuesto, 202) && propuesto.json?.estado === "pendiente" && propuesto.json?.afectadas === 1,
      `${visto(propuesto)} ${JSON.stringify(propuesto.json)}`
    );
    const intacto = await franjasDe(C.prof.ruiz);
    ok(
      "S2 el horario no cambió",
      JSON.stringify(delDia(intacto?.franjas, "mon")) === JSON.stringify(["08:00-12:00", "14:00-18:00"]) &&
        intacto?.solicitud?.estado === "pendiente",
      `${JSON.stringify(delDia(intacto?.franjas, "mon"))} solicitud=${intacto?.solicitud?.estado}`
    );
    const abiertos = await sql`SELECT tipo, estado, sede_id FROM pendiente_agenda
      WHERE organization_id = ${C.organizationId} AND profesional_id = ${C.prof.ruiz}
        AND solicitud_id = ${propuesto.json?.solicitudId ?? ""}`;
    ok(
      "S2 la solicitud abrió un pendiente de su sede",
      abiertos.length === 1 && abiertos[0].tipo === "solicitud_cambio" && abiertos[0].estado === "abierto" && abiertos[0].sede_id === C.sedes.poblado,
      JSON.stringify(abiertos)
    );
    const segundo = await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`, {
      method: "PUT",
      body: { franjas: [...sinLaTardeDelLunes, franja("sat", "08:00", "10:00")] },
    });
    ok("S2 un segundo cambio espera al primero", es(segundo, 409, "ya_hay_solicitud"), visto(segundo));

    // -- Quién ve la solicitud (S5) --------------------------------------------
    const delSup = (await api("/api/agenda/pendientes", {}, supervisor.sesion)).json?.pendientes ?? [];
    ok(
      "S5 el supervisor de Poblado ve la solicitud",
      delSup.some((p) => p.tipo === "solicitud_cambio" && p.profesional?.id === C.prof.ruiz),
      delSup.map((p) => `${p.tipo}:${p.profesional?.nombre}`).join(" | ")
    );
    const delOp = (await api("/api/agenda/pendientes", {}, operador.sesion)).json?.pendientes ?? [];
    ok("S5 el operador no ve solicitudes", !delOp.some((p) => p.tipo === "solicitud_cambio"), delOp.map((p) => p.tipo).join(" | "));
  } finally {
    // La cita, la solicitud y los pendientes no deben quedar: el horario de Ruiz vuelve al de siempre.
    await sql`DELETE FROM contact WHERE id = ${contacto}`;
    await sql`DELETE FROM booking WHERE id = ${cita}`;
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// modo
// ---------------------------------------------------------------------------

/** `PUT /api/calendar/settings` como propietario. */
const ajustar = (body) => api("/api/calendar/settings", { method: "PUT", body });

/** `GET /api/calendar/settings` → `{ settings, profesionales: { requisitos } }`. */
const leerAjustes = async () => (await api("/api/calendar/settings")).json;

async function seccionModo() {
  console.log("== modo ==");
  await limpiarEstado();
  // La sección anterior (o la corrida anterior) pudo dejar el interruptor
  // encendido: aquí se parte del apagado, que es donde se exige lo que falta.
  const apagado = await ajustar({ agendarPorProfesional: false, slotMinutes: 30, reglaProfesional: "orden" });
  if (apagado.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${visto(apagado)}`);

  // -- Con todo cargado (R4) --------------------------------------------------
  const completo = await leerAjustes();
  ok(
    "R4 con todo cargado no falta nada para encender",
    Array.isArray(completo?.profesionales?.requisitos) && completo.profesionales.requisitos.length === 0,
    JSON.stringify(completo?.profesionales)
  );

  // -- Sin doctores con horario (R4) ------------------------------------------
  const claves = Object.keys(DATOS.profesionales);
  try {
    const bajas = [];
    for (const clave of claves) {
      bajas.push(
        await api(`/api/agenda/profesionales/${C.prof[clave]}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } })
      );
    }
    if (!bajas.every((r) => r.status === 200)) throw new Error(`no se dieron de baja los doctores: ${bajas.map((r) => r.status).join(" ")}`);

    const sinDoctores = await leerAjustes();
    const faltan = sinDoctores?.profesionales?.requisitos ?? [];
    ok(
      "R4 sin doctores con horario dice qué falta",
      faltan.includes("Falta un profesional activo con horario."),
      JSON.stringify(faltan)
    );

    const encender = await ajustar({ agendarPorProfesional: true });
    const despues = await leerAjustes();
    ok(
      "R4 encender sin requisitos responde 422",
      es(encender, 422, "invalid_body") && despues?.settings?.agendarPorProfesional === false,
      `${visto(encender)} agendarPorProfesional=${despues?.settings?.agendarPorProfesional}`
    );
  } finally {
    for (const clave of claves) {
      await api(`/api/agenda/profesionales/${C.prof[clave]}`, { method: "PATCH", body: { activo: true } });
    }
  }

  // -- El paso de las horas (M4) ----------------------------------------------
  try {
    const cinco = await ajustar({ slotMinutes: 5 });
    const cuatro = await ajustar({ slotMinutes: 4 });
    ok(
      "M4 el paso baja hasta 5",
      es(cinco, 200) && cinco.json?.settings?.slotMinutes === 5 && es(cuatro, 200) && cuatro.json?.settings?.slotMinutes === 5,
      `${visto(cinco)} paso=${cinco.json?.settings?.slotMinutes}; ${visto(cuatro)} paso=${cuatro.json?.settings?.slotMinutes}`
    );
  } finally {
    const vuelta = await ajustar({ slotMinutes: 30 });
    if (vuelta.status !== 200 || vuelta.json?.settings?.slotMinutes !== 30) {
      throw new Error(`el paso no volvió a 30: ${visto(vuelta)}`);
    }
  }

  // -- Encender (R4) -----------------------------------------------------------
  const prende = await encenderModo();
  const encendido = await leerAjustes();
  ok(
    "R4 el modo enciende",
    prende.status === 200 && encendido?.settings?.agendarPorProfesional === true,
    `${visto(prende)} agendarPorProfesional=${encendido?.settings?.agendarPorProfesional}`
  );

  // -- El servicio por defecto (C3) -------------------------------------------
  // El contrato (§ 2.6) lo rechaza solo con el modo encendido: con el modo
  // apagado la Valoración sí se puede desactivar. Por eso va después de encender.
  const baja = await api(`/api/agenda/servicios/${C.srv.valoracion}`, { method: "PATCH", body: { activo: false } });
  ok("C3 el servicio por defecto no se desactiva", es(baja, 409, "es_predeterminado"), visto(baja));
}

// ---------------------------------------------------------------------------
// motor
// ---------------------------------------------------------------------------

/** `GET /api/calendar/availability?<q>` como propietario → `{ status, slots }`. */
async function horas(q) {
  const r = await api(`/api/calendar/availability?${q}`);
  return { status: r.status, slots: r.json?.slots ?? [] };
}

/** `from=D&to=D` de un solo día. */
const unDia = (dia) => `from=${dia}&to=${dia}`;

/** La franja de un doctor tal como la manda `PUT …/franjas`. */
const franja = (dia, inicio, fin, sedeId = C.sedes.poblado, servicioIds = null) => ({ dia, inicio, fin, sedeId, servicioIds });

/** Una ausencia de `desde` a `hasta` (instantes ISO); lanza si no se aplica. */
async function ausentar(clave, desde, hasta) {
  const r = await api("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: C.prof[clave], desdeUtc: desde, hastaUtc: hasta },
  });
  if (r.status !== 200 || r.json?.estado !== "aplicado") throw new Error(`no se aplicó la ausencia de ${clave}: ${visto(r)}`);
}

/** Todo el día (hora de Bogotá) de un doctor. */
const ausentarElDia = (clave, dia) => ausentar(clave, utcDe(dia, "00:00"), utcDe(dia, "23:59"));

/** Borra las ausencias de los tres doctores: `limpiarEstado()` no las toca (no son citas). */
async function quitarAusencias() {
  for (const clave of Object.keys(DATOS.profesionales)) {
    for (const a of (await franjasDe(C.prof[clave]))?.ausencias ?? []) {
      await api(`/api/agenda/ausencias/${a.id}`, { method: "DELETE" });
    }
  }
}

/** `POST /api/bookings` como propietario, de un paciente de `pacienteNuevo`. */
const agendar = (paciente, startUtc, extra = {}) =>
  api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: paciente.contactId, conversationId: paciente.conversationId, startUtc, ...extra },
  });

/** Lo que la base guardó de una cita: doctor, consultorio y tipo. */
async function filaDeCita(id) {
  const [fila] = await sql`SELECT profesional_id, sala_id, servicio_id FROM booking WHERE id = ${id}`;
  return fila ?? null;
}

async function seccionMotor() {
  console.log("== motor ==");
  await limpiarEstado();
  await quitarAusencias();
  await encenderModo();
  const { LUN, MAR, MIE, JUE, VIE, SAB } = FECHAS;
  const { srv, prof } = C;
  // Todas las horas que ve la sección: AO1 las revisa al final.
  const todas = [];
  const consultar = async (q) => {
    const r = await horas(q);
    todas.push(...r.slots);
    return r;
  };
  const pacientes = [await pacienteNuevo(0), await pacienteNuevo(1)];
  for (const p of pacientes) {
    const r = await asumir(p.conversationId);
    if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${visto(r)}`);
  }
  const [uno, otro] = pacientes;

  try {
    // -- Qué horas salen y con quién ----------------------------------------
    const valoracion = await consultar(`${unDia(LUN)}&servicioId=${srv.valoracion}`);
    const primera = valoracion.slots[0];
    ok(
      "M1 la Valoración del lunes empieza a las 08:00 con la Dra. Ruiz",
      primera?.time === "08:00" && primera.profesional?.id === prof.ruiz && primera.motivo === "orden",
      JSON.stringify(primera)
    );

    const sonrisa = await consultar(`${unDia(LUN)}&servicioId=${srv.sonrisa}`);
    ok(
      "M4 la duración sale del servicio",
      sonrisa.slots.length > 0 && sonrisa.slots.every((h) => Date.parse(h.endUtc) - Date.parse(h.startUtc) === 60 * 60 * 1000),
      `${sonrisa.slots.length} horas; ${JSON.stringify(sonrisa.slots.slice(0, 2).map((h) => [h.startUtc, h.endUtc]))}`
    );
    const de = (hhmm) => sonrisa.slots.find((h) => h.time === hhmm);
    const deRuiz = ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"];
    ok(
      "M2 de 08:00 a 11:00 el Diseño de sonrisa es de la Dra. Ruiz",
      deRuiz.every((t) => de(t)?.profesional?.id === prof.ruiz),
      deRuiz.map((t) => `${t}:${de(t)?.profesional?.nombre ?? "—"}`).join(" ")
    );
    ok(
      "M1 a las 11:30 y 12:00 solo puede el Dr. Gómez",
      de("11:30")?.profesional?.id === prof.gomez && de("12:00")?.profesional?.id === prof.gomez,
      `11:30:${de("11:30")?.profesional?.nombre ?? "—"} 12:00:${de("12:00")?.profesional?.nombre ?? "—"}`
    );

    const endodoncia = await consultar(`${unDia(LUN)}&servicioId=${srv.endodoncia}`);
    ok(
      "M1 la Endodoncia solo la hace Gómez",
      endodoncia.slots.length > 0 && endodoncia.slots.every((h) => h.profesional?.id === prof.gomez && h.motivo === "unico"),
      `${endodoncia.slots.length} horas; ${JSON.stringify([...new Set(endodoncia.slots.map((h) => `${h.profesional?.nombre}/${h.motivo}`))])}`
    );

    const ortodoncia = await consultar(`from=${LUN}&to=${SAB}&servicioId=${srv.ortodoncia}`);
    ok(
      "M1 la Ortodoncia solo sale los sábados",
      ortodoncia.slots.length > 0 && ortodoncia.slots.every((h) => h.dayIso === SAB),
      `${ortodoncia.slots.length} horas; días ${JSON.stringify([...new Set(ortodoncia.slots.map((h) => h.dayIso))])}`
    );

    const radiografia = await consultar(`from=${LUN}&to=${SAB}&servicioId=${srv.radiografia}`);
    ok(
      "M1 la Radiografía solo sale en Laureles el martes",
      radiografia.slots.length > 0 && radiografia.slots.every((h) => h.dayIso === MAR && h.sede?.id === C.sedes.laureles),
      `${radiografia.slots.length} horas; ${JSON.stringify([...new Set(radiografia.slots.map((h) => `${h.dayIso}/${h.sede?.nombre}`))])}`
    );
    ok(
      "D2 el jueves no hay Radiografía",
      radiografia.slots.length > 0 && !radiografia.slots.some((h) => h.dayIso === JUE),
      `${radiografia.slots.length} horas`
    );

    // -- Los consultorios (M1, M3) -------------------------------------------
    const a = await agendar(uno, utcDe(LUN, "10:00"), { servicioId: srv.valoracion });
    const b = await agendar(otro, utcDe(LUN, "10:00"), { servicioId: srv.valoracion });
    const llenos = await consultar(`${unDia(LUN)}&servicioId=${srv.valoracion}`);
    ok(
      "M1 con los dos consultorios ocupados la hora no se ofrece",
      a.status === 201 && b.status === 201 && llenos.slots.length > 0 && !llenos.slots.some((h) => h.time === "10:00"),
      `${visto(a)} ${visto(b)} 10:00 sale=${llenos.slots.some((h) => h.time === "10:00")}`
    );
    await limpiarEstado();

    const primera10 = await agendar(uno, utcDe(MAR, "10:00"), { servicioId: srv.valoracion });
    const segunda1030 = await agendar(otro, utcDe(MAR, "10:30"), { servicioId: srv.valoracion });
    const fila1 = await filaDeCita(primera10.json?.booking?.id);
    const fila2 = await filaDeCita(segunda1030.json?.booking?.id);
    ok(
      "M3 la limpieza ocupa la sala pero no al doctor",
      primera10.status === 201 && segunda1030.status === 201 &&
        fila1?.sala_id === C.salas.c1 && fila2?.sala_id === C.salas.c2 &&
        fila1?.profesional_id === fila2?.profesional_id && fila1?.profesional_id === prof.ruiz,
      `${visto(primera10)} ${visto(segunda1030)} ${JSON.stringify({ fila1, fila2 })}`
    );
    await limpiarEstado();

    // -- El paso y la regla (M4, M2) -----------------------------------------
    try {
      const quince = await ajustar({ slotMinutes: 15 });
      const conPaso = await consultar(`${unDia(MIE)}&servicioId=${srv.valoracion}`);
      const tiempos = new Set(conPaso.slots.map((h) => h.time));
      ok(
        "M4 con paso de 15 las horas van cada 15 min",
        quince.status === 200 && ["08:00", "08:15", "08:30"].every((t) => tiempos.has(t)),
        `${visto(quince)} ${[...tiempos].slice(0, 5).join(" ")}`
      );
    } finally {
      const vuelta = await ajustar({ slotMinutes: 30 });
      if (vuelta.status !== 200) throw new Error(`el paso no volvió a 30: ${visto(vuelta)}`);
    }

    try {
      const regla = await ajustar({ reglaProfesional: "menos_citas" });
      const citaDeRuiz = await agendar(uno, utcDe(MIE, "08:00"), { servicioId: srv.sonrisa, profesionalId: prof.ruiz });
      const reglaMenos = await consultar(`${unDia(MIE)}&servicioId=${srv.sonrisa}`);
      const alas10 = reglaMenos.slots.find((h) => h.time === "10:00");
      ok(
        "M2 con la regla menos citas gana quien tiene menos ese día",
        regla.status === 200 && citaDeRuiz.status === 201 &&
          alas10?.profesional?.id === prof.gomez && alas10.motivo === "menos_citas",
        `${visto(regla)} ${visto(citaDeRuiz)} 10:00=${JSON.stringify(alas10)}`
      );
    } finally {
      await ajustar({ reglaProfesional: "orden" });
      await limpiarEstado();
    }

    // -- El horario del negocio y las ausencias (D4, D3) ----------------------
    try {
      const fuera = await api(`/api/agenda/profesionales/${prof.perez}/franjas`, {
        method: "PUT",
        body: { franjas: [franja("sat", "07:00", "12:00")] },
      });
      const sabado = await consultar(`${unDia(SAB)}&servicioId=${srv.ortodoncia}`);
      ok(
        "D4 nunca sale una hora fuera del horario del negocio",
        es(fuera, 200) && sabado.slots[0]?.time === "08:00",
        `${visto(fuera)} primera=${sabado.slots[0]?.time ?? "—"}`
      );
    } finally {
      await prepararHorarios();
    }

    try {
      await ausentar("ruiz", utcDe(VIE, "08:00"), utcDe(VIE, "12:00"));
      const viernes = await consultar(`${unDia(VIE)}&servicioId=${srv.valoracion}`);
      const deRuizAntes = viernes.slots.filter((h) => h.profesional?.id === prof.ruiz && h.time < "12:00");
      ok(
        "D3 la ausencia quita esas horas",
        viernes.slots.length > 0 && deRuizAntes.length === 0,
        `${viernes.slots.length} horas; de Ruiz antes de 12:00: ${deRuizAntes.map((h) => h.time).join(" ")}`
      );
    } finally {
      await quitarAusencias();
    }

    // -- Una cita que empezó antes de la ventana pedida sigue ocupando (M3) ---
    // Con los horarios de la clínica una cita de 60 minutos no cruza la medianoche
    // (el negocio abre a las 08:00 y cierra a las 18:00); lo que sí empieza mucho
    // antes de la ventana es una ausencia (un bloqueo con doctor) de varios días.
    // El motor lee de «un día antes» a «dos días después» de lo pedido y por
    // SOLAPAMIENTO: una ausencia del lunes al viernes a mediodía, que empezó cuatro
    // días antes del viernes, tiene que ocupar a Ruiz el viernes por la mañana.
    try {
      await ausentar("ruiz", utcDe(LUN, "00:00"), utcDe(VIE, "12:00"));
      const viernesDeRuiz = await consultar(`${unDia(VIE)}&servicioId=${srv.valoracion}&profesionalId=${prof.ruiz}`);
      const horasDeRuiz = viernesDeRuiz.slots.map((h) => h.time);
      ok(
        "M3 una cita que empezó antes de la ventana pedida sigue ocupando",
        horasDeRuiz.length > 0 && horasDeRuiz.every((hora) => hora >= "14:00") && horasDeRuiz.includes("14:00"),
        `horas de Ruiz el viernes con una ausencia que empezó el lunes: ${horasDeRuiz.join(" ") || "ninguna"}`
      );
    } finally {
      await quitarAusencias();
    }

    // -- Otra sede solo cuando la pedida no tiene horas (O1) ------------------
    try {
      for (const dia of [LUN, MAR, MIE, JUE, VIE]) await ausentarElDia("ruiz", dia);
      for (const dia of [LUN, MIE, VIE]) await ausentarElDia("gomez", dia);
      const enPoblado = await consultar(`from=${LUN}&to=${VIE}&servicioId=${srv.valoracion}&sedeId=${C.sedes.poblado}`);
      ok(
        "O1 sin horas en Poblado se ofrecen las de Laureles",
        enPoblado.slots.length > 0 && enPoblado.slots.every((h) => h.sede?.id === C.sedes.laureles && h.dayIso === MAR),
        `${enPoblado.slots.length} horas; ${JSON.stringify([...new Set(enPoblado.slots.map((h) => `${h.dayIso}/${h.sede?.nombre}`))])}`
      );
      ok(
        "O1 cada hora dice su sede",
        enPoblado.slots.length > 0 && enPoblado.slots.every((h) => h.sede?.nombre === "Laureles"),
        JSON.stringify([...new Set(enPoblado.slots.map((h) => h.sede))])
      );
    } finally {
      await quitarAusencias();
    }
    const conPoblado = await consultar(`${unDia(LUN)}&servicioId=${srv.valoracion}&sedeId=${C.sedes.poblado}`);
    ok(
      "O1 con horas en Poblado no se ofrece Laureles",
      conPoblado.slots.length > 0 && conPoblado.slots.every((h) => h.sede?.id === C.sedes.poblado),
      `${conPoblado.slots.length} horas; ${JSON.stringify([...new Set(conPoblado.slots.map((h) => h.sede?.nombre))])}`
    );

    // -- Fechas que no existen o que no caben (R5) -----------------------------
    // Con el modo apagado estas entradas dan 200 (las horas) y 409 `slot_taken`
    // (agendar): con el modo encendido, lo mismo y nunca un 500.
    const imposibles = [
      ["GET from=2027-13-45&to=2027-13-46", await api("/api/calendar/availability?from=2027-13-45&to=2027-13-46"), 200, undefined],
      [`GET from=${LUN}&to=9999-12-31`, await api(`/api/calendar/availability?from=${LUN}&to=9999-12-31&servicioId=${srv.valoracion}`), 200, undefined],
      ...(await Promise.all(["9999-12-31T23:59:59Z", "+275760-09-13T00:00:00.000Z"].map(async (startUtc) => [
        `POST startUtc=${startUtc}`,
        await agendar(uno, startUtc, { servicioId: srv.valoracion }),
        409,
        "slot_taken",
      ]))),
    ];
    ok(
      "R5 fechas imposibles nunca dan 500",
      imposibles.every(([, r, status, code]) => es(r, status, code)),
      imposibles.map(([que, r]) => `${que} → ${visto(r)}`).join(" | ")
    );

    // -- Ninguna hora sin doctor ni sede (AO1) --------------------------------
    ok(
      "AO1 ninguna hora sale sin doctor ni sede",
      todas.length > 0 && todas.every((h) => h.profesional?.id && h.sede?.id),
      `${todas.length} horas; sin doctor o sede: ${todas.filter((h) => !h.profesional?.id || !h.sede?.id).length}`
    );
  } finally {
    await ajustar({ slotMinutes: 30, reglaProfesional: "orden" });
    await quitarAusencias();
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// carrera
// ---------------------------------------------------------------------------

const RONDAS = 10;

/** Pares de citas reales agendadas que se cruzan con el mismo doctor: debe haber 0. */
async function crucesDelMismoDoctor() {
  const filas = await sql`SELECT a.id AS a, b.id AS b FROM booking a
    JOIN booking b ON b.organization_id = a.organization_id AND b.profesional_id = a.profesional_id AND a.id < b.id
    WHERE a.organization_id = ${C.organizationId} AND a.status = 'agendada' AND b.status = 'agendada'
      AND a.is_test = false AND b.is_test = false
      AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes)
      AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes)`;
  return filas.map((f) => `${f.a}/${f.b}`);
}

/** Cancela una cita (propietario) para dejar libre la hora de la siguiente ronda. */
async function cancelarCita(id) {
  if (!id) return;
  await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } });
}

async function seccionCarrera() {
  console.log("== carrera ==");
  await limpiarEstado();
  await encenderModo();
  const { MIE, LUN } = FECHAS;
  const { srv } = C;
  const pacientes = [await pacienteNuevo(2), await pacienteNuevo(3)];
  for (const p of pacientes) {
    const r = await asumir(p.conversationId);
    if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${visto(r)}`);
  }
  const [uno] = pacientes;
  const cruces = [];
  const diez = [];

  try {
    // Con un solo consultorio en Poblado, dos citas a la misma hora no caben.
    const baja = await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: false } });
    if (baja.status !== 200) throw new Error(`no se desactivó el Consultorio 2: ${visto(baja)}`);

    const libres = (await horas(`${unDia(MIE)}&servicioId=${srv.valoracion}`)).slots;
    if (libres.length < RONDAS + 1) throw new Error(`faltan horas libres el miércoles: ${libres.length}`);
    // Calentar: la primera reserva compila la ruta; esta se cancela y no cuenta.
    const calentar = await agendar(uno, libres[libres.length - 1].startUtc, { servicioId: srv.valoracion });
    if (calentar.status !== 201) throw new Error(`no se calentó POST /api/bookings: ${visto(calentar)}`);
    await cancelarCita(calentar.json?.booking?.id);

    const rondas = [];
    for (let i = 0; i < RONDAS; i++) {
      const inicio = libres[i].startUtc;
      const respuestas = await Promise.all(pacientes.map((p) => agendar(p, inicio, { servicioId: srv.valoracion })));
      const ganadoras = respuestas.filter((r) => r.status === 201);
      const perdedoras = respuestas.filter((r) => r.status === 409);
      const [{ n: enSala }] = await sql`SELECT count(*)::int AS n FROM booking
        WHERE organization_id = ${C.organizationId} AND sala_id IS NOT NULL AND scheduled_at = ${inicio}::timestamp
          AND status = 'agendada' AND is_test = false`;
      const quienPierde = respuestas.findIndex((r) => r.status === 409);
      const [{ n: delPerdedor }] =
        quienPierde < 0 || ganadoras.length !== 1
          ? [{ n: -1 }]
          : await sql`SELECT count(*)::int AS n FROM booking
              WHERE organization_id = ${C.organizationId} AND contact_id = ${pacientes[quienPierde].contactId} AND status = 'agendada'`;
      cruces.push(...(await crucesDelMismoDoctor()));
      rondas.push({
        inicio,
        estados: respuestas.map((r) => r.status).sort(),
        enSala,
        delPerdedor,
        codigo: perdedoras[0] ? codigo(perdedoras[0]) : null,
        alternativas: perdedoras[0]?.json?.slots?.length ?? 0,
      });
      // La hora queda libre para la ronda siguiente.
      for (const g of ganadoras) await cancelarCita(g.json?.booking?.id);
    }
    ok(
      "M5 diez carreras por la última sala: siempre un 201 y un 409",
      rondas.length === RONDAS && rondas.every((r) => JSON.stringify(r.estados) === JSON.stringify([201, 409])),
      rondas.map((r) => r.estados.join("+")).join(" ")
    );
    ok(
      "M5 tras cada carrera hay una sola cita en esa sala",
      rondas.length === RONDAS && rondas.every((r) => r.enSala === 1),
      rondas.map((r) => r.enSala).join(" ")
    );
    ok(
      "M5 quien pierde recibe alternativas y no se crea nada",
      rondas.length === RONDAS && rondas.every((r) => r.codigo === "slot_taken" && r.alternativas > 0 && r.delPerdedor === 0),
      rondas.map((r) => `${r.codigo}/${r.alternativas}/${r.delPerdedor}`).join(" ")
    );

    // Con las dos salas libres el límite es el doctor: Gómez es el único que hace Endodoncia.
    const reactivar = await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: true } });
    if (reactivar.status !== 200) throw new Error(`no se activó el Consultorio 2: ${visto(reactivar)}`);
    const delGomez = (await horas(`${unDia(LUN)}&servicioId=${srv.endodoncia}`)).slots;
    if (delGomez.length < 3) throw new Error(`faltan horas de Endodoncia el lunes: ${delGomez.length}`);
    const doble = await Promise.all(pacientes.map((p) => agendar(p, delGomez[2].startUtc, { servicioId: srv.endodoncia })));
    cruces.push(...(await crucesDelMismoDoctor()));
    ok(
      "M5 dos reservas del mismo doctor con dos salas libres: un 201 y un 409",
      JSON.stringify(doble.map((r) => r.status).sort()) === JSON.stringify([201, 409]) &&
        doble.filter((r) => r.status === 409).every((r) => codigo(r) === "slot_taken"),
      doble.map(visto).join(" | ")
    );
    for (const r of doble) await cancelarCita(r.json?.booking?.id);

    // El lunes a las 09:00 atienden la Dra. Ruiz y el Dr. Gómez (los dos hacen la
    // Valoración) y hay dos consultorios en Poblado: caben EXACTAMENTE dos citas.
    // Diez peticiones sin pedir doctor, todas a la vez: dos entran, ocho reciben
    // 409 y ninguna recibe un 500 (antes, un deadlock entre las dos restricciones
    // de exclusión llegaba como 500 y, sin reintento, entraba solo una).
    const lunes9 = utcDe(LUN, "09:00");
    const hayLas9 = (await horas(`${unDia(LUN)}&servicioId=${srv.valoracion}`)).slots.some((x) => x.startUtc === lunes9);
    if (!hayLas9) throw new Error("el lunes a las 09:00 no se ofrece: la carrera de diez no tiene dónde correr");
    for (let i = 0; i < 10; i++) {
      const id = `ct_075_car_${CORRIDA}_${i}`;
      await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
        VALUES (${id}, ${C.organizationId}, ${`57360${CORRIDA}${i}`}, ${`Carrera ${CORRIDA}-${i}`})
        ON CONFLICT (id) DO NOTHING`;
      diez.push(id);
    }
    const pedir = (contactId) =>
      api("/api/bookings", { method: "POST", body: { kind: "session", contactId, startUtc: lunes9, servicioId: srv.valoracion } });
    await cancelarCita((await pedir(diez[0])).json?.booking?.id); // calentar la ruta
    const diezRondas = [];
    for (let ronda = 0; ronda < 5; ronda++) {
      const respuestas = await Promise.all(diez.map(pedir));
      const estados = respuestas.map((r) => r.status);
      const [{ n: citas }] = await sql`SELECT count(*)::int AS n FROM booking
        WHERE organization_id = ${C.organizationId} AND contact_id LIKE ${`ct_075_car_${CORRIDA}_%`}
          AND status = 'agendada' AND scheduled_at = ${lunes9}::timestamp`;
      // Cero solapes: el mismo doctor no tiene dos citas a la vez y la misma sala
      // tampoco (a la sala se le suma la limpieza).
      const [{ n: solapes }] = await sql`SELECT count(*)::int AS n FROM booking a JOIN booking b
        ON b.organization_id = a.organization_id AND a.id < b.id
        WHERE a.organization_id = ${C.organizationId} AND a.status = 'agendada' AND b.status = 'agendada'
          AND a.is_test = false AND b.is_test = false
          AND ((b.profesional_id = a.profesional_id
                AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes)
                AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes))
            OR (b.sala_id = a.sala_id
                AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes + b.limpieza_minutos)
                AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes + a.limpieza_minutos)))`;
      // Si la ronda no sale limpia, deja a la vista qué más ocupaba esa hora.
      const ocupan = estados.filter((e) => e === 201).length === 2
        ? []
        : await sql`SELECT id, status, kind, profesional_id AS p, sala_id AS s, contact_id AS c FROM booking
            WHERE organization_id = ${C.organizationId} AND status IN ('agendada','realizada')
              AND scheduled_at < ${lunes9}::timestamp + interval '2 hours' AND scheduled_at + make_interval(mins => duration_minutes + limpieza_minutos) > ${lunes9}::timestamp`;
      diezRondas.push({
        ocupan,
        creadas: estados.filter((e) => e === 201).length,
        rechazadas: estados.filter((e) => e === 409).length,
        otros: estados.filter((e) => e !== 201 && e !== 409),
        citas,
        solapes,
      });
      for (const r of respuestas) if (r.status === 201) await cancelarCita(r.json?.booking?.id);
    }
    ok(
      "M5 diez simultáneas por una hora con dos doctores y dos salas: entran dos y nunca hay un 500",
      diezRondas.length === 5 &&
        diezRondas.every((r) => r.creadas === 2 && r.rechazadas === 8 && r.otros.length === 0 && r.citas === 2 && r.solapes === 0),
      diezRondas.map((r) => `${r.creadas}x201 ${r.rechazadas}x409 otros=[${r.otros}] citas=${r.citas} solapes=${r.solapes}${r.ocupan.length ? ` ocupan=${JSON.stringify(r.ocupan)}` : ""}`).join(" | ")
    );

    ok("R2 la base nunca tiene dos citas cruzadas del mismo doctor", cruces.length === 0, cruces.join(" "));
  } finally {
    await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: true } });
    await limpiarEstado();
    if (diez.length > 0) {
      await sql`DELETE FROM booking WHERE organization_id = ${C.organizationId} AND contact_id LIKE ${`ct_075_car_${CORRIDA}_%`}`;
      await sql`DELETE FROM contact WHERE organization_id = ${C.organizationId} AND id LIKE ${`ct_075_car_${CORRIDA}_%`}`;
    }
  }
}

// ---------------------------------------------------------------------------
// laboratorio
// ---------------------------------------------------------------------------

/** Las credenciales que el Google simulado acepta (las mismas de e2e-calendario.mjs). */
const GOOGLE_DE_PRUEBA = { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" };

async function seccionLaboratorio() {
  console.log("== laboratorio ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN } = FECHAS;
  const { srv, prof, salas, sedes } = C;
  // Un paciente de prueba, su hilo del Laboratorio y una cita suya, escritos a mano
  // como `citaDeLaboratorio` de e2e-recordatorios.mjs.
  const contacto = `ct_lab_075_${CORRIDA}`;
  const hilo = `cv_lab_075_${CORRIDA}`;
  const cita = `bk_lab_075_${CORRIDA}`;
  const wa = `52077${CORRIDA}`;
  const hayGoogleMock =
    process.env.GOOGLE_CAL_BASE_URL === `${BASE}/api/dev/google-mock` &&
    process.env.GOOGLE_OAUTH_BASE_URL === `${BASE}/api/dev/google-mock` &&
    Boolean(process.env.BOT_API_KEY);
  let conectado = false;

  try {
    await sql`INSERT INTO contact (id, organization_id, wa_identity, phone, name)
      VALUES (${contacto}, ${C.organizationId}, ${wa}, ${wa}, '[Prueba] Laboratorio 075')`;
    await sql`INSERT INTO conversation (id, organization_id, contact_id, is_test)
      VALUES (${hilo}, ${C.organizationId}, ${contacto}, true)`;
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, conversation_id, scheduled_at,
                                   duration_minutes, profesional_id, sala_id, servicio_id, sede_id, is_test)
      VALUES (${cita}, ${C.organizationId}, 'session', 'agendada', 'ai', ${contacto}, ${hilo},
              ${utcDe(LUN, "10:00")}::timestamp, 30, ${prof.ruiz}, ${salas.c1}, ${srv.valoracion}, ${sedes.poblado}, true)`;

    const delLunes = await horas(`${unDia(LUN)}&servicioId=${srv.valoracion}`);
    const alas10 = delLunes.slots.find((h) => h.time === "10:00");
    ok(
      "M6 una cita de prueba no quita la hora a un paciente real",
      delLunes.status === 200 && alas10?.profesional?.id === prof.ruiz,
      `status=${delLunes.status} 10:00=${JSON.stringify(alas10 ?? null)}`
    );

    // Desde la 015 la pantalla de Citas SÍ lista las citas del Laboratorio, con la
    // «marca visible de prueba» (`isTest`): lo que no puede pasar es que una se
    // presente como una cita real.
    const lista = await api(`/api/bookings?from=${LUN}&to=${LUN}`);
    const deLaLista = (lista.json?.bookings ?? []).find((b) => b.id === cita);
    ok(
      "AO7 la cita de prueba no cuenta en Citas",
      lista.status === 200 && Array.isArray(lista.json?.bookings) && !(deLaLista && deLaLista.isTest !== true),
      `${visto(lista)} citas=${lista.json?.bookings?.length} deLaPrueba=${JSON.stringify(deLaLista ? { isTest: deLaLista.isTest } : null)}`
    );

    if (!hayGoogleMock) {
      ok("M6 la cita de prueba nunca llega al conector", false, "falta GOOGLE_CAL_BASE_URL / GOOGLE_OAUTH_BASE_URL del google-mock o BOT_API_KEY");
    } else {
      const conectar = await api("/api/settings/google", { method: "PUT", body: GOOGLE_DE_PRUEBA });
      conectado = conectar.status === 200;
      const conector = await api("/api/calendar/settings", { method: "PUT", body: { connector: "google" } });
      const eventos = async () => (await api("/api/dev/google-mock/_state")).json?.events ?? [];
      const antes = await eventos();
      const oferta = await cerebro(`/api/bot/availability?conversationId=${hilo}&limit=8`);
      const hueco = oferta.json?.slots?.[0];
      const reserva = hueco
        ? await cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: hilo, startUtc: hueco.startUtc } })
        : null;
      const despues = await eventos();
      const [guardada] = reserva?.json?.bookingId
        ? await sql`SELECT is_test FROM booking WHERE id = ${reserva.json.bookingId}`
        : [];
      ok(
        "M6 la cita de prueba nunca llega al conector",
        conectar.status === 200 && conector.status === 200 && oferta.status === 200 && Boolean(hueco) &&
          reserva?.status === 201 && guardada?.is_test === true &&
          despues.length === antes.length && !despues.some((e) => e.start?.dateTime === hueco.startUtc),
        `conectar=${conectar.status} conector=${conector.status} oferta=${oferta.status} hueco=${hueco?.startUtc ?? "—"} ` +
          `reserva=${reserva?.status ?? "—"} ${JSON.stringify(reserva?.json?.error ?? null)} is_test=${guardada?.is_test} ` +
          `eventos ${antes.length}→${despues.length}`
      );
    }
  } finally {
    await api("/api/calendar/settings", { method: "PUT", body: { connector: "enlace-fijo" } });
    if (conectado) await api("/api/settings/google", { method: "DELETE" });
    await sql`DELETE FROM booking WHERE contact_id = ${contacto}`;
    await sql`DELETE FROM conversation WHERE id = ${hilo}`;
    await sql`DELETE FROM contact WHERE id = ${contacto}`;
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// agendar
// ---------------------------------------------------------------------------

/** Lo que la base guardó de una cita por doctor: con quién, dónde, qué y cuánto dura. */
async function citaGuardada(id) {
  const [fila] = await sql`SELECT profesional_id, sala_id, servicio_id, sede_id, duration_minutes, limpieza_minutos
    FROM booking WHERE id = ${id}`;
  return fila ?? null;
}

/** El operador se conecta y el propietario le asigna el hilo de un paciente (como en e2e-recordatorios.mjs). */
async function llevaElOperador(conversationId) {
  const conectado = await api("/api/presencia", { method: "PUT", body: { sessionId: randomUUID(), accion: "conectar" } }, cuentas.operador.sesion);
  const tomado = await asumir(conversationId);
  let asignado;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    asignado = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asignar", memberId: cuentas.operador.memberId, version: hilo?.trabajo?.version ?? 0 },
    });
    if (asignado.status !== 409) break;
    await sleep(300);
  }
  if (conectado.status >= 400 || tomado.status >= 400 || asignado.status >= 400) {
    throw new Error(`el operador no lleva el hilo: conectar=${conectado.status} asumir=${tomado.status} asignar=${visto(asignado)}`);
  }
}

/** Quien lleva el hilo lo da por terminado: libera su cupo para la corrida siguiente. */
async function soltarHilo(conversationId, sesion) {
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations", {}, sesion)).json?.conversations ?? []).find((c) => c.id === conversationId);
    const r = await api(
      `/api/conversations/${conversationId}/trabajo`,
      { method: "POST", body: { accion: "finalizar", version: hilo?.trabajo?.version ?? 0 } },
      sesion
    );
    if (r.status !== 409) return r;
    await sleep(300);
  }
}

const citasDe = async (contactId) =>
  (await sql`SELECT count(*)::int AS n FROM booking WHERE organization_id = ${C.organizationId} AND contact_id = ${contactId}`)[0].n;

async function seccionAgendar() {
  console.log("== agendar ==");
  await limpiarEstado();
  await quitarAusencias();
  await encenderModo();
  const { LUN, MAR, VIE } = FECHAS;
  const { srv, prof } = C;
  const { operador } = cuentas;
  // Dos pacientes: el operador lleva el chat del primero (agenda y mueve); el propietario, el del segundo.
  const [paciente, otro] = [await pacienteNuevo(4), await pacienteNuevo(5)];
  await llevaElOperador(paciente.conversationId);
  const delPropietario = await asumir(otro.conversationId);
  if (delPropietario.status >= 400) throw new Error(`el propietario no tomó el hilo de ${otro.telefono}: ${visto(delPropietario)}`);
  const agendarComo = (sesion, p, startUtc, extra = {}) =>
    api(
      "/api/bookings",
      { method: "POST", body: { kind: "session", contactId: p.contactId, conversationId: p.conversationId, startUtc, ...extra } },
      sesion
    );

  try {
    // -- La cita guarda con quién, dónde y qué (A1) --------------------------
    const ofrecidas = await horas(`${unDia(LUN)}&servicioId=${srv.sonrisa}`);
    const primera = ofrecidas.slots[0];
    const cita = primera ? await agendarComo(operador.sesion, paciente, primera.startUtc, { servicioId: srv.sonrisa }) : null;
    const citaId = cita?.json?.booking?.id;
    const fila = citaId ? await citaGuardada(citaId) : null;
    ok(
      "A1 la cita guarda tipo, doctor, sala, sede y duración",
      cita?.status === 201 && Boolean(fila?.profesional_id) && Boolean(fila?.sala_id) && fila?.servicio_id === srv.sonrisa &&
        Boolean(fila?.sede_id) && fila?.duration_minutes === 60 && fila?.limpieza_minutos === 10,
      `${cita ? visto(cita) : "sin horas"} fila=${JSON.stringify(fila)}`
    );
    ok(
      "A1 la respuesta trae agenda, servicio y lugar",
      Boolean(cita?.json?.agenda?.name) && Boolean(cita?.json?.servicio?.name) && Boolean(cita?.json?.lugar?.address),
      JSON.stringify({ agenda: cita?.json?.agenda, servicio: cita?.json?.servicio, lugar: cita?.json?.lugar })
    );

    // -- Un doctor que no hace el tratamiento no agenda (M1) -----------------
    const antes = await citasDe(paciente.contactId);
    const noHace = await agendarComo(operador.sesion, paciente, utcDe(LUN, "14:00"), { servicioId: srv.endodoncia, profesionalId: prof.ruiz });
    const despues = await citasDe(paciente.contactId);
    ok(
      "M1 pedir un doctor que no hace el tratamiento no agenda",
      es(noHace, 422, "invalid_body") && despues === antes,
      `${visto(noHace)} citas ${antes}→${despues}`
    );

    // -- Mover (A3) ----------------------------------------------------------
    const alMover = await horas(`${unDia(LUN)}&excludeBookingId=${citaId}&profesionalId=${prof.ruiz}&servicioId=${srv.sonrisa}`);
    ok(
      "A3 mover ofrece primero al mismo doctor",
      alMover.slots.length > 0 &&
        alMover.slots.every((h) => h.profesional?.id === prof.ruiz && Date.parse(h.endUtc) - Date.parse(h.startUtc) === 60 * 60 * 1000),
      `${alMover.slots.length} horas; ${JSON.stringify([...new Set(alMover.slots.map((h) => h.profesional?.nombre))])}`
    );
    const destino = alMover.slots.find((h) => h.time === "15:00") ?? alMover.slots.find((h) => h.startUtc !== primera?.startUtc);
    const movida = destino
      ? await api(`/api/bookings/${citaId}`, { method: "PATCH", body: { action: "reschedule", startUtc: destino.startUtc } })
      : null;
    const trasMover = citaId ? await citaGuardada(citaId) : null;
    ok(
      "A3 mover conserva doctor, tipo y duración",
      movida?.status === 200 && trasMover?.profesional_id === fila?.profesional_id && trasMover?.servicio_id === fila?.servicio_id &&
        trasMover?.duration_minutes === fila?.duration_minutes,
      `${movida ? visto(movida) : "sin destino"} antes=${JSON.stringify(fila)} después=${JSON.stringify(trasMover)}`
    );

    // -- El doctor habitual (A5, M2) -----------------------------------------
    const otraDeRuiz = await agendarComo(operador.sesion, paciente, utcDe(MAR, "10:00"), {
      servicioId: srv.valoracion,
      profesionalId: prof.ruiz,
    });
    const asistio = otraDeRuiz.json?.booking?.id
      ? await api(
          `/api/bookings/${otraDeRuiz.json.booking.id}`,
          { method: "PATCH", body: { action: "status", status: "realizada" } },
          // Marcar el resultado lo hace quien lleva el chat (el propietario solo mueve y cancela sin él).
          operador.sesion
        )
      : null;
    const [habitual] = await sql`SELECT profesional_habitual_id FROM contact WHERE id = ${paciente.contactId}`;
    ok(
      "A5 marcar Asistió deja al doctor como habitual",
      otraDeRuiz.status === 201 && asistio?.status === 200 && habitual?.profesional_habitual_id === prof.ruiz,
      `${visto(otraDeRuiz)} asistió=${asistio?.status} habitual=${habitual?.profesional_habitual_id}`
    );

    const conHabitual = await api(`/api/calendar/availability?${unDia(LUN)}&servicioId=${srv.valoracion}&contactId=${paciente.contactId}`);
    const delHabitual = conHabitual.json?.slots ?? [];
    ok(
      "M2 con doctor habitual todas las horas son suyas",
      conHabitual.json?.preferido?.motivo === "habitual" && delHabitual.length > 0 &&
        delHabitual.every((h) => h.profesional?.id === prof.ruiz),
      `preferido=${JSON.stringify(conHabitual.json?.preferido)} ${delHabitual.length} horas; ${JSON.stringify([...new Set(delHabitual.map((h) => h.profesional?.nombre))])}`
    );
    const conCualquiera = await api(
      `/api/calendar/availability?${unDia(LUN)}&servicioId=${srv.valoracion}&contactId=${paciente.contactId}&cualquiera=1`
    );
    const deCualquiera = conCualquiera.json?.slots ?? [];
    ok(
      "M2 con cualquiera=1 aparecen los demás",
      deCualquiera.some((h) => h.profesional?.id !== prof.ruiz),
      `${deCualquiera.length} horas; ${JSON.stringify([...new Set(deCualquiera.map((h) => h.profesional?.nombre))])}`
    );

    // Recepción (el operador que lleva el chat) cambia, quita y prueba un habitual inactivo
    // con PATCH /api/contacts/{id}; la lectura es el GET del mismo contacto.
    const rutaContacto = `/api/contacts/${paciente.contactId}`;
    const habitualPorApi = async () => (await api(rutaContacto, {}, operador.sesion)).json?.profesionalHabitual;
    try {
      const cambia = await api(rutaContacto, { method: "PATCH", body: { profesionalHabitualId: prof.gomez } }, operador.sesion);
      const trasCambiar = await habitualPorApi();
      ok(
        "A5 recepción cambia el habitual",
        es(cambia, 200) && trasCambiar?.nombre === DATOS.profesionales.gomez.nombre && cambia.json?.profesionalHabitual?.id === prof.gomez,
        `${visto(cambia)} GET=${JSON.stringify(trasCambiar)}`
      );
      const quita = await api(rutaContacto, { method: "PATCH", body: { profesionalHabitualId: null } }, operador.sesion);
      const trasQuitar = await habitualPorApi();
      ok(
        "A5 recepción quita el habitual",
        es(quita, 200) && trasQuitar === null,
        `${visto(quita)} GET=${JSON.stringify(trasQuitar)}`
      );
      let rechazo = null;
      let habitualTrasRechazo;
      try {
        const baja = await api(`/api/agenda/profesionales/${prof.perez}`, {
          method: "PATCH",
          body: { activo: false, confirmarConCitas: true },
        });
        if (baja.status !== 200) throw new Error(`no se desactivó a Pérez: ${visto(baja)}`);
        rechazo = await api(rutaContacto, { method: "PATCH", body: { profesionalHabitualId: prof.perez } }, operador.sesion);
        habitualTrasRechazo = await habitualPorApi();
      } finally {
        await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { activo: true } });
      }
      ok(
        "A5 un habitual inactivo se rechaza",
        es(rechazo, 422, "invalid_body") && habitualTrasRechazo === null,
        `${rechazo ? visto(rechazo) : "sin respuesta"} GET tras el rechazo=${JSON.stringify(habitualTrasRechazo)}`
      );
    } finally {
      // Lo que sigue en el guion parte de que Ruiz es el habitual.
      await api(rutaContacto, { method: "PATCH", body: { profesionalHabitualId: prof.ruiz } }, operador.sesion);
    }

    // -- Con el interruptor apagado, la agenda de siempre (R3, AO6) ----------
    try {
      const apagar = await ajustar({ agendarPorProfesional: false });
      if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${visto(apagar)}`);
      const deSiempre = await horas(unDia(MAR));
      const hueco = deSiempre.slots[0];
      const sinDoctor = hueco ? await agendarComo(sesionDelPropietario(), otro, hueco.startUtc) : null;
      const filaSinDoctor = sinDoctor?.json?.booking?.id ? await citaGuardada(sinDoctor.json.booking.id) : null;
      ok(
        "R3 con el interruptor apagado se agenda como siempre",
        sinDoctor?.status === 201 && filaSinDoctor !== null && filaSinDoctor.profesional_id === null,
        `${sinDoctor ? visto(sinDoctor) : "sin horas"} fila=${JSON.stringify(filaSinDoctor)}`
      );
      const dela = await horas(unDia(LUN));
      ok(
        "AO6 sin profesionales la agenda de siempre ofrece horas",
        dela.status === 200 && dela.slots.length > 0 && dela.slots.every((h) => h.profesional === undefined),
        `status=${dela.status} ${dela.slots.length} horas; con profesional=${dela.slots.filter((h) => h.profesional !== undefined).length}`
      );
    } finally {
      await encenderModo();
    }

    // -- Una cita de antes de la feature no retiene a ningún doctor (R6) ------
    // Se agenda con el interruptor apagado (sin doctor ni consultorio) y, ya
    // encendido, esa misma hora sigue libre para los dos doctores que hacen la Valoración.
    const horaDeAntes = utcDe(VIE, "10:00");
    let deAntes = null;
    try {
      const apagar = await ajustar({ agendarPorProfesional: false });
      if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${visto(apagar)}`);
      deAntes = await agendarComo(sesionDelPropietario(), otro, horaDeAntes);
    } finally {
      await encenderModo();
    }
    const filaDeAntes = deAntes?.json?.booking?.id ? await citaGuardada(deAntes.json.booking.id) : null;
    const ofrecidaA = {};
    for (const clave of ["ruiz", "gomez"]) {
      const r = await horas(`${unDia(VIE)}&servicioId=${srv.valoracion}&profesionalId=${prof[clave]}`);
      ofrecidaA[clave] = r.slots.some((h) => h.startUtc === horaDeAntes && h.profesional?.id === prof[clave]);
    }
    const nueva = await agendarComo(operador.sesion, paciente, horaDeAntes, { servicioId: srv.valoracion });
    const filaNueva = nueva.json?.booking?.id ? await citaGuardada(nueva.json.booking.id) : null;
    ok(
      "R6 una cita agendada con el modo apagado no quita la hora a los doctores",
      deAntes?.status === 201 && filaDeAntes?.profesional_id === null && ofrecidaA.ruiz && ofrecidaA.gomez &&
        nueva.status === 201 && Boolean(filaNueva?.profesional_id),
      `antes=${deAntes ? visto(deAntes) : "—"} fila=${JSON.stringify(filaDeAntes)} ofrecida=${JSON.stringify(ofrecidaA)} nueva=${visto(nueva)} filaNueva=${JSON.stringify(filaNueva)}`
    );

    // -- Toda hora que se ofrece se puede confirmar, también en otra sede (O1) --
    // La Dra. Pérez atiende el lunes en Laureles y el martes en Poblado; la paciente
    // es de Poblado. Se pide solo el lunes: se ofrece Laureles. Al confirmar se mira
    // un día antes y uno después (y el martes sí hay horas en Poblado): no debe
    // descartar la hora ofrecida.
    let idReservadaO1 = null;
    try {
      const puesta = await api(`/api/agenda/profesionales/${prof.perez}/franjas`, {
        method: "PUT",
        body: { franjas: [franja("mon", "09:00", "12:00", C.sedes.laureles), franja("tue", "09:00", "12:00", C.sedes.poblado)] },
      });
      if (puesta.status !== 200) throw new Error(`no se dejó el horario de la Dra. Pérez: ${visto(puesta)}`);
      const delLunes = await horas(`${unDia(LUN)}&servicioId=${srv.ortodoncia}&contactId=${paciente.contactId}`);
      const ofrecida = delLunes.slots[0];
      const enLaureles = delLunes.slots.length > 0 && delLunes.slots.every((h) => h.sede?.id === C.sedes.laureles);
      const reservada = ofrecida
        ? await agendarComo(operador.sesion, paciente, ofrecida.startUtc, { servicioId: srv.ortodoncia })
        : null;
      idReservadaO1 = reservada?.json?.booking?.id ?? null;
      const filaReservada = reservada?.json?.booking?.id ? await citaGuardada(reservada.json.booking.id) : null;
      ok(
        "O1 una hora ofrecida en otra sede se confirma",
        enLaureles && reservada?.status === 201 && filaReservada?.sede_id === C.sedes.laureles && reservada.json?.lugar?.name === "Laureles",
        `${delLunes.slots.length} horas en ${JSON.stringify([...new Set(delLunes.slots.map((h) => h.sede?.nombre))])}; reservar ${reservada ? visto(reservada) : "—"} fila=${JSON.stringify(filaReservada)}`
      );
    } finally {
      // Sin la cita de Pérez el horario vuelve a su sitio: con ella, quitar la
      // franja afectaría una cita y el cambio quedaría pendiente (202).
      if (idReservadaO1) await sql`DELETE FROM booking WHERE id = ${idReservadaO1}`;
      await prepararHorarios();
    }
  } finally {
    // La cita que se marcó «Asistió» sigue ocupando su hora (solo se cancelan las agendadas): se borra para poder repetir.
    await sql`DELETE FROM booking WHERE organization_id = ${C.organizationId} AND contact_id IN (${paciente.contactId}, ${otro.contactId})`;
    await soltarHilo(paciente.conversationId, operador.sesion);
    await soltarHilo(otro.conversationId, sesionDelPropietario());
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  catalogo: seccionCatalogo,
  horario: seccionHorario,
  modo: seccionModo,
  motor: seccionMotor,
  carrera: seccionCarrera,
  laboratorio: seccionLaboratorio,
  agendar: seccionAgendar,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  cuentas.supervisor = await cuentaDeEquipo("supervisor075@prueba.test", "supervisor", [C.sedes.poblado]);
  cuentas.operador = await cuentaDeEquipo("operador075@prueba.test", "operador", [C.sedes.poblado]);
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
