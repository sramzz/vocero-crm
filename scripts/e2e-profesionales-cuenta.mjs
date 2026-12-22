/**
 * Self-test E2E de comportamiento — 075: la cuenta del doctor (rol
 * `profesional`) solo ve y toca lo suyo, contra la app real y la base real.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.5
 * Spec: criterios P1–P3, S1, S2, A5 y AO5.
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   api            — cada ruta GET y cada mutación de la API, con la sesión del
 *                    doctor: lo que responde, y que ninguna respuesta lleve un
 *                    teléfono, un id de conversación ni el nombre de un
 *                    paciente de otro doctor.
 *   sse            — el canal de eventos del doctor: ningún evento de chats ni
 *                    de citas ajenas; sí el cambio de su propia cita.
 *   reparto        — el doctor no entra al turno ni recibe chats.
 *   marcar         — «Asistió» / «No asistió» en lo suyo y no en lo ajeno.
 *   horario-propio — su horario: lo que se aplica al instante y lo que queda
 *                    pendiente del supervisor.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: lo que crea lleva nombres
 * fijos o el sufijo de la corrida, y lo que cambia lo deshace en un `finally`
 * (las citas, la cuenta vinculada, las ausencias, el habitual del paciente).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales-cuenta.mjs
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
  prepararHorarios,
  reiniciosDeNextDev,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";
import { MUTACIONES_ROL_PROFESIONAL, RUTAS_ROL_PROFESIONAL } from "./lib/profesionales-rutas.mjs";
import { sumarDias, semana, utcDe } from "./lib/profesionales-fechas.mjs";

const TODAS = ["api", "sse", "reparto", "marcar", "horario-propio"];
const FECHAS = semana(new Date());

const EMAIL_RUIZ = "ruiz075@prueba.test";
const EMAIL_SIN_VINCULAR = "sinvincular075@prueba.test";
const EMAIL_SUPERVISOR = "supervisor075@prueba.test";
const EMAIL_OPERADOR = "operador075@prueba.test";

/** Lo que la cita del rol lleva, llave por llave (el objeto de `citaParaElRol`). */
const LLAVES_CITA_DEL_ROL = [
  "calendarSyncPending", "canManageLink", "connector", "contact", "conversationId", "date", "durationMinutes",
  "id", "incluyeGoogleMeet", "isTest", "kind", "limpiezaMinutos", "linkDelivery", "linkPending", "meetingLink",
  "notes", "puedoGestionar", "profesional", "reconnectGoogle", "sala", "scheduledAtUtc", "sede", "sedeEnTitulo",
  "servicio", "source", "status", "time", "titulo", "tituloMostrado", "ubicacion", "variasSedes", "weekday",
].sort();

/** Las rutas libres que sin parámetros responden 400 con su propio mensaje (no es una guarda del rol). */
const PARAMETROS = { "/api/branding/app-icon": "?size=192&purpose=any" };

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;
const cerrada = (r) => r.status === 403 || r.status === 404;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** Lo que las secciones comparten: cuentas, pacientes y los ids de lo que crean. */
const F = {
  ruiz: null,
  sinVincular: null,
  supervisor: null,
  operador: null,
  /** El paciente de Gómez (ajeno al doctor) y el de Ruiz (propio). */
  ajeno: null,
  propio: null,
  citaAjena: null,
  citaPropia: null,
  /** Ids reales de lo ajeno, para que una ruta no responda 404 solo porque el id no existe. */
  reales: {},
};

/** Quién es quién en los textos: el teléfono de la corrida y el nombre del paciente de Gómez. */
const TELEFONO_DE_LA_CORRIDA = `57300${CORRIDA}`;
const NOMBRE_DEL_AJENO = () => `Paciente ${CORRIDA}-1`;

/** El propietario agenda; devuelve el id de la cita o lanza (una cita que no se creó invalida la fila). */
async function agendar(paciente, startUtc, profesionalId) {
  const r = await api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: paciente.contactId, conversationId: paciente.conversationId, startUtc, servicioId: C.srv.valoracion, profesionalId },
  });
  if (r.status !== 201) throw new Error(`no se agendó ${startUtc}: ${visto(r)}`);
  return r.json.booking.id;
}

/** La cuenta de Ruiz vinculada a su perfil (idempotente: `limpiarEstado` repasa el catálogo). */
async function vincularARuiz() {
  const r = await api(`/api/agenda/profesionales/${C.prof.ruiz}`, { method: "PATCH", body: { memberId: F.ruiz.memberId } });
  if (r.status !== 200) throw new Error(`no se vinculó la cuenta de Ruiz: ${visto(r)}`);
}

/** Cada sección parte limpia, con el modo encendido, la cuenta vinculada y sus citas por crear. */
async function empezar() {
  await limpiarEstado();
  await encenderModo();
  await vincularARuiz();
}

