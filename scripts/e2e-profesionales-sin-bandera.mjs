/**
 * Self-test E2E de comportamiento — 075: con la bandera `PROFESIONALES` apagada
 * (y, aparte, con la bandera encendida y el interruptor «Agendar por doctor»
 * apagado) la app responde y se ve exactamente como antes de la 075.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.7
 * Contrato que se comprueba: specs/075-agenda-por-profesional/contracts/agenda-profesionales.md § 0
 *
 * Es la prueba permanente de la promesa central de la 075: una clínica que no
 * enciende nada no nota nada. Dos modos, el mismo guion:
 *
 *   MODO=bandera (por defecto) — la app corre con PROFESIONALES=off:
 *     PROFESIONALES=off node --env-file=.env.e2e-075 node_modules/next/dist/bin/next dev -p 3260
 *     (una variable del proceso gana a la del archivo). Exige
 *     `/api/health` con `features.profesionales === false` y `agenda === true`.
 *   MODO=interruptor — la app corre con las banderas encendidas y el guion
 *     apaga el interruptor al empezar y lo deja como estaba en un `finally`.
 *     Exige `features.profesionales === true`. Las filas que solo tienen
 *     sentido con la bandera apagada (las rutas nuevas dan 404, el rol
 *     Profesional no se ofrece…) no corren: el registro las lista como
 *     `NO APLICA`, con el porqué.
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   rutas     — cada ruta nueva de la 075, sacada del disco, responde 401 sin
 *               sesión y 404 con ella (también las mutaciones, sin escribir).
 *   llaves    — las llaves de las respuestas que ya existían: las de antes más
 *               las que el contrato § 0 admite, ni una más.
 *   pantallas — Citas, el cajón de una cita, el diálogo de bloqueo, la ficha,
 *               Equipo, Ajustes y el menú no muestran nada de la 075 y no
 *               piden ninguna ruta de `/api/agenda/`.
 *   citas     — una cita creada con el modo encendido (doctor y consultorio)
 *               se sigue leyendo, moviendo y cancelando; y el supervisor
 *               recibe lo mismo que antes de la 075.
 *   equipo    — el rol Profesional no se ofrece ni se acepta; una cuenta que
 *               ya lo tenía entra sin romperse.
 *   semana    — 080: sus dos rutas dan 404, `salaId` se ignora al agendar y la
 *               Semana de Citas es la de siempre (vale en los dos modos).
 *
 * No llama a `limpiarEstado()` ni a los `preparar*` del catálogo: sus rutas dan
 * 404 con la bandera apagada. Usa lo que dejó `e2e-profesionales-gestion.mjs`
 * (las cuentas `supervisor075`, `operador075` y `ruiz075`, y una cita con
 * doctor y consultorio): si no existe, falla con «corre antes
 * e2e-profesionales-gestion». Lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales-sin-bandera.mjs
 * Requiere la app local en :3260 con los mocks, sobre la base `vocero_075_e2e`
 * (ver scratch/app-075.sh).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE,
  C,
  CORRIDA,
  CLAVE,
  PROPIETARIO,
  api,
  asumir,
  cerebro,
  conReintento,
  guardias,
  navegador,
  nuevaSesion,
  ok,
  pacienteNuevo,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  until,
  usarPropietario,
} from "./lib/profesionales-e2e.mjs";
import { RUTAS_ROL_PROFESIONAL, MUTACIONES_ROL_PROFESIONAL } from "./lib/profesionales-rutas.mjs";
import { semana, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";

const TODAS = ["rutas", "llaves", "pantallas", "citas", "equipo", "semana"];
const MODO = process.env.MODO ?? "bandera";
const CON_BANDERA = MODO === "interruptor";
const FECHAS = semana(new Date());

const EMAIL_SUPERVISOR = "supervisor075@prueba.test";
const EMAIL_OPERADOR = "operador075@prueba.test";
const EMAIL_RUIZ = "ruiz075@prueba.test";

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

// ---------------------------------------------------------------------------
// Lo que hoy (antes de la 075) devuelve cada ruta, y lo que el contrato § 0 admite
// ---------------------------------------------------------------------------
//
// Las listas de «antes» son las llaves de `d9d7ee0` (el último commit sin la
// 075): `BookingListItem` de `src/server/agenda/queries.ts`, las respuestas de
// `src/app/api/bookings`, `calendar/availability`, `calendar/settings`,
// `contacts/[id]` y `bot/*`. Las «admitidas» son las que § 0 deja entrar con
// un valor neutro aunque la bandera esté apagada.

/** Las llaves de una cita de la lista de siempre. */
const CITA_DE_ANTES = [
  "id", "kind", "status", "source", "scheduledAtUtc", "durationMinutes", "date", "time", "weekday", "contact",
  "conversationId", "connector", "meetingLink", "linkPending", "linkNeedsDelivery", "incluyeGoogleMeet", "titulo",
  "ubicacion", "calendarSyncPending", "sede", "tituloMostrado", "sedeEnTitulo", "variasSedes", "linkDelivery",
  "reconnectGoogle", "canManageLink", "isTest", "notes",
];
/** § 0: las cinco que toda cita trae siempre (`null`, `null`, `null`, `0`, `false` mientras no haya nada que mostrar). */
const CITA_ADMITIDAS = ["profesional", "sala", "servicio", "limpiezaMinutos", "puedoGestionar"];
const DETALLE_DE_ANTES = [...CITA_DE_ANTES, "recordatoriosActivos", "envios", "avisos"];
const RANGO_DE_ANTES = ["bookings", "timezone", "weeklyHours", "range", "truncated"];
const AJUSTES_DE_ANTES = [
  "weeklyHours", "slotMinutes", "bufferMinutes", "minNoticeHours", "maxDaysAhead", "timezone", "connector", "meetingLink",
  "googleMeetPorDefecto",
];
/** § 0: `settings` trae siempre estas tres. */
const AJUSTES_ADMITIDOS = ["agendarPorProfesional", "reglaProfesional", "avisosAutomaticos"];
const RECORDATORIOS_DE_ANTES = ["ajustes", "plantillas", "sedesMultiples", "negocio"];
const AJUSTES_RECORDATORIOS_DE_ANTES = [
  "activos", "minutos", "vigentesDesde", "plantillaRecordatorioId", "variablesRecordatorio", "plantillaCancelacionId",
  "variablesCancelacion", "plantillaReprogramacionId", "variablesReprogramacion", "nombreRespaldo", "ubicacionPorDefecto",
];
const OPCIONES_DE_ANTES = ["connector", "googleMeetPorDefecto", "sedes"];
/** § 3.1: con la bandera encendida, `opciones` gana estas tres, vacías con el interruptor apagado. */
const OPCIONES_CON_BANDERA = ["modoProfesional", "servicios", "profesionales"];
const HORA_DE_ANTES = ["startUtc", "endUtc", "label", "dayIso", "dayLabel", "time"];
const CONTACTO_DE_ANTES = ["contact", "anuncio", "stage", "lead"];
const CONTACTO_CAMPOS = ["id", "name", "phone", "notes", "aiPaused", "sinRecordatorios", "stageName", "archivedAt", "source", "priority", "ficha"];
const CONTEXTO_DE_ANTES = ["contact", "conversation", "lead", "adOrigen", "booking", "routing"];
const CONTEXTO_BOOKING_DE_ANTES = ["timezone", "next", "unresolved", "lastClosed"];
const BOT_HORAS_DE_ANTES = ["slots", "diasConAgenda", "query"];
// 078: `windowStart` y `emptyUntil` llegan a toda instancia, con o sin la bandera (H6).
const BOT_QUERY_DE_ANTES = ["date", "status", "coveredUntil", "horizonEnd", "perDay", "windowStart", "emptyUntil"];
const BOT_CITA_DE_ANTES = ["bookingId", "meetingLink", "linkPending", "calendarSyncPending", "includeGoogleMeet", "label"];
const CREAR_CITA_DE_ANTES = ["booking", ...BOT_CITA_DE_ANTES];
const HORA_OFRECIDA_DE_ANTES = ["startUtc", "label"];
/** El texto de siempre cuando quien opera la cita no lleva su conversación (`SIN_LA_CONVERSACION` de `bookings/[id]/route.ts`). */
const SIN_LA_CONVERSACION =
  "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.";

const ordenadas = (llaves) => [...llaves].sort();
const llavesDe = (objeto) => ordenadas(Object.keys(objeto ?? {}));
/** «sobran: …; faltan: …» para el `extra` de una fila de llaves. */
function diferencia(reales, esperadas) {
  const sobran = reales.filter((k) => !esperadas.includes(k));
  const faltan = esperadas.filter((k) => !reales.includes(k));
  return `sobran=${JSON.stringify(sobran)} faltan=${JSON.stringify(faltan)}`;
}
/** `ok` de una fila de llaves: exactamente esas, ni una más ni una menos. */
function llaves(etiqueta, objeto, esperadas, extra = "") {
  const reales = llavesDe(objeto);
  const buenas = ordenadas(esperadas);
  ok(etiqueta, JSON.stringify(reales) === JSON.stringify(buenas), `${diferencia(reales, buenas)} ${extra}`.trim());
}

/** Una fila que no corre en este modo: se dice en el registro y por qué (no es un `SKIP`). */
let noAplican = 0;
function noAplica(etiqueta, porque) {
  noAplican++;
  console.log(`  NO APLICA ${etiqueta} — ${porque}`);
}

