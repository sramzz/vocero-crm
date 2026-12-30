/**
 * Self-test E2E de comportamiento — 080: agendar desde la Semana, por la API,
 * contra la app real y la base real.
 * Diseño: specs/080-agendar-desde-la-semana/e2e.md § 4.1
 * Contrato que se comprueba: specs/080-agendar-desde-la-semana/contracts/agendar-desde-la-semana.md
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   permisos  — quién agenda a quién y en qué sede; las dos rutas nuevas y la cuenta del doctor.
 *   sala      — la cita queda en el consultorio pedido, si de verdad se puede usar.
 *   opciones  — quién y dónde puede a una hora, con el motivo cuando no.
 *   ocupacion — las ventanas y lo ocupado de una semana, sin datos de nadie.
 *   mensajes  — si a esa persona le llegarían los mensajes, y la cita que se une a su chat.
 *   gestion   — quién lee, mueve, cancela y marca el resultado de una cita sin chat, y qué dice el `403`.
 *   hueco     — cada hora de la disponibilidad trae su consultorio.
 *   apagado   — con el interruptor «Agendar por doctor» apagado no existe nada de esto.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir sobre la misma base: lo que crea
 * lleva el sufijo de la corrida y lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-agendar-semana.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e`.
 */
import { randomUUID } from "node:crypto";
import {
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
import { hoyEnBogota, semana, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";

const TODAS = ["permisos", "sala", "opciones", "ocupacion", "mensajes", "gestion", "hueco", "apagado"];
const { LUN, MAR, MIE, JUE, VIE, SAB } = semana(new Date());

// Los textos del `403` de una cita (e2e.md § 5): se comparan enteros.
const SIN_EL_CHAT =
  "Para cambiar esta cita tienes que llevar la conversación de esta persona. Tómala con «Tomar conversación» o pídele el cambio a un supervisor de la sede de la cita.";
const DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Pídele el cambio a un supervisor de la sede de la cita o al propietario.";
const RESULTADO_DE_OTRA_SEDE =
  "Esta cita no tiene chat y no es de una de tus sedes. Su resultado lo marca recepción o un supervisor de la sede de la cita, el propietario o el profesional de la cita desde su cuenta.";
const SIN_LA_CONVERSACION =
  "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.";
const SALA_NO_SE_PUEDE = "Esa sala no se puede usar a esa hora.";

/** Las sesiones de las cuatro cuentas de prueba (e2e.md § 3) . */
const S = { supervisor: null, operador: null, operadorId: null, laureles: null, doctor: null };

const codigo = (r) => r.json?.error?.code ?? null;
const mensaje = (r) => r.json?.error?.message ?? null;
const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;
const prohibido = (r) => r.status === 403 && codigo(r) === "forbidden";

// ---------------------------------------------------------------------------
// Ayudantes propios del guion (e2e.md § 2)
// ---------------------------------------------------------------------------

const personas = new Map();
/** Un contacto creado a mano, sin chat. Con el mismo `n`, en la misma corrida, es la misma persona. */
async function personaSinChat(n, sesion = sesionDelPropietario()) {
  if (personas.has(n)) return personas.get(n);
  const nombre = `Persona ${CORRIDA}-${n}`;
  const telefono = `57301${CORRIDA}${n}`;
  const r = await api("/api/contacts", { method: "POST", body: { name: nombre, phone: telefono } }, sesion);
  if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${r.status} ${JSON.stringify(r.json)}`);
  const persona = { contactId: r.json.contact.id, nombre, telefono };
  personas.set(n, persona);
  return persona;
}
/** La persona de Laureles: el operador y el supervisor de Poblado no la ven. */
const personaDeLaureles = () => personaSinChat(10, S.laureles);

function agendar(sesion, { contactId, dia, hora, servicio = C.srv.valoracion, profesional, sala, ...resto }) {
  return api(
    "/api/bookings",
    {
      method: "POST",
      body: { kind: "session", contactId, startUtc: utcDe(dia, hora), servicioId: servicio, profesionalId: profesional, salaId: sala, ...resto },
    },
    sesion
  );
}

/** `agendar` cuando la cita es un dato de la sección y no lo que se prueba: devuelve su id o lanza. */
async function citaDePrueba(sesion, datos) {
  const r = await agendar(sesion, datos);
  if (r.status !== 201) throw new Error(`no se agendó la cita de prueba (${datos.dia} ${datos.hora}): ${visto(r)}`);
  return r.json.booking.id;
}

const cita = async (id) =>
  id
    ? ((await sql`SELECT sala_id, profesional_id, sede_id, conversation_id, status,
      to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS scheduled_at FROM booking WHERE id = ${id}`)[0] ?? null)
    : null;
const citasDe = async (contactId) =>
  (await sql`SELECT count(*)::int AS n FROM booking WHERE contact_id = ${contactId} AND status <> 'cancelada'`)[0].n;

const cambiar = (sesion, id, cuerpo) => api(`/api/bookings/${id}`, { method: "PATCH", body: cuerpo }, sesion);

/**
 * El operador no puede tomar un chat de su sede (`operar.ts`: solo quien asigna, o recepción en su línea): se conecta
 * y el propietario se lo asigna, como en e2e-profesionales-gestion. Devuelve cómo dejarlo todo como estaba.
 */
async function darElChatAlOperador(conversationId) {
  const sessionId = randomUUID();
  const presencia = (accion) => api("/api/presencia", { method: "PUT", body: { sessionId, accion } }, S.operador);
  await presencia("conectar");
  let asignado;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    asignado = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asignar", memberId: S.operadorId, version: hilo?.trabajo?.version ?? 0 },
    });
    if (asignado.status !== 409) break;
    await sleep(300);
  }
  if (asignado.status !== 200) throw new Error(`no se le asignó el chat al operador: ${visto(asignado)}`);
  return async () => {
    // Con un chat a su cargo no puede salir del turno: antes los recupera el propietario. Mientras estuvo conectado, el
    // reparto le pudo dar también los que esperaban en la cola (los de una corrida anterior).
    let sale;
    for (let intento = 0; intento < 5; intento++) {
      const suyos = await sql`SELECT conversation_id AS id FROM trabajo_conversacion WHERE member_id = ${S.operadorId}`;
      for (const { id } of suyos) await asumir(id);
      sale = await presencia("desconectar");
      if (sale.status !== 409) break;
      await sleep(500);
    }
    if (sale.status !== 200) throw new Error(`el operador no salió del turno: ${visto(sale)}`);
  };
}

const consulta = (campos) =>
  new URLSearchParams(Object.entries(campos).filter(([, v]) => v !== undefined && v !== null)).toString();
const opciones = (sesion, { dia, hora, servicio = C.srv.valoracion, profesional, sala, contactId }) =>
  api(
    `/api/agenda/opciones-de-hora?${consulta({ startUtc: utcDe(dia, hora), servicioId: servicio, profesionalId: profesional, salaId: sala, contactId })}`,
    {},
    sesion
  );
const ocupacion = (sesion, from, to) => api(`/api/agenda/ocupacion?${consulta({ from, to })}`, {}, sesion);
const listaDeCitas = async (sesion) => (await api(`/api/bookings?from=${LUN}&to=${SAB}`, {}, sesion)).json ?? {};

// ---------------------------------------------------------------------------
// permisos
// ---------------------------------------------------------------------------

async function seccionPermisos() {
  console.log("== permisos ==");
  const p0 = await personaSinChat(0);
  const pL = await personaDeLaureles();
  const { ruiz, gomez } = C.prof;
  const { c1, c2, l1 } = C.salas;

  const delOperador = await agendar(S.operador, { contactId: p0.contactId, dia: LUN, hora: "09:00", profesional: ruiz, sala: c2 });
  const fila = await cita(delOperador.json?.booking?.id);
  ok(
    "P1 el operador agenda a una persona sin chat en un consultorio de su sede",
    delOperador.status === 201 && fila?.sala_id === c2 && fila?.profesional_id === ruiz &&
      fila?.sede_id === C.sedes.poblado && fila?.conversation_id === null,
    `${visto(delOperador)} ${JSON.stringify(fila)}`
  );
  const delSupervisor = await agendar(S.supervisor, { contactId: p0.contactId, dia: LUN, hora: "10:00", profesional: ruiz, sala: c1 });
  ok("P1 el supervisor agenda igual", delSupervisor.status === 201, visto(delSupervisor));
  const delPropietario = await agendar(sesionDelPropietario(), { contactId: p0.contactId, dia: MAR, hora: "09:00", profesional: gomez, sala: l1 });
  const enLaureles = await cita(delPropietario.json?.booking?.id);
  ok(
    "P1 el propietario agenda en cualquier sede",
    delPropietario.status === 201 && enLaureles?.sede_id === C.sedes.laureles,
    `${visto(delPropietario)} ${JSON.stringify(enLaureles)}`
  );

  const antes = await citasDe(p0.contactId);
  const otraSede = await agendar(S.operador, { contactId: p0.contactId, dia: MAR, hora: "10:00", profesional: gomez, sala: l1 });
  ok(
    "P2 el operador no agenda en un consultorio de otra sede",
    prohibido(otraSede) && (await citasDe(p0.contactId)) === antes,
    visto(otraSede)
  );
  const invisible = await agendar(S.operador, { contactId: pL.contactId, dia: LUN, hora: "11:00", profesional: ruiz, sala: c1 });
  ok(
    "P2 una persona que el operador no ve es 404",
    invisible.status === 404 && (await citasDe(pL.contactId)) === 0,
    visto(invisible)
  );
  const sinSala = await agendar(S.operador, { contactId: p0.contactId, dia: LUN, hora: "11:00" });
  ok("P1 sin consultorio pedido el operador sigue con la regla de hoy", sinSala.status === 404, visto(sinSala)); // [ya pasa]

  const h = await pacienteNuevo(0);
  const soltar = await darElChatAlOperador(h.conversationId);
  try {
    const desdeElChat = await agendar(S.operador, { contactId: h.contactId, dia: LUN, hora: "11:30", conversationId: h.conversationId });
    const delChat = await cita(desdeElChat.json?.booking?.id);
    ok(
      "P6 agendar desde el chat responde como antes", // [ya pasa]
      desdeElChat.status === 201 && delChat?.conversation_id === h.conversationId,
      `${visto(desdeElChat)} ${JSON.stringify(delChat)}`
    );
  } finally {
    await soltar();
  }

  const suya = [await ocupacion(S.doctor, LUN, SAB), await opciones(S.doctor, { dia: LUN, hora: "09:00" })];
  ok("P3 la cuenta del doctor recibe 403 en las dos rutas nuevas", suya.every((r) => r.status === 403), suya.map(visto).join(" · "));
}

// ---------------------------------------------------------------------------
// sala
// ---------------------------------------------------------------------------

async function seccionSala() {
  console.log("== sala ==");
  const yo = sesionDelPropietario();
  const { contactId } = await personaSinChat(2);
  const otra = await personaSinChat(3);
  const { ruiz, gomez } = C.prof;
  const { c1, c2 } = C.salas;

  const pedida = await agendar(yo, { contactId, dia: MIE, hora: "09:00", profesional: ruiz, sala: c2 });
  const fila = await cita(pedida.json?.booking?.id);
  ok(
    "G8 la cita queda en el consultorio pedido y no en el sugerido",
    pedida.status === 201 && fila?.sala_id === c2,
    `${visto(pedida)} ${JSON.stringify(fila)}`
  );

  let antes = await citasDe(contactId);
  const ocupada = await agendar(yo, { contactId, dia: MIE, hora: "09:00", profesional: gomez, sala: c2 });
  ok(
    "R1 un consultorio ocupado no se asigna",
    ocupada.status === 409 && codigo(ocupada) === "slot_taken" && mensaje(ocupada) === SALA_NO_SE_PUEDE && (await citasDe(contactId)) === antes,
    visto(ocupada)
  );
  const enLimpieza = await agendar(yo, { contactId, dia: MIE, hora: "09:30", profesional: gomez, sala: c2 });
  ok("R1 la limpieza del consultorio cuenta", enLimpieza.status === 409 && codigo(enLimpieza) === "slot_taken", visto(enLimpieza));
  const enElOtro = await agendar(yo, { contactId, dia: MIE, hora: "09:30", profesional: gomez, sala: c1 });
  ok("R1 el mismo doctor a la misma hora cabe en el otro consultorio", enElOtro.status === 201, visto(enElOtro));

  antes = await citasDe(contactId);
  const deOtraSede = await agendar(yo, { contactId, dia: MAR, hora: "09:00", profesional: gomez, sala: c1 });
  ok(
    "R1 un consultorio de otra sede que la del doctor no se asigna",
    deOtraSede.status === 409 && codigo(deOtraSede) === "slot_taken" && (await citasDe(contactId)) === antes,
    visto(deOtraSede)
  );
  const fantasma = await agendar(yo, { contactId, dia: MIE, hora: "11:00", profesional: ruiz, sala: "sala_que_no_existe" });
  ok("G8 una sala que no existe es 422", fantasma.status === 422 && codigo(fantasma) === "invalid_body", visto(fantasma));

  await api("/api/bookings"); // la ruta ya compilada: las dos reservas salen a la vez
  const dos = await Promise.all([
    agendar(yo, { contactId, dia: VIE, hora: "10:00", profesional: ruiz, sala: c1 }),
    agendar(yo, { contactId: otra.contactId, dia: VIE, hora: "10:00", profesional: gomez, sala: c1 }),
  ]);
  const enC1 = (await sql`SELECT count(*)::int AS n FROM booking
    WHERE sala_id = ${c1} AND status = 'agendada' AND scheduled_at = ${utcDe(VIE, "10:00")}`)[0].n;
  ok(
    "R3 dos reservas a la vez del mismo consultorio dejan una",
    dos.filter((r) => r.status === 201).length === 1 && dos.filter((r) => r.status === 409 && codigo(r) === "slot_taken").length === 1 && enC1 === 1,
    `${dos.map(visto).join(" · ")} en C1=${enC1}`
  );
}

// ---------------------------------------------------------------------------
// opciones
// ---------------------------------------------------------------------------

/** Horas de un doctor en fechas sueltas (078), con consultorio fijo; devuelve los ids para quitarlas. */
async function fechaSuelta(sesion, { profesional, dia, inicio, fin, sede, sala }) {
  const r = await api("/api/agenda/disponibilidad/fechas", {
    method: "POST",
    body: { profesionalId: profesional, clase: "atiende", dias: [dia], rangos: [{ inicio, fin }], sedeId: sede, ...(sala ? { salaId: sala } : {}) },
  }, sesion);
  if (r.status !== 200 || r.json?.estado !== "aplicado") throw new Error(`no se guardó la fecha suelta: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.creadas.map((f) => f.id);
}
const quitarFechaSuelta = (sesion, profesional, ids) =>
  api("/api/agenda/disponibilidad/fechas/quitar", { method: "POST", body: { profesionalId: profesional, alcance: "dia", ids } }, sesion);

async function seccionOpciones() {
  console.log("== opciones ==");
  const yo = sesionDelPropietario();
  const { ruiz, gomez, perez } = C.prof;
  const { c1, c2, l1 } = C.salas;
  const doctor = (r, id) => (r.json?.profesionales ?? []).find((p) => p.id === id) ?? {};
  const sala = (r, id) => (r.json?.salas ?? []).find((s) => s.id === id) ?? {};
  const motivo = (x) => x.motivo?.codigo ?? null;
  const resumida = (r) =>
    `${r.status} hora=${JSON.stringify(r.json?.hora?.problema ?? null)} doctores=${JSON.stringify((r.json?.profesionales ?? []).map((p) => [p.nombre, p.puede, p.sugerido, p.motivo]))} salas=${JSON.stringify((r.json?.salas ?? []).map((x) => [x.nombre, x.puede, x.sugerida, x.motivo]))} sugerencia=${JSON.stringify(r.json?.sugerencia ?? null)}`;
  await citaDePrueba(yo, { contactId: (await personaSinChat(4)).contactId, dia: LUN, hora: "10:00", profesional: ruiz, sala: c1 });

  const orto = await opciones(S.operador, { dia: LUN, hora: "09:00", servicio: C.srv.ortodoncia });
  ok(
    "G5 el doctor que no hace el tipo lo dice",
    [ruiz, gomez].every((id) => doctor(orto, id).puede === false && motivo(doctor(orto, id)) === "no_hace_el_tipo") &&
      orto.json?.hora?.problema?.codigo === "nadie_puede",
    resumida(orto)
  );
  const nueve = await opciones(S.operador, { dia: LUN, hora: "09:00" });
  ok("G5 el que no trabaja ese día lo dice", motivo(doctor(nueve, perez)) === "no_atiende_ese_dia", resumida(nueve));
  const trece = await opciones(S.operador, { dia: LUN, hora: "13:00" });
  const tramos = (id) => JSON.stringify((doctor(trece, id).motivo?.ventanas ?? []).map((v) => `${v.desde}-${v.hasta}`));
  ok(
    "G5 fuera de su horario trae sus tramos",
    motivo(doctor(trece, ruiz)) === "fuera_de_horario" && tramos(ruiz) === '["08:00-12:00","14:00-18:00"]' &&
      motivo(doctor(trece, gomez)) === "fuera_de_horario" && tramos(gomez) === '["08:00-13:00"]',
    resumida(trece)
  );
  const diez = await opciones(S.operador, { dia: LUN, hora: "10:00" });
  const ocupada = doctor(diez, ruiz).motivo;
  ok(
    "G5 el doctor ocupado trae de cuándo a cuándo",
    ocupada?.codigo === "ocupado" && ocupada.desde === "10:00" && ocupada.hasta === "10:30" && doctor(diez, gomez).puede === true,
    resumida(diez)
  );
  ok(
    "G5 llega sugerido el que el motor ofrecería",
    doctor(nueve, ruiz).sugerido === true && doctor(nueve, gomez).puede === true && doctor(nueve, gomez).sugerido === false &&
      (nueve.json?.profesionales ?? []).filter((p) => p.sugerido).length === 1,
    resumida(nueve)
  );
  ok(
    "G12 las opciones dicen por qué se sugiere al doctor",
    nueve.json?.sugerencia?.motivo === "orden" && nueve.json?.sugerencia?.origen === null,
    resumida(nueve)
  );
  const sabado = await opciones(yo, { dia: SAB, hora: "09:00", servicio: C.srv.ortodoncia });
  ok(
    "G12 con un solo doctor que atiende el tipo el motivo es unico",
    doctor(sabado, perez).sugerido === true && sabado.json?.sugerencia?.motivo === "unico",
    resumida(sabado)
  );
  ok(
    "G6 llega sugerido el consultorio que el motor asignaría",
    sala(nueve, c1).sugerida === true && sala(nueve, c2).puede === true && sala(nueve, c2).sugerida === false,
    resumida(nueve)
  );
  const conGomez = await opciones(S.operador, { dia: LUN, hora: "10:00", profesional: gomez });
  const deC1 = sala(conGomez, c1).motivo;
  ok(
    "G6 el consultorio ocupado trae hasta cuándo, con la limpieza",
    deC1?.codigo === "ocupada" && deC1.desde === "10:00" && deC1.hasta === "10:40" &&
      sala(conGomez, c2).puede === true && sala(conGomez, c2).sugerida === true,
    resumida(conGomez)
  );
  const martes = await opciones(yo, { dia: MAR, hora: "09:00", profesional: gomez });
  ok(
    "G6 el consultorio de otra sede dice dónde atiende el doctor",
    motivo(sala(martes, c1)) === "otra_sede" && sala(martes, c1).motivo.sede === "Laureles" && sala(martes, l1).puede === true,
    resumida(martes)
  );
  const enC1 = await opciones(yo, { dia: MAR, hora: "09:00", sala: c1 });
  ok(
    "G5 con un consultorio de otra sede el doctor dice dónde atiende",
    motivo(doctor(enC1, gomez)) === "otra_sede" && doctor(enC1, gomez).motivo.sede === "Laureles" && doctor(enC1, ruiz).puede === true,
    resumida(enC1)
  );

  const ayer = await opciones(S.operador, { dia: sumarDias(hoyEnBogota(), -1), hora: "09:00" });
  const doctoresDeAyer = ayer.json?.profesionales ?? [];
  ok(
    "G7 una hora pasada lo dice",
    ayer.json?.hora?.problema?.codigo === "ya_paso" && doctoresDeAyer.length > 0 && doctoresDeAyer.every((p) => !p.puede),
    resumida(ayer)
  );
  ok("G12 sin doctor sugerido no hay sugerencia", !doctoresDeAyer.some((p) => p.sugerido) && ayer.json?.sugerencia === null, resumida(ayer));
  const fueraDePaso = await opciones(S.operador, { dia: LUN, hora: "09:10" });
  ok("G7 una hora fuera del paso lo dice", fueraDePaso.json?.hora?.problema?.codigo === "fuera_de_paso", resumida(fueraDePaso));
  const cerrado = await opciones(S.operador, { dia: LUN, hora: "19:00" });
  ok("G7 con el negocio cerrado lo dice", cerrado.json?.hora?.problema?.codigo === "cerrado", resumida(cerrado));
  const sonrisa = await opciones(S.operador, { dia: LUN, hora: "09:00", servicio: C.srv.sonrisa });
  ok("G4 la hora dice cuándo termina", sonrisa.json?.hora?.termina === "10:00", JSON.stringify(sonrisa.json?.hora ?? null));
  const todas = await opciones(yo, { dia: LUN, hora: "09:00" });
  const ids = (r) => (r.json?.salas ?? []).map((x) => x.id);
  ok(
    "P2 las opciones listan solo los consultorios de mis sedes",
    ids(nueve).length > 0 && ids(nueve).every((id) => id === c1 || id === c2) && ids(todas).includes(l1),
    `operador=${ids(nueve).length} propietario=${ids(todas).length}`
  );
  const sinTipo = await opciones(S.operador, { dia: LUN, hora: "09:00", servicio: "srv_que_no_existe" });
  ok("G4 un tipo que no existe es 422", sinTipo.status === 422 && codigo(sinTipo) === "invalid_body", visto(sinTipo));

  const fechas = await fechaSuelta(yo, { profesional: perez, dia: JUE, inicio: "09:00", fin: "11:00", sede: C.sedes.poblado, sala: c2 });
  try {
    const conPerez = await opciones(yo, { dia: JUE, hora: "09:00", profesional: perez });
    ok(
      "G6 el consultorio fijo de una fecha suelta manda",
      sala(conPerez, c2).puede === true && sala(conPerez, c2).sugerida === true && sala(conPerez, c1).puede === false &&
        motivo(sala(conPerez, c1)) === "fijada" && sala(conPerez, c1).motivo.sala === "Consultorio 2",
      resumida(conPerez)
    );
    const conRuiz = await opciones(yo, { dia: JUE, hora: "09:00", profesional: ruiz });
    const reserva = sala(conRuiz, c2).motivo;
    ok(
      "G6 un consultorio con reserva no sirve para otro doctor",
      sala(conRuiz, c2).puede === false && reserva?.codigo === "reservada" && reserva.desde === "09:00" && reserva.hasta === "11:00" &&
        sala(conRuiz, c1).puede === true,
      resumida(conRuiz)
    );
    const p1 = await personaSinChat(1);
    const enOtra = await agendar(yo, { contactId: p1.contactId, dia: JUE, hora: "09:30", profesional: perez, sala: c1 });
    ok(
      "R1 pedir otro consultorio que el fijo no se asigna",
      enOtra.status === 409 && codigo(enOtra) === "slot_taken" && mensaje(enOtra) === SALA_NO_SE_PUEDE && (await citasDe(p1.contactId)) === 0,
      visto(enOtra)
    );
  } finally {
    await quitarFechaSuelta(yo, perez, fechas);
  }

  const posible = await opciones(S.operador, { dia: LUN, hora: "11:00", profesional: gomez, sala: c2 });
  const confirmada = await agendar(S.operador, { contactId: (await personaSinChat(1)).contactId, dia: LUN, hora: "11:00", profesional: gomez, sala: c2 });
  const fila = await cita(confirmada.json?.booking?.id);
  ok(
    "R2 lo que las opciones dan por posible se confirma",
    doctor(posible, gomez).puede === true && sala(posible, c2).puede === true && confirmada.status === 201 &&
      fila?.sala_id === c2 && fila?.profesional_id === gomez,
    `${resumida(posible)} ${visto(confirmada)} ${JSON.stringify(fila)}`
  );
}

// ---------------------------------------------------------------------------
// ocupacion
// ---------------------------------------------------------------------------

async function seccionOcupacion() {
  console.log("== ocupacion ==");
  const yo = sesionDelPropietario();
  const { ruiz, gomez, perez } = C.prof;
  const { c1, c2, l1 } = C.salas;
  const p5 = await personaSinChat(5);
  const pL = await personaDeLaureles();
  const K = await citaDePrueba(yo, { contactId: p5.contactId, dia: LUN, hora: "10:00", profesional: ruiz, sala: c1 });
  const K2 = await citaDePrueba(yo, { contactId: pL.contactId, dia: MAR, hora: "09:00", profesional: gomez, sala: l1 });

  /** «dia inicio-fin sede» de cada ventana de un doctor. */
  const ventanasDe = (r, id) => (r.json?.ventanas ?? []).filter((v) => v.profesionalId === id);
  const enTexto = (lista) => JSON.stringify(lista.map((v) => `${v.dia} ${v.inicio}-${v.fin} ${v.sedeId}`));
  const tiene = (lista, dia, desde, hasta) =>
    (lista ?? []).some((i) => i.startUtc === utcDe(dia, desde) && i.endUtc === utcDe(dia, hasta));

  const r = await ocupacion(yo, LUN, SAB);
  const { poblado, laureles } = C.sedes;
  ok(
    "L1 trae las ventanas por fecha de cada doctor",
    enTexto(ventanasDe(r, ruiz).filter((v) => v.dia === LUN)) === JSON.stringify([`${LUN} 08:00-12:00 ${poblado}`, `${LUN} 14:00-18:00 ${poblado}`]) &&
      enTexto(ventanasDe(r, gomez).filter((v) => v.dia === MAR)) === JSON.stringify([`${MAR} 09:00-17:00 ${laureles}`]) &&
      enTexto(ventanasDe(r, perez)) === JSON.stringify([`${SAB} 08:00-12:00 ${poblado}`]),
    `${r.status} ${JSON.stringify(r.json?.ventanas ?? r.json)}`
  );
  const ocupado = r.json?.ocupado ?? {};
  ok(
    "L2 una cita ocupa a su doctor y a su consultorio con la limpieza",
    tiene(ocupado.profesionales?.[ruiz], LUN, "10:00", "10:30") && tiene(ocupado.salas?.[c1], LUN, "10:00", "10:40"),
    JSON.stringify(ocupado)
  );
  const texto = JSON.stringify(r.json);
  ok(
    "L2 la ocupación no lleva datos de nadie",
    r.status === 200 && [K, p5.nombre, p5.telefono, "Valoración"].every((dato) => !texto.includes(dato)),
    `${r.status} ${texto.length} caracteres`
  );

  const suya = await ocupacion(S.operador, LUN, SAB);
  ok(
    "L2 el operador recibe solo lo de sus sedes",
    suya.status === 200 && !(l1 in (suya.json?.ocupado?.salas ?? { [l1]: 1 })) && !(suya.json?.ventanas ?? []).some((v) => v.sedeId === laureles) &&
      ventanasDe(suya, gomez).some((v) => v.sedeId === poblado),
    `${suya.status} ${enTexto(ventanasDe(suya, gomez))} salas=${Object.keys(suya.json?.ocupado?.salas ?? {})}`
  );
  const citas = (await listaDeCitas(S.operador)).bookings ?? [];
  ok(
    "L2 lo ocupado de un doctor en otra sede le llega al operador sin datos de la cita",
    tiene(suya.json?.ocupado?.profesionales?.[gomez], MAR, "09:00", "09:30") && !JSON.stringify(suya.json).includes(K2) &&
      citas.length > 0 && !citas.some((b) => b.id === K2),
    `${JSON.stringify(suya.json?.ocupado?.profesionales?.[gomez] ?? null)} citas=${citas.length}`
  );

  const bloqueo = await api("/api/bookings", { method: "POST", body: { kind: "block", startUtc: utcDe(LUN, "17:00"), durationMinutes: 60 } });
  const conBloqueo = await ocupacion(yo, LUN, SAB);
  ok(
    "L2 un bloqueo general sale en cierres",
    bloqueo.status === 201 && tiene(conBloqueo.json?.ocupado?.cierres, LUN, "17:00", "18:00"),
    `${visto(bloqueo)} ${JSON.stringify(conBloqueo.json?.ocupado?.cierres ?? null)}`
  );
  const cancelar = await cambiar(yo, K, { action: "cancel", aviso: "ninguno" });
  const sinK = (await ocupacion(yo, LUN, SAB)).json?.ocupado;
  ok(
    "L2 una cita cancelada deja de ocupar",
    cancelar.status === 200 && Boolean(sinK) && !tiene(sinK.profesionales?.[ruiz], LUN, "10:00", "10:30") && !tiene(sinK.salas?.[c1], LUN, "10:00", "10:40"),
    `${visto(cancelar)} ${JSON.stringify(sinK ?? null)}`
  );
  const ausencia = await api("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: ruiz, desdeUtc: utcDe(MAR, "08:00"), hastaUtc: utcDe(MAR, "12:00"), motivo: "080" },
  });
  const conAusencia = await ocupacion(yo, LUN, SAB);
  ok(
    "V5 la ausencia de un doctor cuenta",
    ausencia.status === 200 && conAusencia.status === 200 &&
      (tiene(conAusencia.json?.ocupado?.profesionales?.[ruiz], MAR, "08:00", "12:00") ||
        !ventanasDe(conAusencia, ruiz).some((v) => v.dia === MAR && v.inicio < "12:00")),
    `${visto(ausencia)} ${JSON.stringify(conAusencia.json?.ocupado?.profesionales?.[ruiz] ?? null)}`
  );

  const fechas = await fechaSuelta(yo, { profesional: perez, dia: MIE, inicio: "09:00", fin: "11:00", sede: poblado, sala: c2 });
  try {
    const conFecha = await ocupacion(yo, LUN, SAB);
    const suelta = ventanasDe(conFecha, perez).find((v) => v.dia === MIE);
    const deRuiz = ventanasDe(conFecha, ruiz).filter((v) => v.dia === MIE);
    ok(
      "V5 una fecha suelta abre una ventana fuera del horario semanal",
      suelta?.inicio === "09:00" && suelta?.fin === "11:00" && suelta?.salaId === c2 && deRuiz.length > 0 && deRuiz.every((v) => v.salaId === null),
      `${JSON.stringify(suelta ?? null)} ${JSON.stringify(deRuiz)}`
    );
  } finally {
    await quitarFechaSuelta(yo, perez, fechas);
  }

  const guardados = (await api("/api/agenda/festivos")).json?.festivos ?? [];
  const lista = guardados.map(({ fecha, nombre }) => ({ fecha, nombre }));
  const jueves = async () => enTexto(((await ocupacion(yo, LUN, SAB)).json?.ventanas ?? []).filter((v) => v.dia === JUE));
  try {
    const antes = await jueves();
    const puesto = await api("/api/agenda/festivos", { method: "PUT", body: { festivos: [...lista, { fecha: JUE, nombre: "Festivo de prueba" }] } });
    ok("V5 un festivo no cierra el día", puesto.status === 200 && antes !== "[]" && (await jueves()) === antes, `${visto(puesto)} ${antes}`);
  } finally {
    await api("/api/agenda/festivos", { method: "PUT", body: { festivos: lista } });
  }

  const larga = await ocupacion(yo, LUN, sumarDias(LUN, 40));
  ok("L2 más de 31 días es 422", larga.status === 422 && codigo(larga) === "invalid_body", visto(larga));
  const malEscrita = await ocupacion(yo, "ayer", SAB);
  ok("L2 las fechas mal escritas son 422", malEscrita.status === 422 && codigo(malEscrita) === "invalid_body", visto(malEscrita));
}

// ---------------------------------------------------------------------------
// mensajes
// ---------------------------------------------------------------------------

const RECORDATORIOS = "/api/calendar/recordatorios";
let plantillaDeRecordatorio = null;

/** Enciende un recordatorio de un día con plantilla aprobada; devuelve cómo dejarlo igual que antes. */
async function encenderRecordatorios() {
  const { activos, minutos, plantillaRecordatorioId, variablesRecordatorio } = (await api(RECORDATORIOS)).json.ajustes;
  if (!plantillaDeRecordatorio) {
    plantillaDeRecordatorio = await crearPlantilla("rec_080", "Tu cita es el {{1}}. Te esperamos.");
    if (!(await aprobar(plantillaDeRecordatorio.name))) throw new Error("no se aprobó la plantilla del recordatorio");
  }
  const r = await api(RECORDATORIOS, {
    method: "PUT",
    body: { activos: true, minutos: [1440], plantillaRecordatorioId: plantillaDeRecordatorio.id, variablesRecordatorio: ["fecha"] },
  });
  if (r.status !== 200) throw new Error(`no se encendieron los recordatorios: ${visto(r)}`);
  return async () => {
    await api(RECORDATORIOS, { method: "PUT", body: { activos: false } });
    await api(RECORDATORIOS, { method: "PUT", body: { activos, minutos, plantillaRecordatorioId, variablesRecordatorio } });
  };
}

async function seccionMensajes() {
  console.log("== mensajes ==");
  const yo = sesionDelPropietario();
  const { ruiz } = C.prof;
  const { c1 } = C.salas;
  const p6 = await personaSinChat(6);
  const c = await pacienteNuevo(1);
  const impedimento = async (sesion, contactId) => (await opciones(sesion, { dia: LUN, hora: "09:00", contactId })).json?.mensajes;

  const sinChat = await impedimento(S.supervisor, p6.contactId);
  ok("M2 las opciones dicen sin_conversacion para una persona sin chat", sinChat?.impedimento === "sin_conversacion", JSON.stringify(sinChat));
  const conChat = await impedimento(S.supervisor, c.contactId);
  ok("M2 para una persona con chat de WhatsApp no hay impedimento", conChat?.impedimento === null, JSON.stringify(conChat));
  try {
    await sql`UPDATE contact SET sin_recordatorios = true WHERE id = ${c.contactId}`;
    const noQuiere = await impedimento(S.supervisor, c.contactId);
    ok("M2 quien pidió no recibir recordatorios lo dice", noQuiere?.impedimento === "contacto_sin_recordatorios", JSON.stringify(noQuiere));
  } finally {
    await sql`UPDATE contact SET sin_recordatorios = false WHERE id = ${c.contactId}`;
  }
  const ajena = await impedimento(S.operador, (await personaDeLaureles()).contactId);
  ok("M2 una persona que el actor no ve no trae mensajes", ajena === null, JSON.stringify(ajena));

  const antes = (await outbox()).length;
  const unida = await agendar(S.supervisor, { contactId: c.contactId, dia: JUE, hora: "09:00", profesional: ruiz, sala: c1 });
  const filaUnida = await cita(unida.json?.booking?.id);
  ok(
    "M3 la cita de una persona con chat queda unida a su chat",
    unida.status === 201 && filaUnida?.conversation_id === c.conversationId,
    `${visto(unida)} ${JSON.stringify(filaUnida)}`
  );
  await sleep(3000);
  const despues = (await outbox()).length;
  ok("AO3 agendar desde la semana no envía nada en 3 s", despues === antes, `${antes}→${despues}`);

  const futura = await citaDePrueba(yo, { contactId: p6.contactId, dia: JUE, hora: "10:00", profesional: ruiz, sala: c1 });
  const cancelada = await citaDePrueba(yo, { contactId: p6.contactId, dia: JUE, hora: "11:00", profesional: ruiz, sala: c1 });
  await cambiar(yo, cancelada, { action: "cancel", aviso: "ninguno" });
  const nacioSinChat = (await cita(futura))?.conversation_id === null;
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    timeout: 180000,
    body: { phoneNumberId: PN, from: p6.telefono, name: p6.nombre, text: "Hola (080)", waMessageId: `wamid.e2e.080.${p6.telefono}` },
  });
  const chatDe = async (contactId) =>
    (await sql`SELECT id FROM conversation WHERE contact_id = ${contactId} AND is_test = false`)[0]?.id ?? null;
  const seUnio = await until(async () => {
    const chat = await chatDe(p6.contactId);
    return chat !== null && (await cita(futura)).conversation_id === chat;
  });
  ok(
    "M4 cuando la persona escribe, su cita futura se une al chat",
    nacioSinChat && Boolean(seUnio),
    `chat=${await chatDe(p6.contactId)} cita=${JSON.stringify(await cita(futura))}`
  );
  const filaCancelada = await cita(cancelada);
  ok("M4 una cita cancelada no se une", filaCancelada?.status === "cancelada" && filaCancelada?.conversation_id === null, JSON.stringify(filaCancelada));

  const p7 = await personaSinChat(7);
  const deP7 = await citaDePrueba(yo, { contactId: p7.contactId, dia: VIE, hora: "09:00", profesional: ruiz, sala: c1 });
  const abrir = await crearPlantilla("abrir_080", "Hola, te escribimos de la clínica.");
  if (!(await aprobar(abrir.name))) throw new Error("no se aprobó la plantilla para abrir el chat");
  const abierto = await api(`/api/contacts/${p7.contactId}/start-conversation`, { method: "POST", body: { templateId: abrir.id } });
  const chat = abierto.json?.conversationId ?? null;
  ok(
    "M4 abrir el chat con una plantilla también une",
    abierto.status < 300 && chat !== null && Boolean(await until(async () => (await cita(deP7)).conversation_id === chat)),
    `${visto(abierto)} chat=${chat} cita=${JSON.stringify(await cita(deP7))}`
  );

  const p8 = await personaSinChat(8);
  const deP8 = await citaDePrueba(yo, { contactId: p8.contactId, dia: VIE, hora: "10:00", profesional: ruiz, sala: c1 });
  const dejarComoEstaba = await encenderRecordatorios();
  try {
    const { booking } = (await api(`/api/bookings/${deP8}`)).json ?? {};
    ok(
      "M5 el detalle de una cita sin chat dice que no hay conversación", // [ya pasa]
      booking?.recordatoriosActivos === true &&
        (booking?.envios ?? []).some((e) => e.tipo === "recordatorio" && e.estado === "no_se_enviara" && e.motivo === "sin_conversacion") &&
        booking?.avisos?.cancelacion?.disponible === false,
      JSON.stringify({ activos: booking?.recordatoriosActivos, envios: booking?.envios, avisos: booking?.avisos })
    );
  } finally {
    await dejarComoEstaba();
  }
}

