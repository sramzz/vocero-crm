/**
 * Self-test E2E de comportamiento — 075: el catálogo y el horario de la agenda
 * por profesional, contra la app real y la base real (rutas, SQL, permisos).
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.2
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   catalogo — especialidades, doctores, consultorios, tipos de cita, sedes,
 *              vocabulario, permisos y baja con citas.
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
  guardias,
  limpiarEstado,
  navegador,
  ok,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sql,
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["catalogo"];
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

const SECCION = { catalogo: seccionCatalogo };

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
