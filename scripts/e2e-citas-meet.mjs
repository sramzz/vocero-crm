/**
 * Self-test E2E de comportamiento — 069 (C09–C07, C08c): citas de Google
 * Calendar con o sin Meet, título/ubicación/descripción y sincronización
 * idempotente. Guion: tests/e2e/us-citas-meet.md
 *
 * Conduce la app real (API + navegador) contra el Google de mentira
 * (`/api/dev/google-mock`) y lee su estado (`_state`) para comparar lo que de
 * verdad llegó al «calendario»:
 *  - C09/C10: el Meet por defecto es del propietario (403 a supervisor y
 *    operador; otra organización intacta) y se controla en Ajustes → Agenda;
 *  - C03a: el mock registra campos, petición de conferencia e invitados;
 *  - C02a/C02b/C03b: matriz predeterminado × petición, textos, 422 y cero
 *    invitados;
 *  - C04a–C04c: fallo antes de crear y «creado, respuesta perdida» con doble
 *    reintento (el contador no pasa de inicial + 1);
 *  - C05a–C05c: el diálogo del operador (interruptor, siguiente cita con el
 *    valor del propietario, borrador intacto ante un conflicto de horario);
 *  - C06a–C06c: detalle en Citas, reintento y reprogramar/cancelar el mismo
 *    evento sin conferencia;
 *  - C07: la reserva del cerebro (omitir / explícita / horario no ofrecido);
 *  - C08c: Laboratorio sin eventos en el mock; con AGENDA apagada, 404.
 *
 * Uso: node --env-file=.env scripts/e2e-citas-meet.mjs (pnpm test:e2e:citas-meet)
 * Requiere: app viva con AGENDA=on, WA_MOCK_ENABLED=true, BOT_API_KEY, las dos
 * URL de Google apuntando al mock (GOOGLE_CAL_BASE_URL y GOOGLE_OAUTH_BASE_URL
 * = `${APP_BASE_URL}/api/dev/google-mock`), una base SIN organización (el
 * registro público se cierra con la primera) y Playwright. Con AGENDA apagada
 * el proceso de la app y esta variable (AGENDA) deben coincidir: solo se
 * comprueban los 404.
 */
import { createHash, randomUUID } from "node:crypto";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const AGENDA = /^(on|1|true|si|sí|yes)$/i.test((process.env.AGENDA ?? "").trim());
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const PASSWORD = "password-e2e-069c";
const DUENO = "meet-dueno@vocero.test";
const SUPERVISOR = "meet-supervisor@vocero.test";
const OPERADOR = "meet-operador@vocero.test";
const PN = "PN-E2E-MEET";
const TZ = "America/Mexico_City";
const CORRIDA = Date.now();
const TOKEN_MOCK = "google-token-de-mentira";

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000) {
  const t0 = Date.now();
  for (;;) {
    try {
      if (await fn()) return true;
    } catch {
      /* reintenta */
    }
    if (Date.now() - t0 > ms) return false;
    await sleep(250);
  }
}

const dayIn = (instant) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(instant)
  );

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const duenoCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
const supervisorCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
const operadorCtx = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });

async function api(ctx, path, { method = "GET", body, headers = {} } = {}) {
  const res = await ctx.request.fetch(`${BASE}${path}`, {
    method,
    headers: { origin: BASE, "content-type": "application/json", ...headers },
    data: body,
    failOnStatusCode: false,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}
const bot = (path, body, method) =>
  api(duenoCtx, path, { method: method ?? (body ? "POST" : "GET"), body, headers: { "x-api-key": BOT_KEY } });

const gm = {
  estado: async () => (await api(duenoCtx, "/api/dev/google-mock/_state")).json,
  config: (body) => api(duenoCtx, "/api/dev/google-mock/_config", { method: "POST", body }),
  reset: () => api(duenoCtx, "/api/dev/google-mock/_reset", { method: "POST" }),
  total: async () => (await gm.estado()).events.length,
  evento: async (id) => (await gm.estado()).events.find((e) => e.id === id) ?? null,
};

let sql = null;
const fila = async (id) => (id ? (await sql`select * from booking where id = ${id}`)[0] : undefined);

async function entrar(ctx, email, nombre) {
  let r = await api(ctx, "/api/auth/sign-up/email", { method: "POST", body: { email, password: PASSWORD, name: nombre } });
  if (r.status !== 200) r = await api(ctx, "/api/auth/sign-in/email", { method: "POST", body: { email, password: PASSWORD } });
  return r.status === 200;
}

/** Un cliente nuevo por escenario: así cada ficha del calendario es inequívoca. */
let numero = 5214627300000 + (CORRIDA % 90000);
async function lead(nombre) {
  numero += 1;
  const from = String(numero);
  await api(duenoCtx, "/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from, name: nombre, text: "quiero una cita", waMessageId: `wamid.e2e.meet.${CORRIDA}.${numero}` },
  });
  let conv = null;
  await until(async () => {
    const convs = (await api(duenoCtx, "/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.phone === `52${from.slice(3)}`) ?? null;
    return conv;
  });
  if (!conv) throw new Error(`No apareció la conversación de ${nombre}`);
  return conv;
}
/** Cambiar quién atiende choca con el reparto en segundo plano (`version_obsoleta`): se relee y se repite. */
async function cambiarTrabajo(ctx, conv, cuerpo) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const lista = (await api(ctx, "/api/conversations")).json?.conversations ?? [];
    const actual = lista.find((c) => c.id === conv.id) ?? conv;
    r = await api(ctx, `/api/conversations/${conv.id}/trabajo`, {
      method: "POST",
      body: { ...cuerpo, version: actual.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  if (r.status !== 200) console.log(`  (${cuerpo.accion} ${conv.id} → ${r.status} ${JSON.stringify(r.json)})`);
  return r.status === 200;
}
const tomar = (ctx, conv) => cambiarTrabajo(ctx, conv, { accion: "asumir" });

/** El propietario asigna el hilo al operador (que está en línea): así queda «a su cargo». */
let operadorId = null;
async function asignarAlOperador(conv) {
  await api(operadorCtx, "/api/presencia", { method: "PUT", body: { accion: "conectar", sessionId: randomUUID() } });
  return cambiarTrabajo(duenoCtx, conv, { accion: "asignar", memberId: operadorId });
}

const usados = new Set();
async function slots() {
  const avail = (await api(duenoCtx, "/api/calendar/availability")).json?.slots ?? [];
  const hoy = dayIn(Date.now());
  return avail.filter((s) => s.dayIso > hoy && !usados.has(s.startUtc));
}
async function slot() {
  const libres = await slots();
  const s = libres[0];
  if (!s) throw new Error("Sin horarios libres");
  usados.add(s.startUtc);
  return s;
}
const hayHueco = async (startUtc) =>
  ((await api(duenoCtx, "/api/calendar/availability")).json?.slots ?? []).some((s) => s.startUtc === startUtc);

const reservar = (conv, s, extra = {}) =>
  api(duenoCtx, "/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: conv.contact.id, conversationId: conv.id, startUtc: s.startUtc, ...extra },
  });
const poner = (valor) => api(duenoCtx, "/api/calendar/settings", { method: "PUT", body: { googleMeetPorDefecto: valor } });
const detalle = async (id) => (await api(duenoCtx, `/api/bookings/${id}`)).json?.booking;
const operar = (ctx, id, action) => api(ctx, `/api/bookings/${id}`, { method: "PATCH", body: { action } });

async function main() {
  if (!BOT_KEY) throw new Error("Falta BOT_API_KEY en el entorno.");
  sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });

  console.log("== Preparación ==");
  ok("el propietario entra", await entrar(duenoCtx, DUENO, "Dueño Meet"));

  if (!AGENDA) {
    console.log("\n== C08c: con la agenda apagada, las rutas de reserva son 404 ==");
    const rutas = [
      ["GET", "/api/bookings"],
      ["POST", "/api/bookings", { kind: "session", contactId: "ct_x", startUtc: "2026-12-02T14:00:00Z" }],
      ["PATCH", "/api/bookings/bk_x", { action: "retry_sync" }],
      ["GET", "/api/calendar/settings"],
      ["PUT", "/api/calendar/settings", { googleMeetPorDefecto: false }],
      ["GET", "/api/calendar/availability"],
    ];
    for (const [method, ruta, body] of rutas) {
      const r = await api(duenoCtx, ruta, { method, body });
      ok(`${method} ${ruta} → 404`, r.status === 404, `status=${r.status}`);
    }
    const crearBot = await bot("/api/bot/bookings", { conversationId: "cv_x", startUtc: "2026-12-02T14:00:00Z" });
    ok("POST /api/bot/bookings → 404", crearBot.status === 404, `status=${crearBot.status}`);
    const moverBot = await bot("/api/bot/bookings", { conversationId: "cv_x", startUtc: "2026-12-02T14:00:00Z" }, "PATCH");
    ok("PATCH /api/bot/bookings → 404", moverBot.status === 404, `status=${moverBot.status}`);
    return;
  }

  console.log("\n== Preparación: WhatsApp, Google simulado, equipo ==");
  await api(duenoCtx, "/api/settings/whatsapp", { method: "PUT", body: { wabaId: "WABA-MEET", phoneNumberId: PN, token: "tok-e2e" } });
  const conectado = await api(duenoCtx, "/api/settings/google", {
    method: "PUT",
    body: { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" },
  });
  ok("Google simulado conectado", conectado.status === 200, `status=${conectado.status}`);
  const horario = Object.fromEntries(["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [{ start: "09:00", end: "18:00" }]]));
  const cfg = await api(duenoCtx, "/api/calendar/settings", {
    method: "PUT",
    body: { timezone: TZ, weeklyHours: horario, slotMinutes: 30, minNoticeHours: 0, maxDaysAhead: 14, connector: "google" },
  });
  ok("agenda L–V con el conector Google", cfg.status === 200 && cfg.json?.settings?.connector === "google");
  ok("al migrar, «Con Meet» es el valor inicial (compatibilidad)", cfg.json?.settings?.googleMeetPorDefecto === true);
  await gm.reset();
  await gm.config({ lecturasPendientes: 0 });

  const sedes = (await api(duenoCtx, "/api/settings/sedes")).json?.sedes ?? [];
  const sede = sedes.find((s) => s.predeterminada) ?? sedes[0];
  const alta = (email, nombre, role) =>
    api(duenoCtx, "/api/settings/team", {
      method: "POST",
      body: { nombre, apellido: "Meet", email, password: PASSWORD, role, sedeIds: [sede.id] },
    });
  ok("supervisor creado", (await alta(SUPERVISOR, "Sofía", "supervisor")).status === 201);
  ok("operador creado", (await alta(OPERADOR, "Omar", "member")).status === 201);
  ok("el supervisor entra", await entrar(supervisorCtx, SUPERVISOR, "Sofía"));
  ok("el operador entra", await entrar(operadorCtx, OPERADOR, "Omar"));
  operadorId = ((await api(duenoCtx, "/api/settings/team")).json?.members ?? []).find((m) => m.email === OPERADOR)?.id;
  ok("el operador tiene membresía", Boolean(operadorId));

  // ---------------------------------------------------------------- C09 / C10
  console.log("\n== C09: el Meet por defecto es del propietario ==");
  const [{ organization_id: ORG }] = await sql`select organization_id from calendar_settings limit 1`;
  const ORG_B = `org_b_069_${CORRIDA}`;
  await sql`insert into organization (id, name, slug) values (${ORG_B}, 'Control B', ${`control-b-${CORRIDA}`})`;
  await sql`insert into calendar_settings (id, organization_id, weekly_hours, connector, google_meet_por_defecto)
    values (${`cs_b_069_${CORRIDA}`}, ${ORG_B}, '{}'::jsonb, 'google', true)`;
  const valorDe = async (org) => (await sql`select google_meet_por_defecto as v from calendar_settings where organization_id = ${org}`)[0]?.v;
  ok("el propietario cambia a «Sin Meet»", (await poner(false)).status === 200);
  ok("y al releerlo sigue en «Sin Meet»", (await api(duenoCtx, "/api/calendar/settings")).json?.settings?.googleMeetPorDefecto === false);
  const sup = await api(supervisorCtx, "/api/calendar/settings", { method: "PUT", body: { googleMeetPorDefecto: true } });
  const ope = await api(operadorCtx, "/api/calendar/settings", { method: "PUT", body: { googleMeetPorDefecto: true } });
  ok("el supervisor recibe 403 al cambiarlo", sup.status === 403, `status=${sup.status}`);
  ok("el operador recibe 403 al cambiarlo", ope.status === 403, `status=${ope.status}`);
  ok("el valor no cambió", (await valorDe(ORG)) === false);
  ok("la segunda organización mantiene su valor (true)", (await valorDe(ORG_B)) === true);
  ok("cambiar el de A tampoco toca a B", (await poner(true)).status === 200 && (await valorDe(ORG_B)) === true && (await valorDe(ORG)) === true);
  ok("un valor que no es booleano es 422", (await api(duenoCtx, "/api/calendar/settings", { method: "PUT", body: { googleMeetPorDefecto: "no" } })).status === 422);

  console.log("\n== C10: el control en Ajustes → Agenda ==");
  const ajustes = await duenoCtx.newPage();
  await ajustes.goto("/settings/calendar", { waitUntil: "domcontentloaded", timeout: 90000 });
  const grupo = ajustes.getByRole("radiogroup", { name: "Google Meet por defecto" });
  // 070: la tarjeta «Recordatorios y avisos», más abajo, trae su propio «Guardar».
  const guardarAgenda = ajustes.getByRole("button", { name: "Guardar", exact: true }).first();
  await grupo.waitFor({ timeout: 60000 });
  ok("con Google el control existe y empieza en «Con Meet»",
    (await grupo.getByRole("radio", { name: /Con Meet/ }).getAttribute("aria-checked")) === "true");
  await grupo.getByRole("radio", { name: /Sin Meet/ }).click();
  await guardarAgenda.click();
  await ajustes.getByText("Guardado", { exact: true }).waitFor();
  await ajustes.reload({ waitUntil: "domcontentloaded" });
  await grupo.waitFor();
  ok("tras guardar y recargar queda «Sin Meet»",
    (await grupo.getByRole("radio", { name: /Sin Meet/ }).getAttribute("aria-checked")) === "true" && (await valorDe(ORG)) === false);
  const [{ n: citasAntes }] = await sql`select count(*)::int as n from booking where organization_id = ${ORG}`;
  await ajustes.getByLabel("Respiro entre citas (min)").fill("0");
  await ajustes.getByLabel("Aviso mínimo (horas)").fill("0");
  await guardarAgenda.click();
  await ajustes.getByText("Guardado", { exact: true }).waitFor();
  const [{ n: citasDespues }] = await sql`select count(*)::int as n from booking where organization_id = ${ORG}`;
  ok("cambiar otro ajuste conserva la preferencia y las reservas", (await valorDe(ORG)) === false && citasAntes === citasDespues);
  await grupo.getByRole("radio", { name: /Con Meet/ }).click();
  await guardarAgenda.click();
  await ajustes.getByText("Guardado", { exact: true }).waitFor();
  ok("y se puede volver a «Con Meet»", (await valorDe(ORG)) === true);
  await ajustes.close();
  const paginaOperador = await operadorCtx.newPage();
  const navOp = await paginaOperador.goto("/settings/calendar", { waitUntil: "domcontentloaded" });
  ok("el operador no ve Ajustes → Agenda", navOp?.status() === 404, `status=${navOp?.status()}`);
  await paginaOperador.close();

  // ---------------------------------------------------------------------- C03a
  console.log("\n== C03a: el Google simulado registra lo que recibe ==");
  const mock = (path, opts = {}) =>
    api(duenoCtx, `/api/dev/google-mock${path}`, { ...opts, headers: { authorization: `Bearer ${TOKEN_MOCK}`, ...opts.headers } });
  const base3a = await gm.total();
  const conMeet = await mock("/calendars/primary/events?conferenceDataVersion=1", {
    method: "POST",
    body: {
      summary: "Directo con Meet",
      conferenceData: { createRequest: { requestId: "r-1", conferenceSolutionKey: { type: "hangoutsMeet" } } },
    },
  });
  const sinMeet = await mock("/calendars/primary/events", { method: "POST", body: { summary: "Directo sin Meet", location: "Sala 1" } });
  ok("dos eventos creados directamente en el mock", conMeet.status === 200 && sinMeet.status === 200 && (await gm.total()) === base3a + 2);
  const enlaces = {};
  for (const [nombre, r] of [["con", conMeet], ["sin", sinMeet]]) {
    enlaces[nombre] = [];
    for (let i = 0; i < 4; i++) {
      const leido = await mock(`/calendars/primary/events/${r.json.id}`);
      enlaces[nombre].push(leido.json?.conferenceData?.entryPoints?.[0]?.uri ?? null);
    }
  }
  ok("solo el que pidió conferencia obtiene enlace, en todas las lecturas",
    enlaces.con.slice(1).every(Boolean) && enlaces.con.slice(1).every((x) => x === enlaces.con[1]) && enlaces.sin.every((x) => x === null),
    JSON.stringify(enlaces));
  const ev3a = await gm.evento(sinMeet.json.id);
  ok("el estado expone campos, conferencia e invitados",
    ev3a?.summary === "Directo sin Meet" && ev3a.location === "Sala 1" && ev3a.conferenceRequested === false &&
      ev3a.attendeesPresent === false && (await gm.evento(conMeet.json.id))?.conferenceRequested === true);
  const idCliente = "aaaaa00000";
  const primero = await mock("/calendars/primary/events", { method: "POST", body: { id: idCliente, summary: "Con id" } });
  const repetido = await mock("/calendars/primary/events", { method: "POST", body: { id: idCliente, summary: "Con id" } });
  const invalido = await mock("/calendars/primary/events", { method: "POST", body: { id: "MAYUS!", summary: "x" } });
  ok("un id propio se respeta; repetirlo da 409; uno fuera del alfabeto da 400",
    primero.json?.id === idCliente && repetido.status === 409 && invalido.status === 400);
  await gm.reset();
  await gm.config({ lecturasPendientes: 0 });

  // ------------------------------------------------------------ C02a/C02b/C03b
  console.log("\n== C02a: modalidad (predeterminado × petición → guardado) ==");
  const matriz = [
    [true, undefined, true],
    [false, undefined, false],
    [true, false, false],
    [false, true, true],
  ];
  for (const [porDefecto, pedido, esperado] of matriz) {
    await poner(porDefecto);
    const conv = await lead(`Matriz ${porDefecto}-${pedido}`);
    await tomar(duenoCtx, conv);
    const s = await slot();
    const antes = await gm.total();
    const r = await reservar(conv, s, pedido === undefined ? {} : { includeGoogleMeet: pedido });
    const guardada = (await fila(r.json?.booking?.id))?.incluye_google_meet;
    ok(`predeterminado ${porDefecto ? "sí" : "no"}, petición ${pedido ?? "omitida"} → ${esperado ? "con Meet" : "sin Meet"}`,
      r.status === 201 && guardada === esperado && (await gm.total()) === antes + 1 && r.json?.includeGoogleMeet === esperado,
      `status=${r.status} guardada=${guardada} ${JSON.stringify(r.json)}`);
    const evento = await gm.evento((await fila(r.json.booking.id)).external_ref);
    ok("  …y la conferencia se pidió solo si es con Meet", evento?.conferenceRequested === esperado,
      `conferenceRequested=${evento?.conferenceRequested}`);
  }
  await poner(true);

  console.log("\n== C02b/C03b: título, ubicación y descripción al evento de Google ==");
  const convTextos = await lead("Cliente con textos");
  await tomar(duenoCtx, convTextos);
  const sTextos = await slot();
  const antesTextos = await gm.total();
  const textos = await reservar(convTextos, sTextos, {
    includeGoogleMeet: false,
    title: "Control",
    location: "Consultorio 2",
    notes: "Traer documento",
  });
  const idTextos = textos.json?.booking?.id;
  const filaTextos = await fila(idTextos);
  ok("la cita guarda los tres textos", textos.status === 201 &&
    filaTextos.titulo === "Control" && filaTextos.ubicacion === "Consultorio 2" && filaTextos.notes === "Traer documento");
  const detalleTextos = await detalle(idTextos);
  ok("releídos por la API", detalleTextos?.titulo === "Control" && detalleTextos?.ubicacion === "Consultorio 2" &&
    detalleTextos?.notes === "Traer documento" && detalleTextos?.incluyeGoogleMeet === false);
  const eventoTextos = await gm.evento(filaTextos.external_ref);
  ok("el contador sube uno y los tres textos coinciden en Google", (await gm.total()) === antesTextos + 1 &&
    eventoTextos?.summary === "Control" && eventoTextos.location === "Consultorio 2" && eventoTextos.description === "Traer documento",
    JSON.stringify(eventoTextos));
  ok("sin Meet: no se pidió conferencia y hay cero invitados", eventoTextos?.conferenceRequested === false &&
    eventoTextos.attendeesPresent === false && eventoTextos.sendUpdates === null);
  ok("sin Meet: sin enlace, sin enlace pendiente, sin entrega pendiente, sincronizada",
    filaTextos.meeting_link === null && filaTextos.link_pending === false && filaTextos.link_needs_delivery === false &&
      filaTextos.calendar_sync_pending === false);
  const idEsperado = createHash("sha256").update(idTextos).digest("hex");
  ok("la identidad del evento es la derivada de la cita y coincide con la de Google",
    filaTextos.external_event_id === idEsperado && filaTextos.external_ref === idEsperado && eventoTextos?.clientSuppliedId === true);

  const convMeet = await lead("Cliente con Meet");
  await tomar(duenoCtx, convMeet);
  const sMeet = await slot();
  const antesMeet = await gm.total();
  const conTextosMeet = await reservar(convMeet, sMeet, { includeGoogleMeet: true, title: "Control Meet", location: "Videollamada", notes: "Con Meet" });
  const filaMeet = await fila(conTextosMeet.json?.booking?.id);
  const eventoMeet = await gm.evento(filaMeet?.external_ref);
  ok("con Meet: contador +1, textos iguales, conferencia pedida, cero invitados y enlace entregado",
    (await gm.total()) === antesMeet + 1 && eventoMeet?.summary === "Control Meet" && eventoMeet.location === "Videollamada" &&
      eventoMeet.description === "Con Meet" && eventoMeet.conferenceRequested === true && eventoMeet.attendeesPresent === false &&
      Boolean(filaMeet.meeting_link) && filaMeet.link_pending === false);

  const convVacio = await lead("Cliente título vacío");
  await tomar(duenoCtx, convVacio);
  const vacio = await reservar(convVacio, await slot(), { includeGoogleMeet: false, title: "   ", location: "", notes: "" });
  const filaVacio = await fila(vacio.json?.booking?.id);
  const eventoVacio = await gm.evento(filaVacio?.external_ref);
  ok("título vacío usa «Cita — nombre»; ubicación y descripción vacías se omiten",
    vacio.status === 201 && eventoVacio?.summary === "Cita — Cliente título vacío" && filaVacio.titulo === null &&
      filaVacio.ubicacion === null && eventoVacio.location === null);

  console.log("\n== C02b: rechazos 422 que dejan libre el horario ==");
  const convMalo = await lead("Cliente rechazos");
  await tomar(duenoCtx, convMalo);
  const sMalo = await slot();
  usados.delete(sMalo.startUtc); // este horario seguirá libre: se reutiliza
  const totalMalo = await gm.total();
  const [{ n: citasMalo }] = await sql`select count(*)::int as n from booking`;
  for (const [nombre, extra] of [
    ["título de 201 caracteres", { title: "a".repeat(201) }],
    ["ubicación de 201 caracteres", { location: "a".repeat(201) }],
    ["modalidad de tipo texto", { includeGoogleMeet: "si" }],
  ]) {
    const r = await reservar(convMalo, sMalo, extra);
    ok(`${nombre} → 422`, r.status === 422, `status=${r.status}`);
  }
  ok("el horario sigue libre y no hay cita ni evento nuevos", (await hayHueco(sMalo.startUtc)) && (await gm.total()) === totalMalo &&
    (await sql`select count(*)::int as n from booking`)[0].n === citasMalo);
  await api(duenoCtx, "/api/calendar/settings", { method: "PUT", body: { connector: "zoom" } });
  const conZoomSi = await reservar(convMalo, sMalo, { includeGoogleMeet: true });
  const conZoomNo = await reservar(convMalo, sMalo, { includeGoogleMeet: false });
  await api(duenoCtx, "/api/calendar/settings", { method: "PUT", body: { connector: "google" } });
  ok("una opción Meet explícita con Zoom → 422 (true y false)", conZoomSi.status === 422 && conZoomNo.status === 422,
    `${conZoomSi.status}/${conZoomNo.status}`);
  ok("…y el horario sigue libre", (await hayHueco(sMalo.startUtc)) && (await gm.total()) === totalMalo);
  const valido = await reservar(convMalo, sMalo, { includeGoogleMeet: false });
  usados.add(sMalo.startUtc);
  ok("después de los rechazos ese horario se reserva normalmente (201)", valido.status === 201);

  // ------------------------------------------------------------ C04a/C04b/C04c
  console.log("\n== C04a: Calendar falla antes de crear el evento (sin Meet) ==");
  await poner(false);
  const convFallo = await lead("Cliente fallo calendar");
  await tomar(duenoCtx, convFallo);
  const baseFallo = await gm.total();
  await gm.config({ lecturasPendientes: 0, fallarAntesDeCrear: 1 });
  const fallo = await reservar(convFallo, await slot());
  const idFallo = fallo.json?.booking?.id;
  const filaFallo = await fila(idFallo);
  ok("la reserva local existe (201) con sincronización pendiente", fallo.status === 201 && fallo.json?.calendarSyncPending === true &&
    filaFallo?.calendar_sync_pending === true);
  ok("enlace nulo, sin enlace pendiente y entrega de enlace desactivada", filaFallo.meeting_link === null &&
    filaFallo.link_pending === false && filaFallo.link_needs_delivery === false && fallo.json?.linkPending === false);
  ok("Google no recibió ningún evento", (await gm.total()) === baseFallo && filaFallo.external_ref === null);
  ok("la identidad del evento ya estaba guardada", filaFallo.external_event_id === createHash("sha256").update(idFallo).digest("hex"));
  const envioFallo = await operar(duenoCtx, idFallo, "send_link");
  ok("«Enviar enlace» no aplica a una cita sin Meet", envioFallo.status >= 400, `status=${envioFallo.status}`);
  const reintento = await operar(duenoCtx, idFallo, "retry_sync");
  const filaOk = await fila(idFallo);
  ok("reintentar la sincronización la deja sincronizada con su evento", reintento.status === 200 &&
    filaOk.calendar_sync_pending === false && Boolean(filaOk.external_ref) && (await gm.total()) === baseFallo + 1);
  ok("…y ya no es reintentable (422)", (await operar(duenoCtx, idFallo, "retry_sync")).status === 422);

  console.log("\n== C04b/C04c: evento creado, respuesta perdida ==");
  const convPerdida = await lead("Cliente respuesta perdida");
  await tomar(duenoCtx, convPerdida);
  const inicial = await gm.total();
  await gm.config({ lecturasPendientes: 0, perderRespuesta: 1 });
  const perdida = await reservar(convPerdida, await slot());
  const idPerdida = perdida.json?.booking?.id;
  const filaPerdida = await fila(idPerdida);
  ok("el cliente observa el fallo (pendiente) pero el contador sube uno", perdida.status === 201 &&
    perdida.json?.calendarSyncPending === true && (await gm.total()) === inicial + 1);
  const eventoPerdido = (await gm.estado()).events.find((e) => e.id === filaPerdida.external_event_id);
  ok("el evento existe en el mock bajo la identidad guardada, aunque la cita no lo sabe",
    Boolean(eventoPerdido) && filaPerdida.external_ref === null);
  await gm.config({ lecturasPendientes: 0 }); // «restablecer»: sin más fallos
  ok("al restablecer el mock el mismo evento sigue consultable",
    (await mock(`/calendars/primary/events/${filaPerdida.external_event_id}`)).status === 200);
  // Doble reintento: el primero también falla (Google caído), el segundo recupera.
  await gm.config({ lecturasPendientes: 0, fallarAntesDeCrear: 1 });
  const r1 = await operar(duenoCtx, idPerdida, "retry_sync");
  const tras1 = await fila(idPerdida);
  ok("primer reintento con Google caído: sigue pendiente y no se duplicó", r1.status === 200 &&
    tras1.calendar_sync_pending === true && (await gm.total()) === inicial + 1);
  const r2 = await operar(duenoCtx, idPerdida, "retry_sync");
  const tras2 = await fila(idPerdida);
  const estadoFinal = await gm.estado();
  ok("segundo reintento: recupera el evento existente (409 → mismo id) y queda sincronizada", r2.status === 200 &&
    tras2.calendar_sync_pending === false && tras2.external_ref === filaPerdida.external_event_id && estadoFinal.conflicts >= 1);
  ok("el contador sigue en inicial + 1", estadoFinal.events.length === inicial + 1);
  ok("un tercer reintento no hace nada (ya sincronizada) y el contador no cambia",
    (await operar(duenoCtx, idPerdida, "retry_sync")).status === 422 && (await gm.total()) === inicial + 1);
  const outboxPerdida = (await api(duenoCtx, "/api/dev/wa-mock/outbox")).json?.outbox ?? [];
  ok("cero envíos de enlace para la cita sin Meet", !outboxPerdida.some((m) => /enlace para tu cita/i.test(m.body?.text?.body ?? "")));

  // ----------------------------------------------- C05a / C05b / C05c (diálogo)
  console.log("\n== C05a: el operador recibe el conector y el valor del negocio ==");
  await poner(false);
  const opcionesOperador = (await api(operadorCtx, "/api/calendar/availability")).json?.opciones;
  ok("al abrir el diálogo recibe conector Google y «Sin Meet»", opcionesOperador?.connector === "google" &&
    opcionesOperador?.googleMeetPorDefecto === false, JSON.stringify(opcionesOperador));
  ok("…sin acceso al endpoint administrativo de ajustes",
    (await api(operadorCtx, "/api/calendar/settings")).status === 403);

  console.log("\n== C05b: el interruptor del diálogo y la cita siguiente ==");
  const convOp1 = await lead("Operador cita uno");
  const convOp2 = await lead("Operador cita dos");
  ok("el propietario asigna dos hilos al operador", (await asignarAlOperador(convOp1)) && (await asignarAlOperador(convOp2)));
  const pagina = await operadorCtx.newPage();
  const posts = [];
  pagina.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/bookings") posts.push(JSON.parse(req.postData() ?? "{}"));
  });
  async function abrirDialogo(conv) {
    await pagina.goto(`/inbox?contact=${conv.contact.id}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const dialogo = pagina.getByRole("dialog", { name: "Agendar cita" });
    // Antes de hidratar, el clic no abre nada: se repite hasta que el diálogo aparece.
    await until(async () => {
      if (await dialogo.isVisible()) return true;
      await pagina.getByRole("button", { name: "Agendar cita" }).first().click({ timeout: 2000 });
      return await dialogo.isVisible();
    }, 90000);
    await dialogo.getByRole("switch", { name: "Añadir Google Meet" }).waitFor({ timeout: 60000 });
    return dialogo;
  }
  async function elegir(dialogo, s) {
    await dialogo.locator(`[data-day="${s.dayIso}"]`).click();
    await dialogo.locator(`[data-start="${s.startUtc}"]`).click();
  }
  let dialogo = await abrirDialogo(convOp1);
  let interruptor = dialogo.getByRole("switch", { name: "Añadir Google Meet" });
  ok("el interruptor empieza con el valor del propietario («Sin Meet»)", (await interruptor.getAttribute("aria-checked")) === "false");
  await interruptor.click();
  ok("se puede activar para esta cita", (await interruptor.getAttribute("aria-checked")) === "true");
  const sOp1 = await slot();
  await elegir(dialogo, sOp1);
  await dialogo.getByRole("button", { name: "Confirmar cita" }).click();
  await dialogo.getByText(/Cita agendada/).waitFor({ timeout: 30000 });
  const citaOp1 = (await sql`select * from booking where scheduled_at = ${sOp1.startUtc}::timestamp and is_test = false`)[0];
  ok("la cita lleva Meet aunque el negocio esté en «Sin Meet»", citaOp1?.incluye_google_meet === true && posts.at(-1)?.includeGoogleMeet === true &&
    (await gm.evento(citaOp1.external_ref))?.conferenceRequested === true);
  await dialogo.getByRole("button", { name: "Cerrar" }).click();
  dialogo = await abrirDialogo(convOp2);
  interruptor = dialogo.getByRole("switch", { name: "Añadir Google Meet" });
  ok("la cita siguiente vuelve a empezar con el valor del propietario (apagado)", (await interruptor.getAttribute("aria-checked")) === "false" &&
    (await dialogo.getByLabel("Título del evento").inputValue()) === "");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();

  console.log("\n== C05c: el borrador se conserva si el horario se ocupa ==");
  const convOp3 = await lead("Operador borrador");
  const convRival = await lead("Cliente rival");
  ok("el hilo del borrador queda a cargo del operador", await asignarAlOperador(convOp3));
  await tomar(duenoCtx, convRival);
  dialogo = await abrirDialogo(convOp3);
  await dialogo.getByLabel("Título del evento").fill("Control");
  await dialogo.getByLabel("Ubicación del evento").fill("Consultorio 2");
  await dialogo.getByLabel("Descripción del evento").fill("Traer documento");
  const sOcupado = await slot();
  const sLibre = await slot();
  await elegir(dialogo, sOcupado);
  const rival = await reservar(convRival, sOcupado, { includeGoogleMeet: false });
  ok("otra sesión ocupa el horario antes de confirmar", rival.status === 201);
  await dialogo.getByRole("button", { name: "Confirmar cita" }).click();
  await dialogo.getByRole("alert").waitFor({ timeout: 30000 });
  ok("el conflicto se avisa y los textos siguen presentes", (await dialogo.getByLabel("Título del evento").inputValue()) === "Control" &&
    (await dialogo.getByLabel("Ubicación del evento").inputValue()) === "Consultorio 2" &&
    (await dialogo.getByLabel("Descripción del evento").inputValue()) === "Traer documento");
  await dialogo.locator(`[data-day="${sLibre.dayIso}"]`).waitFor({ timeout: 30000 });
  await elegir(dialogo, sLibre);
  await dialogo.getByRole("button", { name: "Confirmar cita" }).click();
  await dialogo.getByText(/Cita agendada/).waitFor({ timeout: 30000 });
  const citaOp3 = (await sql`select * from booking where scheduled_at = ${sLibre.startUtc}::timestamp and is_test = false`)[0];
  const eventoOp3 = await gm.evento(citaOp3?.external_ref);
  ok("el evento confirmado contiene los tres textos", eventoOp3?.summary === "Control" && eventoOp3.location === "Consultorio 2" &&
    eventoOp3.description === "Traer documento" && eventoOp3.conferenceRequested === false);
  await pagina.close();

  // ----------------------------------------------------------- C06a / C06b
  console.log("\n== C06a: detalle en Citas ==");
  await poner(true);
  const convA = await lead("Detalle sin Meet");
  const convB = await lead("Detalle con Meet pendiente");
  await tomar(duenoCtx, convA);
  await tomar(duenoCtx, convB);
  const resA = await reservar(convA, await slot(), { includeGoogleMeet: false, title: "Control", location: "Consultorio 2", notes: "Traer documento" });
  await gm.config({ lecturasPendientes: 50 });
  const resB = await reservar(convB, await slot(), { includeGoogleMeet: true, title: "Revisión remota" });
  await gm.config({ lecturasPendientes: 0 });
  const idA = resA.json.booking.id;
  const idB = resB.json.booking.id;
  ok("la con Meet queda con enlace pendiente y sincronizada", resB.json?.linkPending === true && resB.json?.calendarSyncPending === false);
  const citas = await duenoCtx.newPage();
  async function abrirFicha(id) {
    const { scheduledAtUtc, time, tituloMostrado } = await detalle(id);
    await citas.goto(`/bookings?vista=dia&fecha=${dayIn(scheduledAtUtc)}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    // 070: Citas nombra cada cita con su título, el escrito o «Cita — nombre».
    // Con la hora: otra cita puede llamarse «Control Meet».
    await citas.locator(`button[aria-label^="${tituloMostrado}, ${time} a "]`).first().click({ timeout: 60000 });
    const panel = citas.getByRole("dialog", { name: tituloMostrado });
    await panel.waitFor();
    return panel;
  }
  let panel = await abrirFicha(idA);
  ok("sin Meet: muestra título, ubicación, descripción y «Sin videollamada»",
    (await panel.locator('[data-detalle="titulo"]').getByText("Control", { exact: true }).count()) === 1 &&
      (await panel.getByText("Consultorio 2", { exact: true }).count()) === 1 &&
      (await panel.getByText("Traer documento", { exact: true }).count()) === 1 && (await panel.getByText("Sin videollamada", { exact: true }).count()) === 1);
  ok("sin Meet: ni «Enlace pendiente» ni «Enviar enlace» ni «Falta sincronizar»",
    (await panel.getByText("Enlace pendiente").count()) === 0 && (await panel.getByRole("button", { name: /enlace/i }).count()) === 0 &&
      (await panel.getByText(/falta sincronizar/i).count()) === 0);
  panel = await abrirFicha(idB);
  ok("con Meet pendiente: solo esta indica enlace pendiente (y no «Sin videollamada»)",
    (await panel.getByText("Enlace pendiente", { exact: true }).count()) === 1 && (await panel.getByText("Sin videollamada").count()) === 0 &&
      (await panel.getByRole("button", { name: "Reintentar enlace" }).count()) === 1);

  console.log("\n== C06b: reintento desde la ficha ==");
  await panel.getByRole("button", { name: "Reintentar enlace" }).click();
  await panel.getByRole("button", { name: "Enviar enlace al cliente" }).waitFor({ timeout: 30000 });
  const enlaceB = (await detalle(idB)).meetingLink;
  ok("con Meet pendiente: el reintento trae el enlace del mismo evento", Boolean(enlaceB) &&
    enlaceB === (await gm.evento((await fila(idB)).external_ref))?.meetLink);
  await panel.getByRole("button", { name: "Enviar enlace al cliente" }).click();
  await panel.getByText(/Esperando acuse/).waitFor({ timeout: 30000 });
  const outboxB = ((await api(duenoCtx, "/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.body?.text?.body?.includes(enlaceB));
  ok("el enlace se envía exactamente una vez, solo al cliente que pidió Meet", outboxB.length === 1);

  const convC = await lead("Detalle falta sincronizar");
  await tomar(duenoCtx, convC);
  await poner(false);
  const baseC = await gm.total();
  await gm.config({ lecturasPendientes: 0, fallarAntesDeCrear: 1 });
  const resC = await reservar(convC, await slot(), { location: "Consultorio 3" });
  const idC = resC.json.booking.id;
  panel = await abrirFicha(idC);
  ok("falla Calendar: la ficha avisa «falta sincronizar Calendar» y no habla de enlace",
    (await panel.getByText(/falta sincronizar Calendar/i).count()) >= 1 && (await panel.getByText("Enlace pendiente").count()) === 0 &&
      (await panel.getByRole("button", { name: /enlace/i }).count()) === 0);
  await panel.getByRole("button", { name: "Reintentar sincronización" }).click();
  await panel.getByText(/falta sincronizar Calendar/i).first().waitFor({ state: "detached", timeout: 30000 });
  const filaC = await fila(idC);
  ok("al reintentar desde la ficha desaparece el aviso y el evento existe una vez", filaC.calendar_sync_pending === false &&
    (await gm.total()) === baseC + 1 && (await panel.getByRole("button", { name: /enviar enlace/i }).count()) === 0);
  await citas.close();

  // ------------------------------------------------------------------- C06c
  console.log("\n== C06c: reprogramar y cancelar el mismo evento ==");
  const eventoC = await gm.evento(filaC.external_ref);
  const totalC = await gm.total();
  const nuevo = await slot();
  const mover = await api(duenoCtx, `/api/bookings/${idC}`, { method: "PATCH", body: { action: "reschedule", startUtc: nuevo.startUtc } });
  const movido = await gm.evento(filaC.external_ref);
  ok("reprogramar actualiza el MISMO evento, sin crear otro ni conferencia", mover.status === 200 && (await gm.total()) === totalC &&
    movido?.id === eventoC.id && movido.updates === eventoC.updates + 1 && Date.parse(movido.start) === Date.parse(nuevo.startUtc) &&
    movido.conferenceRequested === false && movido.conferenceInPatch === false);
  const cancelar = await operar(duenoCtx, idC, "cancel");
  const trasCancelar = await gm.estado();
  ok("cancelar elimina ese mismo ID (una vez) y no deja otro", cancelar.status === 200 &&
    !trasCancelar.events.some((e) => e.id === eventoC.id) && trasCancelar.deleted.filter((id) => id === eventoC.id).length === 1 &&
    trasCancelar.events.length === totalC - 1);
  ok("repetir la cancelación no falla ni borra otra cosa", (await operar(duenoCtx, idC, "cancel")).status === 200 &&
    (await gm.estado()).deleted.filter((id) => id === eventoC.id).length === 1);

  // -------------------------------------------------------------------- C07
  console.log("\n== C07: la reserva del cerebro ==");
  const convBot = await lead("Cliente del cerebro");
  const ofrecer = async () => (await bot(`/api/bot/availability?conversationId=${convBot.id}&limit=8`)).json?.slots ?? [];
  const reservarBot = async (extra = {}, elegir = 0) => {
    const ofrecidos = (await ofrecer()).filter((o) => !usados.has(o.startUtc));
    const o = ofrecidos[elegir];
    usados.add(o.startUtc);
    const antes = await gm.total();
    const r = await bot("/api/bot/bookings", { conversationId: convBot.id, startUtc: o.startUtc, ...extra });
    const f = r.json?.bookingId ? await fila(r.json.bookingId) : null;
    return { r, f, antes, evento: f?.external_ref ? await gm.evento(f.external_ref) : null };
  };
  for (const [porDefecto, extra, esperado, nombre] of [
    [true, {}, true, "predeterminado sí, campo omitido → con Meet"],
    [false, {}, false, "predeterminado no, campo omitido → sin Meet"],
    [false, { includeGoogleMeet: true }, true, "predeterminado no, explícito true → con Meet"],
    [true, { includeGoogleMeet: false }, false, "predeterminado sí, explícito false → sin Meet"],
  ]) {
    await poner(porDefecto);
    const { r, f, antes, evento } = await reservarBot(extra);
    ok(`bot: ${nombre}`, r.status === 201 && f?.incluye_google_meet === esperado && evento?.conferenceRequested === esperado &&
      (await gm.total()) === antes + 1 && f.source === "ai", `status=${r.status} guardada=${f?.incluye_google_meet}`);
  }
  const conTextosBot = await reservarBot({ includeGoogleMeet: false, title: "Control del cerebro", location: "Consultorio 4", notes: "Del cerebro" });
  ok("bot: título, ubicación y descripción llegan al evento sin invitados", conTextosBot.evento?.summary === "Control del cerebro" &&
    conTextosBot.evento.location === "Consultorio 4" && conTextosBot.evento.description === "Del cerebro" && conTextosBot.evento.attendeesPresent === false);
  const sinPreferencia = await reservarBot({ includeGoogleMeet: null });
  ok("bot: null equivale a omitido (rige el valor del negocio, hoy «con Meet»)", sinPreferencia.r.status === 201 && sinPreferencia.f?.incluye_google_meet === true);
  const ofrecidosMalos = await ofrecer();
  const largo = await bot("/api/bot/bookings", { conversationId: convBot.id, startUtc: ofrecidosMalos[0].startUtc, title: "a".repeat(201) });
  const textoMeet = await bot("/api/bot/bookings", { conversationId: convBot.id, startUtc: ofrecidosMalos[0].startUtc, includeGoogleMeet: "si" });
  ok("bot: título de 201 caracteres y modalidad de texto → 422, el horario sigue ofrecido",
    largo.status === 422 && textoMeet.status === 422 && (await hayHueco(ofrecidosMalos[0].startUtc)));
  const [{ n: antesNoOfrecido }] = await sql`select count(*)::int as n from booking`;
  const totalNoOfrecido = await gm.total();
  const noOfrecido = (await slots()).find((s) => !ofrecidosMalos.some((o) => o.startUtc === s.startUtc));
  const rechazo = await bot("/api/bot/bookings", { conversationId: convBot.id, startUtc: noOfrecido.startUtc, includeGoogleMeet: false });
  ok("bot: un horario no ofrecido → 409 slot_not_offered y no crea cita", rechazo.status === 409 &&
    rechazo.json?.error?.code === "slot_not_offered" && (await sql`select count(*)::int as n from booking`)[0].n === antesNoOfrecido &&
    (await gm.total()) === totalNoOfrecido);
  ok("bot: sin la llave, 401", (await api(duenoCtx, "/api/bot/bookings", { method: "POST", body: {} })).status === 401);
  await poner(true);

  // -------------------------------------------------------------------- C08c
  console.log("\n== C08c: el Laboratorio jamás llega a Google ==");
  const convLab = await lead("Cliente del laboratorio");
  await sql`update conversation set is_test = true where id = ${convLab.id}`;
  const ofrecidoLab = (await bot(`/api/bot/availability?conversationId=${convLab.id}&limit=4`)).json?.slots?.[0];
  const totalLab = await gm.total();
  const insertsLab = (await gm.estado()).inserts;
  const lab = await bot("/api/bot/bookings", { conversationId: convLab.id, startUtc: ofrecidoLab.startUtc, includeGoogleMeet: true });
  const filaLab = lab.json?.bookingId ? await fila(lab.json.bookingId) : null;
  ok("la cita de laboratorio se crea (201) marcada de prueba", lab.status === 201 && filaLab?.is_test === true);
  ok("pero el número de eventos del mock no cambia y ni siquiera hubo un intento",
    (await gm.total()) === totalLab && (await gm.estado()).inserts === insertsLab && filaLab.external_ref === null &&
      filaLab.external_event_id === null && filaLab.calendar_sync_pending === false);

  console.log("\n== Invitados: ninguno de los eventos de esta corrida los tuvo ==");
  const todos = (await gm.estado()).events.filter((e) => e.clientSuppliedId && e.id.length === 64);
  ok(`${todos.length} eventos de citas, cero invitados y cero sendUpdates`, todos.length > 0 &&
    todos.every((e) => e.attendeesPresent === false && e.sendUpdates === null));
}

try {
  await main();
} catch (err) {
  failures++;
  console.log(`  FAIL excepción: ${err?.stack ?? err}`);
} finally {
  await sql?.end();
  await browser.close();
}

console.log(`\n${checks - failures}/${checks} checks OK`);
process.exit(failures ? 1 : 0);