// ---------------------------------------------------------------------------
// gestion
// ---------------------------------------------------------------------------

async function seccionGestion() {
  console.log("== gestion ==");
  const yo = sesionDelPropietario();
  const p9 = await personaSinChat(9);
  const pL = await personaDeLaureles();
  const { ruiz, gomez } = C.prof;
  const { c1, c2, l1 } = C.salas;
  const marcadas = [];
  try {
    const A = await citaDePrueba(yo, { contactId: p9.contactId, dia: LUN, hora: "14:00", profesional: ruiz, sala: c1 });
    const A2 = await citaDePrueba(yo, { contactId: p9.contactId, dia: LUN, hora: "16:00", profesional: ruiz, sala: c1 });
    const B = await citaDePrueba(yo, { contactId: p9.contactId, dia: MAR, hora: "09:00", profesional: gomez, sala: l1 });
    const c = await pacienteNuevo(2);
    const conChat = await citaDePrueba(S.supervisor, { contactId: c.contactId, dia: JUE, hora: "09:00", profesional: ruiz, sala: c1 });
    const Z2 = await citaDePrueba(yo, { contactId: pL.contactId, dia: LUN, hora: "17:00", profesional: ruiz, sala: c1 });
    const B2 = await citaDePrueba(yo, { contactId: pL.contactId, dia: MAR, hora: "10:00", profesional: gomez, sala: l1 });
    marcadas.push(A2, Z2);

    const lista = (await listaDeCitas(S.operador)).bookings ?? [];
    const en = (id) => lista.find((b) => b.id === id);
    ok(
      "P4 puedoGestionar es verdadero en la cita sin chat de mi sede",
      en(A)?.puedoGestionar === true && en(conChat)?.puedoGestionar === false,
      `A=${en(A)?.puedoGestionar} C=${en(conChat)?.puedoGestionar}`
    );
    const reasignables = await api(`/api/bookings/${A}/opciones`, {}, S.operador);
    ok("P4 las opciones de cambio responden al operador", reasignables.status === 200, visto(reasignables));
    const deSala = await cambiar(S.operador, A, { action: "reassign", salaId: c2, aviso: "ninguno" });
    ok("P4 el operador cambia el consultorio de una cita sin chat", deSala.status === 200 && (await cita(A))?.sala_id === c2, visto(deSala));
    const movida = await cambiar(S.operador, A, { action: "reschedule", startUtc: utcDe(LUN, "15:00"), aviso: "ninguno" });
    ok(
      "P4 el operador mueve una cita sin chat de su sede",
      movida.status === 200 && (await cita(A))?.scheduled_at === utcDe(LUN, "15:00"),
      `${visto(movida)} ${(await cita(A))?.scheduled_at}`
    );
    const cancelada = await cambiar(S.operador, A, { action: "cancel", aviso: "ninguno" });
    ok("P4 el operador cancela una cita sin chat de su sede", cancelada.status === 200 && (await cita(A))?.status === "cancelada", visto(cancelada));

    const deLaureles = await cambiar(S.operador, B, { action: "cancel", aviso: "ninguno" });
    ok("P4 el operador no gestiona una cita sin chat de otra sede", prohibido(deLaureles) && (await cita(B))?.status === "agendada", visto(deLaureles));
    ok(
      "P9 el 403 de una cita sin chat de otra sede no manda a tomar ninguna conversación",
      mensaje(deLaureles) === DE_OTRA_SEDE,
      visto(deLaureles)
    );
    const ajena = await cambiar(S.operador, conChat, { action: "cancel", aviso: "ninguno" });
    ok("P4 el operador no gestiona una cita con chat que no lleva", prohibido(ajena) && (await cita(conChat))?.status === "agendada", visto(ajena)); // [ya pasa]
    ok("P9 el 403 de una cita con chat dice que tome el chat o se lo pida a un supervisor", mensaje(ajena) === SIN_EL_CHAT, visto(ajena));

    const resultadoAjeno = await cambiar(S.operador, B, { action: "status", status: "realizada" });
    ok(
      "P9 marcar el resultado de una cita sin chat de otra sede dice quién puede",
      prohibido(resultadoAjeno) && mensaje(resultadoAjeno) === RESULTADO_DE_OTRA_SEDE && (await cita(B))?.status === "agendada",
      visto(resultadoAjeno)
    );
    const delChat = [];
    for (const sesion of [S.operador, S.supervisor]) delChat.push(await cambiar(sesion, conChat, { action: "status", status: "realizada" }));
    ok(
      "P10 el resultado de una cita con chat sigue siendo de quien lleva el chat", // [ya pasa] el código
      delChat.every((r) => prohibido(r) && mensaje(r) === SIN_LA_CONVERSACION) && (await cita(conChat))?.status === "agendada",
      delChat.map(visto).join(" · ")
    );
    const doctor = await cambiar(S.doctor, A2, { action: "cancel", aviso: "ninguno" });
    ok("P4 la cuenta del doctor no gana nada", [403, 404].includes(doctor.status) && (await cita(A2))?.status === "agendada", visto(doctor)); // [ya pasa]

    const enviosAntes = (await outbox()).length;
    const habitual = async () => (await sql`SELECT profesional_habitual_id AS id FROM contact WHERE id = ${p9.contactId}`)[0]?.id ?? null;
    const etapa = async () => (await sql`SELECT stage_id FROM lead WHERE contact_id = ${p9.contactId}`)[0]?.stage_id ?? null;
    const [habitualAntes, etapaAntes] = [await habitual(), await etapa()];
    const realizada = await cambiar(S.operador, A2, { action: "status", status: "realizada" });
    ok(
      "P10 el operador marca Realizada en una cita sin chat de su sede",
      realizada.status === 200 && realizada.json?.ok === true && (await cita(A2))?.status === "realizada",
      visto(realizada)
    );
    ok(
      "P10 marcar Realizada deja al doctor de la cita como habitual de la persona",
      habitualAntes === null && (await habitual()) === ruiz,
      `antes=${habitualAntes} después=${await habitual()}`
    );
    await sleep(3000);
    const enviosDespues = (await outbox()).length;
    ok(
      "P10 marcar el resultado no envía nada ni mueve la etapa",
      enviosDespues === enviosAntes && etapaAntes !== null && (await etapa()) === etapaAntes,
      `envíos ${enviosAntes}→${enviosDespues} etapa ${etapaAntes}→${await etapa()}`
    );

    const deLaPersonaAjena = en(Z2);
    const detalle = await api(`/api/bookings/${Z2}`, {}, S.operador);
    ok(
      "P7 el operador lee con nombre la cita de su sede de una persona que no ve",
      deLaPersonaAjena?.contact?.name === pL.nombre && deLaPersonaAjena?.puedoGestionar === true && detalle.status === 200,
      `lista=${JSON.stringify(deLaPersonaAjena?.contact ?? null)} detalle=${detalle.status}`
    );
    const enOtraSede = await api(`/api/bookings/${B2}`, {}, S.operador);
    ok("P7 el operador no lee la cita de otra sede de una persona que no ve", !en(B2) && enOtraSede.status === 404, visto(enOtraSede)); // [ya pasa]
    const ficha = await api(`/api/contacts/${pL.contactId}`, {}, S.operador);
    const busqueda = await api(`/api/contacts?q=${encodeURIComponent(pL.nombre)}`, {}, S.operador);
    ok(
      "P8 leer la cita no le abre el contacto", // [ya pasa]
      ficha.status === 404 && busqueda.status === 200 && !(busqueda.json?.contacts ?? []).some((x) => x.id === pL.contactId),
      `ficha=${ficha.status} búsqueda=${busqueda.status}`
    );
    const citasAntes = await citasDe(pL.contactId);
    const leAgenda = await agendar(S.operador, { contactId: pL.contactId, dia: LUN, hora: "17:30", profesional: ruiz, sala: c2 });
    ok("P8 leer la cita no le deja agendarle", leAgenda.status === 404 && citasAntes === 2 && (await citasDe(pL.contactId)) === 2, visto(leAgenda)); // [ya pasa]

    const noAsistio = await cambiar(S.supervisor, Z2, { action: "status", status: "no_show" });
    ok(
      "P10 el supervisor marca No asistió en una cita sin chat de su sede",
      noAsistio.status === 200 && (await cita(Z2))?.status === "no_show",
      visto(noAsistio)
    );
    const delSupervisor = await cambiar(S.supervisor, conChat, { action: "cancel", aviso: "ninguno" });
    ok(
      "P4 el supervisor de la sede sí cancela la cita con chat que no lleva", // [ya pasa]
      delSupervisor.status === 200 && (await cita(conChat))?.status === "cancelada",
      visto(delSupervisor)
    );
  } finally {
    // Una cita «realizada» sigue ocupando doctor y consultorio y `limpiarEstado` no la toca.
    if (marcadas.length > 0) await sql`UPDATE booking SET status = 'cancelada' WHERE id IN ${sql(marcadas)}`;
  }
}

