/**
 * Self-test E2E de comportamiento — 075: quién opera las citas, cómo se
 * reasignan y cómo se avisa al cliente, contra la app real y la base real.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.4
 * Contrato que se comprueba: specs/075-agenda-por-profesional/contracts/agenda-profesionales.md § 3.3 y § 3.4
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   permisos — supervisor, operador y propietario sobre las citas de una y
 *              otra sede; las opciones de reasignación y `reassign` (a otro
 *              doctor, a otro consultorio, a quien no puede) y la carrera de
 *              dos reasignaciones a la vez.
 *   avisos   — los avisos de cambio al cliente: sin plantilla, con ella, por
 *              recepción, el mismo cambio dos veces, cancelar y mover como
 *              siempre, una cita de prueba y la dirección de la sede en el
 *              recordatorio.
 *   solicitud — una doctora suelta una mañana con citas: la solicitud, qué se
 *              resuelve antes de aprobar, aprobar, rechazar, retirar y la
 *              ausencia que también espera.
 *   pendientes — la cuenta y la lista de lo abierto, quién lo ve y quién no,
 *              «Ya le avisé», el evento en vivo y las citas sin doctor.
 *   baja     — dar de baja a un doctor con citas y una solicitud abierta, y
 *              retirar su cuenta del equipo.
 *
 * Al terminar deja una cita agendada con doctor y consultorio (la que lee,
 * mueve y cancela `e2e-profesionales-sin-bandera.mjs` con la bandera apagada):
 * la deja viva y la siguiente corrida de este guion la cancela al empezar.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: lo que crea lleva nombres
 * fijos o el sufijo de la corrida, y lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales-gestion.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e` (ver scratch/app-075.sh).
 */
import { randomUUID } from "node:crypto";
import {
  BASE,
  C,
  CORRIDA,
  PN,
  api,
  aprobar,
  asumir,
  cerebro,
  crearPlantilla,
  cuentaDeEquipo,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  outbox,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";
import { diaDe, horaDe, semana, utcDe } from "./lib/profesionales-fechas.mjs";

const TODAS = ["permisos", "avisos", "solicitud", "pendientes", "baja"];
const FECHAS = semana(new Date());

const EMAIL_SUPERVISOR = "supervisor075@prueba.test";
const EMAIL_OPERADOR = "operador075@prueba.test";
const EMAIL_RUIZ = "ruiz075@prueba.test";
const EMAIL_SUPERVISOR_LAURELES = "supervisorlaureles075@prueba.test";

/** El código de error de una respuesta: `json.error.code`. */
const codigo = (r) => r.json?.error?.code ?? null;
const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

/**
 * Una cuenta del equipo, una sola vez por corrida: cada inicio de sesión cuenta
 * en el límite de 10 cada 10 minutos de la IP, y las secciones comparten cuentas.
 */
const cuentas = new Map();
async function cuenta(email, rol, sedeIds) {
  if (!cuentas.has(email)) cuentas.set(email, await cuentaDeEquipo(email, rol, sedeIds));
  return cuentas.get(email);
}

/** Vincula (o suelta, con `null`) la cuenta de un doctor: `PATCH /api/agenda/profesionales/{id} { memberId }`. */
async function vincular(clave, memberId) {
  const r = await api(`/api/agenda/profesionales/${C.prof[clave]}`, { method: "PATCH", body: { memberId } });
  if (r.status !== 200) throw new Error(`no se vinculó la cuenta de ${clave}: ${visto(r)}`);
}

// ---------------------------------------------------------------------------
// Fixtures: contactos y citas
// ---------------------------------------------------------------------------

const sueltos = [];

/**
 * Un contacto suelto (sin hilo) de esta corrida. Con `sede`, queda en esa sede:
 * es lo que decide qué supervisor lo ve. Sin ella, solo lo ve quien lee todo.
 */
async function contacto(sede = null) {
  const n = sueltos.length;
  const id = `ct_075_ges_${CORRIDA}_${n}`;
  await sql`INSERT INTO contact (id, organization_id, wa_identity, name, sede_id)
    VALUES (${id}, ${C.organizationId}, ${`57362${CORRIDA}${n}`}, ${`Gestión ${CORRIDA}-${n}`}, ${sede ? C.sedes[sede] : null})
    ON CONFLICT (id) DO NOTHING`;
  sueltos.push(id);
  return id;
}

/** El propietario agenda; devuelve el id de la cita o lanza (una cita que no se creó invalida la fila). */
async function agendar(contactId, startUtc, profesionalId, servicioId = C.srv.valoracion) {
  const r = await api("/api/bookings", { method: "POST", body: { kind: "session", contactId, startUtc, servicioId, profesionalId } });
  if (r.status !== 201) throw new Error(`no se agendó ${startUtc}: ${visto(r)}`);
  return r.json.booking.id;
}

/** Quien lleva el hilo lo da por terminado (`finalizar`), como en e2e-profesionales.mjs: libera su cupo. */
async function soltar(conversationId, sesion) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations", {}, sesion)).json?.conversations ?? []).find((c) => c.id === conversationId);
    r = await api(`/api/conversations/${conversationId}/trabajo`, { method: "POST", body: { accion: "finalizar", version: hilo?.trabajo?.version ?? 0 } }, sesion);
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}

/** El operador se conecta y el propietario (que ya lleva el hilo) se lo asigna: como `llevaElOperador` de e2e-profesionales.mjs. */
async function asignarAlOperador(conversationId, operador) {
  const conectado = await api("/api/presencia", { method: "PUT", body: { sessionId: randomUUID(), accion: "conectar" } }, operador.sesion);
  let asignado;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    asignado = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asignar", memberId: operador.memberId, version: hilo?.trabajo?.version ?? 0 },
    });
    if (asignado.status !== 409) break;
    await sleep(300);
  }
  if (conectado.status >= 400 || asignado.status >= 400) {
    throw new Error(`el operador no lleva el hilo: conectar=${conectado.status} asignar=${visto(asignado)}`);
  }
}

/** Lo que la base guardó de una cita. */
async function fila(id) {
  const [f] = await sql`SELECT profesional_id, sala_id, sede_id, status, duration_minutes,
      to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS inicio
    FROM booking WHERE id = ${id}`;
  return f ?? null;
}

/** Pares de citas que se pisan (doctor o consultorio con su limpieza) en toda la organización. */
async function cruces() {
  const filas = await sql`SELECT a.id AS a, b.id AS b FROM booking a JOIN booking b
    ON b.organization_id = a.organization_id AND a.id < b.id
    WHERE a.organization_id = ${C.organizationId} AND a.status = 'agendada' AND b.status = 'agendada'
      AND a.is_test = false AND b.is_test = false
      AND ((b.profesional_id = a.profesional_id
            AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes)
            AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes))
        OR (b.sala_id = a.sala_id
            AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes + b.limpieza_minutos)
            AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes + a.limpieza_minutos)))`;
  return filas.map((f) => `${f.a}/${f.b}`);
}

const reasignar = (id, cuerpo, sesion) => api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "reassign", ...cuerpo } }, sesion);
const opciones = (id, sesion) => api(`/api/bookings/${id}/opciones`, {}, sesion);
const nombres = (r) => (r.json?.profesionales ?? []).map((p) => p.nombre);

/**
 * Escucha `/api/events` con la sesión dada. La cookie solo viaja en la cabecera
 * de esta petición: nunca se imprime. `llego(tipo, bookingId)` espera ese evento.
 */
async function escuchar(sesion) {
  const cookies = await sesion.cookies(BASE);
  const control = new AbortController();
  const res = await fetch(`${BASE}/api/events`, {
    headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; "), accept: "text/event-stream" },
    signal: control.signal,
  });
  let texto = "";
  const lector = res.body.getReader();
  const decodificador = new TextDecoder();
  const bucle = (async () => {
    try {
      for (;;) {
        const { done, value } = await lector.read();
        if (done) return;
        texto += decodificador.decode(value, { stream: true });
      }
    } catch {
      /* cerrado */
    }
  })();
  await until(async () => texto.includes(": conectado"), 10000);
  return {
    conectado: res.status === 200 && texto.includes(": conectado"),
    llego: (tipo, fragmento = "") =>
      until(async () => texto.split("\n\n").some((b) => b.includes(`event: ${tipo}`) && b.includes(fragmento)), 10000),
    cerrar: async () => {
      control.abort();
      await bucle;
    },
  };
}

// ---------------------------------------------------------------------------
// permisos
// ---------------------------------------------------------------------------

