/**
 * Self-test E2E de comportamiento — 070: recordatorios de cita, avisos y sede.
 * Guion: tests/e2e/us-recordatorios.md
 *
 * Crece con la feature: una `async function seccionX()` por tarea, llamada en
 * orden desde `main()`. La preparación deja sesión de propietario, WhatsApp
 * contra el wa-mock, agenda en America/Bogota, sedes Centro y Norte y la
 * conversación de Ana (`contactId`, `conversationId`).
 *
 * El navegador corre en OTRA zona horaria que la del negocio: lo que la UI
 * pinte tiene que salir en la hora del NEGOCIO.
 *
 * Uso: node --env-file=.env scripts/e2e-recordatorios.mjs
 *      (pnpm test:e2e:recordatorios)
 * Requiere: app local viva con AGENDA=on, WA_MOCK_ENABLED=true,
 * META_GRAPH_BASE_URL → wa-mock, GOOGLE_CAL_BASE_URL y GOOGLE_OAUTH_BASE_URL →
 * google-mock, BD local migrada y Playwright
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const AGENDA = /^(on|1|true|si|sí|yes)$/i.test((process.env.AGENDA ?? "").trim());
const TZ_NEGOCIO = "America/Bogota";
const TZ_NAVEGADOR = "Asia/Tokyo";
const PN = "PN-E2E-070";
const CORRIDA = Date.now();
/** Teléfono sintético. */
const ANA = { telefono: "573000000001", nombre: "Ana Pérez" };

// Guarda las credenciales del canal, vacía el mock y escribe en la base: nunca contra una instancia real.
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || process.env.WA_MOCK_ENABLED !== "true" || !local(process.env.DATABASE_URL ?? "http://sin-base")) {
  console.log("  FAIL este guion solo corre contra una app y una base locales con WA_MOCK_ENABLED=true");
  process.exit(1);
}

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
async function until(fn, ms = 20000) {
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

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
/** Una sesión aparte. El límite de intentos de acceso es por IP: cada sesión de cada corrida lleva la suya. */
const nuevaSesion = (red = 70) =>
  browser.newContext({
    viewport: { width: 1440, height: 900 },
    timezoneId: TZ_NAVEGADOR,
    locale: "es-CO",
    extraHTTPHeaders: { "x-forwarded-for": `10.${red}.${Math.floor(CORRIDA / 256) % 256}.${CORRIDA % 256}` },
  });
const ctx = await nuevaSesion();
const req = ctx.request;
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });

/** `quien` es la sesión que llama; por defecto, el propietario de A. */
async function api(path, opts = {}, quien = req) {
  const res = await quien.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { origin: BASE, "content-type": "application/json", ...opts.headers },
    data: opts.body,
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

/** Lo que la preparación deja listo para las demás secciones. */
let contactId = null;
let conversationId = null;
const sedes = { centro: null, norte: null };

/** Devuelve false si falta algo sin lo cual las demás secciones no tienen sentido. */
async function seccionPreparacion() {
  console.log("== 070: preparación ==");
  const salud = await api("/api/health");
  ok("la app responde /api/health", salud.status === 200, `status=${salud.status}`);

  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { ...credenciales, name: "Operador E2E" },
  });
  if (su.status >= 400) {
    su = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  }
  ok("registro o login del propietario", su.status < 400, `status=${su.status}`);
  ok("la agenda está encendida (AGENDA=on)", AGENDA);
  if (su.status >= 400 || !AGENDA) return false;

  // Vaciar el mock va ANTES de conectar: reinicia todo su estado, no solo el outbox.
  const vaciado = await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
  const outbox = await api("/api/dev/wa-mock/outbox");
  ok(
    "el outbox del wa-mock queda vacío",
    vaciado.status === 200 && outbox.json?.outbox?.length === 0,
    `status=${vaciado.status}`
  );

  const wa = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-E2E-070", phoneNumberId: PN, token: "tok-e2e" },
  });
  ok("WhatsApp conectado contra el wa-mock", wa.status === 200, `status=${wa.status}`);

  const agenda = await api("/api/calendar/settings", {
    method: "PUT",
    body: {
      timezone: TZ_NEGOCIO,
      weeklyHours: Object.fromEntries(
        ["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [{ start: "09:00", end: "18:00" }]])
      ),
      slotMinutes: 30,
      minNoticeHours: 0,
      maxDaysAhead: 14,
      connector: "enlace-fijo",
      meetingLink: "https://meet.ejemplo.test/recordatorios",
    },
  });
  ok("horario L–V 09:00–18:00 en America/Bogota", agenda.status === 200, `status=${agenda.status}`);

  const listarSedes = async () => (await api("/api/settings/sedes")).json?.sedes ?? [];
  const existentes = new Set((await listarSedes()).map((s) => s.nombre));
  for (const nombre of ["Centro", "Norte"]) {
    if (existentes.has(nombre)) continue;
    const r = await api("/api/settings/sedes", { method: "POST", body: { nombre } });
    ok(`sede ${nombre} creada`, r.status === 201, `status=${r.status}`);
  }
  const activas = await listarSedes();
  sedes.centro = activas.find((s) => s.nombre === "Centro")?.id ?? null;
  sedes.norte = activas.find((s) => s.nombre === "Norte")?.id ?? null;
  ok("las sedes Centro y Norte están activas", Boolean(sedes.centro && sedes.norte));

  const texto = `Hola, quiero una cita (${CORRIDA})`;
  const entrante = await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: {
      phoneNumberId: PN,
      from: ANA.telefono,
      name: ANA.nombre,
      text: texto,
      waMessageId: `wamid.e2e.070.ana.${CORRIDA}`,
    },
  });
  ok("Ana escribe por el wa-mock", entrante.status === 200, `status=${entrante.status}`);
  let conv = null;
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.phone === ANA.telefono) ?? null;
    return conv;
  });
  contactId = conv?.contact.id ?? null;
  conversationId = conv?.id ?? null;
  ok("quedan guardados el contacto y la conversación de Ana", Boolean(contactId && conversationId));
  // La conversación puede venir de una corrida anterior: solo el texto de ESTA
  // prueba que el entrante entró y que la ventana de 24 h está recién abierta.
  const llego = Boolean(conversationId) && (await until(async () => {
    const mensajes = (await api(`/api/conversations/${conversationId}/messages`)).json?.messages ?? [];
    return mensajes.some((m) => m.text === texto);
  }));
  ok("el mensaje de esta corrida está en el hilo de Ana", llego);

  return Boolean(sedes.centro && sedes.norte && contactId && conversationId && llego);
}

