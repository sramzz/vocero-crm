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
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: lo que crea lleva nombres
 * fijos o el sufijo de la corrida, y lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e` (ver scratch/app-075.sh).
 */
import {
  C,
  CORRIDA,
  DATOS,
  api,
  cuentaDeEquipo,
  elegir,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sql,
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["catalogo", "horario", "modo"];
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

const SECCION = { catalogo: seccionCatalogo, horario: seccionHorario, modo: seccionModo };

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