async function seccionPermisos() {
  console.log("== permisos ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MAR, MIE } = FECHAS;
  const { srv, prof, salas, sedes } = C;
  const supervisor = await cuenta(EMAIL_SUPERVISOR, "supervisor", [sedes.poblado]);
  const operador = await cuenta(EMAIL_OPERADOR, "operador", [sedes.poblado]);
  const extra = []; // doctores creados por la sección (se dan de baja en el `finally`)
  const hilosTomados = [];

  try {
    // Un paciente en Poblado (con su chat) y otro en Laureles (sin chat: solo lo ve quien lee toda la organización).
    const pob = await pacienteNuevo(0);
    const lauContacto = await contacto("laureles");
    // El propietario necesita llevar el chat para agendar a un paciente con hilo; lo suelta al terminar.
    const tomado = await asumir(pob.conversationId);
    if (tomado.status >= 400) throw new Error(`el propietario no tomó el hilo: ${visto(tomado)}`);
    const citaPob = await agendar(pob.contactId, utcDe(LUN, "10:00"), prof.ruiz);
    hilosTomados.push([pob.conversationId, sesionDelPropietario()]);
    const citaLau = await agendar(lauContacto, utcDe(MAR, "10:00"), prof.gomez);
    const lau = await fila(citaLau);
    if (lau?.sede_id !== sedes.laureles) throw new Error(`la cita de Laureles quedó en la sede ${lau?.sede_id}`);

    // -- El supervisor de Poblado ----------------------------------------------
    const nueva = utcDe(LUN, "11:00");
    const r1 = await api(`/api/bookings/${citaPob}`, { method: "PATCH", body: { action: "reschedule", startUtc: nueva } }, supervisor.sesion);
    const f1 = await fila(citaPob);
    ok(
      "A6 el supervisor reprograma una cita de su sede sin tomar el chat",
      r1.status === 200 && f1?.inicio === nueva && f1.status === "agendada",
      `${visto(r1)} inicio=${f1?.inicio}`
    );

    const r2 = await api(`/api/bookings/${citaLau}`, { method: "PATCH", body: { action: "cancel" } }, supervisor.sesion);
    const f2 = await fila(citaLau);
    ok(
      "A6 el supervisor no opera una cita de otra sede",
      [403, 404].includes(r2.status) && f2?.status === "agendada" && r2.json?.ok !== true,
      `${visto(r2)} estado=${f2?.status}`
    );

    const lista = await api(`/api/bookings?from=${LUN}&to=${MAR}`, {}, supervisor.sesion);
    const ids = (lista.json?.bookings ?? []).map((b) => b.id);
    ok(
      "A6 el supervisor solo ve en la lista las citas de su sede",
      lista.status === 200 && ids.includes(citaPob) && !ids.includes(citaLau),
      `${lista.status} ${ids.length} citas; suya=${ids.includes(citaPob)} ajena=${ids.includes(citaLau)}`
    );

    // Lo que el supervisor recibe para pintar la vista Día: columnas y consultorios de SUS sedes, no los de otra.
    // Un doctor que atiende solo en Laureles hace de control (el propietario sí lo recibe).
    const nombreLaureles = `Dr. Solo Laureles ${CORRIDA}`;
    const existentesLau = (await api("/api/agenda/profesionales?todos=1")).json?.profesionales ?? [];
    let soloLaureles = existentesLau.find((p) => p.nombre === nombreLaureles)?.id ?? null;
    if (!soloLaureles) {
      const alta = await api("/api/agenda/profesionales", { method: "POST", body: { nombre: nombreLaureles, especialidadIds: [C.esp.general], orden: 8 } });
      if (alta.status !== 201) throw new Error(`no se creó el doctor solo de Laureles: ${visto(alta)}`);
      soloLaureles = alta.json.profesional.id;
    }
    extra.push(soloLaureles);
    const horarioLaureles = await api(`/api/agenda/profesionales/${soloLaureles}/franjas`, {
      method: "PUT",
      body: { franjas: [{ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: sedes.laureles, servicioIds: null }] },
    });
    if (horarioLaureles.status !== 200) throw new Error(`no se dejó el horario del doctor solo de Laureles: ${visto(horarioLaureles)}`);
    const recursosSup = (await api(`/api/bookings?from=${LUN}&to=${MAR}`, {}, supervisor.sesion)).json?.recursos;
    const recursosDueno = (await api(`/api/bookings?from=${LUN}&to=${MAR}`)).json?.recursos;
    const idsDe = (lista) => (lista ?? []).map((x) => x.id);
    ok(
      "V1 el supervisor no recibe columnas ni salas de otra sede",
      Boolean(recursosSup) && Boolean(recursosDueno) &&
        // Control: el propietario sí recibe lo de Laureles; si no, el filtro no se estaría probando.
        idsDe(recursosDueno.profesionales).includes(soloLaureles) && idsDe(recursosDueno.salas).includes(salas.l1) &&
        // El supervisor de Poblado: sus doctores y sus consultorios, nada de Laureles.
        !idsDe(recursosSup.profesionales).includes(soloLaureles) &&
        [prof.ruiz, prof.gomez, prof.perez].every((id) => idsDe(recursosSup.profesionales).includes(id)) &&
        !idsDe(recursosSup.salas).includes(salas.l1) && [salas.c1, salas.c2].every((id) => idsDe(recursosSup.salas).includes(id)) &&
        recursosSup.salas.every((x) => x.sedeId === sedes.poblado) &&
        recursosSup.franjas.every((f) => f.sedeId === sedes.poblado),
      `supervisor: doctores=${recursosSup?.profesionales?.length} salas=${JSON.stringify(idsDe(recursosSup?.salas))} franjasDeOtraSede=${(recursosSup?.franjas ?? []).filter((f) => f.sedeId !== sedes.poblado).length} ` +
        `| propietario: doctores=${recursosDueno?.profesionales?.length} salas=${recursosDueno?.salas?.length}`
    );

    const detalleOtra = await api(`/api/bookings/${citaLau}`, {}, supervisor.sesion);
    const detalleSuya = await api(`/api/bookings/${citaPob}`, {}, supervisor.sesion);
    ok(
      "A6 el supervisor lee el detalle de su sede y no el de otra",
      detalleSuya.status === 200 && detalleOtra.status === 404 && !JSON.stringify(detalleOtra.json).includes(citaLau),
      `suya=${detalleSuya.status} ajena=${detalleOtra.status}`
    );

    const opcionesOtra = await opciones(citaLau, supervisor.sesion);
    const reasignarOtra = await reasignar(citaLau, { profesionalId: prof.ruiz }, supervisor.sesion);
    const fLau = await fila(citaLau);
    ok(
      "A6 el supervisor no pide opciones ni reasigna una cita de otra sede",
      [403, 404].includes(opcionesOtra.status) && !("profesionales" in (opcionesOtra.json ?? {})) &&
        [403, 404].includes(reasignarOtra.status) && fLau?.profesional_id === prof.gomez && fLau.status === "agendada",
      `opciones=${opcionesOtra.status} reasignar=${reasignarOtra.status} doctor=${fLau?.profesional_id}`
    );

    const opcionesSuya = await opciones(citaPob, supervisor.sesion);
    ok(
      "A6 el supervisor pide las opciones de una cita de su sede",
      opcionesSuya.status === 200 && nombres(opcionesSuya).includes("Dr. Gómez"),
      `${opcionesSuya.status} ${JSON.stringify(nombres(opcionesSuya))}`
    );

    // -- El operador ------------------------------------------------------------
    const r3 = await api(`/api/bookings/${citaPob}`, { method: "PATCH", body: { action: "reschedule", startUtc: utcDe(LUN, "14:00") } }, operador.sesion);
    const f3 = await fila(citaPob);
    ok("A6 el operador sin el chat no reprograma", r3.status === 403 && f3?.inicio === nueva, `${visto(r3)} inicio=${f3?.inicio}`);

    await asignarAlOperador(pob.conversationId, operador);
    hilosTomados.length = 0;
    hilosTomados.push([pob.conversationId, operador.sesion]);
    const tarde = utcDe(LUN, "14:00");
    const r4 = await api(`/api/bookings/${citaPob}`, { method: "PATCH", body: { action: "reschedule", startUtc: tarde } }, operador.sesion);
    const f4 = await fila(citaPob);
    ok("A6 el operador que lleva el chat sí", r4.status === 200 && f4?.inicio === tarde, `${visto(r4)} inicio=${f4?.inicio}`);

    // -- El propietario ---------------------------------------------------------
    const r5 = await api(`/api/bookings/${citaLau}`, { method: "PATCH", body: { action: "cancel" } });
    const f5 = await fila(citaLau);
    ok("A6 el propietario opera cualquier cita", r5.status === 200 && f5?.status === "cancelada", `${visto(r5)} estado=${f5?.status}`);

    // -- Opciones y reasignación (propietario) ------------------------------------
    // X: Ruiz, LUN 10:00, consultorio de Poblado. Gómez atiende ese lunes de 08:00 a 13:00.
    const ctX = await contacto();
    const inicioX = utcDe(LUN, "10:00");
    const citaX = await agendar(ctX, inicioX, prof.ruiz);
    const antes = await fila(citaX);
    const o1 = await opciones(citaX);
    ok(
      "A4 opciones lista a quien puede a esa hora",
      o1.status === 200 && nombres(o1).includes("Dr. Gómez") && !nombres(o1).includes("Dra. Ruiz") && !nombres(o1).includes("Dra. Pérez"),
      `${o1.status} ${JSON.stringify(nombres(o1))}`
    );

    // Y: Gómez ocupado a la misma hora.
    const citaY = await agendar(await contacto(), inicioX, prof.gomez);
    const o2 = await opciones(citaX);
    ok("A4 un doctor ocupado no aparece en opciones", o2.status === 200 && !nombres(o2).includes("Dr. Gómez"), `${o2.status} ${JSON.stringify(nombres(o2))}`);

    // Con Gómez ocupado, pasarle la cita es slot_taken y no cambia nada.
    const rOcupado = await reasignar(citaX, { profesionalId: prof.gomez });
    const fOcupado = await fila(citaX);
    ok(
      "A4 reasignar a un doctor ocupado da 409 y no cambia nada",
      rOcupado.status === 409 && codigo(rOcupado) === "slot_taken" && fOcupado?.profesional_id === prof.ruiz && fOcupado.inicio === antes?.inicio,
      `${visto(rOcupado)} doctor=${fOcupado?.profesional_id}`
    );

    // Gómez queda libre: ahora sí.
    await api(`/api/bookings/${citaY}`, { method: "PATCH", body: { action: "cancel" } });
    const escucha = await escuchar(sesionDelPropietario());
    let r6;
    try {
      r6 = await reasignar(citaX, { profesionalId: prof.gomez });
      const f6 = await fila(citaX);
      ok(
        "A4 reasignar a otro doctor a la misma hora",
        r6.status === 200 && f6?.profesional_id === prof.gomez && f6.inicio === antes?.inicio && f6.duration_minutes === antes?.duration_minutes,
        `${visto(r6)} doctor=${f6?.profesional_id} inicio=${f6?.inicio}`
      );
      ok(
        "A4 reasignar publica booking.updated",
        escucha.conectado && (await escucha.llego("booking.updated", citaX)),
        `conectado=${escucha.conectado}`
      );
    } finally {
      await escucha.cerrar();
    }

    // El consultorio: el otro de Poblado, libre (Y ya está cancelada).
    const otraSala = antes?.sala_id === salas.c1 ? salas.c2 : salas.c1;
    const rSala = await reasignar(citaX, { salaId: otraSala });
    const fSala = await fila(citaX);
    ok(
      "A4 reasignar sala no pide aviso",
      rSala.status === 200 && fSala?.sala_id === otraSala && !("aviso" in (rSala.json ?? {})) && !rSala.json?.pendienteId,
      `${visto(rSala)} sala=${fSala?.sala_id}`
    );

    // Z: Ruiz ocupado a la misma hora, en el consultorio que X dejó.
    const citaZ = await agendar(await contacto(), inicioX, prof.ruiz);
    const fZ = await fila(citaZ);
    const rRuiz = await reasignar(citaX, { profesionalId: prof.ruiz });
    const fRuiz = await fila(citaX);
    ok(
      "A4 reasignar a quien no puede da slot_taken",
      rRuiz.status === 409 && codigo(rRuiz) === "slot_taken" && fRuiz?.profesional_id === prof.gomez && fRuiz.sala_id === otraSala,
      `${visto(rRuiz)} doctor=${fRuiz?.profesional_id}`
    );

    // El consultorio de Z ya está ocupado: pasarle X es slot_taken y no cambia nada.
    const rSalaOcupada = await reasignar(citaX, { salaId: fZ?.sala_id });
    const fSalaOcupada = await fila(citaX);
    ok(
      "A4 reasignar a un consultorio ocupado da 409 y no cambia nada",
      fZ?.sala_id !== otraSala && rSalaOcupada.status === 409 && codigo(rSalaOcupada) === "slot_taken" && fSalaOcupada?.sala_id === otraSala,
      `${visto(rSalaOcupada)} sala=${fSalaOcupada?.sala_id}`
    );

    // Un doctor que no hace ese tipo de cita: Endodoncia es de Gómez; Ruiz está libre el lunes a las 11:00… y aun así no puede.
    await api(`/api/bookings/${citaZ}`, { method: "PATCH", body: { action: "cancel" } });
    await api(`/api/bookings/${citaX}`, { method: "PATCH", body: { action: "cancel" } });
    const inicioE = utcDe(MIE, "10:00");
    const citaE = await agendar(await contacto(), inicioE, prof.gomez, srv.endodoncia);
    const antesE = await fila(citaE);
    const rNoHace = await reasignar(citaE, { profesionalId: prof.ruiz });
    const fNoHace = await fila(citaE);
    ok(
      "A4 reasignar a quien no hace ese tipo de cita da slot_taken y no cambia nada",
      rNoHace.status === 409 && codigo(rNoHace) === "slot_taken" && fNoHace?.profesional_id === prof.gomez && fNoHace.inicio === antesE?.inicio,
      `${visto(rNoHace)} doctor=${fNoHace?.profesional_id}`
    );

    // Una cita sin profesional no se reasigna: la hora y el doctor no se inventan.
    const rSinNada = await reasignar(citaE, {});
    ok("A4 reasignar sin doctor ni consultorio da 422", rSinNada.status === 422 && codigo(rSinNada) === "invalid_body", visto(rSinNada));

    // -- La carrera: dos reasignaciones a la vez al mismo doctor y a la misma hora ----
    // Un cuarto doctor (Carrera) recibe a la vez la cita de Ruiz y la de Gómez de una misma hora.
    const existentes = (await api("/api/agenda/profesionales?todos=1")).json?.profesionales ?? [];
    const nombreCarrera = `Dr. Carrera ${CORRIDA}`;
    let carrera = existentes.find((p) => p.nombre === nombreCarrera)?.id ?? null;
    if (!carrera) {
      const alta = await api("/api/agenda/profesionales", { method: "POST", body: { nombre: nombreCarrera, especialidadIds: [C.esp.general], orden: 9 } });
      if (alta.status !== 201) throw new Error(`no se creó el doctor de la carrera: ${visto(alta)}`);
      carrera = alta.json.profesional.id;
    }
    extra.push(carrera);
    const franjas = ["mon", "wed"].map((dia) => ({ dia, inicio: "08:00", fin: "13:00", sedeId: sedes.poblado, servicioIds: null }));
    const horario = await api(`/api/agenda/profesionales/${carrera}/franjas`, { method: "PUT", body: { franjas } });
    if (horario.status !== 200) throw new Error(`no se dejó el horario del doctor de la carrera: ${visto(horario)}`);

    const horas = [
      [LUN, "08:00"],
      [LUN, "09:00"],
      [LUN, "11:00"],
      [MIE, "08:00"],
      [MIE, "09:00"],
    ];
    const rondas = [];
    for (const [dia, hora] of horas) {
      const inicio = utcDe(dia, hora);
      const u = await agendar(await contacto(), inicio, prof.ruiz);
      const v = await agendar(await contacto(), inicio, prof.gomez);
      const [ru, rv] = await Promise.all([reasignar(u, { profesionalId: carrera }), reasignar(v, { profesionalId: carrera })]);
      const estados = [ru.status, rv.status].sort();
      const enCarrera = (await sql`SELECT count(*)::int AS n FROM booking
        WHERE organization_id = ${C.organizationId} AND status = 'agendada' AND profesional_id = ${carrera}
          AND scheduled_at = ${inicio}`)[0].n;
      const fu = await fila(u);
      const fv = await fila(v);
      const ganadora = ru.status === 200 ? fu : fv;
      const perdedora = ru.status === 200 ? fv : fu;
      rondas.push({
        estados,
        enCarrera,
        cruces: (await cruces()).length,
        // la que perdió sigue con su doctor y su hora; el código es el del contrato
        intacta: perdedora?.status === "agendada" && perdedora.inicio === inicio && perdedora.profesional_id !== carrera,
        codigoOk: [ru, rv].filter((r) => r.status !== 200).every((r) => codigo(r) === "slot_taken"),
        ganadoraOk: ganadora?.profesional_id === carrera && ganadora.inicio === inicio,
      });
    }
    ok(
      "A4 dos reasignaciones a la vez al mismo doctor: una entra y la otra recibe 409",
      rondas.every(
        (r) => JSON.stringify(r.estados) === JSON.stringify([200, 409]) && r.enCarrera === 1 && r.intacta && r.codigoOk && r.ganadoraOk
      ),
      rondas.map((r) => `${r.estados} en_carrera=${r.enCarrera} intacta=${r.intacta} cod=${r.codigoOk}`).join(" | ")
    );
    ok(
      "A4 tras las carreras de reasignación no hay citas cruzadas",
      rondas.every((r) => r.cruces === 0) && (await cruces()).length === 0,
      rondas.map((r) => r.cruces).join(",")
    );
  } finally {
    for (const id of extra) {
      await sql`UPDATE booking SET status = 'cancelada' WHERE organization_id = ${C.organizationId} AND profesional_id = ${id} AND status = 'agendada'`;
      await api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { activo: false } });
    }
    // Soltar los hilos: la conversación es de esta corrida, pero se deja como se encontró.
    for (const [hilo, sesion] of hilosTomados) await soltar(hilo, sesion);
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// avisos
// ---------------------------------------------------------------------------

/** Los cuerpos de `PLANTILLAS_SUGERIDAS` (src/lib/recordatorios-formulario.ts). */
const CUERPOS = {
  cancelacion: "Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.",
  reprogramacion: "Hola {{1}}, tu cita cambió: ahora es a las {{2}} del {{3}}. Si no te sirve, respóndenos por aquí.",
  cambio_profesional: "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí.",
};
const VARIABLES_DE_AVISO = ["nombre", "hora", "fecha"];

const ajustesDeRecordatorios = async () => (await api("/api/calendar/recordatorios")).json?.ajustes ?? {};
const guardarAjustes = (cuerpo) => api("/api/calendar/recordatorios", { method: "PUT", body: cuerpo });
/** Las plantillas (de WhatsApp) que salieron: lo que el wa-mock recibió de tipo `template`. */
const plantillasEnviadas = async () => (await outbox()).filter((m) => m.type === "template");
const parametrosDe = (envio) => (envio?.body?.template?.components?.[0]?.parameters ?? []).map((p) => p.text);
const pendiente = async (id) =>
  id ? ((await sql`SELECT tipo, estado, booking_id, detalle FROM pendiente_agenda WHERE id = ${id}`)[0] ?? null) : null;

let plantillasDeLaCorrida = null;
/** Las tres plantillas de aviso, creadas y aprobadas UNA vez por corrida (el nombre lleva la corrida). */
async function plantillasDeAviso() {
  if (!plantillasDeLaCorrida) {
    const cancelada = await crearPlantilla("cita_cancelada", CUERPOS.cancelacion);
    const reprogramada = await crearPlantilla("cita_reprogramada", CUERPOS.reprogramacion);
    const cambio = await crearPlantilla("cita_cambio_profesional", CUERPOS.cambio_profesional);
    for (const t of [cancelada, reprogramada, cambio]) {
      if (!(await aprobar(t.name))) throw new Error(`no se aprobó ${t.name}`);
    }
    plantillasDeLaCorrida = { cancelada, reprogramada, cambio };
  }
  return plantillasDeLaCorrida;
}

/** Deja asignadas las plantillas de aviso (sin recordatorios); `conCambio: false` deja sin la del cambio de doctor. */
async function asignarPlantillasDeAviso({ conCambio }) {
  const { cancelada, reprogramada, cambio } = await plantillasDeAviso();
  const r = await guardarAjustes({
    activos: false,
    plantillaCancelacionId: cancelada.id,
    variablesCancelacion: VARIABLES_DE_AVISO,
    plantillaReprogramacionId: reprogramada.id,
    variablesReprogramacion: VARIABLES_DE_AVISO,
    plantillaCambioProfesionalId: conCambio ? cambio.id : null,
    variablesCambioProfesional: conCambio ? [...VARIABLES_DE_AVISO, "profesional"] : [],
  });
  if (r.status !== 200) throw new Error(`no se dejaron las plantillas de aviso: ${visto(r)}`);
}

/** Los ajustes de recordatorios como estaban al empezar la sección. */
async function restaurarAjustes(original) {
  await guardarAjustes({ activos: false });
  await guardarAjustes({
    activos: original.activos ?? false,
    minutos: original.minutos,
    plantillaRecordatorioId: original.plantillaRecordatorioId ?? null,
    variablesRecordatorio: original.variablesRecordatorio ?? [],
    plantillaCancelacionId: original.plantillaCancelacionId ?? null,
    variablesCancelacion: original.variablesCancelacion ?? [],
    plantillaReprogramacionId: original.plantillaReprogramacionId ?? null,
    variablesReprogramacion: original.variablesReprogramacion ?? [],
    plantillaCambioProfesionalId: original.plantillaCambioProfesionalId ?? null,
    variablesCambioProfesional: original.variablesCambioProfesional ?? [],
  });
}

/** Un paciente nuevo con su chat y una cita con ese chat; el hilo se suelta al terminar de agendar. */
async function pacienteConCita(n, dia, hora, doctor = C.prof.ruiz) {
  const paciente = await pacienteNuevo(n);
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo del paciente ${n}: ${visto(tomado)}`);
  const r = await api("/api/bookings", {
    method: "POST",
    body: {
      kind: "session",
      contactId: paciente.contactId,
      conversationId: paciente.conversationId,
      startUtc: utcDe(dia, hora),
      servicioId: C.srv.valoracion,
      profesionalId: doctor,
    },
  });
  await soltar(paciente.conversationId);
  if (r.status !== 201) throw new Error(`no se agendó el paciente ${n}: ${visto(r)}`);
  return { ...paciente, citaId: r.json.booking.id, inicio: utcDe(dia, hora) };
}

/** `PATCH /api/agenda/pendientes/{id}` con una acción. */
const accionDePendiente = (id, accion, sesion) =>
  api(`/api/agenda/pendientes/${id}`, { method: "PATCH", body: { accion } }, sesion);
/** Los pendientes abiertos que ve esa sesión (más los dos números). */
const pendientesDe = async (sesion) => (await api("/api/agenda/pendientes", {}, sesion)).json ?? {};
/** El número de la barra de esa sesión. */
const totalDe = async (sesion) => (await api("/api/agenda/pendientes/cuenta", {}, sesion)).json?.total;

async function seccionAvisos() {
  console.log("== avisos ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MIE } = FECHAS;
  const { prof } = C;
  const original = await ajustesDeRecordatorios();

  try {
    // Las plantillas de los avisos, aprobadas en el wa-mock; el cambio de doctor todavía sin elegir.
    const { cancelada, reprogramada, cambio } = await plantillasDeAviso();
    await asignarPlantillasDeAviso({ conCambio: false });

    // Siete pacientes con su cita del lunes (todas con Ruiz): una por cada fila que cambia algo.
    const a = await pacienteConCita(0, LUN, "08:00");
    const b = await pacienteConCita(1, LUN, "09:00");
    const c = await pacienteConCita(2, LUN, "10:00");
    const d = await pacienteConCita(3, LUN, "11:00");
    const e = await pacienteConCita(4, LUN, "14:00");
    const f = await pacienteConCita(5, LUN, "15:00");
    const h = await pacienteConCita(6, LUN, "17:00");

    // -- Sin la plantilla de cambio de doctor ------------------------------------
    const antesA = (await plantillasEnviadas()).length;
    const rA = await reasignar(a.citaId, { profesionalId: prof.gomez, aviso: "crm" });
    const fA = await fila(a.citaId);
    const pA = await pendiente(rA.json?.pendienteId);
    ok(
      "S6 sin plantilla de cambio de doctor el aviso del CRM se omite",
      rA.status === 200 && rA.json?.aviso?.estado === "omitido" && typeof rA.json.aviso.motivo === "string" &&
        typeof rA.json.pendienteId === "string" && (await plantillasEnviadas()).length === antesA,
      `${visto(rA)} aviso=${JSON.stringify(rA.json?.aviso)} pendienteId=${rA.json?.pendienteId}`
    );
    ok("R8 un aviso que no sale no deshace el cambio", fA?.profesional_id === prof.gomez && fA.inicio === a.inicio, `doctor=${fA?.profesional_id} inicio=${fA?.inicio}`);
    ok(
      "S7 el aviso que no salió queda como pendiente abierto de esa cita",
      pA?.tipo === "avisar_cliente" && pA.estado === "abierto" && pA.booking_id === a.citaId,
      JSON.stringify(pA)
    );

    // -- Con la plantilla elegida -------------------------------------------------
    const elegida = await guardarAjustes({
      plantillaCambioProfesionalId: cambio.id,
      variablesCambioProfesional: [...VARIABLES_DE_AVISO, "profesional"],
    });
    if (elegida.status !== 200) throw new Error(`no se eligió la plantilla de cambio de doctor: ${visto(elegida)}`);
    const antesB = (await plantillasEnviadas()).length;
    const rB = await reasignar(b.citaId, { profesionalId: prof.gomez, aviso: "crm" });
    const nuevasB = (await plantillasEnviadas()).slice(antesB);
    const envioB = nuevasB.at(-1);
    const valoresB = parametrosDe(envioB);
    ok(
      "S6 con la plantilla aprobada sale el aviso con el doctor nuevo",
      rB.status === 200 && rB.json?.aviso?.estado === "enviado" && rB.json.pendienteId === null &&
        nuevasB.length === 1 && envioB.to === b.telefono && envioB.body?.template?.name === cambio.name &&
        valoresB.length === 4 && valoresB[3] === "Dr. Gómez" && valoresB[0] === `Paciente ${CORRIDA}-1`,
      `${visto(rB)} envíos=${nuevasB.length} valores=${JSON.stringify(valoresB)}`
    );

    // -- Recepción avisa a mano -----------------------------------------------------
    const antesC = (await plantillasEnviadas()).length;
    const rC = await api(`/api/bookings/${c.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
    const pC = await pendiente(rC.json?.pendienteId);
    ok(
      "S7 aviso recepción crea pendiente y no envía",
      rC.status === 200 && typeof rC.json?.pendienteId === "string" && !("aviso" in (rC.json ?? {})) &&
        pC?.tipo === "avisar_cliente" && pC.estado === "abierto" && (await plantillasEnviadas()).length === antesC,
      `${visto(rC)} pendiente=${JSON.stringify(pC)}`
    );
    // Desde el pendiente de recepción, el aviso sale con la plantilla de cancelación.
    const antesAvisar = (await plantillasEnviadas()).length;
    const avisarC = await accionDePendiente(rC.json?.pendienteId, "avisar");
    const nuevasAvisar = (await plantillasEnviadas()).slice(antesAvisar);
    const pC2 = await pendiente(rC.json?.pendienteId);
    ok(
      "S7 desde el pendiente se envía el aviso",
      avisarC.status === 200 && avisarC.json?.estado === "enviado" && avisarC.json.motivo === null &&
        pC2?.estado === "resuelto" && nuevasAvisar.length === 1 &&
        nuevasAvisar[0].body?.template?.name === cancelada.name && nuevasAvisar[0].to === c.telefono,
      `${visto(avisarC)} ${JSON.stringify(avisarC.json)} pendiente=${pC2?.estado} envíos=${nuevasAvisar.length}`
    );

    // Una cancelación por recepción más, sin intento de envío: el control de la fila «no ofrece enviar otra vez»
    // y, después, la víctima de las dos personas que aprietan a la vez.
    const dosA = await pacienteConCita(9, LUN, "16:30");
    const cancelDos = await api(`/api/bookings/${dosA.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });

    // -- El mismo cambio dos veces ------------------------------------------------
    const antesD = (await plantillasEnviadas()).length;
    const d1 = await reasignar(d.citaId, { profesionalId: prof.gomez, aviso: "crm" });
    const entre = (await plantillasEnviadas()).length;
    const d2 = await reasignar(d.citaId, { profesionalId: prof.ruiz, aviso: "crm" });
    ok(
      "S7 un segundo cambio de doctor a la misma hora no reenvía",
      d1.json?.aviso?.estado === "enviado" && entre === antesD + 1 &&
        d2.status === 200 && d2.json?.aviso?.estado === "ya_reclamado" && typeof d2.json.pendienteId === "string" &&
        (await plantillasEnviadas()).length === entre,
      `1=${JSON.stringify(d1.json?.aviso)} 2=${JSON.stringify(d2.json?.aviso)} pendiente=${d2.json?.pendienteId}`
    );
    const [{ n: registrados }] = await sql`SELECT count(*)::int AS n FROM envio_cita
      WHERE organization_id = ${C.organizationId} AND booking_id = ${d.citaId} AND tipo = 'cambio_profesional'`;
    ok("S7 el aviso de un mismo cambio queda una sola vez en el registro de envíos", registrados === 1, `filas=${registrados}`);
    // El pendiente de un cambio que ya tuvo su intento (aquí, el envío) no ofrece el botón. El control: el de una
    // cancelación sin intento, con su plantilla lista, sí lo ofrece.
    const lista = (await pendientesDe()).pendientes ?? [];
    const delRepetido = lista.find((p) => p.id === d2.json?.pendienteId);
    const delControl = lista.find((p) => p.id === cancelDos.json?.pendienteId);
    ok(
      "S7 ese pendiente no ofrece enviar otra vez",
      Boolean(delRepetido) && delRepetido.avisoDisponible === false && Boolean(delControl) && delControl.avisoDisponible === true,
      `repetido=${JSON.stringify(delRepetido?.avisoDisponible)} control=${JSON.stringify(delControl?.avisoDisponible)}`
    );
    // R09: el motivo dice la verdad —el paciente ya recibió el aviso de OTRO cambio—, no «ya hubo un intento».
    ok(
      "R09 el segundo cambio de doctor explica que el paciente ya fue avisado de otro cambio",
      typeof delRepetido?.avisoMotivo === "string" && delRepetido.avisoMotivo.includes("ya se le avisó de otro cambio") &&
        !delRepetido.avisoMotivo.includes("Ya hubo un intento"),
      `avisoMotivo=${JSON.stringify(delRepetido?.avisoMotivo)}`
    );

    // -- Cancelar y mover avisan como siempre ------------------------------------------
    const antesE = (await plantillasEnviadas()).length;
    const rE = await api(`/api/bookings/${e.citaId}`, { method: "PATCH", body: { action: "cancel", notificar: true } });
    const nuevasE = (await plantillasEnviadas()).slice(antesE);
    ok(
      "S6 cancelar con notificar sigue avisando con la plantilla de cancelación",
      rE.status === 200 && rE.json?.aviso?.estado === "enviado" && nuevasE.length === 1 &&
        nuevasE[0].body?.template?.name === cancelada.name && nuevasE[0].to === e.telefono,
      `${visto(rE)} envíos=${nuevasE.map((m) => m.body?.template?.name)}`
    );
    const antesF = (await plantillasEnviadas()).length;
    const rF = await api(`/api/bookings/${f.citaId}`, { method: "PATCH", body: { action: "reschedule", startUtc: utcDe(LUN, "16:00"), notificar: true } });
    const nuevasF = (await plantillasEnviadas()).slice(antesF);
    ok(
      "S6 mover con notificar sigue avisando con la plantilla de reprogramación",
      rF.status === 200 && rF.json?.aviso?.estado === "enviado" && nuevasF.length === 1 &&
        nuevasF[0].body?.template?.name === reprogramada.name && nuevasF[0].to === f.telefono,
      `${visto(rF)} envíos=${nuevasF.map((m) => m.body?.template?.name)}`
    );

    // -- Los ajustes llegan a las pantallas ------------------------------------------
    // Citas lee el ajuste de `recursos` en GET /api/bookings (con el modo por doctor encendido).
    const ajusteInicial = (await api("/api/calendar/settings")).json?.settings?.avisosAutomaticos === true;
    const recursosCon = async (valor) => {
      const guardado = await api("/api/calendar/settings", { method: "PUT", body: { avisosAutomaticos: valor } });
      const lista = await api(`/api/bookings?from=${LUN}&to=${MIE}`);
      return { guardado: guardado.status, visto: lista.json?.recursos?.avisosAutomaticos, estado: lista.status };
    };
    try {
      const encendido = await recursosCon(true);
      const apagado = await recursosCon(false);
      ok(
        "S7 el ajuste de avisos automáticos viaja a las pantallas",
        encendido.guardado === 200 && encendido.estado === 200 && encendido.visto === true &&
          apagado.guardado === 200 && apagado.estado === 200 && apagado.visto === false,
        `encendido=${JSON.stringify(encendido)} apagado=${JSON.stringify(apagado)}`
      );
    } finally {
      await api("/api/calendar/settings", { method: "PUT", body: { avisosAutomaticos: ajusteInicial } });
    }

    // -- Una cita de prueba nunca avisa -------------------------------------------------
    await sql`UPDATE booking SET is_test = true WHERE id = ${h.citaId}`;
    const antesH = (await plantillasEnviadas()).length;
    const rH = await api(`/api/bookings/${h.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "crm" } });
    const envioH = (await sql`SELECT count(*)::int AS n FROM envio_cita WHERE organization_id = ${C.organizationId} AND booking_id = ${h.citaId}`)[0].n;
    ok(
      "R5 una cita de prueba no dispara avisos",
      rH.status === 200 && (await plantillasEnviadas()).length === antesH && envioH === 0 && !rH.json?.pendienteId,
      `${visto(rH)} aviso=${JSON.stringify(rH.json?.aviso)} registros=${envioH}`
    );

    // Reasignar de doctor una cita de prueba: el cambio se hace, pero nadie recibe un aviso.
    const m = await pacienteConCita(8, LUN, "11:30");
    await sql`UPDATE booking SET is_test = true WHERE id = ${m.citaId}`;
    const antesM = (await plantillasEnviadas()).length;
    const rM = await reasignar(m.citaId, { profesionalId: prof.gomez, aviso: "crm" });
    const fM = await fila(m.citaId);
    const envioM = (await sql`SELECT count(*)::int AS n FROM envio_cita WHERE organization_id = ${C.organizationId} AND booking_id = ${m.citaId}`)[0].n;
    const pendientesM = (await sql`SELECT count(*)::int AS n FROM pendiente_agenda WHERE organization_id = ${C.organizationId} AND booking_id = ${m.citaId}`)[0].n;
    ok(
      "M6 reasignar una cita de prueba no avisa",
      rM.status === 200 && fM?.profesional_id === prof.gomez && (await plantillasEnviadas()).length === antesM &&
        envioM === 0 && pendientesM === 0 && !rM.json?.pendienteId,
      `${visto(rM)} doctor=${fM?.profesional_id} aviso=${JSON.stringify(rM.json?.aviso)} registros=${envioM} pendientes=${pendientesM}`
    );

    // -- Avisar desde el pendiente: una sola vez, nunca una cita de prueba, nunca un 500 -----------
    // Dos personas aprietan «Enviar aviso» a la vez sobre el mismo pendiente: sale UN mensaje.
    const antesDos = (await plantillasEnviadas()).length;
    const [uno, otro] = await Promise.all([
      accionDePendiente(cancelDos.json?.pendienteId, "avisar"),
      accionDePendiente(cancelDos.json?.pendienteId, "avisar"),
    ]);
    const nuevasDos = (await plantillasEnviadas()).slice(antesDos);
    const registrosDos = (await sql`SELECT count(*)::int AS n FROM envio_cita
      WHERE organization_id = ${C.organizationId} AND booking_id = ${dosA.citaId}`)[0].n;
    const enviados = [uno, otro].filter((r) => r.status === 200 && r.json?.estado === "enviado");
    const resto = [uno, otro].filter((r) => !enviados.includes(r));
    ok(
      "S7 avisar dos veces a la vez desde el pendiente manda un solo mensaje",
      typeof cancelDos.json?.pendienteId === "string" && enviados.length === 1 && resto.length === 1 &&
        (resto[0].status === 404 || (resto[0].status === 200 && resto[0].json?.estado === "no_enviado")) &&
        nuevasDos.length === 1 && registrosDos === 1 && (await pendiente(cancelDos.json.pendienteId))?.estado === "resuelto",
      `${uno.status} ${JSON.stringify(uno.json)} | ${otro.status} ${JSON.stringify(otro.json)} envíos=${nuevasDos.length} registros=${registrosDos}`
    );

    // Un pendiente de una cita de prueba (creado por SQL: por API nunca nace) no ofrece el aviso ni envía.
    const pendientePrueba = `pend_075_ges_${CORRIDA}`;
    await sql`INSERT INTO pendiente_agenda (id, organization_id, tipo, estado, sede_id, profesional_id, booking_id, detalle)
      VALUES (${pendientePrueba}, ${C.organizationId}, 'avisar_cliente', 'abierto', ${C.sedes.poblado}, ${prof.gomez}, ${m.citaId},
        ${sql.json({ tipo: "avisar_cliente", aviso: "reprogramacion", resumen: `Cita de prueba ${CORRIDA}`, anteriorUtc: null })})
      ON CONFLICT (id) DO NOTHING`;
    const delPrueba = ((await pendientesDe()).pendientes ?? []).find((p) => p.id === pendientePrueba);
    const antesPrueba = (await plantillasEnviadas()).length;
    const avisarPrueba = await accionDePendiente(pendientePrueba, "avisar");
    const registrosPrueba = (await sql`SELECT count(*)::int AS n FROM envio_cita
      WHERE organization_id = ${C.organizationId} AND booking_id = ${m.citaId}`)[0].n;
    ok(
      "R5 el pendiente de una cita de prueba no ofrece el aviso y no envía nada",
      Boolean(delPrueba) && delPrueba.avisoDisponible === false &&
        avisarPrueba.status === 200 && avisarPrueba.json?.estado === "no_enviado" && typeof avisarPrueba.json.motivo === "string" &&
        (await plantillasEnviadas()).length === antesPrueba && registrosPrueba === 0 &&
        (await pendiente(pendientePrueba))?.estado === "abierto",
      `oferta=${delPrueba?.avisoDisponible} ${avisarPrueba.status} ${JSON.stringify(avisarPrueba.json)} registros=${registrosPrueba}`
    );

    // Meta rechaza el mensaje (un teléfono que no es un teléfono: 131026): se dice, el pendiente sigue abierto,
    // y apretar otra vez —ya con el teléfono bueno— no manda nada: el aviso de ese cambio ya tuvo su intento.
    const rechazada = await pacienteConCita(0, MIE, "10:00");
    const cancelRechazada = await api(`/api/bookings/${rechazada.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
    try {
      await sql`UPDATE contact SET phone = 'no-es-un-telefono' WHERE id = ${rechazada.contactId}`;
      const antesR = (await plantillasEnviadas()).length;
      const intento1 = await accionDePendiente(cancelRechazada.json?.pendienteId, "avisar");
      const mitad = (await plantillasEnviadas()).length;
      const envioR = (await sql`SELECT estado, motivo FROM envio_cita
        WHERE organization_id = ${C.organizationId} AND booking_id = ${rechazada.citaId}`)[0];
      await sql`UPDATE contact SET phone = ${rechazada.telefono} WHERE id = ${rechazada.contactId}`;
      const intento2 = await accionDePendiente(cancelRechazada.json?.pendienteId, "avisar");
      ok(
        "S7 si Meta rechaza el aviso el pendiente sigue abierto, se dice por qué y un segundo intento no manda nada",
        intento1.status === 200 && intento1.json?.estado === "no_enviado" && typeof intento1.json.motivo === "string" &&
          envioR?.estado === "fallido" && envioR.motivo === "meta_error" &&
          mitad === antesR && (await pendiente(cancelRechazada.json?.pendienteId))?.estado === "abierto" &&
          intento2.status === 200 && intento2.json?.estado === "no_enviado" && (await plantillasEnviadas()).length === antesR,
        `1=${intento1.status} ${JSON.stringify(intento1.json)} registro=${JSON.stringify(envioR)} 2=${intento2.status} ${JSON.stringify(intento2.json)} envíos=${(await plantillasEnviadas()).length - antesR}`
      );
    } finally {
      await sql`UPDATE contact SET phone = ${rechazada.telefono} WHERE id = ${rechazada.contactId}`;
    }

    // Meta no contesta a tiempo: no se sabe si salió. El pendiente sigue abierto y no se repite el envío.
    const colgada = await pacienteConCita(1, MIE, "11:00");
    const cancelColgada = await api(`/api/bookings/${colgada.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
    try {
      await api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: [PN] } });
      const antesK = (await plantillasEnviadas()).length;
      const intentoK1 = await accionDePendiente(cancelColgada.json?.pendienteId, "avisar");
      const tras1 = (await plantillasEnviadas()).length;
      await api("/api/dev/wa-mock/revisar", { method: "DELETE" });
      const intentoK2 = await accionDePendiente(cancelColgada.json?.pendienteId, "avisar");
      ok(
        "S7 si Meta no responde el pendiente sigue abierto y un segundo intento no duplica el envío",
        intentoK1.status === 200 && intentoK1.json?.estado === "no_enviado" && typeof intentoK1.json.motivo === "string" &&
          tras1 === antesK + 1 && (await pendiente(cancelColgada.json?.pendienteId))?.estado === "abierto" &&
          intentoK2.status === 200 && intentoK2.json?.estado === "no_enviado" && (await plantillasEnviadas()).length === tras1,
        `1=${intentoK1.status} ${JSON.stringify(intentoK1.json)} 2=${intentoK2.status} ${JSON.stringify(intentoK2.json)} envíos=${(await plantillasEnviadas()).length - antesK}`
      );
    } finally {
      await api("/api/dev/wa-mock/revisar", { method: "DELETE" });
    }

    // -- La dirección de la sede en el recordatorio -----------------------------------------
    // Nada más en la agenda: el barrido mira todas las citas de la organización.
    await limpiarEstado();
    const recordatorio = await crearPlantilla("recordatorio_dir", "Tu cita es en {{1}}. Te esperamos.");
    if (!(await aprobar(recordatorio.name))) throw new Error(`no se aprobó ${recordatorio.name}`);
    const encendido = await guardarAjustes({
      activos: true,
      minutos: [1440],
      plantillaRecordatorioId: recordatorio.id,
      variablesRecordatorio: ["ubicacion"],
    });
    if (encendido.status !== 200) throw new Error(`no se encendieron los recordatorios: ${visto(encendido)}`);
    const g = await pacienteConCita(7, MIE, "15:00");
    const antesG = (await plantillasEnviadas()).length;
    const barrido = await api("/api/dev/recordatorios/barrer", { method: "POST", body: { ahora: new Date(Date.parse(g.inicio) - 24 * 3600 * 1000).toISOString() } });
    const nuevasG = (await plantillasEnviadas()).slice(antesG).filter((m) => m.body?.template?.name === recordatorio.name);
    const direccion = "Cra 43A # 1-50";
    ok(
      "C4 el recordatorio usa la dirección de la sede",
      barrido.status === 200 && nuevasG.length === 1 && nuevasG[0].to === g.telefono &&
        parametrosDe(nuevasG[0]).some((v) => v.includes(direccion)) && diaDe(g.inicio) === MIE,
      `barrido=${barrido.status} envíos=${nuevasG.length} valores=${JSON.stringify(parametrosDe(nuevasG[0]))}`
    );
  } finally {
    // Los recordatorios, como estaban; las plantillas de aviso se quedan (cambian de nombre cada corrida).
    await restaurarAjustes(original);
    await limpiarEstado();
  }
}