const diaDelNegocio = (instante) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ_NEGOCIO, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(instante));
/** Huecos libres a partir de mañana (hora del negocio). */
async function huecos(quien = req) {
  const avail = (await api("/api/calendar/availability", {}, quien)).json?.slots ?? [];
  const hoy = diaDelNegocio(Date.now());
  return avail.filter((s) => s.dayIso > hoy);
}
const detalle = async (id, quien = req) => (await api(`/api/bookings/${id}`, {}, quien)).json?.booking ?? null;

/**
 * La organización B de control (patrón de e2e-bajas): una cuenta creada en A y
 * movida por SQL a una organización nueva con una sola sede. Se borra al salir.
 */
async function crearOrganizacionDeControl() {
  const email = `bea-070-${CORRIDA}@vocero.test`;
  const password = "password-e2e-123";
  const alta = await api("/api/settings/team", {
    method: "POST",
    body: { nombre: "Bea", apellido: "Control", email, password, role: "owner", sedeIds: [] },
  });
  if (alta.status !== 201) throw new Error(`no se creó la cuenta de B: ${alta.status}`);
  const [miembro] = await sql`
    SELECT m.id, m.user_id FROM member m JOIN "user" u ON u.id = m.user_id WHERE u.email = ${email}`;
  const b = { orgId: `org_b_070_${CORRIDA}`, sedeId: `sede_b_070_${CORRIDA}`, userId: miembro.user_id, ctx: null };
  try {
    await sql`INSERT INTO organization (id, name, slug) VALUES (${b.orgId}, 'Control B', ${`control-b-070-${CORRIDA}`})`;
    await sql`INSERT INTO sede (id, organization_id, nombre, predeterminada) VALUES (${b.sedeId}, ${b.orgId}, 'Sur B', true)`;
    await sql`UPDATE member SET organization_id = ${b.orgId} WHERE id = ${miembro.id}`;
    await sql`INSERT INTO pipeline_stage (id, organization_id, name, position, kind)
      VALUES (${`stage_b_070_${CORRIDA}`}, ${b.orgId}, 'Nuevo', 0, 'open')`;
    b.ctx = await nuevaSesion(71);
    const entra = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } }, b.ctx.request);
    if (entra.status !== 200) throw new Error(`no entró el propietario de B: ${entra.status}`);
  } catch (err) {
    await borrarOrganizacionDeControl(b);
    throw err;
  }
  return b;
}
async function borrarOrganizacionDeControl(b) {
  await b.ctx?.close();
  await sql`DELETE FROM organization WHERE id = ${b.orgId}`;
  await sql`DELETE FROM "user" WHERE id = ${b.userId}`;
}