// ---------------------------------------------------------------------------
// Las rutas nuevas, del disco
// ---------------------------------------------------------------------------

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAIZ_API = path.join(RAIZ, "src", "app", "api");
/** Las dos rutas nuevas que no viven bajo `/api/agenda/`. Si una se mueve, la fila de la lista lo dice. */
const EXTRAS_FUERA_DE_AGENDA = ["/api/bookings/[id]/opciones", "/api/settings/vocabulario"];
const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** Las pantallas nuevas (carpetas bajo `src/app/(app)`): sin la bandera no existen. */
const CARPETAS_DE_PANTALLAS_NUEVAS = ["settings/profesionales", "settings/salas", "settings/servicios", "bookings/disponibilidad"];

function archivosDe(raiz, nombre) {
  const encontrados = [];
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) recorrer(ruta);
      else if (e.name === nombre) encontrados.push(ruta);
    }
  };
  recorrer(raiz);
  return encontrados;
}

/**
 * Las rutas de la 075, con los métodos que cada una exporta. Es nueva toda ruta
 * bajo `/api/agenda/` (esa carpeta no existía antes), las dos de la lista de
 * arriba y cualquier otra que importe `profesionalesDisabledResponse`. Una ruta
 * nueva en esa carpeta sin su guarda ES la fila en rojo: no hay una lista que
 * mantener a mano.
 */
function rutasNuevas() {
  const rutas = [];
  for (const archivo of archivosDe(RAIZ_API, "route.ts")) {
    const ruta = `/api/${path.relative(RAIZ_API, path.dirname(archivo)).split(path.sep).join("/")}`;
    const codigo = readFileSync(archivo, "utf8");
    const esNueva =
      ruta.startsWith("/api/agenda/") || EXTRAS_FUERA_DE_AGENDA.includes(ruta) || codigo.includes("profesionalesDisabledResponse");
    if (!esNueva) continue;
    const metodos = METODOS.filter((m) => new RegExp(`export (const|async function) ${m}\\b|\\b${m} =`).test(codigo));
    rutas.push({ ruta, metodos });
  }
  return rutas.sort((a, b) => a.ruta.localeCompare(b.ruta));
}

/** Las pantallas nuevas (`page.tsx` bajo las carpetas de arriba), con un id inventado donde hay `[id]`. */
function pantallasNuevas() {
  const raiz = path.join(RAIZ, "src", "app", "(app)");
  return CARPETAS_DE_PANTALLAS_NUEVAS.flatMap((carpeta) =>
    archivosDe(path.join(raiz, carpeta), "page.tsx").map((archivo) => {
      const relativa = path.relative(raiz, path.dirname(archivo)).split(path.sep).join("/");
      return `/${relativa}`.replace(/\[\w+\]/g, "x_075_noexiste");
    })
  );
}

const conIdInventado = (ruta) => ruta.replace(/\[\w+\]/g, "x_075_noexiste");

/** Una petición sin sesión: nunca lleva cookie. */
async function sinSesion(metodo, ruta) {
  return conReintento(async () => {
    const res = await fetch(`${BASE}${ruta}`, {
      method: metodo,
      headers: { origin: BASE, "content-type": "application/json" },
      body: metodo === "GET" ? undefined : "{}",
      signal: AbortSignal.timeout(60000),
      redirect: "manual",
    });
    return { status: res.status, texto: await res.text() };
  }, `${metodo} ${ruta}`);
}

/** Una petición con la sesión dada, devolviendo el texto crudo (la guarda responde 404 SIN cuerpo). */
async function conSesion(sesion, metodo, ruta) {
  return conReintento(async () => {
    const res = await sesion.request.fetch(`${BASE}${ruta}`, {
      method: metodo,
      headers: { origin: BASE, "content-type": "application/json" },
      data: metodo === "GET" ? undefined : {},
      failOnStatusCode: false,
      timeout: 60000,
      maxRedirects: 0,
    });
    return { status: res.status(), texto: await res.text() };
  }, `${metodo} ${ruta}`);
}

// ---------------------------------------------------------------------------
// Lo que el guion necesita encontrado (y falla si no lo hay)
// ---------------------------------------------------------------------------

const sesiones = {};
/** Ids que salen de la base de lo que dejó `gestion`. */
const dejado = { citaPrevia: null, prof: null, sala: null };
/** Lo que el guion crea y cancela al terminar. */
const creadas = [];

async function sesionDeCuenta(email) {
  return nuevaSesion(75, { email, password: CLAVE, nombre: email.split("@")[0] });
}

/**
 * Entra como propietario y comprueba que `gestion` dejó lo que este guion usa.
 * Sin ello no hay nada que comprobar: falla con el mensaje de la tarea.
 */
async function prepararSesiones() {
  usarPropietario(await nuevaSesion(75, PROPIETARIO));
  const [org] = await sql`SELECT m.organization_id AS id FROM member m JOIN "user" u ON u.id = m.user_id
    WHERE u.email = ${PROPIETARIO.email} ORDER BY m.created_at LIMIT 1`;
  if (!org) throw new Error("el propietario no tiene organización: corre antes e2e-profesionales-gestion");
  C.organizationId = org.id;
  const cuentas = await sql`SELECT u.email, m.role FROM member m JOIN "user" u ON u.id = m.user_id
    WHERE m.organization_id = ${org.id} AND u.email IN ${sql([EMAIL_SUPERVISOR, EMAIL_OPERADOR, EMAIL_RUIZ])}`;
  const rol = Object.fromEntries(cuentas.map((c) => [c.email, c.role]));
  if (rol[EMAIL_SUPERVISOR] !== "supervisor" || rol[EMAIL_OPERADOR] !== "member" || rol[EMAIL_RUIZ] !== "profesional") {
    throw new Error(`faltan las cuentas del equipo (${JSON.stringify(rol)}): corre antes e2e-profesionales-gestion`);
  }
  const sedes = (await api("/api/settings/sedes")).json?.sedes ?? [];
  C.sedes = Object.fromEntries(sedes.map((s) => [s.nombre.toLowerCase(), s.id]));
  if (!C.sedes.poblado) throw new Error("no está la sede Poblado: corre antes e2e-profesionales-gestion");
  sesiones.supervisor = await sesionDeCuenta(EMAIL_SUPERVISOR);
  sesiones.operador = await sesionDeCuenta(EMAIL_OPERADOR);
  sesiones.ruiz = await sesionDeCuenta(EMAIL_RUIZ);
}

/** La cita por venir, con doctor y consultorio, que dejó `gestion` con el modo encendido. */
async function buscarCitaPrevia() {
  // La hora va como TEXTO: el controlador lee un `timestamp` sin zona con la zona de esta máquina (Bogotá no es UTC)
  // y un `Date` saldría corrido; `to_char` y `::text` no dependen de dónde corra el guion.
  const [cita] = await sql`SELECT b.id, to_char(b.scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS inicio_iso, b.scheduled_at::text AS inicio_txt, b.status, b.duration_minutes, b.profesional_id, b.sala_id, b.servicio_id,
      p.nombre AS profesional, s.nombre AS sala, c.name AS contacto
    FROM booking b
    JOIN profesional p ON p.id = b.profesional_id
    JOIN sala s ON s.id = b.sala_id
    JOIN contact c ON c.id = b.contact_id
    WHERE b.organization_id = ${C.organizationId} AND b.kind = 'session' AND b.status = 'agendada' AND b.is_test = false
      AND b.servicio_id IS NOT NULL AND b.scheduled_at > now() + interval '1 hour'
    ORDER BY b.scheduled_at LIMIT 1`;
  if (!cita) throw new Error("no hay una cita por venir con doctor y consultorio: corre antes e2e-profesionales-gestion");
  dejado.citaPrevia = cita;
  const [prof] = await sql`SELECT id FROM profesional WHERE organization_id = ${C.organizationId} ORDER BY created_at LIMIT 1`;
  const [sala] = await sql`SELECT id FROM sala WHERE organization_id = ${C.organizationId} ORDER BY created_at LIMIT 1`;
  dejado.prof = prof?.id ?? null;
  dejado.sala = sala?.id ?? null;
}

/** Un día con horas libres (las de siempre) y la `n`-ésima hora de ese día. */
async function horaLibre(dia, n = 0) {
  const horas = (await api(`/api/calendar/availability?from=${dia}&to=${dia}`)).json?.slots ?? [];
  const hora = horas[n];
  if (!hora) throw new Error(`no hay una hora libre #${n} el ${dia}`);
  return hora;
}

/** Agenda como siempre (sin doctor ni tipo de cita); devuelve la respuesta y apunta la cita para cancelarla al final. */
async function agendarComoSiempre(paciente, hora, sesion) {
  const r = await api(
    "/api/bookings",
    { method: "POST", body: { kind: "session", contactId: paciente.contactId, conversationId: paciente.conversationId, startUtc: hora.startUtc } },
    sesion
  );
  if (r.json?.booking?.id) creadas.push(r.json.booking.id);
  return r;
}

/** Lo que la base guardó de una cita; `inicio` es el instante en UTC como texto ISO (ver `buscarCitaPrevia`). */
const citaPorSql = async (id) =>
  (await sql`SELECT status, to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS inicio, profesional_id, sala_id, servicio_id
    FROM booking WHERE id = ${id}`)[0] ?? null;

// ---------------------------------------------------------------------------
// El navegador
// ---------------------------------------------------------------------------