// ---------------------------------------------------------------------------
// hueco
// ---------------------------------------------------------------------------

async function seccionHueco() {
  console.log("== hueco ==");
  const horas = async (extra = {}) => {
    const r = await api(
      `/api/calendar/availability?${consulta({ from: LUN, to: SAB, servicioId: C.srv.valoracion, cualquiera: "1", ...extra })}`,
      {},
      S.operador
    );
    return r.json?.slots ?? [];
  };
  const todas = await horas();
  ok(
    "H2 cada hora de la disponibilidad trae su consultorio",
    todas.length > 0 && todas.every((s) => s.sala?.id && s.sala?.nombre),
    `${todas.length} horas, la primera ${JSON.stringify(todas[0] ?? null)}`
  );
  const enC2 = await horas({ salaId: C.salas.c2 });
  ok(
    "H6 con salaId solo salen horas de ese consultorio",
    enC2.length > 0 && enC2.every((s) => s.sala?.id === C.salas.c2),
    `${enC2.length} horas en ${[...new Set(enC2.map((s) => s.sala?.nombre))]}`
  );
  const deGomez = await horas({ profesionalId: C.prof.gomez });
  ok(
    "H6 con profesionalId solo salen horas de ese doctor", // [ya pasa]
    deGomez.length > 0 && deGomez.every((s) => s.profesional?.id === C.prof.gomez),
    `${deGomez.length} horas de ${[...new Set(deGomez.map((s) => s.profesional?.nombre))]}`
  );
  const h = await pacienteNuevo(3);
  const delCerebro = await cerebro(
    `/api/bot/availability?${consulta({ conversationId: h.conversationId, servicioId: C.srv.valoracion, date: LUN })}`
  );
  const texto = JSON.stringify(delCerebro.json);
  ok(
    "R6 la disponibilidad del cerebro no gana llaves",
    delCerebro.status === 200 && (delCerebro.json?.slots ?? []).length > 0 && !texto.includes('"sala"') && !texto.includes('"salaId"'),
    `${delCerebro.status} ${(delCerebro.json?.slots ?? []).length} horas`
  );
}