// ---------------------------------------------------------------------------
// solicitud · pendientes · baja
// ---------------------------------------------------------------------------

const rutaDeFranjas = (clave) => `/api/agenda/profesionales/${C.prof[clave]}/franjas`;

/** Las horas de un día (`GET /api/calendar/availability`) de un tipo de cita. */
async function horasDelDia(dia, servicioId = C.srv.valoracion) {
  const r = await api(`/api/calendar/availability?from=${dia}&to=${dia}&servicioId=${servicioId}`);
  return { status: r.status, slots: r.json?.slots ?? [] };
}

/**
 * La doctora suelta su lunes por la mañana: `PUT` de su horario sin esa franja,
 * con la sesión de su cuenta. Con citas encima responde 202 y queda la solicitud.
 */
async function ruizSueltaElLunes(sesionRuiz) {
  const vigentes = (await api(rutaDeFranjas("ruiz"), {}, sesionRuiz)).json?.franjas ?? [];
  const sinLaManana = vigentes.filter((f) => !(f.dia === "mon" && f.inicio === "08:00"));
  return api(rutaDeFranjas("ruiz"), { method: "PUT", body: { franjas: sinLaManana } }, sesionRuiz);
}

/** Las franjas de Ruiz del lunes: `[inicio]` de cada una, como las ve el propietario. */
const lunesDeRuiz = async () =>
  ((await api(rutaDeFranjas("ruiz"))).json?.franjas ?? []).filter((f) => f.dia === "mon").map((f) => f.inicio).sort();