const hiloDeAna = async () =>
  ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId) ?? null;
/**
 * El propietario toma el hilo de Ana: sin él a su cargo no puede agendarle.
 * El reparto en segundo plano puede cambiar la versión: se relee y se repite.
 */
async function tomarHiloDeAna() {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asumir", version: (await hiloDeAna())?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}

async function seccionSede() {
  console.log("== 070: sede en la API y en el título ==");
  /** Citas de A creadas aquí: se cancelan al salir para no gastar la agenda ni dejar recordatorios. */
  const creadas = [];
  const agendarAna = async (hueco, extra = {}) => {
    const r = await api("/api/bookings", {
      method: "POST",
      body: { kind: "session", contactId, conversationId, startUtc: hueco.startUtc, ...extra },
    });
    if (r.json?.booking?.id) creadas.push(r.json.booking.id);
    return r;
  };
  let b = null;
  try {
    // El hilo de Ana puede estar en «Sede principal»: aquí se pone en Centro a propósito.
    const traslado = await api(`/api/conversations/${conversationId}/sede`, {
      method: "POST",
      body: { tramoId: (await hiloDeAna())?.tramo?.id, sedeId: sedes.centro, nota: "070: Ana se atiende en Centro" },
    });
    ok("el hilo de Ana queda en Centro", traslado.status === 200 && (await hiloDeAna())?.tramo?.sedeId === sedes.centro,
      `status=${traslado.status} ${JSON.stringify(traslado.json)}`);
    const tomado = await tomarHiloDeAna();
    ok("el propietario toma el hilo de Ana", tomado.status === 200, `status=${tomado.status} ${JSON.stringify(tomado.json)}`);

    const opciones = (await api("/api/calendar/availability")).json?.opciones;
    const ofrecidas = opciones?.sedes ?? [];
    ok("la disponibilidad ofrece las sedes activas como {id, nombre}",
      ["Centro", "Norte"].every((n) => ofrecidas.some((s) => s.nombre === n)) &&
        ofrecidas.every((s) => Object.keys(s).sort().join() === "id,nombre"),
      JSON.stringify(opciones));

    const [h1, h2, h3] = await huecos();
    if (!h3) throw new Error("no hay tres huecos libres para la sección de sede");
    const pendientes = async (id) =>
      (await api(`/api/settings/sedes/${id}/dependencias`)).json?.dependencias?.conteos?.citasPendientes;
    const antes = { centro: await pendientes(sedes.centro), norte: await pendientes(sedes.norte) };

    const enNorte = await agendarAna(h1, { sedeId: sedes.norte });
    ok("agendar a Ana con la sede Norte ⇒ 201", enNorte.status === 201, `status=${enNorte.status}`);
    const citaNorte = await detalle(enNorte.json?.booking?.id);
    ok("el detalle trae la sede Norte", citaNorte?.sede?.nombre === "Norte" && citaNorte.sede.id === sedes.norte,
      JSON.stringify(citaNorte?.sede));
    ok("el título mostrado termina en « · Norte»",
      Boolean(citaNorte?.tituloMostrado?.startsWith("Cita — ") && citaNorte.tituloMostrado.endsWith(" · Norte")),
      citaNorte?.tituloMostrado);
    const enLista = ((await api("/api/bookings")).json?.bookings ?? []).find((c) => c.id === citaNorte?.id);
    ok("la lista trae la misma sede y el mismo título",
      enLista?.sede?.nombre === "Norte" && enLista.tituloMostrado === citaNorte?.tituloMostrado);
    ok("la cita cuenta para la baja de Norte aunque el contacto sea de Centro",
      (await pendientes(sedes.norte)) === antes.norte + 1 && (await pendientes(sedes.centro)) === antes.centro,
      `norte ${antes.norte}→${await pendientes(sedes.norte)} · centro ${antes.centro}→${await pendientes(sedes.centro)}`);

    const sinElegir = await agendarAna(h2);
    const citaHilo = await detalle(sinElegir.json?.booking?.id);
    ok("sin sedeId la cita toma la sede del hilo",
      sinElegir.status === 201 && citaHilo?.sede?.id === sedes.centro &&
        Boolean(citaHilo.tituloMostrado?.endsWith(" · Centro")),
      `status=${sinElegir.status} ${JSON.stringify(citaHilo?.sede)}`);

    const bloqueo = await api("/api/bookings", {
      method: "POST",
      body: { kind: "block", startUtc: h3.startUtc, durationMinutes: 30 },
    });
    const filaBloqueo = await detalle(bloqueo.json?.booking?.id);
    if (bloqueo.json?.booking?.id) creadas.push(bloqueo.json.booking.id);
    ok("una cita sin sede (un bloqueo) la trae en null", bloqueo.status === 201 && filaBloqueo?.sede === null,
      `status=${bloqueo.status} ${JSON.stringify(filaBloqueo?.sede)}`);
    // Se quita ya: el hueco hace falta libre para la prueba de la sede ajena.
    await api(`/api/bookings/${bloqueo.json?.booking?.id}`, { method: "PATCH", body: { action: "cancel" } });

    console.log("== 070: sede de otra organización y organización de una sola sede ==");
    b = await crearOrganizacionDeControl();
    const ajena = await agendarAna(h3, { sedeId: b.sedeId });
    ok("una sede de la organización B ⇒ 422 «Sede no válida»",
      ajena.status === 422 && ajena.json?.error?.message === "Sede no válida",
      `status=${ajena.status} ${JSON.stringify(ajena.json?.error)}`);
    ok("y el hueco sigue libre", (await huecos()).some((s) => s.startUtc === h3.startUtc));
    const ofrecidasConB = (await api("/api/calendar/availability")).json?.opciones?.sedes ?? [];
    ok("las sedes de B no se le ofrecen a A",
      ofrecidasConB.length === ofrecidas.length && !ofrecidasConB.some((s) => s.id === b.sedeId));

    const comoB = b.ctx.request;
    const agendaB = await api("/api/calendar/settings", {
      method: "PUT",
      body: {
        timezone: TZ_NEGOCIO,
        weeklyHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [{ start: "09:00", end: "18:00" }]])),
        slotMinutes: 30,
        minNoticeHours: 0,
        maxDaysAhead: 14,
        connector: "enlace-fijo",
        meetingLink: "https://meet.ejemplo.test/control-b",
      },
    }, comoB);
    const clienteB = await api("/api/contacts", { method: "POST", body: { name: "Beto Control", phone: "573000000002" } }, comoB);
    const [huecoB] = await huecos(comoB);
    const reservaB = await api("/api/bookings", {
      method: "POST",
      body: { kind: "session", contactId: clienteB.json?.contact?.id, startUtc: huecoB?.startUtc },
    }, comoB);
    const citaB = await detalle(reservaB.json?.booking?.id, comoB);
    ok("B agenda con su única sede", agendaB.status === 200 && reservaB.status === 201 && citaB?.sede?.nombre === "Sur B",
      `agenda=${agendaB.status} contacto=${clienteB.status} cita=${reservaB.status}`);
    ok("con una sola sede el título es «Cita — nombre»", citaB?.tituloMostrado === "Cita — Beto Control", citaB?.tituloMostrado);

    console.log("== 070: el evento de Calendar lleva el mismo título ==");
    const google = await api("/api/settings/google", {
      method: "PUT",
      body: { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" },
    });
    const conGoogle = await api("/api/calendar/settings", { method: "PUT", body: { connector: "google" } });
    await api("/api/dev/google-mock/_reset", { method: "POST" });
    const [h4] = await huecos();
    const enGoogle = await agendarAna(h4, { sedeId: sedes.norte, includeGoogleMeet: false });
    const citaGoogle = await detalle(enGoogle.json?.booking?.id);
    const eventos = (await api("/api/dev/google-mock/_state")).json?.events ?? [];
    ok("el evento creado en Google lleva el título con la sede",
      google.status === 200 && conGoogle.status === 200 && enGoogle.status === 201 && eventos.length === 1 &&
        eventos[0].summary === citaGoogle?.tituloMostrado && eventos[0].summary.endsWith(" · Norte"),
      `google=${google.status} cita=${enGoogle.status} eventos=${JSON.stringify(eventos.map((e) => e.summary))}`);
  } finally {
    for (const id of creadas) {
      const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } });
      if (r.status !== 200) ok(`se cancela la cita de prueba ${id}`, false, `status=${r.status}`);
    }
    await api("/api/calendar/settings", { method: "PUT", body: { connector: "enlace-fijo" } });
    if (b) await borrarOrganizacionDeControl(b);
  }
}

async function main() {
  if (!(await seccionPreparacion())) return;
  // Cada tarea de la 070 agrega aquí su `await seccionX();`, en orden.
  await seccionSede();
}

try {
  await main();
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await browser.close();
  await sql.end();
}

console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures ? 1 : 0);