/** Como `visitar` de e2e-profesionales-pantallas.mjs: espera a `load` y repite una vez si `next dev` se reinició. */
async function visitar(page, ruta) {
  const ir = async () => {
    await page.goto(`${BASE}${ruta}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForLoadState("load", { timeout: 90000 });
  };
  try {
    await conReintento(ir, `GET ${ruta}`);
  } catch (e) {
    if (!/Timeout/.test(String(e?.message))) throw e;
    await until(async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200, 120000);
    await ir();
  }
}

/** Todo lo que una página pide a `/api/agenda/`: `["GET /api/agenda/pendientes/cuenta", …]`. */
function vigilarAgenda(page, pedidas) {
  page.on("request", (q) => {
    const { pathname } = new URL(q.url());
    if (pathname.startsWith("/api/agenda/")) pedidas.push(`${q.method()} ${pathname}`);
  });
}

// ---------------------------------------------------------------------------
// rutas
// ---------------------------------------------------------------------------

async function seccionRutas() {
  console.log("== rutas ==");
  if (CON_BANDERA) {
    noAplica(
      "R3 las rutas nuevas piden sesión y responden 404 (y las pantallas nuevas también)",
      "con la bandera encendida las rutas nuevas existen: las cubren los demás guiones (e2e-profesionales y compañía)"
    );
    return;
  }
  const rutas = rutasNuevas();
  const llamadas = rutas.flatMap(({ ruta, metodos }) => metodos.map((metodo) => ({ metodo, ruta: conIdInventado(ruta), de: ruta })));
  const lecturas = llamadas.filter((l) => l.metodo === "GET");
  const escrituras = llamadas.filter((l) => l.metodo !== "GET");
  const propietario = sesionDelPropietario();

  ok(
    "R3 la lista de rutas nuevas sale del disco",
    rutas.length >= 18 && EXTRAS_FUERA_DE_AGENDA.every((e) => rutas.some((r) => r.ruta === e)) && escrituras.length >= 15,
    `rutas=${rutas.length} lecturas=${lecturas.length} escrituras=${escrituras.length}`
  );
  const clasificadas = [...Object.keys(RUTAS_ROL_PROFESIONAL), ...Object.keys(MUTACIONES_ROL_PROFESIONAL).map((k) => k.split(" ")[1])].filter((r) =>
    r.startsWith("/api/agenda/")
  );
  const sinCubrir = clasificadas.filter((r) => !rutas.some((x) => x.ruta === r));
  ok("R3 la lista cubre todas las rutas de /api/agenda/ que la cuenta del doctor tiene clasificadas", sinCubrir.length === 0, JSON.stringify(sinCubrir));

  // Antes de pedir nada, lo que las mutaciones podrían escribir.
  const contar = async () => {
    const [f] = await sql`SELECT
      (SELECT count(*) FROM especialidad)::int AS especialidades, (SELECT count(*) FROM profesional)::int AS profesionales,
      (SELECT count(*) FROM sala)::int AS salas, (SELECT count(*) FROM servicio)::int AS servicios,
      (SELECT count(*) FROM franja_profesional)::int AS franjas, (SELECT count(*) FROM solicitud_cambio)::int AS solicitudes,
      (SELECT count(*) FROM pendiente_agenda)::int AS pendientes, (SELECT count(*) FROM booking)::int AS citas,
      (SELECT count(*) FROM booking WHERE status = 'cancelada')::int AS canceladas`;
    return JSON.stringify(f);
  };
  const antes = await contar();

  const sinPedir = [];
  for (const l of llamadas) {
    const r = await sinSesion(l.metodo, l.ruta);
    if (r.status !== 401) sinPedir.push(`${l.metodo} ${l.ruta} → ${r.status}`);
  }
  ok("R3 sin sesión las rutas nuevas piden sesión", sinPedir.length === 0, sinPedir.join("; "));

  const noExisten = [];
  for (const l of lecturas) {
    const r = await conSesion(propietario, l.metodo, l.ruta);
    // La guarda responde 404 SIN cuerpo: un 404 con cuerpo es «no encontrado» de la ruta, o sea que la guarda no está.
    if (r.status !== 404 || r.texto !== "") noExisten.push(`${l.metodo} ${l.ruta} → ${r.status} ${r.texto.slice(0, 60)}`);
  }
  ok("R3 con sesión las rutas nuevas no existen", noExisten.length === 0, noExisten.join("; "));

  const mutan = [];
  for (const l of escrituras) {
    const r = await conSesion(propietario, l.metodo, l.ruta);
    if (r.status !== 404 || r.texto !== "") mutan.push(`${l.metodo} ${l.ruta} → ${r.status} ${r.texto.slice(0, 60)}`);
  }
  ok("R3 con sesión las mutaciones nuevas no existen (404, nunca 2xx ni 500)", mutan.length === 0, mutan.join("; "));
  ok("R3 las mutaciones nuevas no escribieron nada", (await contar()) === antes, `${antes} → ${await contar()}`);

  const paginas = pantallasNuevas();
  const existen = [];
  for (const ruta of paginas) {
    const r = await conSesion(propietario, "GET", ruta);
    if (r.status !== 404) existen.push(`${ruta} → ${r.status}`);
  }
  ok(
    "R3 con sesión las pantallas nuevas responden 404",
    paginas.length >= 5 && existen.length === 0,
    `${paginas.length} pantallas; ${existen.join("; ")}`
  );

  // La sede se sigue editando: existe siempre (la dirección sirve a los recordatorios).
  const sedes = (await api("/api/settings/sedes")).json?.sedes ?? [];
  const poblado = sedes.find((s) => s.nombre === "Poblado");
  const direccion = poblado?.direccion ?? null;
  try {
    const nueva = `${direccion ?? "Cra 43A # 1-50, Medellín"} `.trim();
    const r = await api(`/api/settings/sedes/${poblado?.id}`, { method: "PATCH", body: { direccion: nueva } });
    ok("R3 la sede se sigue editando", r.status === 200 && r.json?.sede?.direccion === nueva, visto(r));
  } finally {
    if (poblado) await api(`/api/settings/sedes/${poblado.id}`, { method: "PATCH", body: { direccion } });
  }
  const salud = (await api("/api/health")).json;
  ok("R3 /api/health dice que la bandera está apagada y la agenda encendida", salud?.features?.profesionales === false && salud?.features?.agenda === true, JSON.stringify(salud?.features));
}

// ---------------------------------------------------------------------------
// llaves
// ---------------------------------------------------------------------------

async function seccionLlaves() {
  console.log("== llaves ==");
  const { MAR, MIE } = FECHAS;
  const rango = `from=${FECHAS.LUN}&to=${FECHAS.SAB}`;

  // -- las lecturas de citas ------------------------------------------------------------
  const lista = await api(`/api/bookings?${rango}`);
  const citas = lista.json?.bookings ?? [];
  llaves("R3 GET /api/bookings con rango trae las llaves de siempre y ninguna más (sin recursos)", lista.json, RANGO_DE_ANTES);
  const sinRango = await api("/api/bookings");
  llaves("R3 GET /api/bookings sin rango trae solo bookings", sinRango.json, ["bookings"]);
  const distintas = citas.filter((c) => JSON.stringify(llavesDe(c)) !== JSON.stringify(ordenadas([...CITA_DE_ANTES, ...CITA_ADMITIDAS])));
  ok(
    "R3 cada cita de la lista trae las llaves de siempre y las cinco que § 0 admite",
    citas.length > 0 && distintas.length === 0,
    `${citas.length} citas; ${distintas[0] ? diferencia(llavesDe(distintas[0]), [...CITA_DE_ANTES, ...CITA_ADMITIDAS]) : ""}`
  );

  // Una cita de siempre (sin doctor, sala ni tipo de cita) agendada por el propietario: «R3 se agenda como siempre».
  const pacienteA = await pacienteNuevo(1);
  const tomado = await asumir(pacienteA.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo del paciente: ${visto(tomado)}`);
  const horaA = await horaLibre(MAR, 0);
  const creada = await agendarComoSiempre(pacienteA, horaA);
  ok("R3 se agenda como siempre [ya pasa]", creada.status === 201 && typeof creada.json?.booking?.id === "string", visto(creada));
  if (creada.status !== 201) throw new Error(`sin la cita de siempre no hay más que comprobar: ${visto(creada)}`);
  const citaA = creada.json.booking.id;
  llaves("R3 el 201 de POST /api/bookings no gana agenda, servicio ni lugar", creada.json, CREAR_CITA_DE_ANTES);
  const filaA = await citaPorSql(citaA);
  ok(
    "R3 la cita agendada como siempre no tiene doctor, consultorio ni tipo de cita",
    filaA?.profesional_id === null && filaA?.sala_id === null && filaA?.servicio_id === null,
    JSON.stringify(filaA)
  );

  const detalle = await api(`/api/bookings/${citaA}`);
  llaves("R3 GET /api/bookings/{id} trae las llaves de siempre y las cinco que § 0 admite", detalle.json?.booking, [...DETALLE_DE_ANTES, ...CITA_ADMITIDAS]);
  llaves("R3 el detalle trae `avisos` con las dos llaves de hoy (sin cambio_profesional)", detalle.json?.booking?.avisos, ["cancelacion", "reprogramacion"]);
  const b = detalle.json?.booking;
  // `puedoGestionar` depende de la BANDERA, no del interruptor (tasks.md, fase 6): con ella encendida el propietario
  // gestiona todas las citas, así que en este modo es `true`. Con la bandera apagada, `false` para todos.
  ok(
    CON_BANDERA
      ? "R3 la cita de siempre trae sus cuatro valores neutros y puedoGestionar true para el propietario (el permiso es de la bandera)"
      : "R3 la cita de siempre trae los cinco valores neutros",
    b?.profesional === null && b?.sala === null && b?.servicio === null && b?.limpiezaMinutos === 0 && b?.puedoGestionar === CON_BANDERA,
    JSON.stringify([b?.profesional, b?.sala, b?.servicio, b?.limpiezaMinutos, b?.puedoGestionar])
  );
  const deSupervisor = await api(`/api/bookings?${rango}`, {}, sesiones.supervisor);
  ok(
    CON_BANDERA
      ? "R3 el supervisor recibe la lista con las mismas llaves; puedoGestionar sale true en las citas de su sede (el permiso es de la bandera)"
      : "R3 el supervisor recibe la lista con las mismas llaves y puedoGestionar en false",
    deSupervisor.status === 200 &&
      JSON.stringify(llavesDe(deSupervisor.json)) === JSON.stringify(ordenadas(RANGO_DE_ANTES)) &&
      (deSupervisor.json?.bookings ?? []).some((c) => c.id === citaA) &&
      (deSupervisor.json?.bookings ?? []).filter((c) => c.id === citaA).every((c) => c.puedoGestionar === CON_BANDERA) &&
      (CON_BANDERA || (deSupervisor.json?.bookings ?? []).every((c) => c.puedoGestionar === false)),
    `${visto(deSupervisor)} llaves=${JSON.stringify(llavesDe(deSupervisor.json))}`
  );

  // -- la ficha del contacto ------------------------------------------------------------
  const ficha = await api(`/api/contacts/${pacienteA.contactId}`);
  llaves("R3 GET /api/contacts/{id} trae las llaves de siempre (sin profesionalHabitual)", ficha.json, CONTACTO_DE_ANTES);
  llaves("R3 el contacto trae sus campos de siempre", ficha.json?.contact, CONTACTO_CAMPOS);
  const habitual = dejado.prof;
  const parche = await api(`/api/contacts/${pacienteA.contactId}`, { method: "PATCH", body: { profesionalHabitualId: habitual } });
  const [guardado] = await sql`SELECT profesional_habitual_id AS habitual FROM contact WHERE id = ${pacienteA.contactId}`;
  ok(
    "R3 el doctor habitual se ignora: 200, la respuesta de siempre y nada guardado",
    parche.status === 200 && JSON.stringify(llavesDe(parche.json)) === JSON.stringify(["contact"]) && guardado?.habitual === null,
    `${visto(parche)} llaves=${JSON.stringify(llavesDe(parche.json))} guardado=${guardado?.habitual}`
  );

  // -- las horas de siempre -------------------------------------------------------------
  const horas = await api(`/api/calendar/availability?${rango}`);
  const conParametros = await api(
    `/api/calendar/availability?${rango}&servicioId=${habitual}&profesionalId=${habitual}&sedeId=${C.sedes.poblado}&cualquiera=1&excludeBookingId=${citaA}`
  );
  llaves(
    CON_BANDERA
      ? "R3 las horas del operador: las llaves de siempre más las tres de `opciones` (vacías con el interruptor apagado)"
      : "R3 las horas son las de hoy [ya pasa]",
    horas.json,
    ["opciones", "slots"]
  );
  llaves(
    CON_BANDERA ? "R3 `opciones` gana modoProfesional, servicios y profesionales (§ 3.1)" : "R3 `opciones` es la de siempre: sin modoProfesional, servicios ni profesionales",
    horas.json?.opciones,
    CON_BANDERA ? [...OPCIONES_DE_ANTES, ...OPCIONES_CON_BANDERA] : OPCIONES_DE_ANTES
  );
  if (CON_BANDERA) {
    const o = horas.json?.opciones;
    ok(
      "R3 con el interruptor apagado `opciones` dice modoProfesional false y no lista a nadie",
      o?.modoProfesional === false && Array.isArray(o?.servicios) && o.servicios.length === 0 && Array.isArray(o?.profesionales) && o.profesionales.length === 0,
      JSON.stringify([o?.modoProfesional, o?.servicios, o?.profesionales])
    );
  }
  const mal = (horas.json?.slots ?? []).filter((s) => JSON.stringify(llavesDe(s)) !== JSON.stringify(ordenadas(HORA_DE_ANTES)));
  ok("R3 cada hora trae las llaves de siempre: sin profesional, sede ni motivo", (horas.json?.slots ?? []).length > 0 && mal.length === 0, mal[0] ? diferencia(llavesDe(mal[0]), HORA_DE_ANTES) : "sin horas");
  ok(
    "R3 los parámetros nuevos de las horas se ignoran: la misma respuesta",
    conParametros.status === 200 && JSON.stringify(conParametros.json) === JSON.stringify(horas.json),
    visto(conParametros)
  );

  // -- los ajustes ----------------------------------------------------------------------
  const ajustes = await api("/api/calendar/settings");
  llaves(
    CON_BANDERA ? "R3 GET /api/calendar/settings gana `profesionales` (disponible y requisitos)" : "R3 GET /api/calendar/settings no trae `profesionales`",
    ajustes.json,
    CON_BANDERA ? ["settings", "profesionales"] : ["settings"]
  );
  llaves("R3 `settings` trae las de siempre y las tres que § 0 admite", ajustes.json?.settings, [...AJUSTES_DE_ANTES, ...AJUSTES_ADMITIDOS]);
  if (CON_BANDERA) {
    llaves("R3 `profesionales` trae solo disponible y requisitos", ajustes.json?.profesionales, ["disponible", "requisitos"]);
    ok(
      "R3 el interruptor está apagado y los avisos automáticos también",
      ajustes.json?.settings?.agendarPorProfesional === false && ajustes.json?.settings?.avisosAutomaticos === false,
      JSON.stringify([ajustes.json?.settings?.agendarPorProfesional, ajustes.json?.settings?.avisosAutomaticos])
    );
  } else {
    // Lo guardado no cambia: apagar la bandera no apaga el interruptor (se conserva por si se vuelve a encender).
    const [antes] = await sql`SELECT agendar_por_profesional AS a FROM calendar_settings WHERE organization_id = ${C.organizationId}`;
    const pedir = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: true } });
    const [despues] = await sql`SELECT agendar_por_profesional AS a FROM calendar_settings WHERE organization_id = ${C.organizationId}`;
    ok(
      "R3 pedir encender el interruptor sin la bandera no da error y no cambia lo guardado",
      pedir.status === 200 && antes?.a === despues?.a,
      `${visto(pedir)} antes=${antes?.a} después=${despues?.a}`
    );
  }
  // Recordatorios y avisos: las llaves de siempre; la cuarta plantilla es aditiva y solo con la bandera encendida.
  const recordatorios = await api("/api/calendar/recordatorios");
  llaves("R3 GET /api/calendar/recordatorios trae las llaves de siempre", recordatorios.json, RECORDATORIOS_DE_ANTES);
  llaves(
    CON_BANDERA
      ? "R3 los ajustes de recordatorios ganan la cuarta plantilla y su variable (vacías con el interruptor apagado)"
      : "R3 los ajustes de recordatorios son los de siempre: sin cuarta plantilla",
    recordatorios.json?.ajustes,
    CON_BANDERA ? [...AJUSTES_RECORDATORIOS_DE_ANTES, "plantillaCambioProfesionalId", "variablesCambioProfesional"] : AJUSTES_RECORDATORIOS_DE_ANTES
  );
  const variableNueva = await api("/api/calendar/recordatorios", { method: "PUT", body: { variablesRecordatorio: ["profesional"] } });
  if (CON_BANDERA) {
    ok("R3 con la bandera la variable «profesional» de los recordatorios se acepta (control)", variableNueva.status === 200, visto(variableNueva));
    const original = recordatorios.json?.ajustes?.variablesRecordatorio ?? [];
    await api("/api/calendar/recordatorios", { method: "PUT", body: { variablesRecordatorio: original } });
  } else {
    ok("R3 la variable «profesional» de los recordatorios se rechaza sin la bandera (422) y no se guarda", variableNueva.status === 422 &&
      !((await api("/api/calendar/recordatorios")).json?.ajustes?.variablesRecordatorio ?? []).includes("profesional"), visto(variableNueva));
  }

  // -- el cerebro -----------------------------------------------------------------------
  const pacienteB = await pacienteNuevo(2);
  const contexto = await cerebro(`/api/bot/context?conversationId=${pacienteB.conversationId}`);
  llaves("R3 el contexto del cerebro es el de hoy [ya pasa]", contexto.json, CONTEXTO_DE_ANTES);
  llaves("R3 `booking` del contexto no trae agendas, servicios ni agendaHabitual", contexto.json?.booking, CONTEXTO_BOOKING_DE_ANTES);
  const horasBot = await cerebro(`/api/bot/availability?conversationId=${pacienteB.conversationId}&date=${MIE}`);
  const conParametrosBot = await cerebro(
    `/api/bot/availability?conversationId=${pacienteB.conversationId}&date=${MIE}&servicioId=${habitual}&agendaId=${habitual}&cualquierProfesional=true`
  );
  llaves("R3 las horas del cerebro son las de hoy [ya pasa]", horasBot.json, BOT_HORAS_DE_ANTES);
  llaves("R3 `query` de las horas del cerebro no gana servicio, agendaPreferida ni motivoVacio", horasBot.json?.query, BOT_QUERY_DE_ANTES);
  const malBot = (horasBot.json?.slots ?? []).filter((s) => JSON.stringify(llavesDe(s)) !== JSON.stringify(ordenadas(HORA_DE_ANTES)));
  ok(
    "R3 cada hora del cerebro trae las llaves de siempre: sin agenda ni lugar",
    (horasBot.json?.slots ?? []).length > 0 && malBot.length === 0,
    malBot[0] ? diferencia(llavesDe(malBot[0]), HORA_DE_ANTES) : `sin horas: ${visto(horasBot)}`
  );
  ok(
    "R3 los parámetros nuevos del cerebro se ignoran: mismas llaves en la misma respuesta",
    conParametrosBot.status === 200 && JSON.stringify(llavesDe(conParametrosBot.json)) === JSON.stringify(ordenadas(BOT_HORAS_DE_ANTES)) &&
      JSON.stringify(llavesDe(conParametrosBot.json?.query)) === JSON.stringify(ordenadas(BOT_QUERY_DE_ANTES)),
    visto(conParametrosBot)
  );
  // Las horas ofrecidas son las de la última consulta con éxito: la del `date` repite la oferta.
  const ofrecidas = (await cerebro(`/api/bot/availability?conversationId=${pacienteB.conversationId}&date=${MIE}`)).json?.slots ?? [];
  const reservada = ofrecidas[0];
  const reserva = reservada
    ? await cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: pacienteB.conversationId, startUtc: reservada.startUtc } })
    : { status: 0, json: null };
  if (reserva.json?.bookingId) creadas.push(reserva.json.bookingId);
  ok("R3 el cerebro agenda como siempre [ya pasa]", reserva.status === 201 && typeof reserva.json?.bookingId === "string", visto(reserva));
  llaves("R3 el 201 del cerebro no gana agenda, servicio ni lugar", reserva.json, BOT_CITA_DE_ANTES);
  const filaB = reserva.json?.bookingId ? await citaPorSql(reserva.json.bookingId) : null;
  ok(
    "R3 la cita del cerebro no tiene doctor, consultorio ni tipo de cita",
    filaB !== null && filaB.profesional_id === null && filaB.sala_id === null && filaB.servicio_id === null,
    JSON.stringify(filaB)
  );
  const contextoConCita = await cerebro(`/api/bot/context?conversationId=${pacienteB.conversationId}`);
  const sig = contextoConCita.json?.booking?.next ?? null;
  ok(
    "R3 la cita del contexto no trae agenda, servicio ni lugar",
    sig !== null && !("agenda" in sig) && !("servicio" in sig) && !("lugar" in sig),
    JSON.stringify(llavesDe(sig))
  );
  // Una hora que no se ofreció: el 409 trae las horas ofrecidas como siempre.
  const noOfrecida = await cerebro("/api/bot/bookings", {
    method: "POST",
    body: { conversationId: pacienteB.conversationId, startUtc: `${MIE}T03:07:00.000Z` },
  });
  const horasDel409 = noOfrecida.json?.slots ?? [];
  ok(
    "R3 el 409 del cerebro trae solo startUtc y label en cada hora",
    noOfrecida.status === 409 && noOfrecida.json?.error?.code === "slot_not_offered" &&
      JSON.stringify(llavesDe(noOfrecida.json)) === JSON.stringify(["error", "slots"]) &&
      horasDel409.every((s) => JSON.stringify(llavesDe(s)) === JSON.stringify(ordenadas(HORA_OFRECIDA_DE_ANTES))),
    `${visto(noOfrecida)} ${JSON.stringify(horasDel409[0] ?? null)}`
  );

  // -- los parámetros nuevos de las escrituras ------------------------------------------
  const reasignar = await api(`/api/bookings/${citaA}`, { method: "PATCH", body: { action: "reassign", profesionalId: habitual } });
  ok(
    CON_BANDERA ? "R3 reassign sobre una cita sin doctor responde 422 invalid_body" : "R3 reassign sin la bandera responde 422 invalid_body",
    reasignar.status === 422 && reasignar.json?.error?.code === "invalid_body",
    visto(reasignar)
  );
  const horaNueva = await horaLibre(MIE, 4);
  const mover = await api(`/api/bookings/${citaA}`, { method: "PATCH", body: { action: "reschedule", startUtc: horaNueva.startUtc, profesionalId: habitual, aviso: "crm" } });
  const trasMover = await citaPorSql(citaA);
  ok(
    "R3 mover con profesionalId y aviso se comporta como siempre: 200 y sin doctor",
    mover.status === 200 && JSON.stringify(llavesDe(mover.json)) === JSON.stringify(["label", "ok"]) && trasMover?.profesional_id === null &&
      trasMover?.inicio === horaNueva.startUtc,
    `${visto(mover)} llaves=${JSON.stringify(llavesDe(mover.json))} ${JSON.stringify(trasMover)}`
  );
  const bloqueo = await api("/api/bookings", {
    method: "POST",
    body: { kind: "block", startUtc: (await horaLibre(MAR, 6)).startUtc, durationMinutes: 30, notes: `bloqueo ${CORRIDA}`, salaId: dejado.sala },
  });
  if (bloqueo.json?.booking?.id) creadas.push(bloqueo.json.booking.id);
  const filaBloqueo = bloqueo.json?.booking?.id ? await citaPorSql(bloqueo.json.booking.id) : null;
  ok(
    "R3 un bloqueo con salaId es el bloqueo general de siempre: el campo se ignora",
    bloqueo.status === 201 && filaBloqueo !== null && filaBloqueo.sala_id === null,
    `${visto(bloqueo)} ${JSON.stringify(filaBloqueo)}`
  );
  const cancelar = await api(`/api/bookings/${citaA}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });
  ok(
    "R3 cancelar con aviso se comporta como siempre: 200, sin pendiente",
    cancelar.status === 200 && JSON.stringify(llavesDe(cancelar.json)) === JSON.stringify(["ok"]),
    `${visto(cancelar)} llaves=${JSON.stringify(llavesDe(cancelar.json))}`
  );
}

// ---------------------------------------------------------------------------
// pantallas
// ---------------------------------------------------------------------------

async function seccionPantallas() {
  console.log("== pantallas ==");
  const propietario = sesionDelPropietario();
  const paciente = await pacienteNuevo(3);
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo del paciente: ${visto(tomado)}`);
  const { MAR } = FECHAS;
  const hora = await horaLibre(MAR, 2);
  const creada = await agendarComoSiempre(paciente, hora);
  if (creada.status !== 201) throw new Error(`no se agendó la cita de la prueba: ${visto(creada)}`);
  const citaId = creada.json.booking.id;

  const pedidas = [];
  const page = await propietario.newPage();
  vigilarAgenda(page, pedidas);
  try {
    // -- Citas ---------------------------------------------------------------------
    await visitar(page, `/bookings?vista=lista&desde=${MAR}&hasta=${MAR}`);
    const lista = page.getByRole("button", { name: "Lista", exact: true }).first();
    await lista.waitFor({ timeout: 90000 });
    const bloquear = page.getByRole("button", { name: "Bloquear horario", exact: true });
    await bloquear.waitFor({ timeout: 90000 });
    const fila = page.getByText(`Paciente ${CORRIDA}-3`).first();
    await fila.waitFor({ timeout: 90000 });
    await sleep(2500);
    const nuevos = {
      porRecurso: await page.getByRole("button", { name: /^Por (doctor|profesional|consultorio|sala)/i }).count(),
      selectores: await page.getByRole("combobox", { name: /^(Sede|Doctor|Profesional)$/ }).count(),
      rejilla: await page.locator("[data-rejilla-recursos]").count(),
      pendientes: await page.locator("button[data-pendientes]").count(),
      contador: await page.locator('[data-contador="pendientes"]').count(),
    };
    ok("R3 Citas no ofrece vista por recurso, filtros ni Pendientes", Object.values(nuevos).every((n) => n === 0), JSON.stringify(nuevos));
    ok("R3 Citas se pinta entera (control): la lista, «Bloquear horario» y la cita de la prueba", (await lista.isVisible()) && (await bloquear.isVisible()) && (await fila.isVisible()));

    // -- el cajón de la cita ----------------------------------------------------------
    const disponibilidad = [];
    page.on("request", (q) => {
      const u = new URL(q.url());
      if (u.pathname === "/api/calendar/availability") disponibilidad.push(u.search);
    });
    const panel = page.locator('aside[role="dialog"]');
    let abierto = false;
    for (let i = 0; i < 60 && !abierto; i++) {
      await fila.click({ timeout: 2000 }).catch(() => {});
      abierto = await panel.isVisible();
      if (!abierto) await sleep(1000);
    }
    await panel.getByRole("button", { name: "Reprogramar", exact: true }).waitFor({ timeout: 30000 });
    const enElCajon = {
      cambiar: await panel.getByRole("button", { name: /^Cambiar/ }).count(),
      recursos: await panel.locator('[data-detalle="recursos"], [data-detalle^="cambiar-"], [data-detalle="profesional"], [data-detalle="sala"], [data-detalle="servicio"]').count(),
      filas: await panel.getByText(/^(Doctor|Consultorio|Profesional|Sala|Tipo de cita|Servicio):/).count(),
    };
    ok("R3 el cajón de la cita no muestra «Cambiar» ni filas de doctor, consultorio o tipo de cita", abierto && Object.values(enElCajon).every((n) => n === 0), JSON.stringify(enElCajon));
    await panel.getByRole("button", { name: "Reprogramar", exact: true }).click();
    await panel.getByRole("group", { name: "Días con huecos" }).waitFor({ timeout: 60000 });
    await until(async () => disponibilidad.length > 0, 15000);
    ok(
      "R3 «Mover a» pide las horas de siempre: sin excludeBookingId ni profesionalId, sin enlace de «cualquiera»",
      disponibilidad.length > 0 && disponibilidad.every((q) => !/excludeBookingId|profesionalId|cualquiera|servicioId/.test(q)) && (await panel.locator('[data-detalle="mover-cualquiera"]').count()) === 0,
      JSON.stringify(disponibilidad)
    );
    await page.keyboard.press("Escape");

    // -- el diálogo de bloqueo -------------------------------------------------------
    await bloquear.click();
    const dialogo = page.getByRole("dialog", { name: "Bloquear horario" });
    await dialogo.waitFor({ timeout: 30000 });
    const campos = await dialogo.locator("select, input").evaluateAll((els) => els.map((e) => e.id));
    ok(
      "R3 el diálogo de bloqueo es el de siempre: día, hora, duración y motivo, sin «Aplica a»",
      JSON.stringify(campos) === JSON.stringify(["bloqueo-dia", "bloqueo-hora", "bloqueo-duracion", "bloqueo-nota"]) && (await dialogo.getByLabel("Aplica a").count()) === 0,
      JSON.stringify(campos)
    );
    await page.keyboard.press("Escape");

    // -- la ficha del contacto ------------------------------------------------------
    const [lectura] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname === `/api/contacts/${paciente.contactId}`, { timeout: 90000 }),
      visitar(page, `/inbox?contact=${paciente.contactId}`),
    ]);
    const notas = page.getByText("Notas del contacto", { exact: true });
    await notas.waitFor({ timeout: 90000 });
    await sleep(2500);
    const habitual = (await page.getByText(/habitual/i).count()) + (await page.getByLabel(/habitual/i).count());
    ok(
      "R3 la ficha del contacto no tiene fila de doctor habitual",
      lectura.status() === 200 && (await notas.isVisible()) && habitual === 0,
      `lectura=${lectura.status()} coincidencias=${habitual}`
    );

    // -- el menú y Ajustes -----------------------------------------------------------
    const etiquetas = await page.locator('nav[aria-label="Secciones"]:visible a').evaluateAll((els) =>
      els.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim()).filter(Boolean)
    );
    ok(
      "R3 el menú del propietario no tiene Mis citas ni Mi disponibilidad ni contador de pendientes",
      etiquetas.some((t) => /^Bandeja/.test(t)) && etiquetas.some((t) => /^Citas/.test(t)) &&
        !etiquetas.some((t) => /Mis citas|Mi disponibilidad/.test(t)) && (await page.locator('[data-contador="pendientes"]').count()) === 0,
      JSON.stringify(etiquetas)
    );
    await visitar(page, "/settings");
    const ajustes = page.getByRole("navigation", { name: "Ajustes" });
    await ajustes.getByRole("link", { name: "WhatsApp", exact: true }).waitFor({ timeout: 90000 });
    const hrefs = await ajustes.locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    const delCatalogo = ["/settings/profesionales", "/settings/salas", "/settings/servicios"];
    if (CON_BANDERA) {
      ok(
        "R3 con la bandera, Ajustes ofrece el catálogo (para cargarlo antes de encender el interruptor)",
        delCatalogo.every((h) => hrefs.includes(h)),
        JSON.stringify(hrefs)
      );
    } else {
      ok("R3 el menú de Ajustes no tiene Doctores, Consultorios ni Tipos de cita", delCatalogo.every((h) => !hrefs.includes(h)) && hrefs.includes("/settings/calendar"), JSON.stringify(hrefs));
    }

    // -- Ajustes → Agenda --------------------------------------------------------------
    await visitar(page, "/settings/calendar");
    await page.getByText("Recordatorios y avisos").first().waitFor({ timeout: 90000 });
    await sleep(2000);
    const tarjeta = page.getByRole("region", { name: /^Agendar por /i });
    const interruptor = page.getByRole("switch", { name: /^Agendar por /i });
    if (CON_BANDERA) {
      await interruptor.first().waitFor({ timeout: 60000 });
      ok(
        "R3 Ajustes → Agenda trae el interruptor «Agendar por …» y está apagado",
        (await interruptor.first().getAttribute("aria-checked")) === "false",
        `aria-checked=${await interruptor.first().getAttribute("aria-checked")}`
      );
    } else {
      ok(
        "R3 Ajustes → Agenda no trae el interruptor «Agendar por …»",
        (await tarjeta.count()) === 0 && (await interruptor.count()) === 0 && (await page.getByText(/Agendar por (doctor|profesional)/i).count()) === 0
      );
    }

    // -- el supervisor y el operador ---------------------------------------------------
    for (const quien of ["supervisor", "operador"]) {
      const suya = await sesiones[quien].newPage();
      const suyas = [];
      vigilarAgenda(suya, suyas);
      try {
        await visitar(suya, `/bookings?vista=lista&desde=${MAR}&hasta=${MAR}`);
        await suya.getByRole("button", { name: "Lista", exact: true }).first().waitFor({ timeout: 90000 });
        await sleep(3000);
        const hay = {
          boton: await suya.locator("button[data-pendientes]").count(),
          contador: await suya.locator('[data-contador="pendientes"]').count(),
          rejilla: await suya.locator("[data-rejilla-recursos]").count(),
        };
        ok(
          `R3 el ${quien} no ve el botón Pendientes ni su contador ni pide pendientes`,
          Object.values(hay).every((n) => n === 0) && !suyas.some((p) => p.includes("/api/agenda/pendientes")),
          `${JSON.stringify(hay)} pedidas=${JSON.stringify([...new Set(suyas)])}`
        );
      } finally {
        await suya.close();
      }
    }
    // El interruptor apagado no dispara los avisos de «a quién se avisa»: ninguna de las pantallas de arriba pidió /api/agenda/.
    const unicas = [...new Set(pedidas)];
    ok(
      "R3 ninguna de esas pantallas pide una ruta de /api/agenda/",
      unicas.length === 0,
      JSON.stringify(unicas)
    );
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// citas
// ---------------------------------------------------------------------------