async function seccionSolicitud() {
  console.log("== solicitud ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN } = FECHAS;
  const { prof } = C;
  const supervisor = await cuenta(EMAIL_SUPERVISOR, "supervisor", [C.sedes.poblado]);
  const ruiz = await cuenta(EMAIL_RUIZ, "profesional", []);
  const original = await ajustesDeRecordatorios();

  try {
    await vincular("ruiz", ruiz.memberId);
    // Los avisos «crm» de la sección necesitan las tres plantillas asignadas (como `S6 con la plantilla aprobada…`).
    await asignarPlantillasDeAviso({ conCambio: true });

    // Dos Valoraciones de Ruiz el lunes (10:00 y 11:00) y una de Gómez a las 11:00.
    const a = await pacienteConCita(0, LUN, "10:00");
    const b = await pacienteConCita(1, LUN, "11:00");
    await pacienteConCita(2, LUN, "11:00", prof.gomez);

    // -- La doctora pide soltar la mañana ------------------------------------------
    const primera = await ruizSueltaElLunes(ruiz.sesion);
    const solicitudId = primera.json?.solicitudId;
    ok(
      "S2 la doctora que suelta una mañana con citas crea una solicitud",
      primera.status === 202 && primera.json?.estado === "pendiente" && primera.json.afectadas === 2 && typeof solicitudId === "string",
      `${visto(primera)} ${JSON.stringify(primera.json)}`
    );

    // Desde la solicitud, Ruiz no se ofrece de mañana: ni en recepción ni al agente. Los controles: esa hora sí se ofrece
    // a otro doctor, y Ruiz sigue ofreciéndose por la tarde.
    const recepcion = await horasDelDia(LUN);
    const deRuiz = recepcion.slots.filter((h) => h.profesional?.id === prof.ruiz);
    const alAgente = await cerebro(`/api/bot/availability?conversationId=${a.conversationId}&date=${LUN}&agendaId=${prof.ruiz}`);
    const delAgente = alAgente.json?.slots ?? [];
    ok(
      "S3 desde la solicitud esas horas ya no se ofrecen",
      recepcion.status === 200 && alAgente.status === 200 &&
        recepcion.slots.some((h) => h.time < "12:00" && h.profesional?.id !== prof.ruiz) &&
        deRuiz.some((h) => h.time >= "14:00") && deRuiz.every((h) => h.time >= "12:00") &&
        delAgente.some((h) => horaDe(h.startUtc) >= "14:00") && delAgente.every((h) => horaDe(h.startUtc) >= "12:00"),
      `recepción: ${recepcion.slots.length} horas, Ruiz de mañana=${deRuiz.filter((h) => h.time < "12:00").length}; ` +
        `agente: ${delAgente.length} horas, de mañana=${delAgente.filter((h) => horaDe(h.startUtc) < "12:00").length}`
    );

    // -- El supervisor la resuelve --------------------------------------------------
    const sinResolver = await api(`/api/agenda/solicitudes/${solicitudId}`, { method: "PATCH", body: { accion: "aprobar" } }, supervisor.sesion);
    ok(
      "S4 aprobar con citas sin resolver se niega",
      sinResolver.status === 409 && codigo(sinResolver) === "citas_sin_resolver" && sinResolver.json?.afectadas === 2 &&
        (await lunesDeRuiz()).includes("08:00") === true,
      `${visto(sinResolver)} afectadas=${sinResolver.json?.afectadas}`
    );

    const vista = await api(`/api/agenda/solicitudes/${solicitudId}`, {}, supervisor.sesion);
    const idsAfectadas = (vista.json?.solicitud?.afectadas ?? []).map((x) => x.bookingId ?? x.id);
    ok(
      "S4 la solicitud lista sus dos citas",
      vista.status === 200 && vista.json?.solicitud?.afectadas?.length === 2 && vista.json.solicitud.puedoAprobar === true &&
        vista.json.solicitud.estado === "pendiente" && [a.citaId, b.citaId].every((id) => idsAfectadas.includes(id)),
      `${visto(vista)} afectadas=${JSON.stringify(idsAfectadas)} puedoAprobar=${vista.json?.solicitud?.puedoAprobar}`
    );

    const antesA = (await plantillasEnviadas()).length;
    const aGomez = await reasignar(a.citaId, { profesionalId: prof.gomez, aviso: "crm" }, supervisor.sesion);
    ok(
      "S4 la cita de las 10:00 pasa a Gómez con aviso del CRM",
      aGomez.status === 200 && aGomez.json?.aviso?.estado === "enviado" && (await fila(a.citaId))?.profesional_id === prof.gomez &&
        (await plantillasEnviadas()).length === antesA + 1,
      `${visto(aGomez)} aviso=${JSON.stringify(aGomez.json?.aviso)}`
    );

    const sinOpciones = await opciones(b.citaId, supervisor.sesion);
    ok(
      "S4 a las 11:00 nadie puede",
      sinOpciones.status === 200 && Array.isArray(sinOpciones.json?.profesionales) && sinOpciones.json.profesionales.length === 0,
      `${sinOpciones.status} ${JSON.stringify(nombres(sinOpciones))}`
    );

    const tarde = utcDe(LUN, "14:00");
    const movida = await api(`/api/bookings/${b.citaId}`, { method: "PATCH", body: { action: "reschedule", startUtc: tarde, aviso: "recepcion" } }, supervisor.sesion);
    ok(
      "S4 la de las 11:00 se mueve y recepción avisa",
      movida.status === 200 && typeof movida.json?.pendienteId === "string" && (await fila(b.citaId))?.inicio === tarde,
      `${visto(movida)} pendienteId=${movida.json?.pendienteId}`
    );

    const aprobada = await api(`/api/agenda/solicitudes/${solicitudId}`, { method: "PATCH", body: { accion: "aprobar" } }, supervisor.sesion);
    const lunesAprobado = await lunesDeRuiz();
    ok(
      "S4 resueltas las dos, aprobar aplica el horario",
      aprobada.status === 200 && aprobada.json?.estado === "aprobada" && !lunesAprobado.includes("08:00") && lunesAprobado.includes("14:00"),
      `${visto(aprobada)} ${JSON.stringify(aprobada.json)} lunes=${JSON.stringify(lunesAprobado)}`
    );

    const delSupervisor = (await pendientesDe(supervisor.sesion)).pendientes ?? [];
    const [{ n: abiertosDeLaSolicitud }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda
      WHERE organization_id = ${C.organizationId} AND solicitud_id = ${solicitudId} AND estado = 'abierto'`;
    ok(
      "S5 el pendiente de la solicitud desaparece para todos",
      !delSupervisor.some((p) => p.solicitudId === solicitudId) && abiertosDeLaSolicitud === 0 &&
        !((await pendientesDe()).pendientes ?? []).some((p) => p.solicitudId === solicitudId),
      `supervisor=${delSupervisor.filter((p) => p.solicitudId === solicitudId).length} abiertos=${abiertosDeLaSolicitud}`
    );

    // -- Rechazar: el horario queda como estaba ---------------------------------------
    await prepararHorarios();
    const otra = await pacienteConCita(3, LUN, "09:00");
    const antesRechazo = await lunesDeRuiz();
    const segunda = await ruizSueltaElLunes(ruiz.sesion);
    if (segunda.status !== 202) throw new Error(`no se creó la segunda solicitud: ${visto(segunda)} ${JSON.stringify(segunda.json)}`);
    const rechazada = await api(`/api/agenda/solicitudes/${segunda.json.solicitudId}`, { method: "PATCH", body: { accion: "rechazar" } }, supervisor.sesion);
    const trasRechazo = await lunesDeRuiz();
    const vuelven = await horasDelDia(LUN);
    ok(
      "S4 rechazar deja el horario como estaba",
      antesRechazo.includes("08:00") && rechazada.status === 200 && rechazada.json?.estado === "rechazada" &&
        JSON.stringify(trasRechazo) === JSON.stringify(antesRechazo) &&
        vuelven.slots.some((h) => h.profesional?.id === prof.ruiz && h.time < "12:00") && (await fila(otra.citaId))?.status === "agendada",
      `${visto(rechazada)} ${JSON.stringify(rechazada.json)} antes=${JSON.stringify(antesRechazo)} después=${JSON.stringify(trasRechazo)}`
    );

    // -- Retirar -----------------------------------------------------------------------
    const tercera = await ruizSueltaElLunes(ruiz.sesion);
    if (tercera.status !== 202) throw new Error(`no se creó la tercera solicitud: ${visto(tercera)} ${JSON.stringify(tercera.json)}`);
    const retirada = await api(`/api/agenda/solicitudes/${tercera.json.solicitudId}`, { method: "PATCH", body: { accion: "retirar" } }, ruiz.sesion);
    ok(
      "S2 la doctora retira su solicitud",
      retirada.status === 200 && retirada.json?.estado === "retirada" &&
        (await sql`SELECT estado FROM solicitud_cambio WHERE id = ${tercera.json.solicitudId}`)[0]?.estado === "retirada",
      `${visto(retirada)} ${JSON.stringify(retirada.json)}`
    );

    const yaResuelta = await api(`/api/agenda/solicitudes/${tercera.json.solicitudId}`, { method: "PATCH", body: { accion: "aprobar" } }, supervisor.sesion);
    ok(
      "S4 una solicitud resuelta no se vuelve a resolver",
      yaResuelta.status === 409 && codigo(yaResuelta) === "ya_resuelta" && (await lunesDeRuiz()).includes("08:00"),
      visto(yaResuelta)
    );

    // -- Una ausencia con citas también espera -----------------------------------------
    const ausencia = await api("/api/agenda/ausencias", {
      method: "POST",
      body: { profesionalId: prof.ruiz, desdeUtc: utcDe(LUN, "08:30"), hastaUtc: utcDe(LUN, "09:30"), motivo: `075 ${CORRIDA}` },
    });
    ok(
      "S2 una ausencia con citas también espera",
      ausencia.status === 202 && ausencia.json?.estado === "pendiente" && ausencia.json.afectadas >= 1 && typeof ausencia.json.solicitudId === "string",
      `${visto(ausencia)} ${JSON.stringify(ausencia.json)}`
    );

    // -- Ninguna cita queda fuera del horario sin que alguien lo sepa -------------------
    const fuera = await sql`SELECT b.id, b.profesional_id FROM booking b
      WHERE b.organization_id = ${C.organizationId} AND b.status = 'agendada' AND b.kind = 'session' AND b.is_test = false
        AND b.profesional_id IS NOT NULL AND b.scheduled_at > now()
        AND NOT EXISTS (SELECT 1 FROM franja_profesional f
          WHERE f.organization_id = b.organization_id AND f.profesional_id = b.profesional_id
            AND f.dia = (ARRAY['sun','mon','tue','wed','thu','fri','sat'])[extract(dow FROM (b.scheduled_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota')::int + 1]
            AND f.inicio <= to_char((b.scheduled_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'HH24:MI')
            AND f.fin >= to_char(((b.scheduled_at + make_interval(mins => b.duration_minutes)) AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota', 'HH24:MI'))`;
    const sinAviso = [];
    for (const f of fuera) {
      const [{ n }] = await sql`SELECT (
          (SELECT count(*) FROM solicitud_cambio WHERE organization_id = ${C.organizationId} AND profesional_id = ${f.profesional_id} AND estado = 'pendiente') +
          (SELECT count(*) FROM pendiente_agenda WHERE organization_id = ${C.organizationId} AND booking_id = ${f.id} AND estado = 'abierto'))::int AS n`;
      if (n === 0) sinAviso.push(f.id);
    }
    const [{ n: revisadas }] = await sql`SELECT count(*)::int AS n FROM booking
      WHERE organization_id = ${C.organizationId} AND status = 'agendada' AND kind = 'session' AND is_test = false AND scheduled_at > now()`;
    ok(
      "AO4 ninguna cita queda fuera del horario sin pendiente",
      revisadas > 0 && sinAviso.length === 0,
      `citas=${revisadas} fuera=${fuera.length} sin pendiente=${JSON.stringify(sinAviso)}`
    );
  } finally {
    await vincular("ruiz", null).catch(() => {});
    await restaurarAjustes(original);
    await limpiarEstado();
  }
}

async function seccionPendientes() {
  console.log("== pendientes ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MIE } = FECHAS;
  const supervisor = await cuenta(EMAIL_SUPERVISOR, "supervisor", [C.sedes.poblado]);
  const operador = await cuenta(EMAIL_OPERADOR, "operador", [C.sedes.poblado]);
  const ruiz = await cuenta(EMAIL_RUIZ, "profesional", []);
  const deLaureles = await cuenta(EMAIL_SUPERVISOR_LAURELES, "supervisor", [C.sedes.laureles]);
  const original = await ajustesDeRecordatorios();
  let escucha = null;

  try {
    await vincular("ruiz", ruiz.memberId);
    await asignarPlantillasDeAviso({ conCambio: true });
    const a = await pacienteConCita(0, LUN, "10:00");
    const b = await pacienteConCita(1, LUN, "11:00");

    // -- La cuenta y la lista ---------------------------------------------------------
    const antes = await totalDe(supervisor.sesion);
    const cancelada = await api(`/api/bookings/${a.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
    const aviso = cancelada.json?.pendienteId;
    const despues = await totalDe(supervisor.sesion);
    ok(
      "S5 la cuenta suma lo abierto que ve cada quien",
      typeof aviso === "string" && Number.isInteger(antes) && despues === antes + 1,
      `${visto(cancelada)} antes=${antes} después=${despues}`
    );

    const delOperador = (await pendientesDe(operador.sesion)).pendientes ?? [];
    ok(
      "S5 el operador ve el aviso de su sede",
      delOperador.some((p) => p.id === aviso && p.tipo === "avisar_cliente" && p.sede?.id === C.sedes.poblado),
      `${delOperador.length} pendientes`
    );

    // Una solicitud de cambio abierta: la doctora suelta su lunes con una cita encima (la de las 11:00).
    const solicitud = await ruizSueltaElLunes(ruiz.sesion);
    const delSupervisor = (await pendientesDe(supervisor.sesion)).pendientes ?? [];
    const pendienteSolicitud = delSupervisor.find((p) => p.tipo === "solicitud_cambio" && p.solicitudId === solicitud.json?.solicitudId);
    const aMano = pendienteSolicitud ? await accionDePendiente(pendienteSolicitud.id, "resolver", supervisor.sesion) : null;
    ok(
      "S5 un pendiente de solicitud no se resuelve a mano",
      solicitud.status === 202 && Boolean(pendienteSolicitud) && aMano?.status === 422 && codigo(aMano) === "invalid_body" &&
        (await pendiente(pendienteSolicitud.id))?.estado === "abierto",
      `solicitud=${solicitud.status} ${aMano ? visto(aMano) : "sin pendiente"}`
    );

    // Quien no ve un pendiente no lo avisa, no lo resuelve y no se entera de que existe.
    if (pendienteSolicitud) {
      const ajena = deLaureles.sesion;
      const listaAjena = (await pendientesDe(ajena)).pendientes ?? [];
      const intentos = [
        await accionDePendiente(aviso, "avisar", ajena),
        await accionDePendiente(aviso, "resolver", ajena),
        await accionDePendiente(pendienteSolicitud.id, "resolver", ajena),
        await api(`/api/agenda/solicitudes/${solicitud.json.solicitudId}`, {}, ajena),
        await api(`/api/agenda/solicitudes/${solicitud.json.solicitudId}`, { method: "PATCH", body: { accion: "aprobar" } }, ajena),
        await api(`/api/agenda/solicitudes/${solicitud.json.solicitudId}`, { method: "PATCH", body: { accion: "rechazar" } }, ajena),
      ];
      const [{ n: abiertos }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda
        WHERE id IN (${aviso}, ${pendienteSolicitud.id}) AND estado = 'abierto'`;
      const [{ estado: estadoSolicitud }] = await sql`SELECT estado FROM solicitud_cambio WHERE id = ${solicitud.json.solicitudId}`;
      ok(
        "S5 el supervisor de otra sede no ve, avisa ni resuelve lo de Poblado",
        !listaAjena.some((p) => [aviso, pendienteSolicitud.id].includes(p.id)) &&
          intentos.every((r) => r.status === 404) && abiertos === 2 && estadoSolicitud === "pendiente",
        `estados=${intentos.map((r) => r.status)} abiertos=${abiertos} solicitud=${estadoSolicitud}`
      );
    } else {
      ok("S5 el supervisor de otra sede no ve, avisa ni resuelve lo de Poblado", false, "no hubo solicitud que probar");
    }

    // El doctor y quien no tiene sesión: nada.
    const verRuiz = await pendientesDe(ruiz.sesion);
    const intentosRuiz = [
      await accionDePendiente(aviso, "avisar", ruiz.sesion),
      await accionDePendiente(aviso, "resolver", ruiz.sesion),
    ];
    const sinSesion = await fetch(`${BASE}/api/agenda/pendientes/${aviso}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ accion: "avisar" }),
    });
    const sinSesionLista = await fetch(`${BASE}/api/agenda/pendientes`);
    ok(
      "S5 el doctor no ve ni avisa ni resuelve pendientes, y sin sesión es 401",
      (verRuiz.pendientes ?? []).length === 0 && verRuiz.citasSinProfesional === 0 && verRuiz.citasDeInactivos === 0 &&
        intentosRuiz.every((r) => r.status === 404) && sinSesion.status === 401 && sinSesionLista.status === 401 &&
        (await pendiente(aviso))?.estado === "abierto",
      `doctor=${(verRuiz.pendientes ?? []).length} intentos=${intentosRuiz.map((r) => r.status)} sinSesión=${sinSesion.status}/${sinSesionLista.status}`
    );

    // «Ya le avisé»: lo cierra y la cuenta baja.
    const antesDeResolver = await totalDe(supervisor.sesion);
    const resuelto = await accionDePendiente(aviso, "resolver", supervisor.sesion);
    const trasResolver = await totalDe(supervisor.sesion);
    ok(
      "S5 Ya le avisé lo resuelve",
      resuelto.status === 200 && (await pendiente(aviso))?.estado === "resuelto" && trasResolver === antesDeResolver - 1,
      `${visto(resuelto)} antes=${antesDeResolver} después=${trasResolver}`
    );

    // El evento en vivo: al crearse un pendiente, las pantallas abiertas lo saben.
    escucha = await escuchar(supervisor.sesion);
    const c = await pacienteConCita(2, MIE, "10:00");
    await api(`/api/bookings/${c.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
    ok(
      "S5 llega el evento agenda.pendientes",
      escucha.conectado && (await escucha.llego("agenda.pendientes")),
      `conectado=${escucha.conectado}`
    );

    // Una cita de antes de la feature (sin doctor) se cuenta aparte, con la cita sin tocar.
    const sinDoctorAntes = (await pendientesDe(supervisor.sesion)).citasSinProfesional;
    const suelto = await contacto("poblado");
    const citaSinDoctor = `bk_075_ges_${CORRIDA}`;
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes, sede_id)
      VALUES (${citaSinDoctor}, ${C.organizationId}, 'session', 'agendada', 'manual', ${suelto}, ${utcDe(MIE, "16:00")}, 30, ${C.sedes.poblado})`;
    const sinDoctorDespues = (await pendientesDe(supervisor.sesion)).citasSinProfesional;
    ok(
      "S5 una cita sin doctor se cuenta",
      Number.isInteger(sinDoctorAntes) && sinDoctorDespues === sinDoctorAntes + 1 && (await fila(citaSinDoctor))?.status === "agendada",
      `antes=${sinDoctorAntes} después=${sinDoctorDespues}`
    );
  } finally {
    if (escucha) await escucha.cerrar();
    await vincular("ruiz", null).catch(() => {});
    await restaurarAjustes(original);
    await limpiarEstado();
  }
}

async function seccionBaja() {
  console.log("== baja ==");
  await limpiarEstado();
  await encenderModo();
  const { SAB } = FECHAS;
  const { prof, srv } = C;
  const supervisor = await cuenta(EMAIL_SUPERVISOR, "supervisor", [C.sedes.poblado]);
  // Una cuenta nueva por corrida: la sección la da de baja y una cuenta retirada no vuelve.
  const perez = await cuentaDeEquipo(`perez075-${CORRIDA}@prueba.test`, "profesional", []);
  const original = await ajustesDeRecordatorios();
  const horariosDeRuiz = await api(rutaDeFranjas("ruiz"));

  try {
    await vincular("perez", perez.memberId);
    await asignarPlantillasDeAviso({ conCambio: true });
    // Ruiz también atiende el sábado: así hay a quién pasarle una de las citas de Pérez.
    const horarioRuiz = (horariosDeRuiz.json?.franjas ?? []).filter((f) => f.dia !== "sat");
    const conSabado = await api(rutaDeFranjas("ruiz"), {
      method: "PUT",
      body: { franjas: [...horarioRuiz, { dia: "sat", inicio: "08:00", fin: "12:00", sedeId: C.sedes.poblado, servicioIds: null }] },
    });
    if (conSabado.status !== 200) throw new Error(`no se dejó el sábado de Ruiz: ${visto(conSabado)}`);

    // Pérez con dos citas por venir el sábado y su solicitud abierta (suelta el sábado temprano).
    const uno = await pacienteConCita(0, SAB, "08:00", prof.perez);
    const dos = await pacienteConCita(1, SAB, "09:00", prof.perez);
    const vigentes = (await api(rutaDeFranjas("perez"), {}, perez.sesion)).json?.franjas ?? [];
    const solicitud = await api(rutaDeFranjas("perez"), {
      method: "PUT",
      body: { franjas: vigentes.map((f) => (f.dia === "sat" ? { ...f, inicio: "10:00" } : f)) },
    }, perez.sesion);
    if (solicitud.status !== 202) throw new Error(`Pérez no creó su solicitud: ${visto(solicitud)} ${JSON.stringify(solicitud.json)}`);

    const rutaPerez = `/api/agenda/profesionales/${prof.perez}`;
    const aviso = await api(rutaPerez, { method: "PATCH", body: { activo: false } }, supervisor.sesion);
    ok(
      "C6 desactivar avisa cuántas citas tiene",
      aviso.status === 409 && codigo(aviso) === "con_citas" && aviso.json?.citas === 2,
      `${visto(aviso)} citas=${aviso.json?.citas}`
    );

    const baja = await api(rutaPerez, { method: "PATCH", body: { activo: false, confirmarConCitas: true } }, supervisor.sesion);
    const ortodoncia = await horasDelDia(SAB, srv.ortodoncia);
    ok(
      "C6 confirmado ya no se le ofrece nada",
      baja.status === 200 && baja.json?.profesional?.activo === false && ortodoncia.status === 200 && ortodoncia.slots.length === 0,
      `${visto(baja)} horas=${ortodoncia.slots.length}`
    );

    const contexto = await cerebro(`/api/bot/context?conversationId=${uno.conversationId}`);
    const agendas = contexto.json?.booking?.agendas ?? [];
    ok(
      "C6 el cerebro ya no la lista",
      contexto.status === 200 && agendas.length > 0 && !agendas.some((x) => x.id === prof.perez) && agendas.some((x) => x.id === prof.ruiz),
      `${contexto.status} agendas=${JSON.stringify(agendas.map((x) => x.name))}`
    );

    const pedida = await cerebro(`/api/bot/availability?conversationId=${uno.conversationId}&agendaId=${prof.perez}&date=${SAB}&servicioId=${srv.ortodoncia}`);
    ok(
      "C6 pedirla por el cerebro responde profesional_no_apto",
      pedida.status === 200 && (pedida.json?.slots ?? []).length === 0 && pedida.json?.query?.motivoVacio === "profesional_no_apto",
      `${pedida.status} ${JSON.stringify(pedida.json?.query?.motivoVacio)}`
    );

    const [laSolicitud] = await sql`SELECT estado FROM solicitud_cambio WHERE id = ${solicitud.json.solicitudId}`;
    const [{ n: pendientesAbiertos }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda
      WHERE organization_id = ${C.organizationId} AND solicitud_id = ${solicitud.json.solicitudId} AND estado = 'abierto'`;
    ok(
      "C6 su solicitud quedó retirada",
      laSolicitud?.estado === "retirada" && pendientesAbiertos === 0,
      `solicitud=${laSolicitud?.estado} pendientesAbiertos=${pendientesAbiertos}`
    );

    const enPendientes = await pendientesDe(supervisor.sesion);
    ok(
      "C6 sus citas siguen agendadas y salen en pendientes",
      enPendientes.citasDeInactivos === 2 && (await fila(uno.citaId))?.status === "agendada" && (await fila(dos.citaId))?.status === "agendada",
      `citasDeInactivos=${enPendientes.citasDeInactivos}`
    );

    const susCitas = await api(`/api/bookings?from=${SAB}&to=${SAB}`, {}, perez.sesion);
    ok(
      "C6 su cuenta deja de ver citas",
      susCitas.status === 200 && (susCitas.json?.bookings ?? []).length === 0,
      `${susCitas.status} citas=${(susCitas.json?.bookings ?? []).length}`
    );

    const aRuiz = await reasignar(uno.citaId, { profesionalId: prof.ruiz, aviso: "crm" });
    const cancelada = await api(`/api/bookings/${dos.citaId}`, { method: "PATCH", body: { action: "cancel" } });
    const vacia = await pendientesDe(supervisor.sesion);
    ok(
      "C6 pasar una a otro doctor y cancelar la otra vacía la cuenta",
      aRuiz.status === 200 && cancelada.status === 200 && vacia.citasDeInactivos === 0,
      `reasignar=${visto(aRuiz)} cancelar=${cancelada.status} citasDeInactivos=${vacia.citasDeInactivos}`
    );

    const desactivada = await api(`/api/settings/team/${perez.memberId}/estado`, { method: "PATCH", body: { activo: false } });
    const retirada = await api(`/api/settings/team/${perez.memberId}`, { method: "DELETE" });
    const listada = ((await api("/api/agenda/profesionales?todos=1")).json?.profesionales ?? []).find((x) => x.id === prof.perez);
    ok(
      "C6 la cuenta se da de baja en Equipo",
      desactivada.status === 200 && retirada.status === 200 && listada?.cuenta === null,
      `desactivar=${desactivada.status} retirar=${retirada.status} cuenta=${JSON.stringify(listada?.cuenta)}`
    );

    const activada = await api(rutaPerez, { method: "PATCH", body: { activo: true } }, supervisor.sesion);
    const devuelve = await horasDelDia(SAB, srv.ortodoncia);
    ok(
      "C6 activarla la devuelve con su horario",
      activada.status === 200 && activada.json?.profesional?.activo === true &&
        devuelve.slots.length > 0 && devuelve.slots.every((h) => h.profesional?.id === prof.perez),
      `${visto(activada)} horas=${devuelve.slots.length}`
    );
  } finally {
    await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { memberId: null, activo: true } }).catch(() => {});
    await restaurarAjustes(original);
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// La cita que espera el guion de la bandera apagada
// ---------------------------------------------------------------------------

/**
 * El guion `e2e-profesionales-sin-bandera.mjs` prueba que una cita creada con
 * el modo encendido (con doctor y consultorio) se sigue leyendo, moviendo y
 * cancelando cuando la bandera se apaga. Con la bandera apagada no se puede
 * crear una así, y todas las secciones terminan en `limpiarEstado()`, que
 * cancela las citas por venir: esta se crea al final y se deja viva.
 */
async function dejarCitaParaLaBandera() {
  await encenderModo();
  const contactId = await contacto("poblado");
  const startUtc = utcDe(FECHAS.LUN, "09:00");
  const id = await agendar(contactId, startUtc, C.prof.ruiz);
  const [fila] = await sql`SELECT profesional_id, sala_id, servicio_id, status FROM booking WHERE id = ${id}`;
  ok(
    "A4 queda una cita con doctor y consultorio para el guion de la bandera apagada",
    fila?.profesional_id === C.prof.ruiz && Boolean(fila?.sala_id) && fila?.servicio_id === C.srv.valoracion && fila?.status === "agendada",
    JSON.stringify(fila)
  );
}

// ---------------------------------------------------------------------------

const SECCION = {
  permisos: seccionPermisos,
  avisos: seccionAvisos,
  solicitud: seccionSolicitud,
  pendientes: seccionPendientes,
  baja: seccionBaja,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(TODAS);
  await prepararBase();
  await prepararCatalogo();
  try {
    for (const nombre of corren) {
      await SECCION[nombre]();
    }
    // Solo la corrida entera deja la cita: una parcial puede dejar cosas a medias.
    if (corren.length === TODAS.length) await dejarCitaParaLaBandera();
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
