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
 *   avisos   — (T76a) los avisos de cambio: plantillas, pendientes y la
 *              dirección de la sede en el recordatorio.
 *   solicitud, pendientes, baja — (T77 en adelante) todavía no existen: pedirlas
 *              con `SECCIONES=` falla; sin la variable no corren.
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
  api,
  asumir,
  cuentaDeEquipo,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

const TODAS = ["permisos", "avisos", "solicitud", "pendientes", "baja"];
/** Las que todavía no están construidas: pedirlas es un FAIL, y sin `SECCIONES` no corren. */
const POR_HACER = new Set(["avisos", "solicitud", "pendientes", "baja"]);
const FECHAS = semana(new Date());

/** El código de error de una respuesta: `json.error.code`. */
const codigo = (r) => r.json?.error?.code ?? null;
const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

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
    llego: (tipo, bookingId) =>
      until(async () => texto.split("\n\n").some((b) => b.includes(`event: ${tipo}`) && b.includes(bookingId)), 10000),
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
  const supervisor = await cuentaDeEquipo("supervisor075@prueba.test", "supervisor", [sedes.poblado]);
  const operador = await cuentaDeEquipo("operador075@prueba.test", "operador", [sedes.poblado]);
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

const SECCION = {
  permisos: seccionPermisos,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = process.env.SECCIONES ? secciones(TODAS) : TODAS.filter((n) => !POR_HACER.has(n));
  await prepararBase();
  await prepararCatalogo();
  try {
    for (const nombre of corren) {
      if (!SECCION[nombre]) {
        ok(`la sección ${nombre} está construida`, false, "todavía no existe");
        continue;
      }
      await SECCION[nombre]();
    }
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