/** Los ids que las rutas con `[id]` reciben: ajenos y REALES (un 404 por un id que no existe no prueba nada). */
function resolver(ruta) {
  const r = F.reales;
  return ruta.replace(/\[(\w+)\]/g, (_m, nombre, desde) => {
    const antes = ruta.slice(0, desde);
    if (nombre === "noteId") return r.nota ?? "nota_inexistente";
    if (nombre === "memberId") return F.operador.memberId;
    if (nombre === "assetId") return r.medio ?? "as_inexistente";
    if (/\/conversations\/$/.test(antes)) return F.ajeno.conversationId;
    if (/\/contacts\/$/.test(antes)) return F.ajeno.contactId;
    if (/\/bookings\/$/.test(antes)) return F.citaAjena;
    if (/\/agenda\/profesionales\/$/.test(antes)) return C.prof.gomez;
    if (/\/agenda\/ausencias\/$/.test(antes)) return r.ausenciaAjena ?? "bk_inexistente";
    if (/\/agenda\/salas\/$/.test(antes)) return C.salas.c1;
    if (/\/agenda\/servicios\/$/.test(antes)) return C.srv.valoracion;
    if (/\/agenda\/especialidades\/$/.test(antes)) return C.esp.general;
    if (/\/agenda\/pendientes\/$/.test(antes)) return r.pendiente ?? "pd_inexistente";
    if (/\/agenda\/solicitudes\/$/.test(antes)) return r.solicitudAjena ?? "sol_inexistente";
    // Laureles y no Poblado: si alguna guarda faltara, se retira la sede que menos estorba.
    if (/\/settings\/sedes\/$/.test(antes)) return C.sedes.laureles;
    if (/\/pipeline\/stages\/$/.test(antes)) return r.etapa ?? "st_inexistente";
    if (/\/pipeline\/leads\/$/.test(antes)) return r.trato ?? "ld_inexistente";
    if (/\/quick-replies\/$/.test(antes)) return r.respuesta ?? "qr_inexistente";
    if (/\/kb\/$/.test(antes)) return "kb_inexistente";
    return "x_inexistente";
  });
}

/** Cuerpos válidos mínimos de las mutaciones cuyo esquema no deja pasar `{}`: un 400/422 no prueba que la guarda exista. */
const CUERPOS = {
  "PATCH /api/agenda/pendientes/[id]": { accion: "resolver" },
  "POST /api/bookings": { kind: "session", contactId: "ct_x", startUtc: "2030-01-07T15:00:00.000Z" },
  "POST /api/contacts": { name: "Intruso", phone: "5215500000000" },
  "POST /api/conversations/[id]/messages/template": { templateId: "tpl_x" },
  "POST /api/conversations/[id]/notes": { texto: "hola" },
  "POST /api/conversations/[id]/oportunidad": { version: 0 },
  "POST /api/conversations/[id]/sede": { tramoId: "tr_x", sedeId: "sede_x" },
  "POST /api/conversations/[id]/trabajo": { accion: "asumir", version: 0 },
  "PUT /api/presencia": { sessionId: "6f1c1b0e-8f43-4a8a-9d2b-0d0f5e6a7b11", accion: "conectar" },
  "POST /api/presencia/finalizar": { version: "a".repeat(64), nuevoResponsable: null },
};

// ---------------------------------------------------------------------------
// api
// ---------------------------------------------------------------------------