// ---------------------------------------------------------------------------
// apagado
// ---------------------------------------------------------------------------

async function seccionApagado() {
  console.log("== apagado ==");
  const yo = sesionDelPropietario();
  const { contactId } = await personaSinChat(11);
  try {
    const apagar = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
    if (apagar.status !== 200) throw new Error(`no se apagó «Agendar por doctor»: ${visto(apagar)}`);
    const nuevas = [await ocupacion(yo, LUN, SAB), await opciones(yo, { dia: LUN, hora: "09:00" })];
    ok("P5 con el interruptor apagado las dos rutas nuevas son 404", nuevas.every((r) => r.status === 404), nuevas.map(visto).join(" · "));
    // Apagado, las horas son las de la agenda de siempre (duración más pausa), no de media en media.
    const libre = (await api(`/api/calendar/availability?${consulta({ from: SAB, to: SAB })}`)).json?.slots?.[0];
    if (!libre) throw new Error(`no hay horas libres el ${SAB} con el interruptor apagado`);
    const conSala = await agendar(yo, { contactId, dia: SAB, hora: libre.time, sala: C.salas.c2 });
    const fila = await cita(conSala.json?.booking?.id);
    ok("P5 con el interruptor apagado salaId se ignora", conSala.status === 201 && fila !== null && fila.sala_id === null, `${visto(conSala)} ${JSON.stringify(fila)}`);
    const delOperador = await agendar(S.operador, { contactId, dia: SAB, hora: "10:00", sala: C.salas.c2 });
    ok("P5 con el interruptor apagado el operador sigue sin poder", delOperador.status === 404, visto(delOperador));
    const lista = await listaDeCitas(yo);
    ok("V7 con el interruptor apagado las citas no traen recursos", Array.isArray(lista.bookings) && !("recursos" in lista), Object.keys(lista).join(",")); // [ya pasa]
  } finally {
    await encenderModo();
  }
}