async function seccionCitas() {
  console.log("== citas ==");
  const propietario = sesionDelPropietario();
  const previa = dejado.citaPrevia;
  const original = { inicioTxt: previa.inicio_txt, estado: previa.status };
  const dia = previa.inicio_iso.slice(0, 10);

  // -- una cita creada con el modo encendido, con la bandera apagada ------------------
  try {
    const leida = await api(`/api/bookings/${previa.id}`);
    const b = leida.json?.booking;
    ok(
      "R3 una cita con doctor y consultorio se sigue leyendo: trae a su doctor, su consultorio y su tipo de cita",
      leida.status === 200 && b?.profesional?.id === previa.profesional_id && b?.sala?.id === previa.sala_id && b?.servicio?.id === previa.servicio_id,
      `${visto(leida)} ${JSON.stringify([b?.profesional, b?.sala, b?.servicio])}`
    );
    ok(
      CON_BANDERA
        ? "R3 esa cita la gestiona el propietario: puedoGestionar true (el permiso es de la bandera)"
        : "R3 esa cita no se puede gestionar por sede: puedoGestionar false",
      b?.puedoGestionar === CON_BANDERA,
      `puedoGestionar=${b?.puedoGestionar}`
    );
    llaves("R3 esa cita trae las mismas llaves que las demás", b, [...DETALLE_DE_ANTES, ...CITA_ADMITIDAS]);
    const enLista = await api(`/api/bookings?from=${FECHAS.LUN}&to=${FECHAS.SAB}`);
    const enRango = (enLista.json?.bookings ?? []).find((c) => c.id === previa.id);
    const sinRango = await api("/api/bookings");
    ok(
      "R3 esa cita sale en las listas (con rango y sin él)",
      enLista.status === 200 && (enRango !== undefined || dia > FECHAS.SAB) &&
        (sinRango.json?.bookings ?? []).some((c) => c.id === previa.id),
      `${visto(enLista)} enRango=${enRango !== undefined}`
    );

    // Se mueve por el camino de siempre a una hora libre del día siguiente al suyo.
    const otroDia = sumarDias(dia, 1);
    const destino = await horaLibre(otroDia, 1).catch(() => horaLibre(dia, 5));
    const mover = await api(`/api/bookings/${previa.id}`, { method: "PATCH", body: { action: "reschedule", startUtc: destino.startUtc } });
    const trasMover = await citaPorSql(previa.id);
    ok(
      "R3 esa cita se mueve sin romperse: 200, la hora nueva y sigue agendada",
      mover.status === 200 && mover.json?.ok === true && trasMover?.status === "agendada" && trasMover?.inicio === destino.startUtc,
      `${visto(mover)} ${JSON.stringify(trasMover)}`
    );
    ok(
      "R3 al moverla conserva a su doctor y su consultorio",
      trasMover?.profesional_id === previa.profesional_id && trasMover?.sala_id === previa.sala_id,
      JSON.stringify([trasMover?.profesional_id, trasMover?.sala_id])
    );
    const cancelar = await api(`/api/bookings/${previa.id}`, { method: "PATCH", body: { action: "cancel" } });
    const trasCancelar = await citaPorSql(previa.id);
    ok("R3 esa cita se cancela sin romperse: 200 y queda cancelada", cancelar.status === 200 && cancelar.json?.ok === true && trasCancelar?.status === "cancelada", `${visto(cancelar)} ${JSON.stringify(trasCancelar)}`);
  } finally {
    // La cita vuelve como estaba, para que la siguiente corrida (y la de la bandera encendida) la encuentre igual.
    // `::text::timestamp`, no `::timestamp`: con el segundo el controlador toma el texto por una fecha de ESTA
    // máquina (Bogotá) y lo guarda corrido cinco horas.
    await sql`UPDATE booking SET status = ${original.estado}, scheduled_at = ${original.inicioTxt}::text::timestamp, updated_at = now() WHERE id = ${previa.id}`;
  }

  // -- el cajón de esa cita con la bandera apagada ---------------------------------------
  const page = await propietario.newPage();
  const pedidas = [];
  vigilarAgenda(page, pedidas);
  try {
    await visitar(page, `/bookings?vista=lista&desde=${dia}&hasta=${dia}`);
    await page.getByRole("button", { name: "Lista", exact: true }).first().waitFor({ timeout: 90000 });
    const panel = page.locator('aside[role="dialog"]');
    const filaPrevia = page.getByText(previa.contacto).first();
    await filaPrevia.waitFor({ timeout: 90000 });
    let abierto = false;
    for (let i = 0; i < 60 && !abierto; i++) {
      await filaPrevia.click({ timeout: 2000 }).catch(() => {});
      abierto = await panel.isVisible();
      if (!abierto) await sleep(1000);
    }
    if (abierto) {
      await panel.getByRole("button", { name: "Reprogramar", exact: true }).waitFor({ timeout: 30000 });
      const enElCajon = {
        cambiar: await panel.getByRole("button", { name: /^Cambiar/ }).count(),
        recursos: await panel.locator('[data-detalle="recursos"], [data-detalle^="cambiar-"]').count(),
        filas: await panel.getByText(/^(Doctor|Consultorio|Profesional|Sala|Tipo de cita|Servicio):/).count(),
      };
      ok(
        "R3 el cajón de una cita con doctor y consultorio no los muestra ni ofrece «Cambiar»",
        Object.values(enElCajon).every((n) => n === 0),
        JSON.stringify(enElCajon)
      );
    } else {
      ok("R3 el cajón de una cita con doctor y consultorio no los muestra ni ofrece «Cambiar»", false, "no se pudo abrir el cajón de la cita previa");
    }
    ok("R3 el cajón de esa cita no pide ninguna ruta de /api/agenda/", pedidas.length === 0, JSON.stringify([...new Set(pedidas)]));
  } finally {
    await page.close();
  }

  // -- el supervisor ---------------------------------------------------------------------
  // Con la bandera apagada nadie lee ni gestiona citas «por sede»: el supervisor opera una cita solo si lleva la
  // conversación de su paciente, como siempre (`puedeOperarCita`); lo fijó `profesionales-lectura.test.ts`.
  // Con la bandera encendida, aunque el interruptor esté apagado, A6 vale: el supervisor mueve y cancela las citas de
  // sus sedes sin el chat (decisión de la fase 6: ese permiso depende de la bandera, no del interruptor).
  const sup = sesiones.supervisor;
  const paciente = await pacienteNuevo(4);
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo del paciente: ${visto(tomado)}`);
  const ajena = await agendarComoSiempre(paciente, await horaLibre(FECHAS.JUE, 0));
  if (ajena.status !== 201) throw new Error(`no se agendó la cita de la prueba: ${visto(ajena)}`);
  const ajenaId = ajena.json.booking.id;
  const otroPaciente = await pacienteNuevo(6);
  const otroTomado = await asumir(otroPaciente.conversationId);
  if (otroTomado.status >= 400) throw new Error(`no se tomó el hilo del paciente: ${visto(otroTomado)}`);
  const otra = await agendarComoSiempre(otroPaciente, await horaLibre(FECHAS.JUE, 1));
  if (otra.status !== 201) throw new Error(`no se agendó la segunda cita de la prueba: ${visto(otra)}`);
  const otraId = otra.json.booking.id;

  const lectura = await api(`/api/bookings/${ajenaId}`, {}, sup);
  ok(
    CON_BANDERA
      ? "A6 el supervisor lee la cita de su sede y trae puedoGestionar true (el permiso es de la bandera)"
      : "A6 el supervisor lee la cita de su sede, como siempre, con puedoGestionar false",
    lectura.status === 200 && lectura.json?.booking?.puedoGestionar === CON_BANDERA,
    visto(lectura)
  );
  if (CON_BANDERA) {
    const mueve = await api(`/api/bookings/${ajenaId}`, { method: "PATCH", body: { action: "reschedule", startUtc: (await horaLibre(FECHAS.JUE, 3)).startUtc } }, sup);
    ok(
      "A6 con la bandera encendida el supervisor mueve la cita de su sede sin llevar el chat; con el interruptor apagado no hay aviso ni pendiente",
      mueve.status === 200 && JSON.stringify(llavesDe(mueve.json)) === JSON.stringify(["label", "ok"]),
      `${visto(mueve)} llaves=${JSON.stringify(llavesDe(mueve.json))}`
    );
    const cancela = await api(`/api/bookings/${ajenaId}`, { method: "PATCH", body: { action: "cancel" } }, sup);
    const quedo = await citaPorSql(ajenaId);
    ok(
      "A6 con la bandera encendida el supervisor cancela la cita de su sede sin llevar el chat",
      cancela.status === 200 && JSON.stringify(llavesDe(cancela.json)) === JSON.stringify(["ok"]) && quedo?.status === "cancelada",
      `${visto(cancela)} llaves=${JSON.stringify(llavesDe(cancela.json))} cita=${quedo?.status}`
    );
  } else {
    const cancelaSinChat = await api(`/api/bookings/${ajenaId}`, { method: "PATCH", body: { action: "cancel" } }, sup);
    const sigue = await citaPorSql(ajenaId);
    ok(
      "A6 el supervisor que no lleva el chat recibe lo de siempre: 403 con el texto de hoy y la cita sigue agendada",
      cancelaSinChat.status === 403 && cancelaSinChat.json?.error?.code === "forbidden" && cancelaSinChat.json?.error?.message === SIN_LA_CONVERSACION && sigue?.status === "agendada",
      `${visto(cancelaSinChat)} ${cancelaSinChat.json?.error?.message ?? ""} cita=${sigue?.status}`
    );
    const muevesinChat = await api(`/api/bookings/${ajenaId}`, { method: "PATCH", body: { action: "reschedule", startUtc: (await horaLibre(FECHAS.JUE, 3)).startUtc } }, sup);
    ok("A6 el supervisor que no lleva el chat tampoco la mueve: 403", muevesinChat.status === 403 && muevesinChat.json?.error?.code === "forbidden", visto(muevesinChat));
  }
  const propia = await pacienteNuevo(5);
  const suyoElChat = await asumir(propia.conversationId, sup);
  const suya = suyoElChat.status < 400 ? await agendarComoSiempre(propia, await horaLibre(FECHAS.VIE, 0), sup) : suyoElChat;
  const cancelaConChat = suya.json?.booking?.id
    ? await api(`/api/bookings/${suya.json.booking.id}`, { method: "PATCH", body: { action: "cancel" } }, sup)
    : suya;
  ok("A6 el supervisor que lleva el chat sí la cancela, como siempre [ya pasa]", cancelaConChat.status === 200 && cancelaConChat.json?.ok === true, `chat=${suyoElChat.status} ${visto(cancelaConChat)}`);
  const operador = await api(`/api/bookings/${otraId}`, { method: "PATCH", body: { action: "cancel" } }, sesiones.operador);
  const sigueOtra = await citaPorSql(otraId);
  ok(
    "A6 el operador que no lleva el chat recibe lo mismo en los dos estados: no la cancela [ya pasa]",
    (operador.status === 403 || operador.status === 404) && sigueOtra?.status === "agendada",
    `${visto(operador)} cita=${sigueOtra?.status}`
  );
  const duenio = await api(`/api/bookings/${otraId}`, { method: "PATCH", body: { action: "cancel" } });
  ok("A6 el propietario sí cancela cualquier cita, sin llevar el chat [ya pasa]", duenio.status === 200, visto(duenio));

  // -- R03: la ausencia de un doctor no cierra la agenda de siempre ------------------------
  // Con la bandera encendida y el interruptor apagado, «No atiende» crea un bloque con `profesional_id`; la agenda
  // de siempre (que no conoce doctores) debe ofrecer las mismas horas que antes de crearlo. Con la bandera apagada
  // esas filas no existen (la ruta responde 404): no hay nada que comprobar.
  if (!CON_BANDERA) {
    noAplica("R03 la ausencia de un doctor no quita huecos a la agenda de siempre", "con la bandera apagada no existen las ausencias (la ruta responde 404)");
    return;
  }
  const horasDe = async (dia) => ((await api(`/api/calendar/availability?from=${dia}&to=${dia}`)).json?.slots ?? []).map((h) => h.startUtc);
  const diaAusencia = FECHAS.MIE;
  const [libre] = await sql`SELECT p.id FROM profesional p WHERE p.organization_id = ${C.organizationId}
    AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.profesional_id = p.id AND b.kind = 'session' AND b.status = 'agendada' AND b.scheduled_at > now())
    ORDER BY p.created_at LIMIT 1`;
  const desde = utcDe(diaAusencia, "08:00");
  const hasta = utcDe(diaAusencia, "12:00");
  let creadaAusencia = null;
  try {
    const antes = await horasDe(diaAusencia);
    const pone = libre
      ? await api("/api/agenda/ausencias", { method: "POST", body: { profesionalId: libre.id, desdeUtc: desde, hastaUtc: hasta, motivo: `075 R03 ${CORRIDA}` } })
      : { status: 0, json: { error: "no hay un doctor sin citas por venir" } };
    [creadaAusencia] = libre
      ? await sql`SELECT id FROM booking WHERE organization_id = ${C.organizationId} AND kind = 'block' AND profesional_id = ${libre.id}
          AND to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = ${desde}`
      : [];
    const despues = await horasDe(diaAusencia);
    ok(
      "R03 con el interruptor apagado la ausencia de un doctor no quita huecos a la agenda de siempre",
      pone.status === 200 && creadaAusencia !== undefined && antes.length > 0 && JSON.stringify(antes) === JSON.stringify(despues),
      `${visto(pone)} bloque=${creadaAusencia?.id ?? "no creado"} antes=${antes.length} despues=${despues.length}`
    );
  } finally {
    if (creadaAusencia?.id) await api(`/api/agenda/ausencias/${creadaAusencia.id}`, { method: "DELETE" }).catch(() => null);
  }
}

// ---------------------------------------------------------------------------
// equipo
// ---------------------------------------------------------------------------

async function seccionEquipo() {
  console.log("== equipo ==");
  const propietario = sesionDelPropietario();
  const miembros = (await api("/api/settings/team")).json?.members ?? [];
  const operador = miembros.find((m) => m.email === EMAIL_OPERADOR);
  const intento = `rechazada${CORRIDA}@prueba.test`;
  const alta = await api("/api/settings/team", {
    method: "POST",
    body: { email: intento, password: CLAVE, nombre: "No", apellido: "Entra", role: "profesional", sedeIds: [] },
  });
  const [creada] = await sql`SELECT count(*)::int AS n FROM "user" WHERE email = ${intento}`;
  if (CON_BANDERA) {
    ok("R3 con la bandera, Equipo acepta el rol Profesional (control del 422 de la bandera apagada)", alta.status < 300 || alta.status === 409, visto(alta));
    noAplica("R3 el rol Profesional se rechaza", "con la bandera encendida el rol existe: lo cubre e2e-profesionales-cuenta");
  } else {
    ok(
      "R3 Equipo no acepta el rol Profesional: 422 «Rol no disponible» y no crea la cuenta",
      alta.status === 422 && JSON.stringify(alta.json).includes("Rol no disponible") && creada.n === 0,
      `${visto(alta)} cuentas=${creada.n}`
    );
    const cambio = operador
      ? await api(`/api/settings/team/${operador.id}`, { method: "PATCH", body: { role: "profesional", sedeIds: [] } })
      : { status: 0, json: null };
    const [rol] = await sql`SELECT role FROM member WHERE id = ${operador?.id ?? ""}`;
    ok("R3 cambiar el rol de un miembro a Profesional se rechaza y su rol sigue igual", cambio.status === 422 && rol?.role === "member", `${visto(cambio)} rol=${rol?.role}`);
    // Si la app aceptó lo que debía rechazar, no dejamos la base rota para los demás guiones: se deshace aquí.
    if (rol?.role && rol.role !== "member" && operador) {
      await api(`/api/settings/team/${operador.id}`, { method: "PATCH", body: { role: "member", sedeIds: operador.sedeIds ?? [] } });
    }
    if (creada.n > 0) {
      await sql`DELETE FROM member WHERE user_id IN (SELECT id FROM "user" WHERE email = ${intento})`;
      await sql`DELETE FROM "user" WHERE email = ${intento}`;
    }
  }

  // -- la pantalla de Equipo ----------------------------------------------------------
  const page = await propietario.newPage();
  const pedidas = [];
  vigilarAgenda(page, pedidas);
  try {
    await visitar(page, "/settings/team");
    await page.locator("#team-name").waitFor({ timeout: 90000 });
    const crear = page.locator("form").filter({ has: page.locator("#team-name") }).locator("select").first();
    await crear.waitFor({ timeout: 30000 });
    const opciones = (await crear.locator("option").allTextContents()).map((t) => t.trim());
    const conRolDeDoctor = opciones.filter((t) => /Doctor|Profesional/i.test(t));
    if (CON_BANDERA) {
      ok("R3 con la bandera, el formulario de Equipo ofrece el rol del doctor", conRolDeDoctor.length === 1, JSON.stringify(opciones));
    } else {
      ok(
        "R3 el formulario de Equipo no ofrece el rol Profesional y sí los de siempre",
        conRolDeDoctor.length === 0 && opciones.some((t) => /Supervisor/.test(t)) && opciones.some((t) => /Operador/.test(t)),
        JSON.stringify(opciones)
      );
    }
    ok("R3 Equipo no pide ninguna ruta de /api/agenda/", pedidas.length === 0, JSON.stringify([...new Set(pedidas)]));
  } finally {
    await page.close();
  }

  // -- una cuenta Profesional que ya existía ------------------------------------------
  if (CON_BANDERA) {
    noAplica(
      "R3 una cuenta Profesional que ya existía entra y cae en /settings/account",
      "con la bandera encendida esa cuenta ve Mis citas y Mi disponibilidad: lo cubre e2e-profesionales-cuenta"
    );
    return;
  }
  const ruiz = await sesiones.ruiz.newPage();
  const suyas = [];
  vigilarAgenda(ruiz, suyas);
  try {
    await visitar(ruiz, "/");
    const enCuenta = await until(async () => new URL(ruiz.url()).pathname === "/settings/account", 45000);
    await ruiz.locator('nav[aria-label="Secciones"]:visible a, main').first().waitFor({ state: "attached", timeout: 30000 });
    await sleep(1500);
    const menu = await ruiz.locator('nav[aria-label="Secciones"]:visible a').evaluateAll((els) =>
      els.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim()).filter(Boolean)
    );
    ok(
      "R3 una cuenta Profesional que ya existía entra sin romperse y cae en /settings/account, sin Mis citas",
      enCuenta && !menu.some((t) => /Mis citas|Mi disponibilidad/.test(t)) && suyas.length === 0,
      `ruta=${new URL(ruiz.url()).pathname} menú=${JSON.stringify(menu)} agenda=${JSON.stringify([...new Set(suyas)])}`
    );
  } finally {
    await ruiz.close();
  }
}

// ---------------------------------------------------------------------------
// semana (080)
// ---------------------------------------------------------------------------

async function seccionSemana() {
  console.log("== semana ==");
  const { MAR } = FECHAS;
  const hora = await horaLibre(MAR, 4);

  const ocupacion = await api(`/api/agenda/ocupacion?from=${MAR}&to=${MAR}`);
  const opciones = await api(`/api/agenda/opciones-de-hora?startUtc=${encodeURIComponent(hora.startUtc)}`);
  ok("P5 sin la bandera las dos rutas nuevas son 404", ocupacion.status === 404 && opciones.status === 404, `ocupacion=${ocupacion.status} opciones=${opciones.status}`);

  const alta = await api("/api/contacts", { method: "POST", body: { name: `Semana ${CORRIDA}`, phone: `57303${CORRIDA}0` } });
  const contactId = alta.json?.contact?.id;
  if (!contactId) throw new Error(`no se creó el contacto de la prueba: ${visto(alta)}`);
  const cita = await api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId, startUtc: hora.startUtc, salaId: "sala_inventada" },
  });
  if (cita.json?.booking?.id) creadas.push(cita.json.booking.id);
  const guardada = cita.json?.booking?.id ? await citaPorSql(cita.json.booking.id) : null;
  ok(
    "P5 sin la bandera salaId se ignora",
    cita.status === 201 && guardada !== null && guardada.sala_id === null,
    `${visto(cita)} sala=${JSON.stringify(guardada?.sala_id)}`
  );

  const page = await sesionDelPropietario().newPage();
  const pedidas = [];
  vigilarAgenda(page, pedidas);
  try {
    await visitar(page, `/bookings?vista=semana&fecha=${MAR}`);
    await page.getByRole("button", { name: "Bloquear horario", exact: true }).waitFor({ timeout: 90000 });
    await page.getByText(`Semana ${CORRIDA}`).first().waitFor({ timeout: 90000 });
    await sleep(2000);
    const nuevos = {
      semana: await page.locator("[data-semana-recursos]").count(),
      riel: await page.getByRole("navigation", { name: /^(Doctores|Profesionales) y / }).count(),
      buscar: await page.getByRole("button", { name: "Buscar hueco" }).count(),
    };
    ok(
      "V7 sin la bandera la Semana es la de hoy",
      Object.values(nuevos).every((n) => n === 0) && pedidas.length === 0,
      `${JSON.stringify(nuevos)} agenda=${JSON.stringify([...new Set(pedidas)])}`
    );
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------

const SECCION = { rutas: seccionRutas, llaves: seccionLlaves, pantallas: seccionPantallas, citas: seccionCitas, equipo: seccionEquipo, semana: seccionSemana };

async function main() {
  if (!["bandera", "interruptor"].includes(MODO)) {
    console.log(`  FAIL MODO debe ser «bandera» o «interruptor» (es ${JSON.stringify(MODO)})`);
    process.exit(1);
  }
  await guardias({ profesionales: CON_BANDERA });
  if (!CON_BANDERA) {
    const salud = await (await fetch(`${BASE}/api/health`)).json();
    if (salud?.features?.agenda !== true) {
      console.log("  FAIL con la bandera apagada la agenda (AGENDA) debe seguir encendida");
      process.exit(1);
    }
  }
  console.log(`== sin bandera · MODO=${MODO} ==`);
  const corren = secciones(TODAS);
  await prepararSesiones();
  await buscarCitaPrevia();
  // El interruptor se apaga al empezar y vuelve a como estaba al terminar.
  let interruptorOriginal = null;
  if (CON_BANDERA) {
    const [fila] = await sql`SELECT agendar_por_profesional AS a FROM calendar_settings WHERE organization_id = ${C.organizationId}`;
    interruptorOriginal = fila?.a ?? false;
    const apagar = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
    if (apagar.status !== 200) throw new Error(`no se apagó el interruptor: ${visto(apagar)}`);
  }
  try {
    for (const nombre of corren) await SECCION[nombre]();
  } finally {
    for (const id of creadas) await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } }).catch(() => null);
    if (CON_BANDERA && interruptorOriginal !== null) {
      await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: interruptorOriginal } }).catch(() => null);
      const [fila] = await sql`SELECT agendar_por_profesional AS a FROM calendar_settings WHERE organization_id = ${C.organizationId}`;
      ok("R3 el interruptor queda como estaba", fila?.a === interruptorOriginal, `antes=${interruptorOriginal} ahora=${fila?.a}`);
    }
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => {
    if (noAplican > 0) console.log(`\n(${noAplican} filas no aplican con MODO=${MODO}; arriba dice cuáles y por qué)`);
    resumen();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