async function seccionApi() {
  console.log("== api ==");
  await empezar();
  const ruiz = F.ruiz.sesion;
  const propietario = sesionDelPropietario();
  const dia = (n) => sumarDias(FECHAS.LUN, n);

  // Fixtures: lo ajeno y lo propio, con ids reales.
  F.citaAjena = await agendar(F.ajeno, utcDe(FECHAS.LUN, "10:00"), C.prof.gomez);
  F.citaPropia = await agendar(F.propio, utcDe(FECHAS.LUN, "09:00"), C.prof.ruiz);
  const citaParaMarcar = await agendar(F.propio, utcDe(FECHAS.MAR, "09:00"), C.prof.ruiz);
  const nota = await api(`/api/conversations/${F.ajeno.conversationId}/notes`, { method: "POST", body: { texto: `nota privada ${CORRIDA}` } });
  F.reales.nota = JSON.stringify(nota.json ?? {}).match(/"(nota_[^"]+)"/)?.[1];
  const tablero = await api("/api/pipeline/board");
  F.reales.trato = JSON.stringify(tablero.json ?? {}).match(/"(ld_[^"]+)"/)?.[1];
  const etapas = await api("/api/pipeline/stages");
  F.reales.etapa = JSON.stringify(etapas.json ?? {}).match(/"id":"([^"]+)"/)?.[1];
  const respuesta = await api("/api/quick-replies", { method: "POST", body: { atajo: `qr${CORRIDA}`, texto: "hola" } });
  F.reales.respuesta = JSON.stringify(respuesta.json ?? {}).match(/"(qr_[^"]+)"/)?.[1];
  // Un adjunto real del paciente ajeno, para que `GET /api/media/[assetId]` no responda 404 solo por inexistente.
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: {
      phoneNumberId: PN, from: F.ajeno.telefono, name: NOMBRE_DEL_AJENO(), type: "image",
      waMessageId: `wamid.e2e.075.cuenta.img.${F.ajeno.telefono}`, mediaId: `media_075_${CORRIDA}`, mimeType: "image/jpeg", caption: "foto",
    },
  });
  await until(async () => {
    const mensajes = (await api(`/api/conversations/${F.ajeno.conversationId}/messages`)).json?.messages ?? [];
    F.reales.medio = mensajes.find((m) => m.media?.assetId)?.media?.assetId;
    return Boolean(F.reales.medio);
  }, 15000);
  const ausenciaAjena = await api("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: C.prof.gomez, desdeUtc: utcDe(dia(6), "06:00"), hastaUtc: utcDe(dia(6), "07:00"), motivo: "ajena" },
  });
  const ausenciasDeGomez = await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`);
  F.reales.ausenciaAjena = ausenciasDeGomez.json?.ausencias?.[0]?.id;
  // La solicitud de Gómez (la de otro doctor): un bloqueo sobre su cita de las 10:00 la deja pendiente.
  // Va DESPUÉS de la ausencia de arriba: una sola solicitud abierta por doctor.
  const solicitudDeGomez = await api("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: C.prof.gomez, desdeUtc: utcDe(FECHAS.LUN, "09:30"), hastaUtc: utcDe(FECHAS.LUN, "11:00"), motivo: "ajena" },
  });
  F.reales.solicitudAjena = solicitudDeGomez.json?.solicitudId;
  console.log(`  (ids reales: ${JSON.stringify(Object.fromEntries(Object.entries(F.reales).map(([k, v]) => [k, Boolean(v)])))} ausenciaAjena=${ausenciaAjena.status})`);

  /** Todo lo que el doctor recibió: el texto de cada respuesta y la ruta que lo dio. */
  const respuestas = [];
  const pedir = async (ruta, opts = {}) => {
    const r = await api(ruta, opts, ruiz);
    respuestas.push({ ruta: `${opts.method ?? "GET"} ${ruta}`, texto: JSON.stringify(r.json ?? null) });
    return r;
  };

  // ---- Cada GET, según su clasificación -----------------------------------
  const resultados = new Map();
  for (const [ruta, clase] of Object.entries(RUTAS_ROL_PROFESIONAL)) {
    if (clase === "sse") continue; // la respuesta no termina: la cubre la sección `sse`
    resultados.set(ruta, { clase, r: await pedir(resolver(ruta) + (PARAMETROS[ruta] ?? "")) });
  }
  const deClase = (clase) => [...resultados].filter(([, v]) => v.clase === clase);
  const lista = (filas, mala) => filas.filter(([, v]) => mala(v.r)).map(([ruta, v]) => `${ruta}: ${visto(v.r)}`).join(" | ");

  const cinco = ["/api/quick-replies", "/api/presencia", "/api/pipeline/stages", "/api/templates", "/api/analytics/equipo"];
  ok(
    "P1 las rutas que el plan cierra al rol responden 403",
    cinco.every((ruta) => resultados.get(ruta)?.r.status === 403),
    cinco.map((ruta) => `${ruta}=${resultados.get(ruta)?.r.status}`).join(" ")
  );
  const cerradas = deClase("403");
  ok("P1 todas las rutas GET cerradas al rol responden 403", cerradas.length > 0 && cerradas.every(([, v]) => v.r.status === 403), lista(cerradas, (r) => r.status !== 403));
  const libres = deClase("libre");
  ok(
    "P1 las rutas libres responden 200",
    libres.length > 0 && libres.every(([, v]) => v.r.status === 200),
    lista(libres, (r) => r.status !== 200)
  );
  const sinDatos = deClase("sin-datos");
  ok("P1 las rutas sin datos no fallan con 500", sinDatos.every(([, v]) => v.r.status < 500), lista(sinDatos, (r) => r.status >= 500));

  // ---- Su agenda -----------------------------------------------------------
  const rango = `from=${FECHAS.LUN}&to=${FECHAS.SAB}`;
  const lectura = await pedir(`/api/bookings?${rango}`);
  const citas = lectura.json?.bookings ?? [];
  const ids = citas.map((c) => c.id);
  ok(
    "P2 Mis citas trae solo las suyas, sin teléfono",
    lectura.status === 200 && ids.includes(F.citaPropia) && ids.includes(citaParaMarcar) && !ids.includes(F.citaAjena) &&
      citas.every((c) => c.profesional?.id === C.prof.ruiz && c.conversationId === null && c.linkDelivery === null) &&
      citas.every((c) => !c.contact || JSON.stringify(Object.keys(c.contact).sort()) === JSON.stringify(["id", "name"])),
    `${visto(lectura)} citas=${ids.length} ajena=${ids.includes(F.citaAjena)}`
  );
  ok(
    "P2 cada cita del rol tiene exactamente las llaves de la lista",
    citas.length > 0 && citas.every((c) => JSON.stringify(Object.keys(c).sort()) === JSON.stringify(LLAVES_CITA_DEL_ROL)),
    JSON.stringify([...new Set(citas.flatMap((c) => Object.keys(c)))].filter((k) => !LLAVES_CITA_DEL_ROL.includes(k)))
  );
  const delOwner = (await api(`/api/bookings?${rango}`)).json?.bookings ?? [];
  ok(
    "P2 control: el propietario sí ve la cita de Gómez, con su conversación",
    delOwner.some((c) => c.id === F.citaAjena && c.conversationId === F.ajeno.conversationId) && delOwner.some((c) => c.id === F.citaPropia),
    `citas=${delOwner.length}`
  );
  const recursos = lectura.json?.recursos;
  ok(
    "P1 la lista con rango no trae el catálogo ni los horarios de otro doctor",
    !recursos || ((recursos.profesionales ?? []).every((p) => p.id === C.prof.ruiz) && (recursos.franjas ?? []).every((f) => f.profesionalId === C.prof.ruiz)),
    JSON.stringify(recursos?.profesionales?.map((p) => p.nombre))
  );
  const detalle = await pedir(`/api/bookings/${F.citaPropia}`);
  ok(
    "P2 su detalle no trae envíos ni avisos",
    detalle.status === 200 && detalle.json?.booking?.id === F.citaPropia &&
      !["envios", "avisos", "recordatoriosActivos"].some((k) => k in (detalle.json?.booking ?? {})),
    `${visto(detalle)} llaves=${Object.keys(detalle.json?.booking ?? {}).length}`
  );
  const ajena = await pedir(`/api/bookings/${F.citaAjena}`);
  ok("P1 la cita de otro doctor no se lee", ajena.status === 404, visto(ajena));
  const mensajes = await pedir(`/api/conversations/${F.ajeno.conversationId}/messages`);
  ok("AO5 la cuenta del doctor no lee mensajes", cerrada(mensajes) && !("messages" in (mensajes.json ?? {})), visto(mensajes));
  const mover = await pedir(`/api/bookings/${F.citaPropia}`, { method: "PATCH", body: { action: "reschedule", startUtc: utcDe(FECHAS.LUN, "09:30") } });
  const cancelar = await pedir(`/api/bookings/${F.citaPropia}`, { method: "PATCH", body: { action: "cancel" } });
  ok("P2 no puede mover ni cancelar", mover.status === 403 && cancelar.status === 403, `mover=${mover.status} cancelar=${cancelar.status}`);
  // `scheduled_at` es `timestamp` sin zona: el cliente lo lee en la hora de la máquina, así que se compara como texto UTC.
  const sigueIgual = await sql`SELECT status, to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI') AS inicio FROM booking WHERE id = ${F.citaPropia}`;
  ok(
    "P2 mover y cancelar no cambiaron la cita",
    sigueIgual[0]?.status === "agendada" && sigueIgual[0]?.inicio === utcDe(FECHAS.LUN, "09:00").slice(0, 16),
    JSON.stringify(sigueIgual[0])
  );
  const perfil = await pedir("/api/agenda/mi-perfil");
  ok("P1 mi-perfil dice quién es", perfil.status === 200 && perfil.json?.profesional?.nombre === "Dra. Ruiz" && Object.keys(perfil.json.profesional).length === 2, JSON.stringify(perfil.json));
  const vacia = await api("/api/agenda/mi-perfil", {}, F.sinVincular.sesion);
  const sinCitas = await api(`/api/bookings?${rango}`, {}, F.sinVincular.sesion);
  ok(
    "P1 una cuenta sin vincular no rompe",
    vacia.status === 200 && vacia.json?.profesional === null && sinCitas.status === 200 && (sinCitas.json?.bookings ?? []).length === 0,
    `mi-perfil=${JSON.stringify(vacia.json)} bookings=${sinCitas.status}/${(sinCitas.json?.bookings ?? []).length}`
  );

  // ---- Las mutaciones ------------------------------------------------------
  const tipo = { cerrada: [], sinSaber: [], abierta: [] };
  for (const [clave, clase] of Object.entries(MUTACIONES_ROL_PROFESIONAL)) {
    if (clase !== "403") continue;
    const [metodo, ruta] = clave.split(" ");
    let cuerpo = CUERPOS[clave] ?? {};
    if (clave === "POST /api/bookings") cuerpo = { ...cuerpo, contactId: F.ajeno.contactId };
    if (clave === "POST /api/conversations/[id]/sede") cuerpo = { ...cuerpo, sedeId: C.sedes.poblado };
    const r = await pedir(resolver(ruta), { method: metodo, body: metodo === "DELETE" ? undefined : cuerpo });
    if (cerrada(r)) tipo.cerrada.push(clave);
    else if (r.status === 400 || r.status === 422) tipo.sinSaber.push(`${clave} → ${r.status}`);
    else tipo.abierta.push(`${clave} → ${r.status}`);
  }
  const mutacionesCerradas = Object.values(MUTACIONES_ROL_PROFESIONAL).filter((v) => v === "403").length;
  ok(
    "P1 ninguna mutación cerrada deja pasar al rol",
    tipo.abierta.length === 0 && tipo.sinSaber.length === 0 && tipo.cerrada.length === mutacionesCerradas,
    `cerradas=${tipo.cerrada.length}/${mutacionesCerradas} abiertas=${JSON.stringify(tipo.abierta)} sin-saber(400/422, falta un cuerpo válido)=${JSON.stringify(tipo.sinSaber)}`
  );
  const intactas = await sql`SELECT
    (SELECT count(*)::int FROM conversation WHERE id = ${F.ajeno.conversationId}) AS conversacion,
    (SELECT count(*)::int FROM contact WHERE id = ${F.ajeno.contactId}) AS contacto,
    (SELECT count(*)::int FROM member WHERE id = ${F.operador.memberId} AND activo) AS operador,
    (SELECT count(*)::int FROM sede WHERE id = ${C.sedes.laureles} AND retirada_at IS NULL) AS sede`;
  ok(
    "P1 ninguna mutación cerrada dejó huella",
    JSON.stringify(intactas[0]) === JSON.stringify({ conversacion: 1, contacto: 1, operador: 1, sede: 1 }),
    JSON.stringify(intactas[0])
  );

  // ---- Las cuatro mutaciones propias: sobre lo suyo funcionan y sobre lo ajeno no -------------
  // `PATCH bookings/[id]` (status) lo cubren `marcar`; `PUT …/franjas` propio, `horario-propio`.
  // Aquí: `POST` y `DELETE` de ausencias en los dos sentidos, y el `PUT` del horario de otro.
  const franjasGomez = (await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`)).json?.franjas ?? [];
  const putAjeno = await pedir(`/api/agenda/profesionales/${C.prof.gomez}/franjas`, { method: "PUT", body: { franjas: franjasGomez } });
  const ausenciaProhibida = await pedir("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: C.prof.gomez, desdeUtc: utcDe(dia(6), "09:00"), hastaUtc: utcDe(dia(6), "10:00"), motivo: "intrusa" },
  });
  const borrarAjena = await pedir(`/api/agenda/ausencias/${F.reales.ausenciaAjena}`, { method: "DELETE" });
  const sigueLaAjena = await sql`SELECT status FROM booking WHERE id = ${F.reales.ausenciaAjena}`;
  const propia = await pedir("/api/agenda/ausencias", {
    method: "POST",
    body: { profesionalId: C.prof.ruiz, desdeUtc: utcDe(dia(6), "06:00"), hastaUtc: utcDe(dia(6), "07:00"), motivo: `mía ${CORRIDA}` },
  });
  const ausenciaPropia = ((await pedir(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).find((a) => a.motivo === `mía ${CORRIDA}`);
  const borrarPropia = ausenciaPropia
    ? await pedir(`/api/agenda/ausencias/${ausenciaPropia.id}`, { method: "DELETE" })
    : { status: 0, json: null };
  const [quedaPropia] = ausenciaPropia ? await sql`SELECT status FROM booking WHERE id = ${ausenciaPropia.id}` : [null];
  ok(
    "P1 las cuatro mutaciones propias funcionan sobre lo suyo y no sobre lo ajeno",
    cerrada(putAjeno) && cerrada(ausenciaProhibida) && cerrada(borrarAjena) && sigueLaAjena[0]?.status === "agendada" &&
      propia.status === 200 && Boolean(ausenciaPropia) && borrarPropia.status === 200 && quedaPropia?.status === "cancelada",
    `PUT ajeno=${putAjeno.status} POST ajeno=${ausenciaProhibida.status} DELETE ajeno=${borrarAjena.status}(${sigueLaAjena[0]?.status}) ` +
      `POST propio=${propia.status} DELETE propio=${borrarPropia.status}(${quedaPropia?.status})`
  );
  // La solicitud de otro doctor: ni retirarla, ni aprobarla, ni rechazarla; y leerla por la ruta del supervisor tampoco.
  const sobreLaAjena = async (accion) => pedir(`/api/agenda/solicitudes/${F.reales.solicitudAjena}`, { method: "PATCH", body: { accion } });
  const retiraAjena = await sobreLaAjena("retirar");
  const apruebaAjena = await sobreLaAjena("aprobar");
  const rechazaAjena = await sobreLaAjena("rechazar");
  const leeAjena = await pedir(`/api/agenda/solicitudes/${F.reales.solicitudAjena}`);
  const [seguiaAjena] = await sql`SELECT estado FROM solicitud_cambio WHERE id = ${F.reales.solicitudAjena ?? ""}`;
  ok(
    "S2 el doctor no resuelve ni lee la solicitud de otro doctor",
    Boolean(F.reales.solicitudAjena) && [retiraAjena, apruebaAjena, rechazaAjena, leeAjena].every(cerrada) && seguiaAjena?.estado === "pendiente",
    `retirar=${retiraAjena.status} aprobar=${apruebaAjena.status} rechazar=${rechazaAjena.status} leer=${leeAjena.status} estado=${seguiaAjena?.estado}`
  );
  // R08: la lista de doctores trae la cuenta vinculada solo en la ficha del propio doctor; en las demás, `null`.
  const vinculaGomez = await api(`/api/agenda/profesionales/${C.prof.gomez}`, { method: "PATCH", body: { memberId: F.sinVincular.memberId } });
  try {
    const listaDeDoctores = await pedir("/api/agenda/profesionales");
    const fichas = listaDeDoctores.json?.profesionales ?? [];
    const deRuiz = fichas.find((p) => p.id === C.prof.ruiz);
    const otras = fichas.filter((p) => p.id !== C.prof.ruiz);
    const textoPlano = JSON.stringify(fichas);
    const deLosDemas = JSON.stringify((await api("/api/agenda/profesionales")).json?.profesionales?.find((p) => p.id === C.prof.gomez)?.cuenta ?? null);
    ok(
      "R08 la cuenta del doctor solo recibe la cuenta vinculada de su ficha; en las demás, null",
      vinculaGomez.status === 200 && listaDeDoctores.status === 200 && deRuiz?.cuenta?.memberId === F.ruiz.memberId &&
        otras.length > 0 && otras.every((p) => "cuenta" in p && p.cuenta === null) && !textoPlano.includes(F.sinVincular.memberId) &&
        deLosDemas.includes(F.sinVincular.memberId),
      `vincular=${vinculaGomez.status} lista=${listaDeDoctores.status} suya=${JSON.stringify(deRuiz?.cuenta)} ` +
        `ajenas=${JSON.stringify(otras.map((p) => p.cuenta))} propietarioVeLaDeGómez=${deLosDemas.includes(F.sinVincular.memberId)}`
    );
  } finally {
    await api(`/api/agenda/profesionales/${C.prof.gomez}`, { method: "PATCH", body: { memberId: null } });
  }
  // Si una guarda hubiera fallado, la ausencia intrusa existiría: se quita.
  await sql`UPDATE booking SET status = 'cancelada' WHERE organization_id = ${C.organizationId} AND kind = 'block' AND notes = 'intrusa'`;

  // ---- Lo que ninguna respuesta puede llevar --------------------------------
  const cuales = (patron) => respuestas.filter((x) => x.texto.includes(patron)).map((x) => x.ruta);
  const conTelefono = cuales(TELEFONO_DE_LA_CORRIDA);
  const conConversacion = cuales("cv_");
  const conElAjeno = cuales(NOMBRE_DEL_AJENO());
  const todoElTexto = JSON.stringify((await api("/api/conversations")).json ?? null);
  ok(
    "P1 control: el detector ve lo que debe (el propietario sí recibe el teléfono, el cv_ y el nombre del paciente de Gómez)",
    todoElTexto.includes(TELEFONO_DE_LA_CORRIDA) && todoElTexto.includes("cv_") && todoElTexto.includes(NOMBRE_DEL_AJENO()),
    `bytes=${todoElTexto.length}`
  );
  ok("P1 ninguna respuesta lleva un teléfono", conTelefono.length === 0, `en ${JSON.stringify(conTelefono)} de ${respuestas.length}`);
  ok("P1 ninguna respuesta lleva una conversación", conConversacion.length === 0, `en ${JSON.stringify(conConversacion)}`);
  ok("P1 ninguna respuesta lleva el nombre de un paciente ajeno", conElAjeno.length === 0, `en ${JSON.stringify(conElAjeno)}`);
  console.log(`  (respuestas revisadas: ${respuestas.length}; GET ${resultados.size}, mutaciones ${mutacionesCerradas + 5}; reinicios de next dev: ${reiniciosDeNextDev()})`);
}

// ---------------------------------------------------------------------------
// sse
// ---------------------------------------------------------------------------

/** Todos los tipos que el canal puede dar (src/server/events): se escuchan todos, no solo los que se esperan. */
const TIPOS_DE_EVENTO = [
  "message.new", "message.status", "message.media", "conversation.updated", "conversation.deleted", "conversation.scope",
  "note.new", "note.deleted", "access.changed", "booking.updated", "agenda.pendientes", "lab.run",
];
const TIPOS_DE_CHATS = ["message.new", "message.status", "message.media", "conversation.updated", "conversation.scope", "note.new", "note.deleted"];

/**
 * Una página de la sesión dada con `EventSource("/api/events")` abierto: guarda cada evento que llega, de cualquier tipo
 * (también los sin nombre). Espera al `onopen`; la primera conexión puede tardar mientras `next dev` compila la ruta.
 */
async function escucharEventos(sesion) {
  const pagina = await sesion.newPage();
  await pagina.goto(`${BASE}/api/health`);
  await pagina.evaluate(
    (tipos) =>
      new Promise((resolve, reject) => {
        const temporizador = setTimeout(() => reject(new Error("/api/events no abrió en 90 s")), 90000);
        const flujo = new EventSource("/api/events");
        window.flujo075 = flujo;
        window.eventos075 = [];
        for (const tipo of tipos) flujo.addEventListener(tipo, (e) => window.eventos075.push({ tipo, datos: e.data }));
        flujo.onmessage = (e) => window.eventos075.push({ tipo: "(sin nombre)", datos: e.data });
        flujo.onopen = () => {
          clearTimeout(temporizador);
          resolve();
        };
      }),
    TIPOS_DE_EVENTO
  );
  return pagina;
}

const eventosDe = (pagina) => pagina.evaluate(() => window.eventos075 ?? []);
const traeLaCita = (eventos, id) => eventos.some((e) => e.tipo === "booking.updated" && String(e.datos).includes(id));

async function seccionSse() {
  console.log("== sse ==");
  await empezar();
  const citaPropia = await agendar(F.propio, utcDe(FECHAS.MIE, "09:00"), C.prof.ruiz);
  const citaAjena = await agendar(F.ajeno, utcDe(FECHAS.MIE, "10:00"), C.prof.gomez);
  let doctor = null;
  let dueno = null;
  try {
    // La primera conexión de cada una calienta `/api/events` (la compilación de `next dev` no cuenta contra las ventanas).
    dueno = await escucharEventos(sesionDelPropietario());
    doctor = await escucharEventos(F.ruiz.sesion);

    // Control positivo: sin esto, «no llegó nada» podría ser un canal muerto.
    const mueve = await api(`/api/bookings/${citaPropia}`, { method: "PATCH", body: { action: "reschedule", startUtc: utcDe(FECHAS.MIE, "09:30") } });
    const llegoAlDoctor = await until(async () => traeLaCita(await eventosDe(doctor), citaPropia), 10000);
    const llegoAlDueno = await until(async () => traeLaCita(await eventosDe(dueno), citaPropia), 10000);
    ok(
      "P2 le llega el cambio de su propia cita",
      mueve.status === 200 && llegoAlDoctor && llegoAlDueno,
      `mover=${visto(mueve)} doctor=${llegoAlDoctor} propietario=${llegoAlDueno}`
    );

    // Una cita ajena: el propietario SÍ se entera (control), el doctor no en 5 s.
    const mueveAjena = await api(`/api/bookings/${citaAjena}`, { method: "PATCH", body: { action: "reschedule", startUtc: utcDe(FECHAS.MIE, "10:30") } });
    const duenoVioLaAjena = await until(async () => traeLaCita(await eventosDe(dueno), citaAjena), 10000);
    await sleep(5000);
    const eventosDelDoctor = await eventosDe(doctor);
    ok(
      "P1 en 5 s no le llega el cambio de una cita ajena",
      mueveAjena.status === 200 && duenoVioLaAjena && !traeLaCita(eventosDelDoctor, citaAjena),
      `mover=${visto(mueveAjena)} control(propietario)=${duenoVioLaAjena} doctor=${traeLaCita(eventosDelDoctor, citaAjena)}`
    );

    // Un mensaje entrante a un chat ajeno: el propietario lo ve (control); el doctor, nada de chats en 5 s.
    const telefono = F.ajeno.telefono;
    await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: PN, from: telefono, name: NOMBRE_DEL_AJENO(), text: `otro mensaje ${randomUUID().slice(0, 8)}`, waMessageId: `wamid.e2e.075.sse.${randomUUID()}` },
    });
    const duenoVioElMensaje = await until(async () => (await eventosDe(dueno)).some((e) => e.tipo === "message.new"), 10000);
    await sleep(5000);
    const tipos = (await eventosDe(doctor)).map((e) => e.tipo);
    const deChats = tipos.filter((t) => TIPOS_DE_CHATS.includes(t));
    ok(
      "P1 en 5 s no llega ningún evento de mensajes",
      duenoVioElMensaje && deChats.length === 0,
      `control(propietario message.new)=${duenoVioElMensaje} eventos de chats del doctor=${JSON.stringify(deChats)} todos=${JSON.stringify([...new Set(tipos)])}`
    );
  } finally {
    await doctor?.close().catch(() => {});
    await dueno?.close().catch(() => {});
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// reparto
// ---------------------------------------------------------------------------

async function seccionReparto() {
  console.log("== reparto ==");
  await empezar();
  const sesionOperador = randomUUID();
  const sesionDoctor = randomUUID();
  let chat = null;
  // El chat nuevo cae en Poblado y el reparto solo asigna dentro del horario de la sede: sin esta fila el control
  // («lo recibió el operador») dependería de la hora a la que corre el guion. La base no trae fila; se quita al final.
  await sql`INSERT INTO horario_sede (organization_id, sede_id, weekly_hours, timezone)
    VALUES (${C.organizationId}, ${C.sedes.poblado}, ${sql.json(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [{ start: "00:00", end: "23:59" }]])))}, 'America/Bogota')
    ON CONFLICT (organization_id, sede_id) DO UPDATE SET weekly_hours = EXCLUDED.weekly_hours`;
  try {
    const entra = await api("/api/presencia", { method: "PUT", body: { sessionId: sesionDoctor, accion: "conectar" } }, F.ruiz.sesion);
    const [{ n: turnos }] = await sql`SELECT count(*)::int AS n FROM turno_equipo WHERE member_id = ${F.ruiz.memberId}`;
    ok("P1 el doctor no puede conectarse al turno", entra.status === 403 && turnos === 0, `${visto(entra)} filas de turno=${turnos}`);

    // El operador sí se conecta y es quien recibe el chat nuevo (control: el reparto funcionó y eligió a otro, no al doctor).
    const operador = await api("/api/presencia", { method: "PUT", body: { sessionId: sesionOperador, accion: "conectar" } }, F.operador.sesion);
    chat = await pacienteNuevo(3);
    await sleep(4000); // el reparto corre en segundo plano
    const [trabajo] = await sql`SELECT member_id, estado FROM trabajo_conversacion WHERE conversation_id = ${chat.conversationId}`;
    const [{ n: delDoctor }] = await sql`SELECT count(*)::int AS n FROM trabajo_conversacion WHERE member_id = ${F.ruiz.memberId}`;
    ok(
      "P1 un chat nuevo nunca queda a nombre del doctor",
      operador.status === 200 && trabajo?.member_id === F.operador.memberId && delDoctor === 0,
      `operador=${visto(operador)} presencia=${operador.json?.estado} trabajo=${JSON.stringify(trabajo ?? null)} chats a nombre del doctor=${delDoctor}`
    );
  } finally {
    // Primero se suelta el chat (con uno a su cargo el operador no puede salir del turno: 409), luego el turno.
    if (chat) {
      const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === chat.conversationId);
      if (hilo?.trabajo?.estado === "atencion") {
        await api(`/api/conversations/${chat.conversationId}/trabajo`, { method: "POST", body: { accion: "finalizar", version: hilo.trabajo.version } }).catch(() => {});
      }
    }
    const sale = await api("/api/presencia", { method: "PUT", body: { sessionId: sesionOperador, accion: "desconectar" } }, F.operador.sesion).catch(() => null);
    if (sale?.status !== 200) {
      // Último recurso para que la corrida siguiente parta sin turno abierto.
      await sql`UPDATE turno_equipo SET disponible = false, turno_iniciado_at = NULL WHERE member_id = ${F.operador.memberId}`;
      await sql`DELETE FROM turno_sesion WHERE member_id = ${F.operador.memberId}`;
      console.log(`  (el operador no pudo salir del turno: status=${sale?.status}; se cerró por SQL)`);
    }
    await sql`DELETE FROM horario_sede WHERE organization_id = ${C.organizationId} AND sede_id = ${C.sedes.poblado}`;
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// marcar
// ---------------------------------------------------------------------------

async function seccionMarcar() {
  console.log("== marcar ==");
  await empezar();
  // Una cita de Ruiz que recepción cancela: una cancelada no ocupa el hueco, así que la propia se agenda a la misma hora.
  const citaCancelada = await agendar(F.propio, utcDe(FECHAS.MIE, "09:00"), C.prof.ruiz);
  const cancelada = await api(`/api/bookings/${citaCancelada}`, { method: "PATCH", body: { action: "cancel" } });
  if (cancelada.status !== 200) throw new Error(`no se canceló la cita de la fila R02: ${visto(cancelada)}`);
  const citaPropia = await agendar(F.propio, utcDe(FECHAS.MIE, "09:00"), C.prof.ruiz);
  const citaAjena = await agendar(F.ajeno, utcDe(FECHAS.MIE, "10:00"), C.prof.gomez);
  const ruiz = F.ruiz.sesion;
  try {
    const marca = await api(`/api/bookings/${citaPropia}`, { method: "PATCH", body: { action: "status", status: "realizada" } }, ruiz);
    ok("P2 el doctor marca Asistió en su cita", marca.status === 200, visto(marca));
    const [paciente] = await sql`SELECT profesional_habitual_id AS habitual FROM contact WHERE id = ${F.propio.contactId}`;
    ok("A5 su paciente queda con ella como habitual", paciente?.habitual === C.prof.ruiz, JSON.stringify(paciente));
    const ajena = await api(`/api/bookings/${citaAjena}`, { method: "PATCH", body: { action: "status", status: "realizada" } }, ruiz);
    const [intacta] = await sql`SELECT status FROM booking WHERE id = ${citaAjena}`;
    ok("P2 no marca una cita ajena", cerrada(ajena) && intacta?.status === "agendada", `${visto(ajena)} estado=${intacta?.status}`);
    // R02: corregir la asistencia sí (realizada ↔ no_show); reabrir una cita cancelada no.
    const aNoShow = await api(`/api/bookings/${citaPropia}`, { method: "PATCH", body: { action: "status", status: "no_show" } }, ruiz);
    const [corregida] = await sql`SELECT status FROM booking WHERE id = ${citaPropia}`;
    ok("R02 el doctor corrige realizada a no_show y al revés", aNoShow.status === 200 && corregida?.status === "no_show", `${visto(aNoShow)} estado=${corregida?.status}`);
    const aRealizada = await api(`/api/bookings/${citaPropia}`, { method: "PATCH", body: { action: "status", status: "realizada" } }, ruiz);
    const [devuelta] = await sql`SELECT status FROM booking WHERE id = ${citaPropia}`;
    ok("R02 el doctor corrige no_show a realizada", aRealizada.status === 200 && devuelta?.status === "realizada", `${visto(aRealizada)} estado=${devuelta?.status}`);
    const reabre = await api(`/api/bookings/${citaCancelada}`, { method: "PATCH", body: { action: "status", status: "realizada" } }, ruiz);
    const [sigue] = await sql`SELECT status FROM booking WHERE id = ${citaCancelada}`;
    ok(
      "R02 el doctor no reabre una cita cancelada",
      reabre.status === 409 && reabre.json?.error?.code === "estado_incompatible" && sigue?.status === "cancelada",
      `${visto(reabre)} estado=${sigue?.status}`
    );
  } finally {
    // `limpiarEstado` solo cancela las citas agendadas: la que se marcó «realizada» seguiría ocupando el hueco en la corrida siguiente.
    await sql`UPDATE booking SET status = 'cancelada' WHERE id = ${citaPropia}`;
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// horario-propio
// ---------------------------------------------------------------------------

async function seccionHorarioPropio() {
  console.log("== horario-propio ==");
  await empezar();
  const ruiz = F.ruiz.sesion;
  const rutaRuiz = `/api/agenda/profesionales/${C.prof.ruiz}/franjas`;
  try {
    const lectura = await api(rutaRuiz, {}, ruiz);
    ok("P3 el doctor lee su horario", lectura.status === 200 && lectura.json?.puedo === "propio" && (lectura.json?.franjas ?? []).length > 0, `${visto(lectura)} puedo=${lectura.json?.puedo}`);
    const ajeno = await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`, {}, ruiz);
    ok("P3 no lee el de otro", ajeno.status === 403, visto(ajeno));

    const vigentes = lectura.json?.franjas ?? [];
    const sabado = { dia: "sat", inicio: "08:00", fin: "10:00", sedeId: C.sedes.poblado, servicioIds: null };
    const agregado = await api(rutaRuiz, { method: "PUT", body: { franjas: [...vigentes, sabado] } }, ruiz);
    ok("S1 un cambio sin citas aplica ya", agregado.status === 200 && agregado.json?.estado === "aplicado", visto(agregado) + ` ${JSON.stringify(agregado.json)}`);
    const despues = await api(rutaRuiz, {}, ruiz);
    const verSupervisor = await api("/api/agenda/pendientes", {}, F.supervisor.sesion);
    const cambios = (verSupervisor.json?.pendientes ?? []).filter((p) => p.tipo === "cambio_aplicado" && p.profesional?.id === C.prof.ruiz);
    ok(
      "S1 el supervisor ve el cambio aplicado",
      (despues.json?.franjas ?? []).some((f) => f.dia === "sat" && f.inicio === "08:00") && cambios.length === 1,
      `${visto(verSupervisor)} cambios=${cambios.length}`
    );

    // Con una cita el lunes por la tarde, quitar esa tarde no se aplica.
    const cita = await agendar(F.propio, utcDe(FECHAS.LUN, "15:00"), C.prof.ruiz);
    const sinLaTarde = (despues.json?.franjas ?? []).filter((f) => !(f.dia === "mon" && f.inicio === "14:00"));
    const pendiente = await api(rutaRuiz, { method: "PUT", body: { franjas: sinLaTarde } }, ruiz);
    const [intacta] = await sql`SELECT status FROM booking WHERE id = ${cita}`;
    const [{ n: lunesTarde }] = await sql`SELECT count(*)::int AS n FROM franja_profesional
      WHERE profesional_id = ${C.prof.ruiz} AND dia = 'mon' AND inicio = '14:00'`;
    ok(
      "S2 un cambio con citas queda pendiente del supervisor",
      pendiente.status === 202 && pendiente.json?.estado === "pendiente" && intacta?.status === "agendada" && lunesTarde === 1,
      `${visto(pendiente)} ${JSON.stringify(pendiente.json)} cita=${intacta?.status} lunesTarde=${lunesTarde}`
    );
  } finally {
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  api: seccionApi,
  sse: seccionSse,
  reparto: seccionReparto,
  marcar: seccionMarcar,
  "horario-propio": seccionHorarioPropio,
};