// ---------------------------------------------------------------------------

/** Vincula (o suelta, con `null`) la cuenta del doctor de prueba a Dra. Ruiz. */
async function vincularDoctor(memberId) {
  const r = await api(`/api/agenda/profesionales/${C.prof.ruiz}`, { method: "PATCH", body: { memberId } });
  if (r.status !== 200) throw new Error(`no se vinculó la cuenta de Ruiz: ${visto(r)}`);
}

const SECCION = {
  permisos: seccionPermisos,
  sala: seccionSala,
  opciones: seccionOpciones,
  ocupacion: seccionOcupacion,
  mensajes: seccionMensajes,
  gestion: seccionGestion,
  hueco: seccionHueco,
  apagado: seccionApagado,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(TODAS);
  await prepararBase();
  await prepararCatalogo();
  await prepararHorarios();
  await encenderModo();
  S.supervisor = (await cuentaDeEquipo("supervisor080@prueba.test", "supervisor", [C.sedes.poblado])).sesion;
  const operador = await cuentaDeEquipo("operador080@prueba.test", "member", [C.sedes.poblado]);
  S.operador = operador.sesion;
  S.operadorId = operador.memberId;
  S.laureles = (await cuentaDeEquipo("laureles080@prueba.test", "supervisor", [C.sedes.laureles])).sesion;
  const doctor = await cuentaDeEquipo("ruiz080@prueba.test", "profesional", []);
  S.doctor = doctor.sesion;

  try {
    await vincularDoctor(doctor.memberId);
    for (const nombre of corren) {
      await limpiarEstado();
      await SECCION[nombre]();
    }
  } finally {
    // Vinculada, el guion de pantallas de la 075 partiría de doctores «Sin cuenta» y lo notaría.
    await vincularDoctor(null);
    await limpiarEstado();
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
