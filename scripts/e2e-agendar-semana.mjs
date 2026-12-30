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
import {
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
  omitir,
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
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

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
const S = { supervisor: null, operador: null, laureles: null, doctor: null };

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
  const tomado = await asumir(h.conversationId, S.operador);
  const desdeElChat = await agendar(S.operador, { contactId: h.contactId, dia: LUN, hora: "11:30", conversationId: h.conversationId });
  const delChat = await cita(desdeElChat.json?.booking?.id);
  ok(
    "P6 agendar desde el chat responde como antes", // [ya pasa]
    desdeElChat.status === 201 && delChat?.conversation_id === h.conversationId,
    `asumir=${tomado.status} ${visto(desdeElChat)} ${JSON.stringify(delChat)}`
  );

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
    const conSala = await agendar(yo, { contactId, dia: SAB, hora: "09:00", sala: C.salas.c2 });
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
  opciones: () => omitir("opciones"),
  ocupacion: () => omitir("ocupacion"),
  mensajes: () => omitir("mensajes"),
  gestion: seccionGestion,
  hueco: () => omitir("hueco"),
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
  S.operador = (await cuentaDeEquipo("operador080@prueba.test", "member", [C.sedes.poblado])).sesion;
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