/** Las cuentas y los pacientes que comparten todas las secciones; no cambian de una a otra. */
async function montar() {
  await prepararBase();
  await prepararCatalogo();
  await prepararHorarios();
  await limpiarEstado();
  await encenderModo();
  F.ruiz = await cuentaDeEquipo(EMAIL_RUIZ, "profesional", []);
  F.sinVincular = await cuentaDeEquipo(EMAIL_SIN_VINCULAR, "profesional", []);
  F.supervisor = await cuentaDeEquipo(EMAIL_SUPERVISOR, "supervisor", [C.sedes.poblado]);
  F.operador = await cuentaDeEquipo(EMAIL_OPERADOR, "operador", [C.sedes.poblado]);
  await vincularARuiz();
  F.ajeno = await pacienteNuevo(1);
  F.propio = await pacienteNuevo(2);
  await asumir(F.ajeno.conversationId);
  await asumir(F.propio.conversationId);
}

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(TODAS);
  await montar();
  try {
    for (const nombre of corren) {
      await SECCION[nombre]();
    }
  } finally {
    // La cuenta vuelve a quedar sin vincular (Ajustes → Doctores dice «Sin cuenta») y las citas, canceladas.
    await api(`/api/agenda/profesionales/${C.prof.ruiz}`, { method: "PATCH", body: { memberId: null } }).catch(() => {});
    await limpiarEstado().catch(() => {});
    if (F.reales.respuesta) await api(`/api/quick-replies/${F.reales.respuesta}`, { method: "DELETE" }).catch(() => {});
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
