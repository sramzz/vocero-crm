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
 * Con CAPTURAS_DIR=<carpeta> guarda capturas de las pantallas (claro, oscuro y
 * 390 px de ancho) para revisarlas a ojo.
 * Requiere: app local viva con AGENDA=on, WA_MOCK_ENABLED=true,
 * META_GRAPH_BASE_URL → wa-mock, GOOGLE_CAL_BASE_URL y GOOGLE_OAUTH_BASE_URL →
 * google-mock, BD local migrada y Playwright
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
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
 * Las citas de un día, como las pide el calendario. El listado sin rango se corta
 * a las 200 más lejanas, y las canceladas de corridas anteriores lo llenan.
 */
const citasDelDia = async (dia) => (await api(`/api/bookings?from=${dia}&to=${dia}`)).json?.bookings ?? [];

/**
 * La organización B de control (patrón de e2e-bajas): una cuenta creada en A y
 * movida por SQL a una organización nueva con una sola sede. Se borra al salir.
 */
async function crearOrganizacionDeControl(etiqueta = "api") {
  const marca = `${etiqueta}_${CORRIDA}`;
  const email = `bea-070-${etiqueta}-${CORRIDA}@vocero.test`;
  const password = "password-e2e-123";
  const alta = await api("/api/settings/team", {
    method: "POST",
    body: { nombre: "Bea", apellido: "Control", email, password, role: "owner", sedeIds: [] },
  });
  if (alta.status !== 201) throw new Error(`no se creó la cuenta de B: ${alta.status}`);
  const [miembro] = await sql`
    SELECT m.id, m.user_id FROM member m JOIN "user" u ON u.id = m.user_id WHERE u.email = ${email}`;
  const b = { orgId: `org_b_070_${marca}`, sedeId: `sede_b_070_${marca}`, userId: miembro.user_id, ctx: null };
  try {
    await sql`INSERT INTO organization (id, name, slug) VALUES (${b.orgId}, 'Control B', ${`control-b-070-${etiqueta}-${CORRIDA}`})`;
    await sql`INSERT INTO sede (id, organization_id, nombre, predeterminada) VALUES (${b.sedeId}, ${b.orgId}, 'Sur B', true)`;
    await sql`UPDATE member SET organization_id = ${b.orgId} WHERE id = ${miembro.id}`;
    await sql`INSERT INTO pipeline_stage (id, organization_id, name, position, kind)
      VALUES (${`stage_b_070_${marca}`}, ${b.orgId}, 'Nuevo', 0, 'open')`;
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
  // El historial de trabajo de sus hilos apunta al miembro sin borrado en cascada.
  await sql`DELETE FROM evento_trabajo WHERE organization_id = ${b.orgId}`;
  await sql`DELETE FROM organization WHERE id = ${b.orgId}`;
  await sql`DELETE FROM "user" WHERE id = ${b.userId}`;
}

const hiloDe = async (id) =>
  ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === id) ?? null;
const hiloDeAna = () => hiloDe(conversationId);
/** Cambia quién atiende un hilo. El reparto en segundo plano puede mover la versión: se relee y se repite. */
async function cambiarTrabajo(id, cuerpo) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    r = await api(`/api/conversations/${id}/trabajo`, {
      method: "POST",
      body: { ...cuerpo, version: (await hiloDe(id))?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}
const cambiarTrabajoDeAna = (cuerpo) => cambiarTrabajo(conversationId, cuerpo);
/** El propietario toma el hilo de Ana: sin él a su cargo no puede agendarle. */
const tomarHiloDeAna = () => cambiarTrabajoDeAna({ accion: "asumir" });

/** El hilo de Ana puede estar en cualquier sede: aquí se pone en Centro a propósito y el propietario lo toma. */
async function ponerHiloDeAnaEnCentro() {
  if ((await hiloDeAna())?.tramo?.sedeId !== sedes.centro) {
    const traslado = await api(`/api/conversations/${conversationId}/sede`, {
      method: "POST",
      body: { tramoId: (await hiloDeAna())?.tramo?.id, sedeId: sedes.centro, nota: "070: Ana se atiende en Centro" },
    });
    if (traslado.status !== 200) throw new Error(`no se movió el hilo de Ana: ${traslado.status} ${JSON.stringify(traslado.json)}`);
  }
  ok("el hilo de Ana queda en Centro", (await hiloDeAna())?.tramo?.sedeId === sedes.centro);
  const tomado = (await hiloDeAna())?.trabajo?.propio ? { status: 200 } : await tomarHiloDeAna();
  ok("el propietario tiene el hilo de Ana a su cargo", tomado.status === 200, `status=${tomado.status} ${JSON.stringify(tomado.json)}`);
}

/** La salida de una sección: cancela sus citas de A, deja el enlace fijo y borra B. */
async function limpiarSeccion(creadas, b) {
  for (const id of creadas) {
    const r = await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } });
    if (r.status !== 200) ok(`se cancela la cita de prueba ${id}`, false, `status=${r.status}`);
  }
  await api("/api/calendar/settings", { method: "PUT", body: { connector: "enlace-fijo" } });
  if (b) await borrarOrganizacionDeControl(b);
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
    await ponerHiloDeAnaEnCentro();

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
    const enLista = (await citasDelDia(diaDelNegocio(citaNorte?.scheduledAtUtc))).find((c) => c.id === citaNorte?.id);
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
    await limpiarSeccion(creadas, b);
  }
}

/** Carpeta de las capturas de revisión; sin `CAPTURAS_DIR` no se guarda ninguna. */
const CAPTURAS = process.env.CAPTURAS_DIR ? path.resolve(process.env.CAPTURAS_DIR) : null;
const ESCRITORIO = { width: 1440, height: 900 };
const TELEFONO = { width: 390, height: 844 };

/**
 * La pantalla tal como está, en claro, en oscuro y a 390 px de ancho; deja la
 * página como estaba. Con `elemento` sale solo él y entero: la ventana se
 * alarga para que quepa.
 */
async function capturar(pagina, nombre, elemento) {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  const tema = await pagina.evaluate(() => document.documentElement.getAttribute("data-theme"));
  // El tema se cambia sobre la página ya pintada: no se pierde el diálogo ni la cita abierta.
  const pintar = (valor) => pagina.evaluate((t) => document.documentElement.setAttribute("data-theme", t), valor);
  const medir = (ventana) => pagina.setViewportSize(elemento ? { ...ventana, height: 3600 } : ventana);
  const foto = async (sufijo) => {
    await sleep(350);
    await (elemento ?? pagina).screenshot({ path: path.join(CAPTURAS, `${nombre}-${sufijo}.png`), animations: "disabled" });
  };
  if (elemento) await medir(ESCRITORIO);
  await pintar("light");
  await foto("claro");
  await pintar("dark");
  await foto("oscuro");
  await pintar("light");
  await medir(TELEFONO);
  await foto("390");
  await pintar("dark");
  await foto("390-oscuro");
  await pagina.setViewportSize(ESCRITORIO);
  await pintar(tema ?? "light");
}

/** Abre el hilo de un contacto y su diálogo «Agendar cita», ya con la disponibilidad leída. */
async function abrirDialogoAgendar(pagina, contacto) {
  await pagina.goto(`${BASE}/inbox?contact=${contacto}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const dialogo = pagina.getByRole("dialog", { name: "Agendar cita" });
  // Antes de hidratar, el clic no abre nada: se repite hasta que el diálogo aparece.
  const abierto = await until(async () => {
    if (await dialogo.isVisible()) return true;
    await pagina.getByRole("button", { name: "Agendar cita", exact: true }).first().click({ timeout: 2000 });
    return dialogo.isVisible();
  }, 90000);
  if (!abierto) throw new Error("no se abrió el diálogo «Agendar cita»");
  await dialogo.getByRole("group", { name: "Horarios libres" }).waitFor({ timeout: 60000 });
  return dialogo;
}

/** Elige el hueco en el diálogo, confirma y devuelve lo que se envió y lo que respondió el servidor. */
async function confirmarEnDialogo(pagina, dialogo, hueco) {
  await dialogo.locator(`[data-day="${hueco.dayIso}"]`).click();
  await dialogo.locator(`[data-start="${hueco.startUtc}"]`).click();
  const [respuesta] = await Promise.all([
    pagina.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/bookings",
      { timeout: 60000 }),
    dialogo.getByRole("button", { name: "Confirmar cita" }).click(),
  ]);
  const enviado = respuesta.request().postDataJSON();
  const recibido = await respuesta.json().catch(() => null);
  return { enviado, status: respuesta.status(), id: recibido?.booking?.id ?? null };
}

/** Abre Citas en la vista pedida, en el día de la cita. */
async function abrirCitas(pagina, vista, dia) {
  const url = vista === "lista" ? `vista=lista&desde=${dia}&hasta=${dia}` : `vista=${vista}&fecha=${dia}`;
  await pagina.goto(`${BASE}/bookings?${url}`, { waitUntil: "domcontentloaded", timeout: 90000 });
}
const seVe = (locator, ms = 30000) => locator.first().waitFor({ timeout: ms }).then(() => true, () => false);
/**
 * Cómo se lee una cita en la rejilla. `innerText` no basta: devuelve el texto
 * aunque CSS lo tape. De la sede se comprueba que sale entera (sin puntos
 * suspensivos, dentro de la cita y nada encima de sus dos puntas); del nombre,
 * cuánto ancho le queda.
 */
const leerCelda = (celda) => celda.first().evaluate((el) => {
  const sede = el.querySelector("[data-sede]");
  const principal = el.querySelector("[data-principal]");
  sede?.scrollIntoView({ block: "center", inline: "center" });
  const caja = el.getBoundingClientRect();
  const r = sede?.getBoundingClientRect();
  return {
    title: el.getAttribute("title"),
    texto: el.innerText.replace(/\s+/g, " ").trim(),
    sede: sede?.textContent ?? null,
    sedeEntera: Boolean(r) && r.width > 0 && sede.scrollWidth <= sede.clientWidth &&
      r.left >= caja.left && r.right <= caja.right + 0.5 && r.top >= caja.top - 0.5 && r.bottom <= caja.bottom + 0.5 &&
      [r.left + 1, r.right - 1].every((x) => sede.contains(document.elementFromPoint(x, r.top + r.height / 2))),
    principal: principal?.textContent ?? null,
    anchoPrincipal: principal?.clientWidth ?? 0,
  };
});
/** Menos que esto son solo los puntos suspensivos: el nombre ya no se reconoce. */
const ANCHO_MINIMO_NOMBRE = 20;

async function seccionSedeUI() {
  console.log("== 070: sede en Agendar y en Citas (UI) ==");
  const creadas = [];
  const pagina = await ctx.newPage();
  let b = null;
  try {
    await ponerHiloDeAnaEnCentro();
    const google = await api("/api/settings/google", {
      method: "PUT",
      body: { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" },
    });
    // Con Google el diálogo tiene el campo del título, cuyo ejemplo nombra la sede elegida.
    const conGoogle = await api("/api/calendar/settings", { method: "PUT", body: { connector: "google" } });
    ok("el conector queda en Google para ver el título del evento", google.status === 200 && conGoogle.status === 200,
      `google=${google.status} ajustes=${conGoogle.status}`);
    const activas = (await api("/api/calendar/availability")).json?.opciones?.sedes ?? [];
    // Un día sin citas: en el mes caben tres por celda y la primera tiene que verse; con las cuatro, se llena.
    const ocupados = new Set(((await api("/api/bookings")).json?.bookings ?? [])
      .filter((c) => c.status !== "cancelada").map((c) => c.date));
    const libres = (await huecos()).filter((s) => !ocupados.has(s.dayIso));
    const [h1, h2, h3, h4] = libres.filter((s) => s.dayIso === libres[0]?.dayIso);
    if (!h4) throw new Error("no hay un día sin citas con cuatro huecos para la sección de UI de sede");

    console.log("-- Agendar desde el hilo, eligiendo Norte");
    let dialogo = await abrirDialogoAgendar(pagina, contactId);
    let selector = dialogo.getByLabel("Sede", { exact: true });
    ok("con varias sedes aparece el selector «Sede»", await seVe(selector, 10000));
    const textos = (await selector.locator("option").allTextContents()).map((t) => t.trim());
    ok("la primera opción es «Automática (la del chat)» y luego va cada sede",
      textos[0] === "Automática (la del chat)" &&
        JSON.stringify(textos.slice(1)) === JSON.stringify(activas.map((s) => s.nombre)),
      JSON.stringify(textos));
    ok("el selector empieza en «Automática»", (await selector.inputValue()) === "");
    const titulo = dialogo.getByLabel("Título del evento");
    ok("con varias sedes la ayuda del título dice que se agrega la sede",
      (await dialogo.getByText("Vacío usa «Cita — nombre · Sede».").count()) === 1);
    ok("sin elegir sede, el ejemplo del título no nombra ninguna",
      (await titulo.getAttribute("placeholder")) === `Cita — ${ANA.nombre}`, await titulo.getAttribute("placeholder"));
    await selector.selectOption({ label: "Norte" });
    ok("con Norte elegida, el ejemplo del título termina en « · Norte»",
      (await titulo.getAttribute("placeholder")) === `Cita — ${ANA.nombre} · Norte`, await titulo.getAttribute("placeholder"));
    await dialogo.locator(`[data-day="${h1.dayIso}"]`).click();
    await dialogo.locator(`[data-start="${h1.startUtc}"]`).click();
    await selector.scrollIntoViewIfNeeded();
    await capturar(pagina, "v03-agendar-sede");
    const enNorte = await confirmarEnDialogo(pagina, dialogo, h1);
    if (enNorte.id) creadas.push(enNorte.id);
    ok("la reserva se envía con la sede Norte", enNorte.status === 201 && enNorte.enviado?.sedeId === sedes.norte,
      `status=${enNorte.status} ${JSON.stringify(enNorte.enviado)}`);
    await dialogo.getByRole("button", { name: "Cerrar" }).click();

    console.log("-- Citas: grilla, mes, lista y detalle");
    const tituloNorte = `Cita — ${ANA.nombre} · Norte`;
    /** Lo que Citas le pide al servidor: la sede llega con las citas, sin llamadas aparte. */
    const pedidos = [];
    const anotar = (r) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/")) pedidos.push(u.pathname);
    };
    pagina.on("request", anotar);
    /** La cita de Norte en la vista abierta: su nombre accesible empieza por el título completo. */
    const citaNorte = pagina.locator(`button[aria-label^="${tituloNorte}, "]`);
    await abrirCitas(pagina, "semana", h1.dayIso);
    ok("en la semana la cita se llama «Cita — Ana Pérez · Norte»", await seVe(citaNorte));
    await capturar(pagina, "v03-citas-semana");
    await citaNorte.first().click();
    const panelNorte = pagina.getByRole("dialog", { name: tituloNorte });
    ok("el detalle se titula «Cita — Ana Pérez · Norte»",
      (await seVe(panelNorte)) && (await panelNorte.getByText(tituloNorte, { exact: true }).count()) === 1);
    ok("el detalle agrega la línea «Sede: Norte»", (await panelNorte.getByText("Sede: Norte", { exact: true }).count()) === 1);
    await capturar(pagina, "v03-citas-detalle");
    for (const vista of ["semana", "dia", "mes"]) {
      for (const [tamano, medidas] of [["escritorio", ESCRITORIO], ["390 px", TELEFONO]]) {
        await pagina.setViewportSize(medidas);
        await abrirCitas(pagina, vista, h1.dayIso);
        if (!(await seVe(citaNorte))) {
          ok(`${vista} a ${tamano}: se ve la cita de Norte`, false);
          continue;
        }
        const celda = await leerCelda(citaNorte);
        ok(`${vista} a ${tamano}: se lee «nombre · sede» sin «Cita — », y el título completo queda en «title»`,
          celda.title === tituloNorte && celda.principal === ANA.nombre && celda.sede === "· Norte" &&
            !celda.texto.includes("Cita —"), JSON.stringify(celda));
        ok(`${vista} a ${tamano}: la sede sale entera y al nombre le queda sitio`,
          celda.sedeEntera && celda.anchoPrincipal >= ANCHO_MINIMO_NOMBRE, JSON.stringify(celda));
      }
      await pagina.setViewportSize(ESCRITORIO);
      if (vista !== "semana") {
        await abrirCitas(pagina, vista, h1.dayIso);
        await seVe(citaNorte);
        await capturar(pagina, `v03-citas-${vista}`);
      }
    }
    await abrirCitas(pagina, "lista", h1.dayIso);
    ok("la lista muestra el título completo",
      await seVe(pagina.getByRole("button").filter({ hasText: tituloNorte })));
    await capturar(pagina, "v03-citas-lista");
    pagina.off("request", anotar);
    ok("Citas no le pide al servidor las sedes ni la disponibilidad",
      pedidos.includes("/api/bookings") && !pedidos.some((p) => /sede|availability/.test(p)),
      JSON.stringify([...new Set(pedidos)]));

    console.log("-- Agendar con «Automática»");
    dialogo = await abrirDialogoAgendar(pagina, contactId);
    selector = dialogo.getByLabel("Sede", { exact: true });
    ok("el diálogo vuelve a empezar en «Automática»", (await selector.inputValue()) === "");
    await selector.selectOption({ label: "Norte" });
    await selector.selectOption({ label: "Automática (la del chat)" });
    ok("al volver a «Automática» el ejemplo del título deja de nombrar sede",
      (await dialogo.getByLabel("Título del evento").getAttribute("placeholder")) === `Cita — ${ANA.nombre}`);
    const automatica = await confirmarEnDialogo(pagina, dialogo, h2);
    if (automatica.id) creadas.push(automatica.id);
    ok("«Automática» no envía sedeId", automatica.status === 201 && !("sedeId" in (automatica.enviado ?? { sedeId: 1 })),
      `status=${automatica.status} ${JSON.stringify(automatica.enviado)}`);
    const citaChat = await detalle(automatica.id);
    ok("y la cita toma la sede del chat (Centro)",
      citaChat?.sede?.id === sedes.centro && citaChat.tituloMostrado === `Cita — ${ANA.nombre} · Centro`,
      `${JSON.stringify(citaChat?.sede)} ${citaChat?.tituloMostrado}`);
    await abrirCitas(pagina, "dia", h2.dayIso);
    ok("la grilla la muestra con « · Centro»",
      await seVe(pagina.locator(`button[aria-label^="Cita — ${ANA.nombre} · Centro, ${h2.time} a "]`)));

    console.log("-- Título escrito a mano y bloqueo");
    const escrita = await api("/api/bookings", {
      method: "POST",
      body: { kind: "session", contactId, conversationId, startUtc: h3.startUtc, sedeId: sedes.norte,
        title: "Control", includeGoogleMeet: false },
    });
    if (escrita.json?.booking?.id) creadas.push(escrita.json.booking.id);
    await abrirCitas(pagina, "dia", h3.dayIso);
    const escritaEnRejilla = pagina.locator(`button[aria-label^="Control · Norte, ${h3.time} a "]`);
    const celdaEscrita = (await seVe(escritaEnRejilla)) ? await leerCelda(escritaEnRejilla) : null;
    ok("en la rejilla el título escrito va seguido de la sede",
      celdaEscrita?.principal === "Control" && celdaEscrita.sede === "· Norte" && celdaEscrita.title === "Control · Norte",
      JSON.stringify(celdaEscrita));
    await escritaEnRejilla.first().click({ timeout: 30000 });
    let panel = pagina.getByRole("dialog", { name: "Control · Norte" });
    ok("con título escrito, el detalle sigue diciendo con quién es",
      (await seVe(panel)) && (await panel.getByText(ANA.nombre, { exact: true }).count()) === 1);
    await capturar(pagina, "v03-citas-titulo-escrito");

    console.log("-- La lista, en el celular");
    const [hl] = (await huecos()).filter((s) => s.dayIso !== h1.dayIso && !ocupados.has(s.dayIso));
    const tituloLargo = "Control de ortodoncia y ajuste de brackets";
    const larga = await api("/api/bookings", {
      method: "POST",
      body: { kind: "session", contactId, conversationId, startUtc: hl?.startUtc, sedeId: sedes.norte,
        title: tituloLargo, includeGoogleMeet: false },
    });
    if (larga.json?.booking?.id) creadas.push(larga.json.booking.id);
    await pagina.setViewportSize(TELEFONO);
    await abrirCitas(pagina, "lista", hl.dayIso);
    const rotulo = pagina.getByText(`${tituloLargo} · Norte`, { exact: true });
    const enFila = (await seVe(rotulo)) ? await rotulo.first().evaluate((el) => {
      const caja = el.closest("button").getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        entero: [el, el.parentElement].every((n) => n.scrollWidth <= n.clientWidth) && r.right <= caja.right + 0.5,
        ancho: el.clientWidth, texto: el.scrollWidth,
      };
    }) : null;
    ok("la lista a 390 px no recorta el título: la sede del final se lee", enFila?.entero === true,
      `status=${larga.status} ${JSON.stringify(enFila)}`);
    await pagina.setViewportSize(ESCRITORIO);
    await capturar(pagina, "fw-lista-titulo-largo");

    const nota = `Bloqueo 070 ${CORRIDA}`;
    const bloqueo = await api("/api/bookings", {
      method: "POST",
      body: { kind: "block", startUtc: h4.startUtc, durationMinutes: 30, notes: nota },
    });
    if (bloqueo.json?.booking?.id) creadas.push(bloqueo.json.booking.id);
    await abrirCitas(pagina, "dia", h4.dayIso);
    const rayado = pagina.locator(`button[aria-label^="${nota}, ${h4.time} a "]`);
    ok("un bloqueo conserva su etiqueta (su nota)", await seVe(rayado));
    await rayado.first().click();
    panel = pagina.getByRole("dialog", { name: `Bloqueo: ${nota}` });
    ok("y su detalle no habla de sede", (await seVe(panel)) && (await panel.getByText(/^Sede:/).count()) === 0);

    console.log("-- Celda de mes llena, en el celular");
    await pagina.setViewportSize(TELEFONO);
    await abrirCitas(pagina, "mes", h1.dayIso);
    const mas = pagina.getByRole("button", { name: "+1 más", exact: true });
    const sobra = (await seVe(mas))
      ? await mas.first().evaluate((el) => el.getBoundingClientRect().bottom - el.parentElement.getBoundingClientRect().bottom)
      : null;
    ok("una celda de mes llena crece en vez de montarse sobre la semana siguiente",
      sobra !== null && sobra <= 0.5, `sobra=${sobra}`);
    await pagina.setViewportSize(ESCRITORIO);
    await capturar(pagina, "v03-citas-mes-lleno");

    console.log("-- Organización de una sola sede");
    b = await crearOrganizacionDeControl("ui");
    const comoB = b.ctx.request;
    const pnB = `PN-E2E-070-B-${CORRIDA}`;
    const waB = await api("/api/settings/whatsapp",
      { method: "PUT", body: { wabaId: `WABA-E2E-070-B-${CORRIDA}`, phoneNumberId: pnB, token: "tok-e2e-b" } }, comoB);
    const agendaB = await api("/api/calendar/settings", {
      method: "PUT",
      body: {
        timezone: TZ_NEGOCIO,
        weeklyHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri"].map((d) => [d, [{ start: "09:00", end: "18:00" }]])),
        slotMinutes: 30,
        minNoticeHours: 0,
        maxDaysAhead: 14,
        connector: "google",
      },
    }, comoB);
    const googleB = await api("/api/settings/google",
      { method: "PUT", body: { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" } }, comoB);
    const entrante = await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: pnB, from: "573000000003", name: "Beto Control", text: "Hola", waMessageId: `wamid.e2e.070.b.${CORRIDA}` },
    });
    let hiloB = null;
    await until(async () => {
      hiloB = (await api("/api/conversations", {}, comoB)).json?.conversations?.[0] ?? null;
      return hiloB?.tramo;
    });
    const tomadoB = await api(`/api/conversations/${hiloB?.id}/trabajo`,
      { method: "POST", body: { accion: "asumir", version: hiloB?.trabajo?.version ?? 0 } }, comoB);
    ok("B tiene un hilo a su cargo",
      [waB.status, agendaB.status, googleB.status, entrante.status, tomadoB.status].every((s) => s === 200),
      `wa=${waB.status} agenda=${agendaB.status} google=${googleB.status} entrante=${entrante.status} asumir=${tomadoB.status} ${JSON.stringify(tomadoB.json)}`);
    const paginaB = await b.ctx.newPage();
    const [huecoB] = await huecos(comoB);
    const dialogoB = await abrirDialogoAgendar(paginaB, hiloB?.contact.id);
    await dialogoB.getByLabel("Título del evento").waitFor({ timeout: 30000 });
    ok("con una sola sede no aparece el selector", (await dialogoB.getByLabel("Sede", { exact: true }).count()) === 0);
    ok("y el ejemplo del título no cambia",
      (await dialogoB.getByLabel("Título del evento").getAttribute("placeholder")) === "Cita — Beto Control");
    ok("ni la ayuda del título habla de sede", (await dialogoB.getByText("Vacío usa «Cita — nombre».").count()) === 1);
    await capturar(paginaB, "v03-agendar-una-sede");
    const reservaB = await confirmarEnDialogo(paginaB, dialogoB, huecoB);
    ok("B agenda sin enviar sedeId", reservaB.status === 201 && !("sedeId" in (reservaB.enviado ?? { sedeId: 1 })),
      `status=${reservaB.status} ${JSON.stringify(reservaB.enviado)}`);
    await abrirCitas(paginaB, "dia", huecoB.dayIso);
    const eventoB = paginaB.locator(`button[aria-label^="Cita — Beto Control, ${huecoB.time} a "]`);
    ok("en Citas de B el título no cambia", await seVe(eventoB));
    const celdaB = await leerCelda(eventoB);
    ok("en la rejilla de B se lee solo el nombre, sin sede",
      celdaB.principal === "Beto Control" && celdaB.sede === null && celdaB.title === "Cita — Beto Control",
      JSON.stringify(celdaB));
    await eventoB.first().click();
    const panelB = paginaB.getByRole("dialog", { name: "Cita — Beto Control" });
    ok("con una sola sede el detalle no habla de sede",
      (await seVe(panelB)) && (await panelB.getByText(/^Sede:/).count()) === 0);
  } finally {
    await pagina.close();
    await limpiarSeccion(creadas, b);
  }
}

/** Una persona operadora de las sedes dadas, con su propia sesión. */
async function crearOperador({ nombre, red, sedeIds }) {
  const credenciales = { email: `${nombre.toLowerCase()}-070-${CORRIDA}@vocero.test`, password: "password-e2e-123" };
  const alta = await api("/api/settings/team", {
    method: "POST",
    body: { ...credenciales, nombre, apellido: "Operadora", role: "member", sedeIds },
  });
  const memberId = ((await api("/api/settings/team")).json?.members ?? []).find((m) => m.email === credenciales.email)?.id ?? null;
  const sesion = await nuevaSesion(red);
  const entra = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales }, sesion.request);
  return { sesion, memberId, alta: alta.status, entra: entra.status };
}
/** La persona sale del equipo: no queda repartiendo hilos. Devuelve los dos estados. */
async function retirarOperador(memberId) {
  const inactivo = await api(`/api/settings/team/${memberId}/estado`, { method: "PATCH", body: { activo: false } });
  const retirado = await api(`/api/settings/team/${memberId}`, { method: "DELETE" });
  return [inactivo.status, retirado.status];
}

/** QA pide la prueba «como operador»: una persona de Centro con el hilo de Ana a su cargo. */
async function seccionSedeOperador() {
  console.log("== 070: agendar eligiendo sede como operador ==");
  const creadas = [];
  let sesion = null;
  let memberId = null;
  try {
    await ponerHiloDeAnaEnCentro();
    const olga = await crearOperador({ nombre: "Olga", red: 72, sedeIds: [sedes.centro] });
    ({ sesion, memberId } = olga);
    const enLinea = await api("/api/presencia",
      { method: "PUT", body: { sessionId: randomUUID(), accion: "conectar" } }, sesion.request);
    const asignado = await cambiarTrabajoDeAna({ accion: "asignar", memberId });
    const listo = [olga.entra, enLinea.status, asignado.status].every((s) => s === 200) && olga.alta === 201;
    ok("un operador de Centro queda con el hilo de Ana a su cargo", listo,
      `alta=${olga.alta} entra=${olga.entra} presencia=${enLinea.status} asignar=${asignado.status} ${JSON.stringify(asignado.json)}`);
    if (!listo) return;

    const pagina = await sesion.newPage();
    const [hueco] = await huecos(sesion.request);
    const dialogo = await abrirDialogoAgendar(pagina, contactId);
    await dialogo.getByLabel("Sede", { exact: true }).selectOption({ label: "Norte" });
    const reserva = await confirmarEnDialogo(pagina, dialogo, hueco);
    if (reserva.id) creadas.push(reserva.id);
    ok("el operador agenda a Ana eligiendo Norte", reserva.status === 201 && reserva.enviado?.sedeId === sedes.norte,
      `status=${reserva.status} ${JSON.stringify(reserva.enviado)}`);
    await abrirCitas(pagina, "dia", hueco.dayIso);
    const evento = pagina.locator(`button[aria-label^="Cita — ${ANA.nombre} · Norte, ${hueco.time} a "]`);
    ok("en su Citas la rejilla la muestra con la sede", (await seVe(evento)) && (await leerCelda(evento)).sede === "· Norte");
    await evento.first().click();
    const panel = pagina.getByRole("dialog", { name: `Cita — ${ANA.nombre} · Norte` });
    ok("y el detalle dice «Sede: Norte»",
      (await seVe(panel)) && (await panel.getByText("Sede: Norte", { exact: true }).count()) === 1);
  } finally {
    await sesion?.close();
    await limpiarSeccion(creadas, null);
    // Se devuelve el hilo al propietario y la persona sale del equipo: no queda repartiendo hilos.
    if (memberId) {
      const tomado = await tomarHiloDeAna();
      const [inactivo, retirado] = await retirarOperador(memberId);
      ok("el propietario recupera el hilo y el operador sale del equipo",
        [tomado.status, inactivo, retirado].every((s) => s === 200),
        `tomar=${tomado.status} desactivar=${inactivo} retirar=${retirado}`);
    }
  }
}

const PLANTILLA_RECORDATORIO = {
  name: "recordatorio_cita",
  body: "Hola {{1}}, te recordamos tu cita en {{2}} a las {{3}} del {{4}}. Si necesitas cambiarla, respóndenos por aquí.",
  variables: ["nombre", "negocio", "hora", "fecha"],
};
const PLANTILLA_CANCELACION = {
  name: "cita_cancelada",
  body: "Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.",
  variables: ["nombre", "hora", "fecha"],
};
const PLANTILLA_REPROGRAMACION = {
  name: "cita_reprogramada",
  body: "Hola {{1}}, tu cita cambió: ahora es a las {{2}} del {{3}}. Si no te sirve, respóndenos por aquí.",
  variables: ["nombre", "hora", "fecha"],
};

const leerAjustes = (quien) => api("/api/calendar/recordatorios", {}, quien);
const guardarAjustes = (body, quien) => api("/api/calendar/recordatorios", { method: "PUT", body }, quien);
/** Sin fila: A vuelve a los valores por defecto y no queda ningún recordatorio encendido. */
const borrarAjustesDeA = () => sql`DELETE FROM ajustes_recordatorios
  WHERE organization_id = (SELECT organization_id FROM conversation WHERE id = ${conversationId})`;

/** La crea por la API: queda pendiente de Meta. Devuelve su id. */
async function crearPlantilla({ name, body }) {
  const r = await api("/api/templates", { method: "POST", body: { name, language: "es", category: "UTILITY", body } });
  if (r.status !== 201) throw new Error(`no se creó la plantilla ${name}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.template.id;
}
let resoluciones = 0;
/** Meta (el wa-mock) la resuelve por su webhook; devuelve si ya quedó así. */
async function resolverPlantilla(name, event) {
  // El CRM descarta un cuerpo de webhook repetido, y aprobar dos veces la misma
  // plantilla lo repite: el motivo hace que cada resolución sea un evento distinto.
  const reason = `070 ${CORRIDA}.${++resoluciones}`;
  await api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: { wabaId: "WABA-E2E-070", name, language: "es", event, reason },
  });
  return until(async () =>
    ((await api("/api/templates")).json?.templates ?? []).some((t) => t.name === name && t.status === event.toLowerCase()));
}
const aprobarPlantilla = (name) => resolverPlantilla(name, "APPROVED");
const rechazarPlantilla = (name) => resolverPlantilla(name, "REJECTED");

async function seccionAjustes() {
  console.log("== 070: ajustes de recordatorios ==");
  let b = null;
  let operador = null;
  const rechazado = (nombre, r, codigo) =>
    ok(nombre, r.status === 422 && r.json?.error?.code === codigo, `status=${r.status} ${JSON.stringify(r.json?.error)}`);
  try {
    await borrarAjustesDeA();
    const inicial = await leerAjustes();
    const sinFila = inicial.json?.ajustes;
    ok("GET sin fila ⇒ apagados, con 1 semana, 1 día y 1 hora",
      inicial.status === 200 && sinFila?.activos === false && JSON.stringify(sinFila.minutos) === "[10080,1440,60]" &&
        sinFila.vigentesDesde === null && sinFila.plantillaRecordatorioId === null && sinFila.nombreRespaldo === "paciente",
      `status=${inicial.status} ${JSON.stringify(sinFila)}`);
    ok("y avisa que hay varias sedes", inicial.json?.sedesMultiples === true);

    rechazado("encender sin plantilla ⇒ 422 plantilla_requerida", await guardarAjustes({ activos: true }), "plantilla_requerida");

    const plantillaId = await crearPlantilla(PLANTILLA_RECORDATORIO);
    const encender = { activos: true, plantillaRecordatorioId: plantillaId, variablesRecordatorio: PLANTILLA_RECORDATORIO.variables };
    rechazado("con la plantilla pendiente de Meta ⇒ 422 plantilla_no_aprobada", await guardarAjustes(encender), "plantilla_no_aprobada");
    ok("la plantilla queda aprobada", await aprobarPlantilla(PLANTILLA_RECORDATORIO.name));
    const ofrecida = ((await leerAjustes()).json?.plantillas ?? []).find((t) => t.id === plantillaId);
    ok("GET ofrece la plantilla aprobada con su cuerpo y sus 4 variables",
      ofrecida?.name === PLANTILLA_RECORDATORIO.name && ofrecida.language === "es" &&
        ofrecida.body === PLANTILLA_RECORDATORIO.body && ofrecida.variables === 4,
      JSON.stringify(ofrecida));

    rechazado("con 3 variables para 4 ⇒ 422 variables_incompletas",
      await guardarAjustes({ ...encender, variablesRecordatorio: ["nombre", "fecha", "hora"] }), "variables_incompletas");
    rechazado("la hora anterior en un recordatorio ⇒ 422 variable_invalida",
      await guardarAjustes({ ...encender, variablesRecordatorio: ["nombre", "negocio", "fecha", "hora_anterior"] }), "variable_invalida");
    rechazado("un recordatorio de 10 minutos ⇒ 422 minutos_invalidos",
      await guardarAjustes({ ...encender, minutos: [10] }), "minutos_invalidos");
    ok("ningún rechazo dejó nada guardado", (await leerAjustes()).json?.ajustes?.plantillaRecordatorioId === null);

    const antes = Date.now();
    const encendido = await guardarAjustes({ ...encender, vigentesDesde: "2000-01-01T00:00:00.000Z" });
    const vigentes = encendido.json?.ajustes?.vigentesDesde;
    ok("encender con plantilla y 4 variables ⇒ 200, y vigentesDesde lo pone el servidor, no el cliente",
      encendido.status === 200 && encendido.json.ajustes.activos === true && Date.parse(vigentes) >= antes,
      `status=${encendido.status} ${JSON.stringify(encendido.json)}`);
    const releido = (await leerAjustes()).json?.ajustes;
    ok("GET devuelve lo guardado",
      releido?.activos === true && releido.vigentesDesde === vigentes && releido.plantillaRecordatorioId === plantillaId &&
        JSON.stringify(releido.variablesRecordatorio) === JSON.stringify(PLANTILLA_RECORDATORIO.variables),
      JSON.stringify(releido));

    const reordenado = (await guardarAjustes({ minutos: [60, 10080, 1440, 60], nombreRespaldo: "  vecino ", ubicacionPorDefecto: "   " })).json?.ajustes;
    ok("los mismos minutos en otro orden se normalizan y vigentesDesde se conserva",
      JSON.stringify(reordenado?.minutos) === "[10080,1440,60]" && reordenado.vigentesDesde === vigentes, JSON.stringify(reordenado));
    ok("el respaldo se guarda recortado, la dirección en blanco queda vacía y lo no enviado no cambia",
      reordenado?.nombreRespaldo === "vecino" && reordenado.ubicacionPorDefecto === null &&
        reordenado.plantillaRecordatorioId === plantillaId && reordenado.activos === true, JSON.stringify(reordenado));
    await sleep(20);
    const cambiada = (await guardarAjustes({ minutos: [60, 1440] })).json?.ajustes;
    ok("cambiar la lista estando encendidos mueve vigentesDesde",
      JSON.stringify(cambiada?.minutos) === "[1440,60]" && Date.parse(cambiada.vigentesDesde) > Date.parse(vigentes),
      JSON.stringify(cambiada));
    const apagado = (await guardarAjustes({ activos: false })).json?.ajustes;
    ok("apagar conserva vigentesDesde y la plantilla",
      apagado?.activos === false && apagado.vigentesDesde === cambiada?.vigentesDesde &&
        apagado.plantillaRecordatorioId === plantillaId, JSON.stringify(apagado));

    console.log("-- Como operador");
    operador = await crearOperador({ nombre: "Rita", red: 73, sedeIds: [sedes.centro] });
    const lee = await leerAjustes(operador.sesion.request);
    const escribe = await guardarAjustes({ activos: true }, operador.sesion.request);
    ok("un operador no ve ni cambia los ajustes ⇒ 403",
      operador.alta === 201 && operador.entra === 200 && lee.status === 403 && escribe.status === 403 &&
        (await leerAjustes()).json?.ajustes?.activos === false,
      `alta=${operador.alta} entra=${operador.entra} get=${lee.status} put=${escribe.status}`);

    console.log("-- Meta rechaza después una plantilla elegida");
    const cancelacionId = await crearPlantilla(PLANTILLA_CANCELACION);
    const conAviso = (await aprobarPlantilla(PLANTILLA_CANCELACION.name)) && (await guardarAjustes({
      activos: true, plantillaCancelacionId: cancelacionId, variablesCancelacion: PLANTILLA_CANCELACION.variables,
    }));
    ok("encendida y con plantilla de cancelación aprobada", conAviso?.status === 200, JSON.stringify(conAviso?.json));
    ok("Meta rechaza la de cancelación", await rechazarPlantilla(PLANTILLA_CANCELACION.name));
    const otroCambio = await guardarAjustes({ nombreRespaldo: "vecina" });
    ok("cambiar el respaldo no tropieza con ella ⇒ 200",
      otroCambio.status === 200 && otroCambio.json.ajustes.nombreRespaldo === "vecina" &&
        otroCambio.json.ajustes.plantillaCancelacionId === cancelacionId,
      `status=${otroCambio.status} ${JSON.stringify(otroCambio.json)}`);
    ok("Meta rechaza también la de recordatorio", await rechazarPlantilla(PLANTILLA_RECORDATORIO.name));
    const apagar = await guardarAjustes({ activos: false });
    ok("apagar sigue funcionando ⇒ 200", apagar.status === 200 && apagar.json.ajustes.activos === false,
      `status=${apagar.status} ${JSON.stringify(apagar.json)}`);
    rechazado("encender con la de recordatorio rechazada ⇒ 422 plantilla_no_aprobada",
      await guardarAjustes({ activos: true }), "plantilla_no_aprobada");
    const pendienteId = await crearPlantilla(PLANTILLA_REPROGRAMACION);
    const reprogramacion = { plantillaReprogramacionId: pendienteId, variablesReprogramacion: PLANTILLA_REPROGRAMACION.variables };
    rechazado("una plantilla que Meta aún revisa, con variables sin asignar ⇒ 422 variables_incompletas",
      await guardarAjustes({ ...reprogramacion, variablesReprogramacion: ["nombre"] }), "variables_incompletas");
    const enRevision = await guardarAjustes(reprogramacion);
    ok("con todas asignadas se puede dejar elegida mientras Meta la revisa ⇒ 200",
      enRevision.status === 200 && enRevision.json.ajustes.plantillaReprogramacionId === pendienteId &&
        JSON.stringify(enRevision.json.ajustes.variablesReprogramacion) === JSON.stringify(PLANTILLA_REPROGRAMACION.variables),
      `status=${enRevision.status} ${JSON.stringify(enRevision.json)}`);
    ok("Meta rechaza la de reprogramación", await rechazarPlantilla(PLANTILLA_REPROGRAMACION.name));
    ok("se quita la elegida", (await guardarAjustes({ plantillaReprogramacionId: null, variablesReprogramacion: [] })).status === 200);
    rechazado("cambiar a una plantilla rechazada ⇒ 422 plantilla_no_aprobada",
      await guardarAjustes(reprogramacion), "plantilla_no_aprobada");
    ok("la de recordatorio vuelve a quedar aprobada", await aprobarPlantilla(PLANTILLA_RECORDATORIO.name));

    console.log("-- Organización B");
    ok("A vuelve a quedar encendida", (await guardarAjustes({ activos: true })).status === 200);
    b = await crearOrganizacionDeControl("ajustes");
    const enB = await leerAjustes(b.ctx.request);
    ok("B sigue en los valores por defecto y no ve las plantillas de A",
      enB.status === 200 && enB.json?.ajustes?.activos === false && JSON.stringify(enB.json.ajustes.minutos) === "[10080,1440,60]" &&
        enB.json.ajustes.plantillaRecordatorioId === null && enB.json.plantillas?.length === 0 && enB.json.sedesMultiples === false,
      `status=${enB.status} ${JSON.stringify(enB.json)}`);
    const ajena = `tpl_b_070_${CORRIDA}`;
    await sql`INSERT INTO template (id, organization_id, name, language, category, body, status)
      VALUES (${ajena}, ${b.orgId}, 'recordatorio_b', 'es', 'UTILITY', ${PLANTILLA_RECORDATORIO.body}, 'approved')`;
    rechazado("una plantilla aprobada de B no sirve en A ⇒ 422 plantilla_no_aprobada",
      await guardarAjustes({ plantillaRecordatorioId: ajena }), "plantilla_no_aprobada");
  } finally {
    await operador?.sesion.close();
    if (operador?.memberId) {
      const estados = await retirarOperador(operador.memberId);
      ok("el operador sale del equipo", estados.every((s) => s === 200), estados.join(" "));
    }
    if (b) await borrarOrganizacionDeControl(b);
    await borrarAjustesDeA();
  }
}

/**
 * Un recordatorio o aviso no le contesta a nadie: el paciente sigue esperando en
 * su hilo y su ventana sigue «por vencer» en Resultados. Para fijar las horas a
 * mano, la fila se escribe como la deja `sendTemplate`: saliente sin autor que
 * además mueve la última actividad del hilo.
 */
async function seccionAutomaticos() {
  console.log("== 070: un envío automático no le contesta a nadie ==");
  const telefono = `57311${String(CORRIDA).slice(-7)}`;
  const texto = `¿A qué hora puedo ir? (${CORRIDA})`;
  const entrante = await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: {
      phoneNumberId: PN, from: telefono, name: "Lucía Espera",
      text: texto, waMessageId: `wamid.e2e.070.espera.${CORRIDA}`,
    },
  });
  // El hilo aparece antes de que el mensaje quede escrito: se espera el mensaje.
  let hilo = null;
  const llego = entrante.status === 200 && (await until(async () => {
    hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.phone === telefono) ?? null;
    if (!hilo) return false;
    const mensajes = (await api(`/api/conversations/${hilo.id}/messages`)).json?.messages ?? [];
    return mensajes.some((m) => m.text === texto);
  }));
  ok("entra un paciente que queda sin respuesta", llego, `status=${entrante.status}`);
  if (!llego) return;

  // Escribió hace 23 h 30 min: la ventana sigue abierta y vence en media hora.
  const escribio = new Date(Date.now() - 23.5 * 3_600_000).toISOString();
  await sql`UPDATE message SET created_at = ${escribio}::timestamp, wa_timestamp = ${escribio}::timestamp
    WHERE conversation_id = ${hilo.id}`;
  await sql`UPDATE conversation SET last_inbound_at = ${escribio}::timestamp, last_message_at = ${escribio}::timestamp
    WHERE id = ${hilo.id}`;
  await sql`INSERT INTO message (id, organization_id, conversation_id, tramo_id, wa_message_id, direction, type, text, status, origin)
    SELECT ${`msg_e2e_070_auto_${CORRIDA}`}, c.organization_id, c.id, t.id, ${`wamid.e2e.070.auto.${CORRIDA}`},
      'out', 'template', 'Hola Lucía, te recordamos tu cita.', 'sent', 'automatico'
    FROM conversation c
    LEFT JOIN tramo_conversacion t ON t.conversation_id = c.id AND t.cerrado_at IS NULL
    WHERE c.id = ${hilo.id}`;
  await sql`UPDATE conversation SET last_message_at = now() WHERE id = ${hilo.id}`;

  const espera = async () => (await api(`/api/conversations/${hilo.id}/esperas`)).json;
  const porVencer = async () =>
    ((await api("/api/analytics/hygiene")).json?.closingWindows ?? []).find((v) => v.conversationId === hilo.id) ?? null;

  const conAutomatico = await espera();
  ok("tras el automático, el hilo dice que el paciente sigue esperando desde que escribió",
    conAutomatico?.cliente?.desde === escribio, JSON.stringify(conAutomatico));
  const ventana = await porVencer();
  ok("y Resultados lo sigue listando en las ventanas por vencer",
    ventana !== null && ventana.hoursLeft > 0 && ventana.hoursLeft <= 0.5, JSON.stringify(ventana));

  const tomado = await cambiarTrabajo(hilo.id, { accion: "asumir" });
  const respuesta = await api(`/api/conversations/${hilo.id}/messages`,
    { method: "POST", body: { text: "Puedes venir a las 3." } });
  ok("una persona toma el hilo y responde", tomado.status === 200 && respuesta.status < 300,
    `asumir=${tomado.status} enviar=${respuesta.status} ${JSON.stringify(respuesta.json)}`);
  const respondido = await espera();
  ok("ya nadie espera en el hilo", respondido !== null && respondido.cliente === null, JSON.stringify(respondido));
  ok("y sale de las ventanas por vencer", (await porVencer()) === null);
}

const HORA = 3_600_000;
/**
 * El worker del servidor también barre, con el reloj de verdad. Para que no se
 * cruce con estas comprobaciones, toda cita queda entre 50 h y 6 días y medio:
 * ninguno de sus recordatorios vence de verdad antes de un día, y el de 1 semana
 * ya había pasado al agendarla. Lo que se prueba sale de la hora `ahora` que se
 * le pasa al barrido.
 */
const enVentana = (s) => {
  const faltan = (Date.parse(s.startUtc) - Date.now()) / HORA;
  return faltan > 50 && faltan < 156;
};
const huecosEnVentana = async () => (await huecos()).filter(enVentana);
const unDiaAntes = (hueco) => Date.parse(hueco.startUtc) - 24 * HORA;
const barrer = (ahora) =>
  api("/api/dev/recordatorios/barrer", { method: "POST", body: { ahora: new Date(ahora).toISOString() } });
const plantillasDelOutbox = async () =>
  ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.type === "template");
/** Un barrido a esa hora y las plantillas que hizo salir. */
async function barrerYMirar(ahora) {
  const antes = (await plantillasDelOutbox()).length;
  const r = await barrer(ahora);
  return { status: r.status, resumen: r.json, nuevas: (await plantillasDelOutbox()).slice(antes) };
}
/** El resumen entero: una organización barrida y, salvo lo que se diga, todo en cero. */
const resumio = (barrido, cambios = {}) => {
  const esperado = { organizaciones: 1, enviados: 0, omitidos: 0, fallidos: 0, inciertos: 0, reintentar: 0, ...cambios };
  return barrido.status === 200 && Object.keys(barrido.resumen ?? {}).length === 6 &&
    Object.entries(esperado).every(([clave, valor]) => barrido.resumen[clave] === valor);
};
const visto = (barrido) => `status=${barrido.status} ${JSON.stringify(barrido.resumen)} ${JSON.stringify(barrido.nuevas.map((m) => m.body))}`;
const parametros = (envio) => (envio?.body?.template?.components?.[0]?.parameters ?? []).map((p) => p.text);
/** «14:30», como la ofrece la agenda ⇒ «2:30 p. m.», como la dice el recordatorio. */
const horaDicha = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
};
const fechaDicha = (dayIso) => {
  const partes = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
    .formatToParts(new Date(`${dayIso}T12:00:00Z`));
  const parte = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${parte("weekday")} ${parte("day")} de ${parte("month")}`;
};
/** El `horario` sale como texto UTC: el cliente de pruebas leería un `timestamp` sin zona como hora local. */
const filasDeEnvio = (bookingId) => sql`
  SELECT id, tipo, minutos_antes, to_char(horario, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS horario, estado, motivo, message_id
  FROM envio_cita WHERE booking_id = ${bookingId} ORDER BY created_at, id`;

/** Agenda una cita (de Ana, si no se dice otro) y la anota en `creadas` para cancelarla al salir. */
async function agendarCita(creadas, hueco, quien = { contactId, conversationId }) {
  const r = await api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: quien.contactId, conversationId: quien.conversationId, startUtc: hueco.startUtc },
  });
  if (r.status !== 201) throw new Error(`no se agendó: ${r.status} ${JSON.stringify(r.json)}`);
  creadas.push(r.json.booking.id);
  return r.json.booking.id;
}
const cancelarCita = (id) => api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } });

/** Encendidos con `recordatorio_cita`, la lista por defecto y el respaldo «paciente». Devuelve la respuesta. */
async function encenderRecordatorios() {
  const plantillaRecordatorioId = await plantillaRecordatorioAprobada();
  return guardarAjustes({
    activos: true, minutos: [10080, 1440, 60], nombreRespaldo: "paciente",
    plantillaRecordatorioId, variablesRecordatorio: PLANTILLA_RECORDATORIO.variables,
  });
}

/** Las filas de `envio_cita` escritas a mano: si quedaran `enviando`, un barrido posterior las contaría al vencer su plazo. */
const borrarEnviosAMano = () => sql`DELETE FROM envio_cita WHERE id LIKE 'env_e2e_070_%'`;

/** La plantilla sugerida, aprobada: puede quedar así de una sección anterior, pero cada una se sostiene sola. */
async function plantillaAprobada({ name, body }) {
  const actual = ((await api("/api/templates")).json?.templates ?? [])
    .find((t) => t.name === name && t.language === "es");
  if (actual?.status === "approved" && actual.body === body) return actual.id;
  const id = await crearPlantilla({ name, body });
  if (!(await aprobarPlantilla(name))) throw new Error(`no se aprobó ${name}`);
  return id;
}
const plantillaRecordatorioAprobada = () => plantillaAprobada(PLANTILLA_RECORDATORIO);

/** Un contacto nuevo escribe y el propietario toma su hilo, para poder agendarle. */
async function pacienteNuevo({ telefono, nombre }) {
  const texto = `Hola, una cita por favor (${CORRIDA})`;
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from: telefono, name: nombre, text: texto, waMessageId: `wamid.e2e.070.${telefono}.${CORRIDA}` },
  });
  let hilo = null;
  const llego = await until(async () => {
    hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.phone === telefono) ?? null;
    if (!hilo) return false;
    return ((await api(`/api/conversations/${hilo.id}/messages`)).json?.messages ?? []).some((m) => m.text === texto);
  });
  if (!llego) throw new Error(`no entró el mensaje de ${telefono}`);
  const tomado = (await hiloDe(hilo.id))?.trabajo?.propio ? { status: 200 } : await cambiarTrabajo(hilo.id, { accion: "asumir" });
  if (tomado.status !== 200) throw new Error(`no se tomó el hilo de ${telefono}: ${tomado.status}`);
  return { contactId: hilo.contact.id, conversationId: hilo.id, nombre: hilo.contact.name };
}

async function seccionRecordatorios() {
  console.log("== 070: barrido de recordatorios ==");
  const creadas = [];
  /** El paciente, el hilo y la cita del Laboratorio, escritos a mano. */
  const lab = { contacto: `ct_lab_070_${CORRIDA}`, hilo: `cv_lab_070_${CORRIDA}`, cita: `bk_lab_070_${CORRIDA}` };
  const agendar = (hueco, quien) => agendarCita(creadas, hueco, quien);
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    const encendido = await encenderRecordatorios();
    ok("recordatorios encendidos con recordatorio_cita", encendido.status === 200,
      `status=${encendido.status} ${JSON.stringify(encendido.json)}`);

    console.log("-- A un día de la cita sale el recordatorio");
    const [hueco] = await huecosEnVentana();
    const citaDeAna = await agendar(hueco);
    const primero = await barrerYMirar(unDiaAntes(hueco));
    ok("el barrido manda uno", resumio(primero, { enviados: 1 }), visto(primero));
    const [envio] = primero.nuevas;
    ok("sale una sola plantilla recordatorio_cita, al teléfono de Ana",
      primero.nuevas.length === 1 && envio.body.template.name === "recordatorio_cita" && envio.to === ANA.telefono, visto(primero));
    const valores = parametros(envio);
    ok("con 4 parámetros, ninguno vacío, y el primero «Ana Pérez»",
      valores.length === 4 && valores.every((v) => v.trim()) && valores[0] === ANA.nombre, JSON.stringify(valores));
    ok("la hora y la fecha son las de la cita en la zona del negocio",
      valores[2] === horaDicha(hueco.time) && valores[3] === fechaDicha(hueco.dayIso),
      `${JSON.stringify(valores)} esperaba ${horaDicha(hueco.time)} / ${fechaDicha(hueco.dayIso)}`);
    const llave = envio?.body?.biz_opaque_callback_data;
    const filas = await filasDeEnvio(citaDeAna);
    ok("lleva biz_opaque_callback_data = el id del registro (env_…), que queda enviado",
      llave?.startsWith("env_") && filas.length === 1 && filas[0].id === llave && filas[0].tipo === "recordatorio" &&
        filas[0].minutos_antes === 1440 && filas[0].estado === "enviado" && Boolean(filas[0].message_id),
      `${llave} ${JSON.stringify(filas)}`);
    const enElHilo = ((await api(`/api/conversations/${conversationId}/messages`)).json?.messages ?? [])
      .find((m) => m.id === filas[0]?.message_id);
    ok("en el hilo de Ana queda como mensaje automático, sin pasar por IA",
      enElHilo?.origin === "automatico" && enElHilo.direction === "out" && !enElHilo.aiGenerated &&
        enElHilo.text.startsWith(`Hola ${ANA.nombre}, te recordamos tu cita en `),
      JSON.stringify(enElHilo));
    const pagina = await ctx.newPage();
    try {
      await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
      const etiqueta = pagina.getByTitle("Recordatorio o aviso de cita enviado por el sistema").last();
      ok("al abrir el hilo, el recordatorio se ve como «Automático»",
        (await seVe(etiqueta, 90000)) && (await etiqueta.innerText()).trim() === "Automático" &&
          (await pagina.getByText(enElHilo?.text ?? "sin mensaje").count()) > 0);
      if (CAPTURAS) {
        // Sin el panel de detalles, que a 390 px tapa el hilo, y con la burbuja entera a la vista.
        await pagina.getByRole("button", { name: "Ocultar panel" }).click().catch(() => {});
        await etiqueta.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await capturar(pagina, "r04-hilo-automatico");
      }
    } finally {
      await pagina.close();
    }

    console.log("-- Barrer otra vez no repite");
    const otraVez = await barrerYMirar(unDiaAntes(hueco));
    ok("el mismo barrido ya no manda nada", resumio(otraVez) && otraVez.nuevas.length === 0, visto(otraVez));
    await cancelarCita(citaDeAna);

    console.log("-- Un nombre que es solo un teléfono");
    const sinNombre = await pacienteNuevo({ telefono: "573000000000", nombre: "+57 300 000 0000" });
    ok("el contacto quedó guardado con el teléfono por nombre", sinNombre.nombre === "+57 300 000 0000", sinNombre.nombre);
    const [otroHueco] = await huecosEnVentana();
    const suCita = await agendar(otroHueco, sinNombre);
    const saludo = await barrerYMirar(unDiaAntes(otroHueco));
    ok("su recordatorio lo saluda como «paciente»",
      resumio(saludo, { enviados: 1 }) && saludo.nuevas.length === 1 && saludo.nuevas[0].to === "573000000000" &&
        parametros(saludo.nuevas[0])[0] === "paciente",
      visto(saludo));
    await cancelarCita(suCita);

    console.log("-- Una cita cancelada antes de su hora de envío");
    const [libre] = await huecosEnVentana();
    const cancelada = await agendar(libre);
    ok("se cancela", (await cancelarCita(cancelada)).status === 200);
    const trasCancelar = await barrerYMirar(unDiaAntes(libre));
    ok("no sale nada ni se anota nada",
      resumio(trasCancelar) && trasCancelar.nuevas.length === 0 && (await filasDeEnvio(cancelada)).length === 0, visto(trasCancelar));

    console.log("-- Una cita movida");
    const ofrecidos = await huecosEnVentana();
    const viejo = ofrecidos[0];
    const nuevo = ofrecidos.find((s) => s.dayIso > viejo.dayIso && s.time !== viejo.time);
    ok("hay otro día, a otra hora, para moverla", Boolean(nuevo));
    const movida = await agendar(viejo);
    const mover = await api(`/api/bookings/${movida}`, { method: "PATCH", body: { action: "reschedule", startUtc: nuevo.startUtc } });
    ok("se mueve", mover.status === 200, `status=${mover.status} ${JSON.stringify(mover.json)}`);
    const aLaVieja = await barrerYMirar(unDiaAntes(viejo));
    ok("a la hora del recordatorio viejo no sale nada", resumio(aLaVieja) && aLaVieja.nuevas.length === 0, visto(aLaVieja));
    const aLaNueva = await barrerYMirar(unDiaAntes(nuevo));
    const dichos = parametros(aLaNueva.nuevas[0]);
    ok("a la del nuevo sale uno, con la hora y la fecha nuevas",
      resumio(aLaNueva, { enviados: 1 }) && aLaNueva.nuevas.length === 1 &&
        dichos[2] === horaDicha(nuevo.time) && dichos[3] === fechaDicha(nuevo.dayIso),
      visto(aLaNueva));
    const registro = await filasDeEnvio(movida);
    ok("y queda un solo registro, contra el horario nuevo",
      registro.length === 1 && registro[0].estado === "enviado" && registro[0].horario === nuevo.startUtc,
      `${JSON.stringify(registro)} esperaba ${nuevo.startUtc}`);
    await cancelarCita(movida);

    console.log("-- Una cita del Laboratorio");
    const [deLab] = await huecosEnVentana();
    await sql`INSERT INTO contact (id, organization_id, wa_identity, phone, name)
      SELECT ${lab.contacto}, organization_id, ${`52100${CORRIDA}`}, ${`52100${CORRIDA}`}, '[Prueba] Laboratorio 070'
      FROM conversation WHERE id = ${conversationId}`;
    await sql`INSERT INTO conversation (id, organization_id, contact_id, is_test)
      SELECT ${lab.hilo}, organization_id, ${lab.contacto}, true FROM conversation WHERE id = ${conversationId}`;
    await sql`INSERT INTO booking (id, organization_id, source, contact_id, conversation_id, scheduled_at, duration_minutes, is_test)
      SELECT ${lab.cita}, organization_id, 'ai', ${lab.contacto}, ${lab.hilo}, ${deLab.startUtc}::timestamp, 30, true
      FROM conversation WHERE id = ${conversationId}`;
    const delLaboratorio = await barrerYMirar(unDiaAntes(deLab));
    ok("nunca sale: ni cuenta en el resumen ni deja registro",
      resumio(delLaboratorio) && delLaboratorio.nuevas.length === 0 && (await filasDeEnvio(lab.cita)).length === 0,
      visto(delLaboratorio));

    console.log("-- Recordatorios apagados");
    const [ultimo] = await huecosEnVentana();
    const apagados = await agendar(ultimo);
    ok("se apagan", (await guardarAjustes({ activos: false })).status === 200);
    const sinEncender = await barrerYMirar(unDiaAntes(ultimo));
    ok("ninguna organización se barre y no sale nada",
      resumio(sinEncender, { organizaciones: 0 }) && sinEncender.nuevas.length === 0 && (await filasDeEnvio(apagados)).length === 0,
      visto(sinEncender));

    console.log("-- Un envío que se quedó «enviando», aun con los recordatorios apagados");
    const [colgado, enCurso] = [`env_e2e_070_viejo_${CORRIDA}`, `env_e2e_070_curso_${CORRIDA}`];
    await sql`INSERT INTO envio_cita (id, organization_id, booking_id, tipo, minutos_antes, horario, estado, intentos, updated_at)
      SELECT v.id, b.organization_id, b.id, v.tipo, 0, b.scheduled_at, 'enviando', 1, now() - v.edad::interval
      FROM booking b, (VALUES (${colgado}, 'cancelacion', '11 minutes'), (${enCurso}, 'reprogramacion', '9 minutes')) AS v(id, tipo, edad)
      WHERE b.id = ${apagados}`;
    const lease = await barrerYMirar(Date.now());
    const trasLease = await filasDeEnvio(apagados);
    const fila = (id) => trasLease.find((f) => f.id === id);
    ok("pasados 10 minutos queda incierto/sin_confirmacion, sin reenviarse",
      lease.status === 200 && lease.nuevas.length === 0 && fila(colgado)?.estado === "incierto" &&
        fila(colgado).motivo === "sin_confirmacion",
      `${visto(lease)} ${JSON.stringify(trasLease)}`);
    ok("y el que aún está dentro del plazo no se toca", fila(enCurso)?.estado === "enviando", JSON.stringify(trasLease));
  } finally {
    await borrarEnviosAMano();
    await sql`DELETE FROM booking WHERE id = ${lab.cita}`;
    await sql`DELETE FROM conversation WHERE id = ${lab.hilo}`;
    await sql`DELETE FROM contact WHERE id = ${lab.contacto}`;
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

const bajaDeAna = async () => (await api(`/api/contacts/${contactId}`)).json?.contact?.sinRecordatorios;
const guardarBajaDeAna = (sinRecordatorios) =>
  api(`/api/contacts/${contactId}`, { method: "PATCH", body: { sinRecordatorios } });

/** Abre el hilo de un contacto con su panel y devuelve «No enviar recordatorios» cuando ya se deja tocar. */
async function abrirBaja(pagina, contacto) {
  await pagina.goto(`${BASE}/inbox?contact=${contacto}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const interruptor = pagina.getByRole("switch", { name: "No enviar recordatorios" });
  const listo = await until(async () => {
    if (await interruptor.isVisible()) return interruptor.isEnabled();
    // A pantalla ancha el panel recuerda si alguien lo cerró.
    await pagina.getByRole("button", { name: "Mostrar detalles" }).click({ timeout: 2000 });
    return false;
  }, 90000);
  if (!listo) throw new Error("no se pudo abrir «No enviar recordatorios» en el panel del contacto");
  return interruptor;
}
/** Lo toca y devuelve lo que se envió y el estado de la respuesta. */
async function tocarBaja(pagina, interruptor) {
  const [respuesta] = await Promise.all([
    pagina.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/contacts/${contactId}`,
      { timeout: 60000 }),
    interruptor.click(),
  ]);
  return { status: respuesta.status(), enviado: respuesta.request().postDataJSON() };
}

/** Ana escribe otra vez: el hilo abierto relee su panel en vivo. */
const escribeAna = (motivo) => api("/api/dev/wa-mock/inbound", {
  method: "POST",
  body: { phoneNumberId: PN, from: ANA.telefono, name: ANA.nombre, text: `Hola (${motivo} ${CORRIDA})`,
    waMessageId: `wamid.e2e.070.baja.${motivo}.${CORRIDA}` },
});

/**
 * Retiene la primera petición de ese método a un contacto hasta `soltar()`.
 * `responder` decide qué recibe la página; se llama al interceptarla.
 */
async function retenerDeContacto(pagina, contacto, metodo, responder) {
  const esDeEse = (url) => url.pathname === `/api/contacts/${contacto}`;
  let soltar;
  let tomada = false;
  const permiso = new Promise((r) => (soltar = r));
  await pagina.route(esDeEse, async (route) => {
    if (tomada || route.request().method() !== metodo) return route.continue();
    tomada = true;
    const entregar = await responder(route);
    await permiso;
    await entregar();
  });
  return {
    interceptada: () => until(async () => tomada, 30000),
    soltar,
    quitar: () => pagina.unroute(esDeEse),
  };
}
const retenerDeAna = (pagina, metodo, responder) => retenerDeContacto(pagina, contactId, metodo, responder);
/** Entrega lo que el servidor contestó al interceptar, no lo que conteste al soltar. */
const loLeidoAlPedir = async (route) => {
  const leida = await route.fetch();
  return () => route.fulfill({ response: leida });
};

/** Pasa al hilo de ese contacto desde la lista, sin recargar la página. */
const elegirHilo = (pagina, nombre) =>
  pagina.getByRole("listitem").getByRole("button").filter({ hasText: nombre }).first().click();

/**
 * R06 (c): las etapas que se ofrecen son siempre las del contacto a la vista. Ni
 * mientras carga se puede mover el lead del anterior, ni una lectura suya que
 * llega tarde cambia de quién es la etapa.
 */
async function etapaSinCarreras(pagina, otro) {
  const estadoDe = async (id) => {
    const d = (await api(`/api/contacts/${id}`)).json;
    return { lead: d?.lead?.id ?? null, etapa: d?.stage?.id ?? null };
  };
  const mover = (lead, stageId) => api(`/api/pipeline/leads/${lead}`, { method: "PATCH", body: { stageId, position: 0 } });
  const etapas = (await api("/api/pipeline/stages")).json?.stages ?? [];
  const ana = await estadoDe(contactId);
  const beto = await estadoDe(otro.contactId);
  const destino = etapas.find((e) => e.id !== ana.etapa && e.id !== beto.etapa);
  ok("los dos contactos tienen lead y queda una etapa distinta a la de ambos",
    Boolean(ana.lead && beto.lead && destino), JSON.stringify({ ana, beto, etapas: etapas.length }));
  const movidas = [];
  const anotar = (r) => {
    const ruta = new URL(r.url()).pathname;
    if (r.method() === "PATCH" && ruta.startsWith("/api/pipeline/leads/")) movidas.push(ruta.split("/").pop());
  };
  pagina.on("request", anotar);
  const alDestino = pagina.getByRole("button", { name: `Mover a ${destino.name}`, exact: true });
  try {
    console.log("-- Mientras carga otro contacto, no se mueve la etapa del anterior");
    await abrirBaja(pagina, contactId);
    ok("Ana tiene sus etapas a la vista", await seVe(alDestino));
    // Se retienen TODAS sus lecturas: al cambiar de hilo el panel lo pide más de una vez.
    const lecturasDelOtro = (url) => url.pathname === `/api/contacts/${otro.contactId}`;
    let soltar;
    const permiso = new Promise((r) => (soltar = r));
    let retenidas = 0;
    await pagina.route(lecturasDelOtro, async (route) => {
      if (route.request().method() === "GET") {
        retenidas++;
        await permiso;
      }
      await route.continue();
    });
    await elegirHilo(pagina, otro.nombre);
    ok("la lectura del otro queda en el aire", await until(async () => retenidas > 0, 30000));
    await sleep(500);
    const ofrecidas = await alDestino.count();
    if (ofrecidas) await alDestino.click();
    await sleep(1000);
    ok("sin haberlo leído no se ofrece mover la etapa, y la de Ana sigue donde estaba",
      ofrecidas === 0 && movidas.length === 0 && (await estadoDe(contactId)).etapa === ana.etapa,
      `ofrecidas=${ofrecidas} movidas=${JSON.stringify(movidas)}`);
    soltar();
    ok("al llegar su lectura sí se ofrecen", await seVe(alDestino));
    await pagina.unroute(lecturasDelOtro);
    await mover(ana.lead, ana.etapa);

    console.log("-- Una lectura del contacto anterior que llega tarde no cambia de quién es la etapa");
    const lecturaDeAna = await retenerDeAna(pagina, "GET", loLeidoAlPedir);
    await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    ok("la lectura de Ana queda en el aire", await lecturaDeAna.interceptada());
    await elegirHilo(pagina, otro.nombre);
    ok("el otro carga sus etapas", await seVe(alDestino));
    await sleep(1000);
    lecturaDeAna.soltar();
    await sleep(1000);
    movidas.length = 0;
    await alDestino.click();
    await until(async () => movidas.length > 0, 10000);
    ok("tocar una etapa mueve el lead del contacto a la vista",
      JSON.stringify(movidas) === JSON.stringify([beto.lead]) && (await estadoDe(contactId)).etapa === ana.etapa,
      `movidas=${JSON.stringify(movidas)} esperaba ${beto.lead}`);
    await lecturaDeAna.quitar();
  } finally {
    pagina.off("request", anotar);
    if (ana.lead) await mover(ana.lead, ana.etapa);
    if (beto.lead) await mover(beto.lead, beto.etapa);
  }
}

/** Lo que el panel hace cuando la lectura falla o las respuestas llegan tarde. */
async function bajaSinCarreras(pagina) {
  const interruptor = pagina.getByRole("switch", { name: "No enviar recordatorios" });
  const marcado = () => interruptor.getAttribute("aria-checked");
  const notas = pagina.getByPlaceholder("Lo fijo del cliente", { exact: false });
  const guardarNotas = pagina.getByRole("button", { name: "Guardar notas del contacto" });
  const notasDe = async (id) => (await api(`/api/contacts/${id}`)).json?.contact?.notes ?? null;
  const anotar = (id, texto) => api(`/api/contacts/${id}`, { method: "PATCH", body: { notes: texto } });
  const notasPrevias = await notasDe(contactId);
  const deAna = `Paga en efectivo (070 ${CORRIDA})`;
  await anotar(contactId, deAna);

  console.log("-- Una lectura pedida antes de guardar no deshace lo guardado");
  await abrirBaja(pagina, contactId);
  await sleep(1500);
  const lecturaVieja = await retenerDeAna(pagina, "GET", async (route) => {
    const antes = await route.fetch();
    return () => route.fulfill({ response: antes });
  });
  await escribeAna("lectura");
  ok("queda retenida una lectura anterior al cambio", await lecturaVieja.interceptada());
  const guardado = await tocarBaja(pagina, interruptor);
  await sleep(1500);
  lecturaVieja.soltar();
  await sleep(1000);
  ok("cuando llega, el interruptor sigue como se guardó",
    guardado.status === 200 && (await marcado()) === "true" && (await bajaDeAna()) === true,
    `status=${guardado.status} checked=${await marcado()}`);
  await lecturaVieja.quitar();
  await guardarBajaDeAna(false);

  console.log("-- Un guardado que falla tarde no toca el panel de otro contacto");
  const otro = await pacienteNuevo({ telefono: "573000000007", nombre: "Beto Prueba" });
  await api(`/api/contacts/${otro.contactId}`, { method: "PATCH", body: { sinRecordatorios: true } });
  try {
    await abrirBaja(pagina, contactId);
    const guardadoLento = await retenerDeAna(pagina, "PATCH", async (route) => () => route.fulfill({
      status: 403, contentType: "application/json",
      body: JSON.stringify({ error: { code: "forbidden", message: "No se pudo guardar lo de Ana" } }),
    }));
    await interruptor.click();
    ok("el guardado de Ana queda en el aire", await guardadoLento.interceptada());
    await pagina.getByRole("listitem").getByRole("button").filter({ hasText: otro.nombre }).first().click();
    ok("al pasar a otro contacto se ve lo suyo y se deja tocar",
      await until(async () => (await marcado()) === "true" && (await interruptor.isEnabled()), 15000),
      `checked=${await marcado()} enabled=${await interruptor.isEnabled()}`);
    guardadoLento.soltar();
    await sleep(1000);
    ok("el fallo de Ana no aparece ni cambia el interruptor del otro",
      (await marcado()) === "true" && (await pagina.getByText("No se pudo guardar lo de Ana").count()) === 0,
      `checked=${await marcado()}`);
    await guardadoLento.quitar();

    console.log("-- Las notas de una lectura que llega tarde no caen en otro contacto");
    const deBeto = `Prefiere la tarde (070 ${CORRIDA})`;
    await anotar(otro.contactId, deBeto);
    const lecturaTardia = await retenerDeAna(pagina, "GET", async (route) => {
      const leida = await route.fetch();
      return () => route.fulfill({ response: leida });
    });
    await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    ok("la lectura de Ana queda en el aire", await lecturaTardia.interceptada());
    await pagina.getByRole("listitem").getByRole("button").filter({ hasText: otro.nombre }).first().click();
    const lasDeBeto = await until(async () => (await notas.inputValue()) === deBeto, 15000);
    lecturaTardia.soltar();
    await sleep(1000);
    ok("cuando llega, se siguen viendo las notas del otro",
      lasDeBeto && (await notas.inputValue()) === deBeto, `${lasDeBeto} «${await notas.inputValue()}»`);
    await lecturaTardia.quitar();

    await etapaSinCarreras(pagina, otro);
  } finally {
    await api(`/api/contacts/${otro.contactId}`, { method: "PATCH", body: { sinRecordatorios: false } });
  }

  console.log("-- Sin poder leer el contacto, el panel no inventa su estado ni deja pisar sus notas");
  const lecturaDeAna = (url) => url.pathname === `/api/contacts/${contactId}`;
  await pagina.route(lecturaDeAna, (route) => route.request().method() !== "GET" ? route.continue()
    : route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"internal","message":"x"}}' }));
  await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  // La carga del panel ya terminó, mal, cuando el interruptor lo dice.
  const sinLeer = pagina.getByText("No pudimos leer este dato");
  const cargado = await until(async () => {
    if (await notas.isVisible()) return sinLeer.isVisible();
    await pagina.getByRole("button", { name: "Mostrar detalles" }).click({ timeout: 2000 });
    return false;
  }, 90000);
  ok("el interruptor queda sin poder tocarse y no dice que los recibe",
    cargado && (await interruptor.isDisabled()) &&
      (await pagina.getByText("Recibe los que tengas configurados").count()) === 0,
    `cargado=${cargado} disabled=${await interruptor.isDisabled()}`);
  const aviso = pagina.getByText("No pudimos cargar el contacto", { exact: false });
  const bloqueadas = (await notas.isDisabled()) && (await guardarNotas.isDisabled());
  ok("las notas no se dejan escribir ni guardar, y el panel dice por qué",
    bloqueadas && (await seVe(aviso, 5000)), `bloqueadas=${bloqueadas} aviso=${await aviso.count()}`);
  await guardarNotas.scrollIntoViewIfNeeded();
  await capturar(pagina, "r06-panel-sin-leer");
  // Quien ve el campo vacío y puede guardar, guarda ese vacío.
  if (await guardarNotas.isEnabled()) {
    await Promise.all([
      pagina.waitForResponse((r) => r.request().method() === "PATCH" && lecturaDeAna(new URL(r.url())), { timeout: 60000 }),
      guardarNotas.click(),
    ]);
  }
  await pagina.unroute(lecturaDeAna);
  ok("lo que tenía guardado sigue ahí", (await notasDe(contactId)) === deAna, `«${await notasDe(contactId)}»`);
  await anotar(contactId, deAna);
  await escribeAna("relectura");
  ok("con la siguiente lectura buena se habilita",
    await until(async () => (await interruptor.isEnabled()) && (await marcado()) === "false", 20000));
  ok("y las notas aparecen como estaban guardadas, ya editables y sin el aviso",
    await until(async () => (await notas.isEnabled()) && (await guardarNotas.isEnabled()) &&
      (await notas.inputValue()) === deAna && (await aviso.count()) === 0, 20000),
    `«${await notas.inputValue()}» enabled=${await notas.isEnabled()}`);
  await anotar(contactId, notasPrevias ?? "");
}

async function seccionContactoSinRecordatorios() {
  console.log("== 070: contacto sin recordatorios ==");
  const creadas = [];
  const pagina = await ctx.newPage();
  try {
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);
    // Por si una corrida anterior quedó a medias.
    await guardarBajaDeAna(false);

    console.log("-- Marcarlo en el panel del contacto");
    let interruptor = await abrirBaja(pagina, contactId);
    ok("el interruptor empieza apagado", (await interruptor.getAttribute("aria-checked")) === "false");
    const marcar = await tocarBaja(pagina, interruptor);
    ok("tocarlo guarda solo sinRecordatorios: true",
      marcar.status === 200 && JSON.stringify(marcar.enviado) === '{"sinRecordatorios":true}',
      `status=${marcar.status} ${JSON.stringify(marcar.enviado)}`);
    interruptor = await abrirBaja(pagina, contactId);
    ok("al recargar sigue marcado, y el contacto lo devuelve",
      (await interruptor.getAttribute("aria-checked")) === "true" && (await bajaDeAna()) === true);
    await capturar(pagina, "r06-panel-sin-recordatorios");

    console.log("-- A la hora de su recordatorio no sale nada");
    const [hueco] = await huecosEnVentana();
    const cita = await agendarCita(creadas, hueco);
    const marcada = await barrerYMirar(unDiaAntes(hueco));
    ok("el barrido no manda nada y lo cuenta como omitido",
      resumio(marcada, { omitidos: 1 }) && marcada.nuevas.length === 0, visto(marcada));
    const filas = await filasDeEnvio(cita);
    ok("queda omitido/contacto_sin_recordatorios",
      filas.length === 1 && filas[0].minutos_antes === 1440 && filas[0].estado === "omitido" &&
        filas[0].motivo === "contacto_sin_recordatorios", JSON.stringify(filas));

    console.log("-- Desmarcarlo");
    interruptor = await abrirBaja(pagina, contactId);
    const desmarcar = await tocarBaja(pagina, interruptor);
    ok("desmarcar guarda false",
      desmarcar.status === 200 && desmarcar.enviado?.sinRecordatorios === false && (await bajaDeAna()) === false,
      `status=${desmarcar.status} ${JSON.stringify(desmarcar.enviado)}`);
    const otraVez = await barrerYMirar(unDiaAntes(hueco));
    ok("el recordatorio omitido no se reenvía",
      resumio(otraVez) && otraVez.nuevas.length === 0 && JSON.stringify(await filasDeEnvio(cita)) === JSON.stringify(filas),
      `${visto(otraVez)} ${JSON.stringify(await filasDeEnvio(cita))}`);
    const siguiente = await barrerYMirar(Date.parse(hueco.startUtc) - HORA / 2);
    ok("el siguiente, el de 1 hora, sí sale",
      resumio(siguiente, { enviados: 1 }) && siguiente.nuevas.length === 1 && siguiente.nuevas[0].to === ANA.telefono,
      visto(siguiente));

    await bajaSinCarreras(pagina);

    console.log("-- El propietario la cambia también sin el hilo a cargo");
    const soltado = await cambiarTrabajoDeAna({ accion: "finalizar" });
    const ajeno = await guardarBajaDeAna(true);
    ok("sin llevar el hilo ⇒ 200 (al operador se le niega: e2e-roles-sedes)",
      soltado.status === 200 && ajeno.status === 200 && (await bajaDeAna()) === true,
      `finalizar=${soltado.status} patch=${ajeno.status} ${JSON.stringify(ajeno.json)}`);
    await guardarBajaDeAna(false);

    console.log("-- Un rechazo del servidor");
    interruptor = await abrirBaja(pagina, contactId);
    await pagina.route(`**/api/contacts/${contactId}`, (ruta) => ruta.request().method() === "PATCH"
      ? ruta.fulfill({ status: 403, contentType: "application/json",
        body: JSON.stringify({ error: { code: "forbidden", message: "Motivo de prueba" } }) })
      : ruta.fallback());
    const rechazado = await tocarBaja(pagina, interruptor);
    ok("en el panel el interruptor vuelve atrás y dice por qué",
      rechazado.status === 403 &&
        (await seVe(pagina.getByRole("alert").filter({ hasText: "Motivo de prueba" }), 10000)) &&
        (await until(async () => (await interruptor.getAttribute("aria-checked")) === "false", 5000)),
      `status=${rechazado.status} checked=${await interruptor.getAttribute("aria-checked")}`);
    await pagina.unroute(`**/api/contacts/${contactId}`);
  } finally {
    await pagina.close();
    if (!(await hiloDeAna())?.trabajo?.propio) await tomarHiloDeAna();
    await guardarBajaDeAna(false);
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
/** «4 dic, 3:00 p. m.», en la zona del negocio: como lo dice el detalle de la cita. */
const momentoDicho = (iso) => {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ_NEGOCIO, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const parte = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return `${Number(parte("day"))} ${MESES[Number(parte("month")) - 1]}, ${horaDicha(`${parte("hour")}:${parte("minute")}`)}`;
};
const enviosDe = async (id) => (await detalle(id))?.envios ?? null;
/** «antelación o tipo : estado / motivo», para leer la respuesta de un vistazo. */
const enBreve = (filas) =>
  JSON.stringify((filas ?? []).map((f) => `${f.antes || f.tipo}:${f.estado}${f.motivo ? `/${f.motivo}` : ""}`));
const son = (filas, ...esperadas) => enBreve(filas) === JSON.stringify(esperadas);

const APAGADOS_DICHO = "Los recordatorios están apagados";

const TITULO_DE_ANA = `Cita — ${ANA.nombre} · Centro`;
/** La petición de ese método a una cita concreta (`/api/bookings/bk_…`). */
const esDeUnaCita = (peticion, metodo) =>
  peticion.method() === metodo && /^\/api\/bookings\/bk_[^/]+$/.test(new URL(peticion.url()).pathname);

/** Abre en Citas la cita de ese hueco (de Ana, si no se dice otro título) y devuelve su panel. */
async function abrirCita(pagina, hueco, titulo = TITULO_DE_ANA, nombreDelPanel = titulo) {
  await abrirCitas(pagina, "dia", hueco.dayIso);
  const evento = pagina.locator(`button[aria-label^="${titulo}, ${hueco.time} a "]`);
  if (!(await seVe(evento, 90000))) throw new Error(`no se ve en Citas la cita de las ${hueco.time}`);
  const panel = pagina.getByRole("dialog", { name: nombreDelPanel });
  const abierto = await until(async () => {
    if (await panel.isVisible()) return true;
    await evento.first().click({ timeout: 2000 });
    return panel.isVisible();
  }, 60000);
  if (!abierto) throw new Error(`no se abrió la cita de las ${hueco.time}`);
  return panel;
}

/**
 * Abre en Citas la cita de Ana de ese hueco y devuelve su panel y, de
 * «Recordatorios», sus líneas de lista y todo lo que dice bajo el rótulo.
 */
async function verRecordatorios(pagina, hueco, titulo = TITULO_DE_ANA) {
  // 072: se navega ANTES de escuchar. Si no, la escucha puede quedarse con la lectura de una
  // cita que la página anterior dejó en vuelo, y su cuerpo ya no existe al navegar.
  await abrirCitas(pagina, "dia", hueco.dayIso);
  const [respuesta, panel] = await Promise.all([
    pagina.waitForResponse((r) => esDeUnaCita(r.request(), "GET"), { timeout: 150000 }),
    abrirCita(pagina, hueco, titulo),
  ]);
  const { envios, recordatoriosActivos } = (await respuesta.json()).booking;
  const seccion = panel.getByRole("region", { name: "Recordatorios" });
  const hay = envios.length > 0 || recordatoriosActivos === false;
  if (hay) await seccion.waitFor({ timeout: 30000 });
  const limpio = (t) => t.replace(/\s+/g, " ").trim();
  const lineas = envios.length ? (await seccion.getByRole("listitem").allInnerTexts()).map(limpio) : [];
  // La primera línea es el rótulo de la sección.
  const dicho = hay ? (await seccion.innerText()).split("\n").map(limpio).filter(Boolean).slice(1) : [];
  return { panel, seccion, lineas, dicho };
}

/** Una fila de `envio_cita` escrita a mano sobre una cita, con el horario actual si no se dice otro. */
const anotarEnvioAMano = (bookingId, { nombre, tipo, minutos, estado, motivo = null, actor = null, horario = null, hace = "0" }) =>
  sql`INSERT INTO envio_cita (id, organization_id, booking_id, tipo, minutos_antes, horario, estado, motivo, intentos, actor_user_id, updated_at)
    SELECT ${`env_e2e_070_${nombre}_${CORRIDA}`}, organization_id, id, ${tipo}, ${minutos},
      COALESCE(${horario}::timestamp, scheduled_at), ${estado}, ${motivo}, 1, ${actor}, now() - ${hace}::interval
    FROM booking WHERE id = ${bookingId}`;

async function seccionRecordatoriosEnCita() {
  console.log("== 070: recordatorios en el detalle de la cita ==");
  const creadas = [];
  const pagina = await ctx.newPage();
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);

    console.log("-- Recién agendada, y tras el barrido de un día antes");
    const [hueco] = await huecosEnVentana();
    const cita = await agendarCita(creadas, hueco);
    const recien = await enviosDe(cita);
    ok("a menos de una semana: el de 1 semana ya había pasado; 1 día y 1 hora, pendientes",
      son(recien, "1 semana:ya_pasado/al_agendar", "1 día:pendiente", "1 hora:pendiente"), enBreve(recien));
    ok("cada fila trae su antelación y el horario de la cita",
      JSON.stringify(recien?.map((f) => f.minutosAntes)) === "[10080,1440,60]" &&
        recien.every((f) => f.tipo === "recordatorio" && f.horario === hueco.startUtc && f.enviadoAt === null && f.actorNombre === null),
      JSON.stringify(recien));
    const barrido = await barrerYMirar(unDiaAntes(hueco));
    const tras = await enviosDe(cita);
    ok("tras el barrido, el de 1 día sale «enviado» con cuándo, y el de 1 hora sigue pendiente",
      resumio(barrido, { enviados: 1 }) && son(tras, "1 semana:ya_pasado/al_agendar", "1 día:enviado", "1 hora:pendiente") &&
        Math.abs(Date.parse(tras[1].enviadoAt) - Date.now()) < 120_000,
      `${visto(barrido)} ${JSON.stringify(tras)}`);
    const enLista = (await citasDelDia(hueco.dayIso)).find((c) => c.id === cita);
    ok("la lista de citas no los carga", Boolean(enLista) && !("envios" in enLista), JSON.stringify(Object.keys(enLista ?? {})));

    let vista = await verRecordatorios(pagina, hueco);
    const esperadas = [
      "1 semana antes · No se envió: ya había pasado al agendar",
      `1 día antes · Enviado ${momentoDicho(tras?.[1]?.enviadoAt ?? Date.now())}`,
      "1 hora antes · Pendiente",
    ];
    ok("el detalle lo dice en la sección «Recordatorios», en la hora del negocio",
      JSON.stringify(vista.lineas) === JSON.stringify(esperadas), `${JSON.stringify(vista.lineas)} esperaba ${JSON.stringify(esperadas)}`);
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-recordatorios");

    console.log("-- Una cita agendada hoy para lo antes posible");
    const [pronto] = await huecos();
    const citaPronto = await agendarCita(creadas, pronto);
    vista = await verRecordatorios(pagina, pronto);
    ok("su recordatorio de 1 semana dice «No se envió: ya había pasado al agendar»",
      vista.lineas[0] === "1 semana antes · No se envió: ya había pasado al agendar", JSON.stringify(vista.lineas));
    await cancelarCita(citaPronto);

    console.log("-- Omitido porque el paciente no los quiere");
    await guardarBajaDeAna(true);
    const anticipado = await enviosDe(cita);
    ok("antes de que barra, el de 1 hora ya no se anuncia como pendiente",
      son(anticipado, "1 semana:ya_pasado/al_agendar", "1 día:enviado", "1 hora:no_se_enviara/contacto_sin_recordatorios"),
      enBreve(anticipado));
    vista = await verRecordatorios(pagina, hueco);
    ok("el detalle dice «No se enviará: el paciente no los quiere»",
      vista.lineas[2] === "1 hora antes · No se enviará: el paciente no los quiere", JSON.stringify(vista.lineas));
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-no-se-enviara");
    const sinQuererlos = await barrerYMirar(Date.parse(hueco.startUtc) - HORA / 2);
    const omitido = await enviosDe(cita);
    ok("el de 1 hora queda omitido con su motivo",
      resumio(sinQuererlos, { omitidos: 1 }) &&
        son(omitido, "1 semana:ya_pasado/al_agendar", "1 día:enviado", "1 hora:omitido/contacto_sin_recordatorios"),
      `${visto(sinQuererlos)} ${enBreve(omitido)}`);
    vista = await verRecordatorios(pagina, hueco);
    ok("el detalle dice «Omitido: el paciente no los quiere»",
      vista.lineas[2] === "1 hora antes · Omitido: el paciente no los quiere", JSON.stringify(vista.lineas));
    await guardarBajaDeAna(false);

    console.log("-- La cita movida, con un reintento y avisos escritos a mano");
    const nuevo = (await huecosEnVentana()).find((s) => s.startUtc !== hueco.startUtc);
    const mover = await api(`/api/bookings/${cita}`, { method: "PATCH", body: { action: "reschedule", startUtc: nuevo?.startUtc } });
    const movida = await enviosDe(cita);
    ok("al moverla no quedan a la vista los del horario anterior",
      mover.status === 200 && son(movida, "1 semana:ya_pasado/al_agendar", "1 día:pendiente", "1 hora:pendiente") &&
        movida.every((f) => f.horario === nuevo.startUtc),
      `status=${mover.status} ${JSON.stringify(movida)}`);

    console.log("-- La plantilla deja de estar aprobada");
    const sinAprobar = "La plantilla «recordatorio_cita» aún no está aprobada por Meta";
    ok("Meta la rechaza", await rechazarPlantilla(PLANTILLA_RECORDATORIO.name));
    const enPausa = await enviosDe(cita);
    ok("lo que viene queda en pausa con ese motivo",
      son(enPausa, "1 semana:ya_pasado/al_agendar", `1 día:en_pausa/${sinAprobar}`, `1 hora:en_pausa/${sinAprobar}`),
      enBreve(enPausa));
    vista = await verRecordatorios(pagina, nuevo);
    ok("el detalle lo explica", vista.lineas[1] === `1 día antes · En pausa: ${sinAprobar}`, JSON.stringify(vista.lineas));
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-en-pausa");
    ok("Meta la vuelve a aprobar", await aprobarPlantilla(PLANTILLA_RECORDATORIO.name));

    const [propietario] = await sql`SELECT id, name FROM "user" WHERE email = 'e2e@vocero.test'`;
    await anotarEnvioAMano(cita, { nombre: "espera", tipo: "recordatorio", minutos: 60, estado: "reintentar", motivo: "not_connected" });
    await anotarEnvioAMano(cita, {
      nombre: "aviso_movida", tipo: "reprogramacion", minutos: 0, estado: "enviado", actor: propietario.id, hace: "1 hour",
    });
    await anotarEnvioAMano(cita, {
      nombre: "aviso_fallido", tipo: "cancelacion", minutos: 0, estado: "fallido", motivo: "not_connected", actor: propietario.id,
    });
    const conAvisos = await enviosDe(cita);
    ok("los avisos van al final, en orden y con quien los disparó",
      son(conAvisos, "1 semana:ya_pasado/al_agendar", "1 día:pendiente", "1 hora:reintentar/not_connected",
        "reprogramacion:enviado", "cancelacion:fallido/not_connected") &&
        conAvisos.slice(3).every((f) => f.actorNombre === propietario.name && f.antes === "" && f.minutosAntes === 0),
      JSON.stringify(conAvisos));
    vista = await verRecordatorios(pagina, nuevo);
    const conTodo = [
      "1 semana antes · No se envió: ya había pasado al agendar",
      "1 día antes · Pendiente",
      "1 hora antes · Pendiente: WhatsApp desconectado, se reintenta",
      `Aviso de reprogramación · Enviado ${momentoDicho(conAvisos?.[3]?.enviadoAt ?? Date.now())} · por ${propietario.name}`,
      `Aviso de cancelación · No se envió: WhatsApp estaba desconectado · por ${propietario.name}`,
    ];
    ok("el detalle muestra el reintento y los dos avisos",
      JSON.stringify(vista.lineas) === JSON.stringify(conTodo), `${JSON.stringify(vista.lineas)} esperaba ${JSON.stringify(conTodo)}`);
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-avisos");

    console.log("-- Un reintento que ya no se va a retomar");
    ok("se quita el recordatorio de 1 hora de la lista", (await guardarAjustes({ minutos: [10080, 1440] })).status === 200);
    const sinReintento = await enviosDe(cita);
    ok("la fila en reintento queda como que no salió",
      sinReintento?.[2]?.estado === "reintentar" && sinReintento[2].motivo === "sin_reintento", enBreve(sinReintento));
    vista = await verRecordatorios(pagina, nuevo);
    ok("el detalle dice «No salió: WhatsApp estaba desconectado»",
      vista.lineas[2] === "1 hora antes · No salió: WhatsApp estaba desconectado", JSON.stringify(vista.lineas));

    console.log("-- Recordatorios apagados: una sola línea y, debajo, el historial");
    ok("se apagan", (await guardarAjustes({ activos: false })).status === 200);
    const historial = ["1 hora:reintentar/sin_reintento", "reprogramacion:enviado", "cancelacion:fallido/not_connected"];
    const apagada = await detalle(cita);
    ok("apagados no se deduce ninguna fila: solo queda lo registrado",
      apagada?.recordatoriosActivos === false && son(apagada.envios, ...historial),
      `${apagada?.recordatoriosActivos} ${enBreve(apagada?.envios)}`);
    vista = await verRecordatorios(pagina, nuevo);
    const conHistorial = [APAGADOS_DICHO, "1 hora antes · No salió: WhatsApp estaba desconectado", conTodo[3], conTodo[4]];
    ok("el detalle lo dice una vez y debajo el historial, sin «En pausa»",
      JSON.stringify(vista.dicho) === JSON.stringify(conHistorial),
      `${JSON.stringify(vista.dicho)} esperaba ${JSON.stringify(conHistorial)}`);
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-apagados-historial");

    console.log("-- Encendidos de nuevo");
    ok("se encienden", (await guardarAjustes({ activos: true })).status === 200);
    const encendida = await detalle(cita);
    ok("vuelven las líneas por antelación",
      encendida?.recordatoriosActivos === true &&
        son(encendida.envios, "1 semana:ya_pasado/al_agendar", "1 día:pendiente", ...historial),
      `${encendida?.recordatoriosActivos} ${enBreve(encendida?.envios)}`);
    vista = await verRecordatorios(pagina, nuevo);
    ok("y el detalle ya no dice que están apagados",
      vista.lineas[1] === "1 día antes · Pendiente" && !vista.dicho.includes(APAGADOS_DICHO), JSON.stringify(vista.dicho));

    console.log("-- Cita cancelada");
    await cancelarCita(cita);
    const cancelada = await enviosDe(cita);
    ok("cancelada, ya no le queda nada pendiente: solo lo registrado", son(cancelada, ...historial), enBreve(cancelada));

    console.log("-- Apagados, una cita por venir y sin historial");
    const [libre] = await huecosEnVentana();
    const sinNada = await agendarCita(creadas, libre);
    ok("se apagan", (await guardarAjustes({ activos: false })).status === 200);
    const apagadas = await enviosDe(sinNada);
    ok("no trae ninguna fila", son(apagadas), enBreve(apagadas));
    vista = await verRecordatorios(pagina, libre);
    ok("el detalle muestra la sola línea «Los recordatorios están apagados»",
      JSON.stringify(vista.dicho) === JSON.stringify([APAGADOS_DICHO]) &&
        (await vista.panel.getByText("En pausa").count()) === 0,
      JSON.stringify(vista.dicho));
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "r07-detalle-apagados");
    await cancelarCita(sinNada);
    ok("cancelada y sin registros, sigue sin ninguna fila", son(await enviosDe(sinNada)), enBreve(await enviosDe(sinNada)));
  } finally {
    await pagina.close();
    await borrarEnviosAMano();
    await guardarBajaDeAna(false);
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

/** El registro de un envío tal como está guardado. */
const registroDe = async (id) =>
  (await sql`SELECT estado, motivo, message_id, updated_at::text AS updated_at FROM envio_cita WHERE id = ${id}`)[0] ?? null;
/**
 * Meta (el wa-mock) manda un estado de ese mensaje con el id de un envío, y se
 * espera a que el CRM lo procese: el webhook se atiende después de contestarle.
 */
async function estadoDeMeta(waMessageId, status, envioId) {
  const r = await api("/api/dev/wa-mock/status", {
    method: "POST",
    body: { waMessageId, status, biz_opaque_callback_data: envioId },
  });
  const entrega = { entry: [{ changes: [{ value: { statuses: [{ id: waMessageId, status, biz_opaque_callback_data: envioId }] } }] }] };
  const procesado = r.status === 200 && (await until(async () =>
    (await sql`SELECT 1 FROM webhook_event WHERE status = 'procesado' AND payload @> ${sql.json(entrega)}`).length > 0));
  return { status: r.status, procesado };
}

/**
 * R09: Meta confirma por su webhook un envío que el CRM dio por incierto. La
 * respuesta perdida se simula a mano: la fila queda `incierto` y el mensaje, que
 * el fallo habría deshecho, se borra del hilo.
 */
async function seccionConciliar() {
  console.log("== 070: conciliar un envío incierto con el estado de Meta ==");
  const creadas = [];
  const marca = `070_conciliar_${CORRIDA}`;
  /** Un envío incierto de otra organización, escrito a mano. */
  const ajeno = { org: `org_b_${marca}`, contacto: `ct_b_${marca}`, cita: `bk_b_${marca}`, envio: `env_e2e_070_ajeno_${CORRIDA}` };
  const pagina = await ctx.newPage();
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);
    const [hueco] = await huecosEnVentana();
    const cita = await agendarCita(creadas, hueco);
    const barrido = await barrerYMirar(unDiaAntes(hueco));
    const [fila] = await filasDeEnvio(cita);
    const wamid = ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? [])
      .find((m) => fila && m.body?.biz_opaque_callback_data === fila.id)?.waMessageId;
    ok("sale el recordatorio de 1 día", resumio(barrido, { enviados: 1 }) && fila?.estado === "enviado" && Boolean(wamid),
      `${visto(barrido)} ${JSON.stringify(fila)} wamid=${wamid}`);

    console.log("-- El id de un envío de otra organización");
    await sql`INSERT INTO organization (id, name, slug) VALUES (${ajeno.org}, 'Control B', ${`control-b-${marca}`})`;
    await sql`INSERT INTO contact (id, organization_id, wa_identity, phone, name)
      VALUES (${ajeno.contacto}, ${ajeno.org}, '573009990000', '573009990000', 'Paciente de B')`;
    await sql`INSERT INTO booking (id, organization_id, source, contact_id, scheduled_at, duration_minutes)
      VALUES (${ajeno.cita}, ${ajeno.org}, 'ai', ${ajeno.contacto}, ${hueco.startUtc}::timestamp, 30)`;
    await sql`INSERT INTO envio_cita (id, organization_id, booking_id, tipo, minutos_antes, horario, estado, motivo, intentos)
      VALUES (${ajeno.envio}, ${ajeno.org}, ${ajeno.cita}, 'recordatorio', 1440, ${hueco.startUtc}::timestamp, 'incierto', 'meta_unavailable', 1)`;
    const antesAjeno = await registroDe(ajeno.envio);
    const porAjeno = await estadoDeMeta(wamid, "sent", ajeno.envio);
    ok("un estado que llega por el número de A con un id de B no toca la fila de B",
      porAjeno.procesado && JSON.stringify(await registroDe(ajeno.envio)) === JSON.stringify(antesAjeno),
      `${JSON.stringify(porAjeno)} ${JSON.stringify(await registroDe(ajeno.envio))}`);

    console.log("-- La respuesta de Meta se pierde");
    await sql`UPDATE envio_cita SET estado = 'incierto', motivo = 'meta_unavailable', message_id = NULL, updated_at = now()
      WHERE id = ${fila.id}`;
    await sql`DELETE FROM message WHERE id = ${fila.message_id}`;
    let vista = await verRecordatorios(pagina, hueco);
    ok("el detalle lo muestra como incierto", vista.lineas[1] === "1 día antes · Incierto: Meta no confirmó", JSON.stringify(vista.lineas));
    await capturar(pagina, "r09-detalle-incierto");
    const incierta = await registroDe(fila.id);
    const fallido = await estadoDeMeta(wamid, "failed", fila.id);
    const rechazada = await registroDe(fila.id);
    ok("con `failed` de su id pasa a fallido/meta_error, sin mover la hora",
      fallido.procesado && rechazada?.estado === "fallido" && rechazada.motivo === "meta_error" &&
        rechazada.updated_at === incierta.updated_at, `${JSON.stringify(fallido)} ${JSON.stringify(rechazada)}`);
    vista = await verRecordatorios(pagina, hueco);
    ok("el detalle dice que no salió", vista.lineas[1] === "1 día antes · No se envió: Meta lo rechazó",
      JSON.stringify(vista.lineas));
    // De vuelta a como estaba, para probar el otro desenlace.
    await sql`UPDATE envio_cita SET estado = 'incierto', motivo = 'meta_unavailable' WHERE id = ${fila.id}`;
    const entregado = await estadoDeMeta(wamid, "delivered", fila.id);
    const conciliada = await registroDe(fila.id);
    const enElHilo = await sql`SELECT id FROM message WHERE wa_message_id = ${wamid}`;
    ok("con `delivered` de su id pasa a enviado, sin motivo, sin mover la hora y sin crear mensajes",
      entregado.procesado && conciliada?.estado === "enviado" && conciliada.motivo === null &&
        conciliada.message_id === null && conciliada.updated_at === incierta.updated_at && enElHilo.length === 0,
      `${JSON.stringify(entregado)} ${JSON.stringify(conciliada)} mensajes=${enElHilo.length}`);
    const trasConciliar = await enviosDe(cita);
    vista = await verRecordatorios(pagina, hueco);
    ok("el detalle ya no lo da por incierto: «Enviado» con su hora",
      vista.lineas[1] === `1 día antes · Enviado ${momentoDicho(trasConciliar?.[1]?.enviadoAt ?? Date.now())}` &&
        !vista.lineas.join(" ").includes("Incierto"),
      JSON.stringify(vista.lineas));
    await capturar(pagina, "r09-detalle-conciliado");
    const otroBarrido = await barrerYMirar(unDiaAntes(hueco));
    ok("y el barrido no lo repite", resumio(otroBarrido) && otroBarrido.nuevas.length === 0, visto(otroBarrido));

    console.log("-- Una ya enviada, y una que sigue enviando");
    const leido = await estadoDeMeta(wamid, "read", fila.id);
    ok("otro estado sobre una fila ya enviada no la cambia",
      leido.procesado && JSON.stringify(await registroDe(fila.id)) === JSON.stringify(conciliada),
      `${JSON.stringify(leido)} ${JSON.stringify(await registroDe(fila.id))}`);
    await sql`UPDATE envio_cita SET estado = 'enviando', updated_at = now() WHERE id = ${fila.id}`;
    const enVuelo = await estadoDeMeta(wamid, "sent", fila.id);
    ok("una que sigue `enviando` también queda enviada", enVuelo.procesado && (await registroDe(fila.id))?.estado === "enviado",
      `${JSON.stringify(enVuelo)} ${JSON.stringify(await registroDe(fila.id))}`);
  } finally {
    await pagina.close();
    await sql`DELETE FROM organization WHERE id = ${ajeno.org}`;
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

/**
 * I1: Meta acepta el envío y después avisa que falló. La fila sigue diciendo
 * `enviado` (como máximo una vez: nada se repite), pero ni el detalle ni el
 * cerebro pueden darlo por entregado.
 */
async function seccionFalloTardio() {
  console.log("== 070: un envío que Meta rechaza después ==");
  const creadas = [];
  const pagina = await ctx.newPage();
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);
    const [hueco] = await huecosEnVentana();
    const cita = await agendarCita(creadas, hueco);
    const barrido = await barrerYMirar(unDiaAntes(hueco));
    const [fila] = await filasDeEnvio(cita);
    const wamid = barrido.nuevas[0]?.waMessageId;
    const antes = await proximaDeAna();
    ok("sale el recordatorio de 1 día y el cerebro lo cuenta",
      resumio(barrido, { enviados: 1 }) && Boolean(wamid) && antes?.id === cita && antes.recordatoriosEnviados.length === 1,
      `${visto(barrido)} ${JSON.stringify(antes)}`);

    const fallo = await estadoDeMeta(wamid, "failed", fila?.id);
    const filas = await enviosDe(cita);
    ok("con `failed`, el detalle lo da por fallido y sin hora de envío",
      fallo.procesado && son(filas, "1 semana:ya_pasado/al_agendar", "1 día:fallido/meta_error", "1 hora:pendiente") &&
        filas[1].enviadoAt === null, `${JSON.stringify(fallo)} ${JSON.stringify(filas)}`);
    const vista = await verRecordatorios(pagina, hueco);
    ok("el detalle dice «No se envió: Meta lo rechazó»",
      vista.lineas[1] === "1 día antes · No se envió: Meta lo rechazó", JSON.stringify(vista.lineas));
    await vista.seccion.scrollIntoViewIfNeeded();
    await capturar(pagina, "fw-detalle-fallo-tardio");
    const despues = await proximaDeAna();
    ok("el cerebro ya no lo lista como enviado",
      despues?.id === cita && JSON.stringify(despues.recordatoriosEnviados) === "[]", JSON.stringify(despues));
    const otroBarrido = await barrerYMirar(unDiaAntes(hueco));
    ok("el registro sigue en enviado y el barrido no lo repite",
      (await registroDe(fila?.id))?.estado === "enviado" && resumio(otroBarrido) && otroBarrido.nuevas.length === 0,
      `${JSON.stringify(await registroDe(fila?.id))} ${visto(otroBarrido)}`);

    console.log("-- Un aviso que Meta rechaza después");
    ok("plantillas de aviso aprobadas y asignadas", (await configurarAvisos()).status === 200);
    const aviso = await yMirarAvisos(() => cambiarCita(cita, { action: "cancel", notificar: true }));
    ok("sale el aviso de cancelación", aviso.json?.aviso?.estado === "enviado" && aviso.nuevas.length === 1, avisado(aviso));
    const rechazado = await estadoDeMeta(aviso.nuevas[0]?.waMessageId, "failed", aviso.json?.aviso?.envioId);
    const conAviso = await enviosDe(cita);
    ok("el detalle da el aviso por fallido",
      rechazado.procesado && son(conAviso.filter((f) => f.tipo === "cancelacion"), "cancelacion:fallido/meta_error"),
      `${JSON.stringify(rechazado)} ${enBreve(conAviso)}`);
    const repetido = await yMirarAvisos(() => cambiarCita(cita, { action: "cancel", notificar: true }));
    ok("pedirlo otra vez no manda otro ni dice que ya se le avisó",
      repetido.json?.aviso?.estado === "ya_reclamado" && repetido.json.aviso.motivo === "aviso_ya_intentado" &&
        repetido.nuevas.length === 0, avisado(repetido));
  } finally {
    await pagina.close();
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

const SUGERIDAS = [
  ["Recordatorio", PLANTILLA_RECORDATORIO],
  ["Cancelación", PLANTILLA_CANCELACION],
  ["Reprogramación", PLANTILLA_REPROGRAMACION],
];

/**
 * Deja A sin las tres plantillas sugeridas, ni en la base ni en el «panel» del
 * wa-mock: vaciarlo reinicia todo su estado, por eso se reconecta WhatsApp.
 */
async function sinPlantillasSugeridas() {
  await sql`DELETE FROM template
    WHERE organization_id = (SELECT organization_id FROM conversation WHERE id = ${conversationId})
      AND language = 'es' AND name IN ${sql(SUGERIDAS.map(([, p]) => p.name))}`;
  await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
  return (await conectarWhatsApp()).status === 200;
}
const conectarWhatsApp = () => api("/api/settings/whatsapp",
  { method: "PUT", body: { wabaId: "WABA-E2E-070", phoneNumberId: PN, token: "tok-e2e" } });

const esDeRecordatorios = (r, metodo) =>
  r.request().method() === metodo && new URL(r.url()).pathname === "/api/calendar/recordatorios";

/** Abre Ajustes → Agenda y devuelve la tarjeta ya leída, con cómo mirarla. */
async function abrirRecordatorios(pagina) {
  await Promise.all([
    pagina.waitForResponse((r) => esDeRecordatorios(r, "GET"), { timeout: 90000 }),
    pagina.goto(`${BASE}/settings/calendar`, { waitUntil: "domcontentloaded", timeout: 90000 }),
  ]);
  const tarjeta = pagina.getByRole("region", { name: "Recordatorios y avisos", exact: true });
  const interruptor = tarjeta.getByRole("switch", { name: "Enviar recordatorios" });
  await interruptor.waitFor({ timeout: 60000 });
  const lista = tarjeta.getByRole("region", { name: "Cuándo salen", exact: true });
  const bloque = (nombre) => tarjeta.getByRole("region", { name: nombre, exact: true });
  return {
    tarjeta,
    interruptor,
    lista,
    bloque,
    cantidad: (n) => lista.getByLabel(`Cantidad del recordatorio ${n}`, { exact: true }),
    unidad: (n) => lista.getByLabel(`Unidad del recordatorio ${n}`, { exact: true }),
    quitar: (n) => lista.getByRole("button", { name: `Quitar el recordatorio ${n}`, exact: true }),
    agregar: lista.getByRole("button", { name: "Agregar recordatorio" }),
    /** «2 días», «3 horas»: la lista tal como está escrita. */
    antelaciones: async () => JSON.stringify(await lista.getByRole("listitem").evaluateAll((filas) =>
      filas.map((f) => `${f.querySelector("input").value} ${f.querySelector("select").selectedOptions[0].textContent}`))),
    plantilla: (nombre) => bloque(nombre).getByLabel("Plantilla", { exact: true }),
    variable: (nombre, n) => bloque(nombre).getByLabel(`Qué llena {{${n}}}`, { exact: true }),
    mapeo: async (nombre) => JSON.stringify(
      await bloque(nombre).getByLabel(/^Qué llena/).evaluateAll((s) => s.map((x) => x.value))),
    elegida: (nombre) => bloque(nombre).getByLabel("Plantilla", { exact: true })
      .evaluate((s) => s.selectedOptions[0].textContent),
    vista: (nombre) => bloque(nombre).locator("[data-vista-previa]").innerText(),
    respaldo: tarjeta.getByLabel("Nombre si el contacto no tiene uno"),
    direccion: tarjeta.getByLabel("Dirección por defecto"),
    dice: (texto) => tarjeta.getByText(texto, { exact: true }).count(),
  };
}

/** Pulsa «Guardar» de la tarjeta: lo que se envió y lo que respondió el servidor. */
async function guardarEnPantalla(pagina, v) {
  const [r] = await Promise.all([
    pagina.waitForResponse((x) => esDeRecordatorios(x, "PUT"), { timeout: 60000 }),
    v.tarjeta.getByRole("button", { name: "Guardar", exact: true }).click(),
  ]);
  const recibido = await r.json().catch(() => null);
  // La tarjeta se pone al día después de la respuesta.
  await until(async () => v.tarjeta.getByRole("button", { name: "Guardar", exact: true }).isEnabled(), 5000);
  return { status: r.status(), enviado: r.request().postDataJSON(), recibido };
}
const guardadoVisto = (g) => `status=${g.status} envió=${JSON.stringify(g.enviado)} recibió=${JSON.stringify(g.recibido)}`;
/** Nada de la tarjeta se sale por los lados, a lo ancho de un teléfono. */
async function cabeEnTelefono(pagina, v) {
  await pagina.setViewportSize(TELEFONO);
  const sobra = await v.tarjeta.evaluate((el) => {
    const caja = el.getBoundingClientRect();
    return [...el.querySelectorAll("input, select, button, p, [data-vista-previa]")]
      .filter((x) => x.getBoundingClientRect().right > caja.right + 0.5 || x.getBoundingClientRect().left < caja.left - 0.5)
      .map((x) => x.getAttribute("aria-label") ?? x.textContent).slice(0, 5)
      .concat(caja.right > window.innerWidth ? ["la tarjeta"] : []);
  });
  await pagina.setViewportSize(ESCRITORIO);
  return sobra;
}

async function seccionPantallaRecordatorios() {
  console.log("== 070: Ajustes → Agenda → Recordatorios (UI) ==");
  const pagina = await ctx.newPage();
  let operador = null;
  try {
    await borrarAjustesDeA();
    ok("A queda sin las plantillas sugeridas y con WhatsApp conectado", await sinPlantillasSugeridas());
    const negocio = (await leerAjustes()).json?.negocio;
    ok("GET trae el nombre del negocio para la vista previa", typeof negocio === "string" && negocio.length > 0, String(negocio));

    console.log("-- Una carga que llega tarde no pisa lo que se está escribiendo");
    // En desarrollo React pide dos veces al abrir: la primera respuesta se retrasa hasta después de escribir.
    const losAjustes = (url) => url.pathname === "/api/calendar/recordatorios";
    let retrasar = true;
    await pagina.route(losAjustes, async (ruta) => {
      if (retrasar) {
        retrasar = false;
        await sleep(2500);
      }
      await ruta.continue();
    });
    let v = await abrirRecordatorios(pagina);
    await v.respaldo.fill("a medio escribir");
    await sleep(3500);
    ok("lo escrito sigue en la pantalla", (await v.respaldo.inputValue()) === "a medio escribir", await v.respaldo.inputValue());
    await pagina.unroute(losAjustes);

    console.log("-- Recién abierta");
    v = await abrirRecordatorios(pagina);
    const inicial = await v.antelaciones();
    ok("apagada, con 1 semana, 1 día y 1 hora",
      (await v.interruptor.getAttribute("aria-checked")) === "false" && inicial === '["1 semana","1 día","1 hora"]', inicial);
    ok("no se deja encender y dice por qué",
      (await v.interruptor.isDisabled()) && (await v.dice("Elige la plantilla en Ajustes → Agenda → Recordatorios")) === 1);
    await capturar(pagina, "r08-inicial", v.tarjeta);

    console.log("-- Crear la sugerida con WhatsApp desconectado");
    await v.respaldo.fill("vecina");
    await v.cantidad(3).fill("2");
    try {
      ok("se desconecta WhatsApp", (await api("/api/settings/whatsapp", { method: "DELETE" })).status === 200);
      await v.bloque("Recordatorio").getByRole("button", { name: "Crear plantilla sugerida" }).click();
      const sinWhatsApp = "Conecta tu número de WhatsApp primero";
      ok("el bloque dice por qué no se creó",
        await until(async () =>
          (await v.bloque("Recordatorio").getByRole("alert").filter({ hasText: sinWhatsApp }).count()) === 1));
      ok("y el resto del formulario sigue como estaba: lo escrito, nada elegido y sin más errores",
        (await v.respaldo.inputValue()) === "vecina" && (await v.antelaciones()) === '["1 semana","1 día","2 horas"]' &&
          (await v.tarjeta.getByRole("alert").count()) === 1 && (await v.elegida("Recordatorio")) === "Sin plantilla" &&
          (await v.tarjeta.getByRole("button", { name: "Crear plantilla sugerida" }).count()) === 3,
        `${await v.antelaciones()} ${await v.elegida("Recordatorio")}`);
      await capturar(pagina, "r08-sin-whatsapp", v.tarjeta);
    } finally {
      ok("WhatsApp vuelve a quedar conectado", (await conectarWhatsApp()).status === 200);
    }
    await v.cantidad(3).fill("1");

    console.log("-- Crear las tres plantillas sugeridas");
    for (const [nombre, plantilla] of SUGERIDAS) {
      const [r] = await Promise.all([
        pagina.waitForResponse((x) => x.request().method() === "POST" && new URL(x.url()).pathname === "/api/templates",
          { timeout: 60000 }),
        v.bloque(nombre).getByRole("button", { name: "Crear plantilla sugerida" }).click(),
      ]);
      const enviado = r.request().postDataJSON();
      ok(`${nombre}: crea «${plantilla.name}» (utilidad, es) con el texto de plan §7 y un ejemplo por variable`,
        r.status() === 201 && enviado.name === plantilla.name && enviado.language === "es" && enviado.category === "UTILITY" &&
          enviado.body === plantilla.body && enviado.examples?.length === plantilla.variables.length &&
          enviado.examples.every((e) => e.trim()),
        `status=${r.status()} ${JSON.stringify(enviado)}`);
      await v.bloque(nombre).getByText("Pendiente de Meta", { exact: true }).waitFor({ timeout: 30000 });
      ok(`${nombre}: queda elegida, con el mapeo hecho y «Pendiente de Meta», sin ofrecer crearla otra vez`,
        (await v.elegida(nombre)).startsWith(plantilla.name) && (await v.mapeo(nombre)) === JSON.stringify(plantilla.variables) &&
          (await v.bloque(nombre).getByRole("button", { name: "Crear plantilla sugerida" }).count()) === 0,
        `${await v.elegida(nombre)} ${await v.mapeo(nombre)}`);
    }
    const ejemplo = `Hola Ana Pérez, te recordamos tu cita en ${negocio} a las 3:00 p. m. del viernes 11 de diciembre. Si necesitas cambiarla, respóndenos por aquí.`;
    ok("la vista previa la llena con una cita de ejemplo", (await v.vista("Recordatorio")) === ejemplo, await v.vista("Recordatorio"));
    const pendiente = "La plantilla «recordatorio_cita» aún no está aprobada por Meta";
    ok("con la plantilla pendiente tampoco se deja encender, y dice por qué",
      (await v.interruptor.isDisabled()) && (await v.dice(pendiente)) === 1);
    ok("la lista de plantillas dice «(pendiente de Meta)»",
      (await v.elegida("Recordatorio")).endsWith("(pendiente de Meta)"), await v.elegida("Recordatorio"));
    await capturar(pagina, "r08-pendiente", v.tarjeta);

    console.log("-- Guardar mientras Meta revisa");
    let g = await guardarEnPantalla(pagina, v);
    const claves = ["Recordatorio", "Cancelacion", "Reprogramacion"];
    ok("guarda las tres pendientes con su mapeo, sin encender nada",
      g.status === 200 && g.recibido.ajustes.activos === false && g.recibido.ajustes.nombreRespaldo === "vecina" &&
        claves.every((c, i) => g.recibido.ajustes[`plantilla${c}Id`] &&
          JSON.stringify(g.recibido.ajustes[`variables${c}`]) === JSON.stringify(SUGERIDAS[i][1].variables)),
      guardadoVisto(g));
    ok("y no avisa de nada sin guardar",
      (await v.dice("Guardado")) === 1 && (await v.tarjeta.getByText(/quedó sin guardar/).count()) === 0);
    v = await abrirRecordatorios(pagina);
    for (const [nombre, plantilla] of SUGERIDAS) {
      ok(`${nombre}: al recargar sigue elegida, con su mapeo y «Pendiente de Meta», y dice que aún no se envía`,
        (await v.elegida(nombre)).startsWith(plantilla.name) && (await v.elegida(nombre)).endsWith("(pendiente de Meta)") &&
          (await v.mapeo(nombre)) === JSON.stringify(plantilla.variables) &&
          (await v.bloque(nombre).getByText("Pendiente de Meta", { exact: true }).count()) === 1 &&
          (await v.bloque(nombre).getByText("Meta aún la revisa. Puedes guardarla ya: no se envía hasta que la apruebe.",
            { exact: true }).count()) === 1,
        `${await v.elegida(nombre)} ${await v.mapeo(nombre)}`);
    }
    ok("guardada y pendiente, tampoco se deja encender",
      (await v.interruptor.isDisabled()) && (await v.dice(pendiente)) === 1);
    await capturar(pagina, "r08-pendiente-guardada", v.tarjeta);

    console.log("-- «Actualizar estado» cuando no se pueden releer las plantillas");
    const sinLectura = "No se pudieron leer las plantillas: vuelve a intentarlo";
    const lasPlantillas = (url) => url.pathname === "/api/templates";
    await pagina.route(lasPlantillas, (ruta) =>
      ruta.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    await v.bloque("Recordatorio").getByRole("button", { name: "Actualizar estado" }).click();
    ok("lo dice en el bloque y deja todo como estaba",
      await until(async () =>
        (await v.bloque("Recordatorio").getByRole("alert").filter({ hasText: sinLectura }).count()) === 1 &&
          (await v.mapeo("Recordatorio")) === JSON.stringify(PLANTILLA_RECORDATORIO.variables), 10000));
    await capturar(pagina, "r08-sin-lectura", v.tarjeta);
    await pagina.unroute(lasPlantillas);

    console.log("-- Meta las aprueba");
    for (const [, plantilla] of SUGERIDAS) ok(`Meta aprueba ${plantilla.name}`, await aprobarPlantilla(plantilla.name));
    await v.bloque("Recordatorio").getByRole("button", { name: "Actualizar estado" }).click();
    ok("«Actualizar estado» las trae aprobadas y ya se deja encender, con lo elegido intacto y sin el error",
      (await until(async () => !(await v.interruptor.isDisabled()) && (await v.dice("Pendiente de Meta")) === 0 &&
        (await v.tarjeta.getByRole("alert").count()) === 0 &&
        (await v.tarjeta.getByRole("button", { name: "Actualizar estado" }).count()) === 0)) &&
        (await v.mapeo("Recordatorio")) === JSON.stringify(PLANTILLA_RECORDATORIO.variables));

    console.log("-- La lista");
    await v.quitar(3).click();
    await v.cantidad(1).fill("2");
    await v.unidad(1).selectOption("dias");
    await v.cantidad(2).fill("3");
    await v.unidad(2).selectOption("horas");
    ok("queda «2 días, 3 horas»", (await v.antelaciones()) === '["2 días","3 horas"]', await v.antelaciones());
    for (let i = 0; i < 3; i++) await v.agregar.click();
    ok("con 5 recordatorios no deja agregar el sexto y lo dice",
      (await v.lista.getByRole("listitem").count()) === 5 && (await v.agregar.isDisabled()) &&
        (await v.dice("Máximo 5 recordatorios")) === 1, await v.antelaciones());
    await capturar(pagina, "r08-lista-llena", v.tarjeta);
    for (const n of [5, 4, 3]) await v.quitar(n).click();
    await v.cantidad(2).fill("10");
    await v.unidad(2).selectOption("minutos");
    const fuera = "Cada recordatorio va entre 15 minutos y 8 semanas antes";
    ok("«10 minutos» muestra el error en línea", (await v.lista.getByText(fuera, { exact: true }).count()) === 1);
    await capturar(pagina, "r08-diez-minutos", v.tarjeta);
    g = await guardarEnPantalla(pagina, v);
    ok("guardarlo ⇒ 422 con su mensaje, sin perder lo escrito ni guardar nada",
      g.status === 422 && g.recibido.error.code === "minutos_invalidos" &&
        (await v.tarjeta.getByRole("alert").filter({ hasText: fuera }).count()) === 1 &&
        (await v.antelaciones()) === '["2 días","10 minutos"]' &&
        JSON.stringify((await leerAjustes()).json?.ajustes?.minutos) === "[10080,1440,60]",
      `${guardadoVisto(g)} ${await v.antelaciones()}`);

    console.log("-- Encender, guardar y recargar");
    await v.cantidad(2).fill("3");
    await v.unidad(2).selectOption("horas");
    await v.direccion.fill("Calle 10 # 5-20");
    await v.interruptor.click();
    ok("antes de guardar avisa que falta guardar", (await v.dice("Guarda para encenderlos.")) === 1);
    const antes = Date.now();
    g = await guardarEnPantalla(pagina, v);
    ok("encender ⇒ 200; el cliente no manda vigentesDesde, lo pone el servidor",
      g.status === 200 && g.enviado.activos === true && !("vigentesDesde" in g.enviado) &&
        Date.parse(g.recibido.ajustes.vigentesDesde) >= antes && (await v.dice("Guardado")) === 1,
      guardadoVisto(g));
    v = await abrirRecordatorios(pagina);
    const persistidas = await v.antelaciones();
    ok("al recargar sigue encendido, con «2 días, 3 horas», el respaldo y la dirección",
      (await v.interruptor.getAttribute("aria-checked")) === "true" && persistidas === '["2 días","3 horas"]' &&
        (await v.respaldo.inputValue()) === "vecina" && (await v.direccion.inputValue()) === "Calle 10 # 5-20",
      persistidas);
    for (const [nombre, plantilla] of SUGERIDAS) {
      ok(`${nombre}: «${plantilla.name}» persiste con su mapeo`,
        (await v.elegida(nombre)).startsWith(plantilla.name) && (await v.mapeo(nombre)) === JSON.stringify(plantilla.variables),
        `${await v.elegida(nombre)} ${await v.mapeo(nombre)}`);
    }
    const guardados = (await leerAjustes()).json?.ajustes;
    ok("y es lo que guarda el servidor",
      guardados?.activos === true && JSON.stringify(guardados.minutos) === "[2880,180]" && guardados.ubicacionPorDefecto === "Calle 10 # 5-20" &&
        Boolean(guardados.plantillaRecordatorioId && guardados.plantillaCancelacionId && guardados.plantillaReprogramacionId),
      JSON.stringify(guardados));
    const sobra = await cabeEnTelefono(pagina, v);
    ok("a 390 px nada de la tarjeta se sale por los lados", sobra.length === 0, JSON.stringify(sobra));
    await capturar(pagina, "r08-guardado", v.tarjeta);
    await v.tarjeta.scrollIntoViewIfNeeded();
    await capturar(pagina, "r08-pagina");

    console.log("-- Encendidos y sanos: editar el mapeo no es «En pausa»");
    const incompletaRecordatorio = "Faltan variables por asignar en la plantilla «recordatorio_cita»";
    await v.variable("Recordatorio", 2).selectOption("");
    ok("solo dice qué falta en lo que se está escribiendo",
      (await v.dice(incompletaRecordatorio)) === 1 && (await v.tarjeta.getByText(/^En pausa:/).count()) === 0,
      JSON.stringify(await v.tarjeta.getByText(/Faltan variables|En pausa/).allInnerTexts()));
    await v.variable("Recordatorio", 2).selectOption("negocio");
    ok("y al volver a asignarla no queda ningún aviso", (await v.dice(incompletaRecordatorio)) === 0);

    console.log("-- Quitar una plantilla y volver a la sugerida");
    await v.plantilla("Reprogramación").selectOption("");
    ok("sin plantilla ofrece usar la sugerida que ya existe, no crearla otra vez",
      (await v.bloque("Reprogramación").getByRole("button", { name: "Crear plantilla sugerida" }).count()) === 0);
    await v.bloque("Reprogramación").getByRole("button", { name: "Usar plantilla sugerida" }).click();
    ok("y la deja otra vez con su mapeo",
      (await v.mapeo("Reprogramación")) === JSON.stringify(PLANTILLA_REPROGRAMACION.variables), await v.mapeo("Reprogramación"));
    await v.variable("Reprogramación", 3).selectOption("fecha_anterior");
    ok("la reprogramación ofrece la fecha anterior, y la vista previa la usa",
      (await v.vista("Reprogramación")).includes("del jueves 10 de diciembre") &&
        (await v.variable("Cancelación", 3).locator('option[value="fecha_anterior"]').count()) === 0,
      await v.vista("Reprogramación"));

    console.log("-- Un 422 de plantilla no borra lo escrito");
    await v.variable("Cancelación", 2).selectOption("");
    await v.direccion.fill("Carrera 7 # 12-40");
    g = await guardarEnPantalla(pagina, v);
    const incompleta = "Faltan variables por asignar en la plantilla «cita_cancelada»";
    ok("una variable sin asignar ⇒ 422 con su mensaje, y todo sigue como se escribió",
      g.status === 422 && g.recibido.error.code === "variables_incompletas" &&
        (await v.tarjeta.getByRole("alert").filter({ hasText: incompleta }).count()) === 1 &&
        (await v.direccion.inputValue()) === "Carrera 7 # 12-40" && (await v.variable("Cancelación", 2).inputValue()) === "" &&
        (await leerAjustes()).json?.ajustes?.ubicacionPorDefecto === "Calle 10 # 5-20",
      guardadoVisto(g));

    console.log("-- Meta rechaza después la de recordatorio: apagar siempre se puede");
    ok("Meta la rechaza", await rechazarPlantilla(PLANTILLA_RECORDATORIO.name));
    v = await abrirRecordatorios(pagina);
    ok("encendida, la tarjeta dice por qué está en pausa y el interruptor deja apagar",
      (await v.dice(`En pausa: ${pendiente}`)) === 1 && !(await v.interruptor.isDisabled()));
    await capturar(pagina, "r08-en-pausa", v.tarjeta);
    await v.cantidad(1).fill("10");
    await v.unidad(1).selectOption("minutos");
    await v.variable("Cancelación", 2).selectOption("");
    await v.interruptor.click();
    g = await guardarEnPantalla(pagina, v);
    ok("apagar se guarda aun con la plantilla rechazada, la lista y un mapeo a medias",
      g.status === 200 && g.recibido.ajustes.activos === false && JSON.stringify(g.recibido.ajustes.minutos) === "[2880,180]" &&
        JSON.stringify(g.recibido.ajustes.variablesCancelacion) === JSON.stringify(PLANTILLA_CANCELACION.variables),
      guardadoVisto(g));
    ok("lo que no se guardó sigue en la pantalla, dicho",
      (await v.antelaciones()) === '["10 minutos","3 horas"]' && (await v.variable("Cancelación", 2).inputValue()) === "" &&
        (await v.dice(`La lista quedó sin guardar: ${fuera}`)) === 1 &&
        (await v.dice(`Cancelación quedó sin guardar: ${incompleta}`)) === 1,
      await v.antelaciones());
    ok("apagados, con la de recordatorio rechazada no se deja encender",
      (await v.interruptor.isDisabled()) && (await v.dice(pendiente)) === 1);
    await capturar(pagina, "r08-apagados-sin-guardar", v.tarjeta);
    ok("la de recordatorio vuelve a quedar aprobada", await aprobarPlantilla(PLANTILLA_RECORDATORIO.name));

    console.log("-- Como operador");
    operador = await crearOperador({ nombre: "Uma", red: 74, sedeIds: [sedes.centro] });
    const suya = await operador.sesion.newPage();
    const respuesta = await suya.goto(`${BASE}/settings/calendar`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await suya.waitForLoadState("load", { timeout: 90000 });
    await sleep(1500);
    ok("un operador no tiene Ajustes → Agenda ni la tarjeta",
      operador.alta === 201 && operador.entra === 200 && respuesta?.status() === 404 &&
        (await suya.getByText("Recordatorios y avisos").count()) === 0 &&
        (await suya.getByRole("switch", { name: "Enviar recordatorios" }).count()) === 0,
      `alta=${operador.alta} entra=${operador.entra} status=${respuesta?.status()}`);
  } finally {
    await pagina.close();
    await operador?.sesion.close();
    if (operador?.memberId) {
      const estados = await retirarOperador(operador.memberId);
      ok("el operador sale del equipo", estados.every((s) => s === 200), estados.join(" "));
    }
    await borrarAjustesDeA();
  }
}

/** Las dos plantillas de aviso aprobadas y asignadas. Los recordatorios quedan apagados: avisar no depende de ellos. */
async function configurarAvisos() {
  return guardarAjustes({
    plantillaCancelacionId: await plantillaAprobada(PLANTILLA_CANCELACION),
    variablesCancelacion: PLANTILLA_CANCELACION.variables,
    plantillaReprogramacionId: await plantillaAprobada(PLANTILLA_REPROGRAMACION),
    variablesReprogramacion: PLANTILLA_REPROGRAMACION.variables,
  });
}
const cambiarCita = (id, body, quien) => api(`/api/bookings/${id}`, { method: "PATCH", body }, quien);
/** Hace algo y devuelve su respuesta junto con las plantillas que salieron mientras. */
async function yMirarAvisos(hacer) {
  const antes = (await plantillasDelOutbox()).length;
  const r = await hacer();
  return { ...r, nuevas: (await plantillasDelOutbox()).slice(antes) };
}
const avisado = (r) => `status=${r.status} ${JSON.stringify(r.json)} salió=${JSON.stringify(r.nuevas.map((m) => m.body))}`;
/** Un aviso a Ana con la plantilla dada: `[nombre, hora, fecha]` del hueco. */
const esAvisoDe = (envios, plantilla, hueco) =>
  envios.length === 1 && envios[0].to === ANA.telefono && envios[0].body.template.name === plantilla.name &&
  JSON.stringify(parametros(envios[0])) === JSON.stringify([ANA.nombre, horaDicha(hueco.time), fechaDicha(hueco.dayIso)]);
const SIN_PLANTILLA = "Elige la plantilla en Ajustes → Agenda → Recordatorios";
const DEL_LABORATORIO = "Cita del Laboratorio: no se avisa por WhatsApp";

/** El paciente y el hilo del Laboratorio, escritos a mano. `borrar` se lleva también sus citas. */
async function hiloDeLaboratorio(etiqueta) {
  const marca = `${etiqueta}_${CORRIDA}`;
  const lab = { contacto: `ct_lab_070_${marca}`, hilo: `cv_lab_070_${marca}` };
  const wa = `52${etiqueta.length}${CORRIDA}`;
  await sql`INSERT INTO contact (id, organization_id, wa_identity, phone, name)
    SELECT ${lab.contacto}, organization_id, ${wa}, ${wa}, '[Prueba] Laboratorio 070'
    FROM conversation WHERE id = ${conversationId}`;
  await sql`INSERT INTO conversation (id, organization_id, contact_id, is_test)
    SELECT ${lab.hilo}, organization_id, ${lab.contacto}, true FROM conversation WHERE id = ${conversationId}`;
  const borrar = async () => {
    await sql`DELETE FROM booking WHERE contact_id = ${lab.contacto}`;
    await sql`DELETE FROM conversation WHERE id = ${lab.hilo}`;
    await sql`DELETE FROM contact WHERE id = ${lab.contacto}`;
  };
  return { ...lab, borrar };
}

/** El paciente, el hilo y una cita del Laboratorio, escritos a mano. */
async function citaDeLaboratorio(etiqueta, hueco) {
  const lab = await hiloDeLaboratorio(etiqueta);
  const cita = `bk_lab_070_${etiqueta}_${CORRIDA}`;
  await sql`INSERT INTO booking (id, organization_id, source, contact_id, conversation_id, scheduled_at, duration_minutes, is_test)
    SELECT ${cita}, organization_id, 'ai', ${lab.contacto}, ${lab.hilo}, ${hueco.startUtc}::timestamp, 30, true
    FROM conversation WHERE id = ${conversationId}`;
  return { ...lab, cita };
}

async function seccionAvisos() {
  console.log("== 070: avisar al cancelar o mover (API) ==");
  const creadas = [];
  let operador = null;
  let lab = null;
  try {
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    const configurados = await configurarAvisos();
    ok("plantillas de aviso asignadas, con los recordatorios apagados",
      configurados.status === 200 && configurados.json.ajustes.activos === false,
      `status=${configurados.status} ${JSON.stringify(configurados.json)}`);

    console.log("-- Cancelar y notificar");
    const [primero] = await huecos();
    const cancelada = await agendarCita(creadas, primero);
    const ofrece = (await detalle(cancelada))?.avisos;
    const disponible = { disponible: true, motivo: null };
    ok("el detalle dice que se puede avisar de cancelar y de mover",
      JSON.stringify(ofrece) === JSON.stringify({ cancelacion: disponible, reprogramacion: disponible }), JSON.stringify(ofrece));
    const cancelar = await yMirarAvisos(() => cambiarCita(cancelada, { action: "cancel", notificar: true }));
    ok("cancelar con notificar ⇒ 200 y aviso enviado",
      cancelar.status === 200 && cancelar.json?.ok === true && cancelar.json.aviso?.estado === "enviado", avisado(cancelar));
    ok("sale cita_cancelada con su nombre, hora y fecha", esAvisoDe(cancelar.nuevas, PLANTILLA_CANCELACION, primero), avisado(cancelar));
    const repetido = await yMirarAvisos(() => cambiarCita(cancelada, { action: "cancel", notificar: true }));
    ok("repetir el PATCH ⇒ 200 y ningún aviso más",
      repetido.status === 200 && repetido.json?.aviso?.estado === "ya_reclamado" &&
        repetido.json.aviso.motivo === "ya_avisado" && repetido.nuevas.length === 0, avisado(repetido));
    const [propietario] = await sql`SELECT id, name FROM "user" WHERE email = 'e2e@vocero.test'`;
    const registrado = (await enviosDe(cancelada))?.filter((f) => f.tipo === "cancelacion");
    ok("el detalle guarda un solo aviso, con quien lo disparó",
      registrado?.length === 1 && registrado[0].estado === "enviado" && registrado[0].actorNombre === propietario.name,
      JSON.stringify(registrado));
    const [mensaje] = await sql`SELECT origin, direction, author_user_id FROM message WHERE id = ${cancelar.json?.aviso?.messageId ?? ""}`;
    ok("en el hilo queda como automático, sin autor",
      mensaje?.origin === "automatico" && mensaje.direction === "out" && mensaje.author_user_id === null,
      JSON.stringify(mensaje));

    console.log("-- Mover y notificar");
    const [a, b, c] = await huecos();
    const movida = await agendarCita(creadas, a);
    const mover = await yMirarAvisos(() => cambiarCita(movida, { action: "reschedule", startUtc: b.startUtc, notificar: true }));
    ok("mover con notificar ⇒ 200 con la etiqueta y aviso enviado",
      mover.status === 200 && Boolean(mover.json?.label) && mover.json.aviso?.estado === "enviado", avisado(mover));
    ok("sale cita_reprogramada con la hora y la fecha nuevas", esAvisoDe(mover.nuevas, PLANTILLA_REPROGRAMACION, b), avisado(mover));
    const callada = await yMirarAvisos(() => cambiarCita(movida, { action: "reschedule", startUtc: c.startUtc, notificar: false }));
    const sinDecirlo = await yMirarAvisos(() => cambiarCita(movida, { action: "reschedule", startUtc: a.startUtc }));
    ok("sin notificar (false u omitido) no sale nada ni viene `aviso`",
      [callada, sinDecirlo].every((r) => r.status === 200 && !("aviso" in r.json) && r.nuevas.length === 0),
      `${avisado(callada)} / ${avisado(sinDecirlo)}`);
    const vuelta = await yMirarAvisos(() => cambiarCita(movida, { action: "reschedule", startUtc: b.startUtc, notificar: true }));
    ok("volver a un horario ya avisado ⇒ se mueve, y no sale un segundo aviso",
      vuelta.status === 200 && vuelta.json?.aviso?.estado === "ya_reclamado" && vuelta.json.aviso.motivo === "ya_avisado" &&
        vuelta.nuevas.length === 0 && (await detalle(movida))?.scheduledAtUtc === b.startUtc, avisado(vuelta));

    console.log("-- El propietario mueve y cancela una cita de un hilo que no lleva");
    const [libre, destino] = await huecos();
    const ajena = await agendarCita(creadas, libre);
    operador = await crearOperador({ nombre: "Nora", red: 74, sedeIds: [sedes.centro] });
    await api("/api/presencia", { method: "PUT", body: { sessionId: randomUUID(), accion: "conectar" } }, operador.sesion.request);
    const asignado = await cambiarTrabajoDeAna({ accion: "asignar", memberId: operador.memberId });
    ok("el hilo de Ana pasa a una operadora", asignado.status === 200 && (await hiloDeAna())?.trabajo?.propio === false,
      `status=${asignado.status} ${JSON.stringify((await hiloDeAna())?.trabajo)}`);
    const atencion = async () => {
      const hilo = await hiloDeAna();
      return JSON.stringify([hilo?.aiEnabled, hilo?.handoffAt, hilo?.trabajo]);
    };
    const atencionAntes = await atencion();
    const movidaPorEl = await yMirarAvisos(() => cambiarCita(ajena, { action: "reschedule", startUtc: destino.startUtc, notificar: true }));
    ok("la mueve y el aviso sale con la hora nueva",
      movidaPorEl.status === 200 && movidaPorEl.json?.aviso?.estado === "enviado" &&
        (await detalle(ajena))?.scheduledAtUtc === destino.startUtc &&
        esAvisoDe(movidaPorEl.nuevas, PLANTILLA_REPROGRAMACION, destino), avisado(movidaPorEl));
    const porElPropietario = await yMirarAvisos(() => cambiarCita(ajena, { action: "cancel", notificar: true }));
    ok("al cancelarla, el aviso sale igual",
      porElPropietario.status === 200 && porElPropietario.json?.aviso?.estado === "enviado" &&
        esAvisoDe(porElPropietario.nuevas, PLANTILLA_CANCELACION, destino), avisado(porElPropietario));
    ok("ni la IA ni la persona a cargo del hilo cambian", (await atencion()) === atencionAntes, `${atencionAntes} → ${await atencion()}`);
    ok("el propietario recupera el hilo", (await tomarHiloDeAna()).status === 200);
    const sinElHilo = await yMirarAvisos(() =>
      cambiarCita(movida, { action: "reschedule", startUtc: libre.startUtc, notificar: true }, operador.sesion.request));
    ok("quien no lleva el hilo no la mueve, y el error le dice que tome la conversación",
      sinElHilo.status === 403 && sinElHilo.json?.error?.message?.includes("«Tomar conversación»") &&
        sinElHilo.nuevas.length === 0 && (await detalle(movida))?.scheduledAtUtc === b.startUtc, avisado(sinElHilo));

    console.log("-- Sin plantilla de cancelación");
    ok("se quita", (await guardarAjustes({ plantillaCancelacionId: null, variablesCancelacion: [] })).status === 200);
    const [otro] = await huecos();
    const sinPlantilla = await agendarCita(creadas, otro);
    const falta = (await detalle(sinPlantilla))?.avisos;
    ok("el detalle dice por qué no se puede avisar de la cancelación, y de mover sí",
      falta?.cancelacion.disponible === false && falta.cancelacion.motivo === SIN_PLANTILLA && falta.reprogramacion.disponible,
      JSON.stringify(falta));
    const igual = await yMirarAvisos(() => cambiarCita(sinPlantilla, { action: "cancel", notificar: true }));
    ok("la cita se cancela igual y el aviso no sale",
      igual.status === 200 && igual.json?.aviso?.estado === "omitido" && igual.json.aviso.motivo === "plantilla_no_lista" &&
        igual.nuevas.length === 0 && (await detalle(sinPlantilla))?.status === "cancelada", avisado(igual));
    ok("y el detalle lo deja anotado",
      (await enviosDe(sinPlantilla))?.some((f) => f.tipo === "cancelacion" && f.estado === "omitido" && f.motivo === "plantilla_no_lista"),
      enBreve(await enviosDe(sinPlantilla)));

    console.log("-- Una cita del Laboratorio");
    ok("se vuelve a asignar la de cancelación", (await configurarAvisos()).status === 200);
    const [deLab] = await huecos();
    lab = await citaDeLaboratorio("api", deLab);
    const delLab = (await detalle(lab.cita))?.avisos;
    ok("el detalle no ofrece avisar",
      delLab?.cancelacion.motivo === DEL_LABORATORIO && delLab.reprogramacion.motivo === DEL_LABORATORIO, JSON.stringify(delLab));
    const enPrueba = await yMirarAvisos(() => cambiarCita(lab.cita, { action: "cancel", notificar: true }));
    ok("aunque se pida, no sale nada ni queda registro",
      enPrueba.status === 200 && enPrueba.json?.aviso?.motivo === "cita_de_prueba" && enPrueba.nuevas.length === 0 &&
        (await filasDeEnvio(lab.cita)).length === 0, avisado(enPrueba));

    const malo = await cambiarCita(movida, { action: "cancel", notificar: "sí" });
    ok("`notificar` que no es booleano ⇒ 422", malo.status === 422, `status=${malo.status}`);
  } finally {
    await lab?.borrar();
    if (operador) {
      await tomarHiloDeAna();
      await operador.sesion.close();
      const estados = await retirarOperador(operador.memberId);
      ok("la operadora sale del equipo", estados.every((s) => s === 200), estados.join(" "));
    }
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

const CARRERAS = 10;
/**
 * Q02: el barrido y la cancelación a la vez, sobre una cita con el recordatorio
 * vencido. Gane quien gane, a lo sumo sale un mensaje y lo anotado lo cuenta.
 */
async function seccionCarreraCancelar() {
  console.log("== 070: cancelar mientras sale el recordatorio ==");
  const creadas = [];
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);
    const desenlaces = {};
    for (let i = 0; i < CARRERAS; i++) {
      const [hueco] = await huecosEnVentana();
      const cita = await agendarCita(creadas, hueco);
      const antes = (await plantillasDelOutbox()).length;
      // La cancelación sale cada vez unos milisegundos más tarde (la primera, a la
      // vez): así el cruce cae en puntos distintos del barrido.
      const [barrido, cancelacion] = await Promise.all([
        barrer(unDiaAntes(hueco)),
        sleep(i * 6).then(() => cancelarCita(cita)),
      ]);
      const nuevas = (await plantillasDelOutbox()).slice(antes);
      const filas = await filasDeEnvio(cita);
      const [fila] = filas;
      const desenlace = !fila ? "sin registro" : fila.motivo ? `${fila.estado}/${fila.motivo}` : fila.estado;
      desenlaces[desenlace] = (desenlaces[desenlace] ?? 0) + 1;
      const salioUno = desenlace === "enviado" && Boolean(fila.message_id) &&
        nuevas.length === 1 && nuevas[0].body.biz_opaque_callback_data === fila.id;
      const noSalio = ["sin registro", "omitido/cita_cambio"].includes(desenlace) && nuevas.length === 0;
      ok(`carrera ${i + 1}/${CARRERAS} (${cita}): ${desenlace}`,
        barrido.status === 200 && cancelacion.status === 200 && filas.length <= 1 && (salioUno || noSalio) &&
          (await detalle(cita))?.status === "cancelada",
        `barrido=${barrido.status} ${JSON.stringify(barrido.json)} cancelar=${cancelacion.status} ` +
          `${JSON.stringify(filas)} salieron=${nuevas.length}`);
    }
    console.log(`  (desenlaces: ${JSON.stringify(desenlaces)})`);
    const colgadas = await sql`SELECT id FROM envio_cita WHERE estado = 'enviando' AND booking_id IN ${sql(creadas)}`;
    ok("ninguna queda «enviando»", creadas.length === CARRERAS && colgadas.length === 0, JSON.stringify(colgadas));
  } finally {
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

/** «lunes, 7 de diciembre», como lo pregunta el diálogo. */
const fechaDelDialogo = (dayIso) => fechaDicha(dayIso).replace(" ", ", ");
const dialogoDeCambio = (pagina) => pagina.getByRole("dialog", { name: /^¿(Cancelar|Mover) la cita de / });
const casilla = (dialogo) => dialogo.getByRole("checkbox", { name: "Notificar al paciente por WhatsApp" });

/** Espera a que el diálogo sepa si se puede avisar y devuelve cómo quedó la casilla. */
async function leerCasilla(dialogo, boton) {
  await until(async () => dialogo.getByRole("button", { name: boton, exact: true }).isEnabled(), 60000);
  return { puede: await casilla(dialogo).isEnabled(), marcada: await casilla(dialogo).isChecked() };
}
/** «Cancelar cita» en el panel: abre el diálogo y lo devuelve ya consultado. */
async function pedirCancelar(pagina, panel) {
  await panel.getByRole("button", { name: "Cancelar cita", exact: true }).click();
  const dialogo = dialogoDeCambio(pagina);
  await dialogo.waitFor({ timeout: 30000 });
  return { dialogo, ...(await leerCasilla(dialogo, "Cancelar cita")) };
}
/** Elige el hueco en «Mover a» (abriéndolo si hace falta) y devuelve el diálogo ya consultado. */
async function pedirMover(pagina, panel, hueco) {
  const selector = panel.getByRole("region", { name: "Mover a" });
  if (!(await selector.isVisible())) await panel.getByRole("button", { name: "Reprogramar" }).click();
  await selector.locator(`[data-day="${hueco.dayIso}"]`).click({ timeout: 60000 });
  await selector.locator(`[data-start="${hueco.startUtc}"]`).click();
  const dialogo = dialogoDeCambio(pagina);
  await dialogo.waitFor({ timeout: 30000 });
  return { selector, dialogo, ...(await leerCasilla(dialogo, "Mover cita")) };
}
/** Confirma el diálogo y devuelve lo que se envió, lo que respondió el servidor y lo que salió por WhatsApp. */
async function confirmarCambio(pagina, dialogo, boton) {
  return yMirarAvisos(async () => {
    const [r] = await Promise.all([
      pagina.waitForResponse((x) => esDeUnaCita(x.request(), "PATCH"), { timeout: 60000 }),
      dialogo.getByRole("button", { name: boton, exact: true }).click(),
    ]);
    const json = await r.json().catch(() => null);
    await dialogo.waitFor({ state: "hidden", timeout: 30000 });
    return { status: r.status(), enviado: r.request().postDataJSON(), json };
  });
}
const cambio = (r) => `status=${r.status} envió=${JSON.stringify(r.enviado)} recibió=${JSON.stringify(r.json)} salió=${JSON.stringify(r.nuevas.map((m) => m.body))}`;
/** La advertencia no bloqueante del panel sobre un aviso que no salió. */
const advertencia = (panel) => panel.locator('[data-detalle="sin-aviso"]');
/** Lo que dice; vacío si no hay ninguna. */
const loQueNoSalio = async (panel) => (await advertencia(panel).allInnerTexts()).join(" | ").replace(/\s+/g, " ").trim();

/**
 * Retrocede con el teclado desde el diálogo y devuelve en qué cayó dentro del
 * panel de la cita. Está tapado: «Realizada» o «No asistió» se aplican de una.
 */
async function alPanelConShiftTab(pagina) {
  const caidas = [];
  for (let i = 0; i < 12; i++) {
    await pagina.keyboard.press("Shift+Tab");
    const caida = await pagina.evaluate(() => {
      const el = document.activeElement;
      if (!el?.closest('aside[role="dialog"]')) return null;
      return el.textContent?.trim() || el.getAttribute("aria-label") || el.tagName;
    });
    if (caida) caidas.push(caida);
  }
  return caidas;
}
const tieneElFoco = (locator) => locator.evaluate((el) => el === document.activeElement);
const dondeEstaElFoco = (pagina) => pagina.evaluate(() => {
  const el = document.activeElement;
  return `${el?.tagName} ${el?.getAttribute("aria-label") ?? el?.textContent?.trim().slice(0, 40) ?? ""}`;
});

/** La prueba de aceptación de A03: quien opera es la persona responsable del hilo. */
async function seccionAvisosUI() {
  console.log("== 070: confirmar y notificar en Citas (UI) ==");
  const creadas = [];
  let operador = null;
  let lab = null;
  let bloqueo = null;
  const delPropietario = await ctx.newPage();
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    ok("plantillas de aviso aprobadas y asignadas", (await configurarAvisos()).status === 200);
    const libres = await huecos();
    const [h1, h2, h3, h4, h5, h6, h7, h8] = libres;
    if (!h8) throw new Error("no hay ocho huecos libres para la sección de avisos");
    const [c1, c2, c3, c4, c5] = [
      await agendarCita(creadas, h1), await agendarCita(creadas, h2), await agendarCita(creadas, h3),
      await agendarCita(creadas, h4), await agendarCita(creadas, h5),
    ];
    // La que se hará «de ayer»: se agenda aquí, mientras el hilo de Ana aún no es de la operadora.
    const vieja = await agendarCita(creadas, h7);
    const deUrsula = await agendarCita(creadas, h8);
    operador = await crearOperador({ nombre: "Ursula", red: 75, sedeIds: [sedes.centro] });
    await api("/api/presencia", { method: "PUT", body: { sessionId: randomUUID(), accion: "conectar" } }, operador.sesion.request);
    const asignado = await cambiarTrabajoDeAna({ accion: "asignar", memberId: operador.memberId });
    ok("la operadora queda con el hilo de Ana a su cargo",
      operador.alta === 201 && operador.entra === 200 && asignado.status === 200,
      `alta=${operador.alta} entra=${operador.entra} asignar=${asignado.status} ${JSON.stringify(asignado.json)}`);

    const pagina = await operador.sesion.newPage();
    const cambios = [];
    pagina.on("request", (p) => esDeUnaCita(p, "PATCH") && cambios.push(p.postDataJSON()));

    console.log("-- Cancelar: «Volver» no cambia nada");
    let panel = await abrirCita(pagina, h1);
    const antes = (await plantillasDelOutbox()).length;
    let d = await pedirCancelar(pagina, panel);
    const pregunta = `¿Cancelar la cita de ${ANA.nombre} el ${fechaDelDialogo(h1.dayIso)} a las ${horaDicha(h1.time)}?`;
    ok("el diálogo pregunta por esa cita, en la hora del negocio",
      (await pagina.getByRole("dialog", { name: pregunta, exact: true }).count()) === 1, await d.dialogo.innerText());
    ok("la casilla viene marcada y se puede quitar", d.puede && d.marcada, JSON.stringify([d.puede, d.marcada]));
    await capturar(pagina, "a03-dialogo-cancelar");
    let caidas = await alPanelConShiftTab(pagina);
    ok("con el diálogo abierto, Shift+Tab nunca cae en el panel de la cita", caidas.length === 0, JSON.stringify(caidas));
    await d.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await d.dialogo.waitFor({ state: "hidden" });
    const cancelarDelPanel = panel.getByRole("button", { name: "Cancelar cita", exact: true });
    ok("al volver, el foco regresa a «Cancelar cita»", await until(() => tieneElFoco(cancelarDelPanel), 3000),
      await dondeEstaElFoco(pagina));
    d = await pedirCancelar(pagina, panel);
    await pagina.keyboard.press("Escape");
    await d.dialogo.waitFor({ state: "hidden" });
    ok("ni «Volver» ni Escape cierran el panel, cambian la cita o mandan algo",
      (await panel.isVisible()) && cambios.length === 0 && (await detalle(c1))?.status === "agendada" &&
        (await plantillasDelOutbox()).length === antes, JSON.stringify(cambios));

    console.log("-- Cancelar con la casilla, sin doble envío");
    d = await pedirCancelar(pagina, panel);
    let soltar;
    const permiso = new Promise((r) => (soltar = r));
    const esUnaCita = (url) => /^\/api\/bookings\/bk_[^/]+$/.test(url.pathname);
    await pagina.route(esUnaCita, async (route) => {
      if (route.request().method() === "PATCH") await permiso;
      await route.continue();
    });
    const confirmando = confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    const enCurso = d.dialogo.getByRole("button", { name: "Cancelando…" });
    const deshabilitados = (await seVe(enCurso)) && (await enCurso.isDisabled()) &&
      (await d.dialogo.getByRole("button", { name: "Volver", exact: true }).isDisabled()) && (await casilla(d.dialogo).isDisabled());
    await enCurso.click({ force: true });
    await pagina.keyboard.press("Escape");
    ok("mientras corre, el diálogo sigue y no deja repetir ni volver",
      deshabilitados && (await d.dialogo.isVisible()), `deshabilitados=${deshabilitados}`);
    soltar();
    const conCasilla = await confirmando;
    await pagina.unroute(esUnaCita);
    ok("sale un solo PATCH, con notificar",
      cambios.length === 1 && conCasilla.enviado?.action === "cancel" && conCasilla.enviado.notificar === true, JSON.stringify(cambios));
    ok("la cita queda cancelada y sale cita_cancelada con su nombre, hora y fecha",
      conCasilla.status === 200 && (await detalle(c1))?.status === "cancelada" && esAvisoDe(conCasilla.nuevas, PLANTILLA_CANCELACION, h1),
      cambio(conCasilla));
    ok("como salió, no hay nada que advertir", (await loQueNoSalio(panel)) === "", await loQueNoSalio(panel));
    ok("confirmado el cambio, el foco queda en el panel, en su botón de cerrar",
      await until(() => tieneElFoco(panel.getByRole("button", { name: "Cerrar el panel de la cita" })), 3000),
      await dondeEstaElFoco(pagina));
    const linea = panel.getByRole("region", { name: "Recordatorios" }).getByRole("listitem")
      .filter({ hasText: /^Aviso de cancelación · Enviado .* · por Ursula Operadora$/ });
    ok("el detalle anota el aviso y quién lo disparó", await seVe(linea), await panel.innerText());

    const hilo = (await api(`/api/conversations/${conversationId}/messages`, {}, operador.sesion.request)).json?.messages ?? [];
    const enElHilo = hilo.find((m) => m.id === conCasilla.json?.aviso?.messageId);
    await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const etiqueta = pagina.getByTitle("Recordatorio o aviso de cita enviado por el sistema").last();
    ok("en el hilo se ve el aviso como «Automático»",
      (await seVe(etiqueta, 90000)) && (await etiqueta.innerText()).trim() === "Automático" &&
        Boolean(enElHilo?.text.includes("quedó cancelada")) && (await pagina.getByText(enElHilo.text).count()) > 0,
      JSON.stringify(enElHilo));
    if (CAPTURAS) {
      await pagina.getByRole("button", { name: "Ocultar panel" }).click().catch(() => {});
      await etiqueta.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await capturar(pagina, "a03-hilo-automatico");
    }

    console.log("-- Cancelar sin la casilla");
    panel = await abrirCita(pagina, h2);
    d = await pedirCancelar(pagina, panel);
    await casilla(d.dialogo).uncheck();
    const sinCasilla = await confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    ok("se cancela y no sale nada",
      sinCasilla.status === 200 && sinCasilla.enviado?.notificar === false && sinCasilla.nuevas.length === 0 &&
        (await detalle(c2))?.status === "cancelada" && (await loQueNoSalio(panel)) === "", cambio(sinCasilla));

    console.log("-- Mover");
    panel = await abrirCita(pagina, h3);
    const antesDeMover = cambios.length;
    let m = await pedirMover(pagina, panel, h6);
    const preguntaMover = `¿Mover la cita de ${ANA.nombre} al ${fechaDelDialogo(h6.dayIso)} a las ${horaDicha(h6.time)}?`;
    ok("al elegir la hora pregunta por la fecha y la hora nuevas, con la casilla marcada",
      (await pagina.getByRole("dialog", { name: preguntaMover, exact: true }).count()) === 1 && m.puede && m.marcada,
      await m.dialogo.innerText());
    await capturar(pagina, "a03-dialogo-mover");
    caidas = await alPanelConShiftTab(pagina);
    ok("con el selector de horas abierto, Shift+Tab tampoco cae en los horarios ni en el panel",
      caidas.length === 0, JSON.stringify(caidas));
    await m.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await m.dialogo.waitFor({ state: "hidden" });
    ok("al volver, el foco regresa al horario elegido",
      await until(() => tieneElFoco(m.selector.locator(`[data-start="${h6.startUtc}"]`)), 3000), await dondeEstaElFoco(pagina));
    ok("«Volver» no mueve nada y deja el selector abierto",
      cambios.length === antesDeMover && (await m.selector.isVisible()) && (await detalle(c3))?.scheduledAtUtc === h3.startUtc);
    m = await pedirMover(pagina, panel, h6);
    const movida = await confirmarCambio(pagina, m.dialogo, "Mover cita");
    ok("con la casilla, la mueve y el aviso trae la hora nueva",
      movida.status === 200 && movida.enviado?.notificar === true && movida.enviado.startUtc === h6.startUtc &&
        (await detalle(c3))?.scheduledAtUtc === h6.startUtc && esAvisoDe(movida.nuevas, PLANTILLA_REPROGRAMACION, h6),
      cambio(movida));
    ok("y el selector se cierra sin advertencias",
      (await m.selector.count()) === 0 && (await loQueNoSalio(panel)) === "", await loQueNoSalio(panel));

    console.log("-- Volver a una hora ya avisada");
    // De vuelta a la hora original (de la que no hubo aviso) y otra vez a la que sí lo tuvo.
    m = await pedirMover(pagina, panel, h3);
    const deVuelta = await confirmarCambio(pagina, m.dialogo, "Mover cita");
    ok("la vuelta a la hora original sí se avisa", esAvisoDe(deVuelta.nuevas, PLANTILLA_REPROGRAMACION, h3), cambio(deVuelta));
    m = await pedirMover(pagina, panel, h6);
    const repetida = await confirmarCambio(pagina, m.dialogo, "Mover cita");
    const YA_AVISADO = "La cita quedó movida. No le enviamos otro aviso: ya se le había avisado de este horario. Si hace falta, escríbele desde la conversación. Puede que su último mensaje diga otra hora: confírmasela desde la conversación.";
    ok("la mueve sin repetir el aviso y lo cuenta tal cual",
      repetida.status === 200 && repetida.nuevas.length === 0 && (await detalle(c3))?.scheduledAtUtc === h6.startUtc &&
        (await seVe(advertencia(panel))) && (await loQueNoSalio(panel)) === YA_AVISADO,
      `${cambio(repetida)} dice=«${await loQueNoSalio(panel)}»`);
    await capturar(pagina, "a03-ya-avisado");

    console.log("-- La plantilla deja de estar aprobada con el diálogo abierto");
    panel = await abrirCita(pagina, h4);
    d = await pedirCancelar(pagina, panel);
    ok("Meta rechaza la de cancelación", await rechazarPlantilla(PLANTILLA_CANCELACION.name));
    const aMedias = await confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    const NO_PUDIMOS = "La cita quedó cancelada, pero no pudimos avisarle: la plantilla del aviso no está lista (revísala en Ajustes → Agenda)";
    ok("la cita se cancela igual y el panel avisa, sin bloquear, que no salió",
      aMedias.status === 200 && aMedias.nuevas.length === 0 && (await detalle(c4))?.status === "cancelada" &&
        (await seVe(advertencia(panel))) && (await loQueNoSalio(panel)) === NO_PUDIMOS,
      `${cambio(aMedias)} dice=«${await loQueNoSalio(panel)}»`);
    await capturar(pagina, "a03-aviso-no-salio");

    console.log("-- Con la plantilla de cancelación sin aprobar");
    panel = await abrirCita(pagina, h5);
    ok("en otra cita no queda la advertencia anterior", (await loQueNoSalio(panel)) === "", await loQueNoSalio(panel));
    d = await pedirCancelar(pagina, panel);
    const SIN_APROBAR = "La plantilla «cita_cancelada» aún no está aprobada por Meta";
    ok("la casilla sale deshabilitada y sin marcar, con el motivo",
      !d.puede && !d.marcada && (await d.dialogo.getByText(SIN_APROBAR, { exact: true }).count()) === 1, await d.dialogo.innerText());
    await capturar(pagina, "a03-dialogo-sin-plantilla");
    const sinPlantilla = await confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    ok("se cancela sin pedir aviso y sin advertencias",
      sinPlantilla.status === 200 && sinPlantilla.enviado?.notificar === false && sinPlantilla.nuevas.length === 0 &&
        (await detalle(c5))?.status === "cancelada" && (await loQueNoSalio(panel)) === "", cambio(sinPlantilla));
    ok("la de cancelación vuelve a quedar aprobada", await aprobarPlantilla(PLANTILLA_CANCELACION.name));

    console.log("-- Si no se puede comprobar, cancelar sigue siendo posible");
    panel = await abrirCita(pagina, h6);
    await pagina.route(esUnaCita, (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 500, body: "{}" }) : route.continue());
    d = await pedirCancelar(pagina, panel);
    ok("la casilla queda deshabilitada y lo dice, y «Cancelar cita» sigue disponible",
      !d.puede && !d.marcada &&
        (await d.dialogo.getByText("No pudimos comprobar si se le puede avisar por WhatsApp", { exact: true }).count()) === 1 &&
        (await d.dialogo.getByRole("button", { name: "Cancelar cita", exact: true }).isEnabled()),
      await d.dialogo.innerText());
    await d.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await pagina.unroute(esUnaCita);

    console.log("-- Cancelar una cita que ya pasó: la casilla viene sin marcar");
    const [futuro] = await huecos();
    // Ayer a las 7:10 de Bogotá, fuera del horario de atención: no choca con ninguna.
    const ayer = diaDelNegocio(Date.now() - 24 * HORA);
    await sql`UPDATE booking SET scheduled_at = ${`${ayer}T12:10:00Z`}::timestamp WHERE id = ${vieja}`;
    panel = await abrirCita(pagina, { dayIso: ayer, time: "07:10" });
    d = await pedirCancelar(pagina, panel);
    ok("la casilla se puede usar pero viene sin marcar", d.puede && !d.marcada, JSON.stringify([d.puede, d.marcada]));
    await capturar(pagina, "fw-dialogo-cancelar-pasada");
    await casilla(d.dialogo).check();
    ok("quien quiera avisar puede marcarla", await casilla(d.dialogo).isChecked());
    await d.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await d.dialogo.waitFor({ state: "hidden" });
    m = await pedirMover(pagina, panel, futuro);
    ok("al moverla, en cambio, la casilla viene marcada", m.puede && m.marcada, JSON.stringify([m.puede, m.marcada]));
    await m.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await m.dialogo.waitFor({ state: "hidden" });
    d = await pedirCancelar(pagina, panel);
    const pasada = await confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    ok("cancelada tal como viene, no sale nada",
      pasada.status === 200 && pasada.enviado?.notificar === false && pasada.nuevas.length === 0 &&
        (await detalle(vieja))?.status === "cancelada", cambio(pasada));
    await pagina.close();

    console.log("-- El propietario mueve una cita del hilo de la operadora, sin tomarlo");
    const [otraHora] = await huecos();
    const ajena = await abrirCita(delPropietario, h8);
    m = await pedirMover(delPropietario, ajena, otraHora);
    const porElPropietario = await confirmarCambio(delPropietario, m.dialogo, "Mover cita");
    ok("se mueve y el paciente recibe la hora nueva",
      porElPropietario.status === 200 && (await detalle(deUrsula))?.scheduledAtUtc === otraHora.startUtc &&
        esAvisoDe(porElPropietario.nuevas, PLANTILLA_REPROGRAMACION, otraHora), cambio(porElPropietario));
    ok("el panel no muestra ningún error y el hilo sigue con la operadora",
      (await ajena.getByRole("alert").count()) === 0 && (await hiloDeAna())?.trabajo?.propio === false,
      JSON.stringify((await hiloDeAna())?.trabajo));

    console.log("-- Una cita del Laboratorio (la ve el propietario)");
    const [deLab] = await huecos();
    lab = await citaDeLaboratorio("ui", deLab);
    const tituloLab = "Cita — [Prueba] Laboratorio 070";
    await abrirCitas(delPropietario, "dia", deLab.dayIso);
    const pruebas = delPropietario.getByRole("switch", { name: "Mostrar pruebas del Laboratorio" });
    await pruebas.waitFor({ timeout: 60000 });
    if ((await pruebas.getAttribute("aria-checked")) !== "true") await pruebas.click();
    const deLaboratorio = await abrirCita(delPropietario, deLab, tituloLab);
    d = await pedirCancelar(delPropietario, deLaboratorio);
    ok("la casilla sale deshabilitada con «Cita del Laboratorio: no se avisa por WhatsApp»",
      !d.puede && !d.marcada && (await d.dialogo.getByText(DEL_LABORATORIO, { exact: true }).count()) === 1, await d.dialogo.innerText());
    await capturar(delPropietario, "a03-dialogo-laboratorio");
    await d.dialogo.getByRole("button", { name: "Volver", exact: true }).click();
    await pruebas.click();

    console.log("-- Un bloqueo no tiene a quién avisar");
    const [paraBloquear] = await huecos();
    const creado = await api("/api/bookings",
      { method: "POST", body: { kind: "block", startUtc: paraBloquear.startUtc, durationMinutes: 30, notes: `Bloqueo 070 ${CORRIDA}` } });
    bloqueo = creado.json?.booking?.id ?? null;
    const elBloqueo = await abrirCita(delPropietario, paraBloquear, `Bloqueo 070 ${CORRIDA}`, `Bloqueo: Bloqueo 070 ${CORRIDA}`);
    const [quitado] = await Promise.all([
      delPropietario.waitForResponse((r) => esDeUnaCita(r.request(), "PATCH"), { timeout: 60000 }),
      elBloqueo.getByRole("button", { name: "Quitar bloqueo" }).click(),
    ]);
    ok("«Quitar bloqueo» lo quita de una, sin diálogo ni aviso",
      quitado.status() === 200 && !("notificar" in quitado.request().postDataJSON()) && (await dialogoDeCambio(delPropietario).count()) === 0,
      JSON.stringify(quitado.request().postDataJSON()));
  } finally {
    await delPropietario.close();
    await lab?.borrar();
    if (bloqueo) await sql`DELETE FROM booking WHERE id = ${bloqueo}`;
    if (operador) {
      await tomarHiloDeAna();
      await operador.sesion.close();
      const estados = await retirarOperador(operador.memberId);
      ok("la operadora sale del equipo", estados.every((s) => s === 200), estados.join(" "));
    }
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

/** El cerebro (Nea u otro) llama con su llave; resuelve la organización A, la primera de la instancia. */
const cerebro = (path, opts = {}) =>
  api(path, { ...opts, headers: { "x-api-key": process.env.BOT_API_KEY ?? "", ...opts.headers } });

/** El cerebro pide horarios para un hilo (queda registrada la oferta) y toma el primero de la ventana. */
async function huecoOfrecido(conversacion = conversationId) {
  const oferta = await cerebro(`/api/bot/availability?conversationId=${conversacion}&limit=48&perDay=8&days=14`);
  const hueco = (oferta.json?.slots ?? []).find(enVentana);
  if (!hueco) throw new Error(`el cerebro no tiene horario que ofrecer: ${oferta.status} ${JSON.stringify(oferta.json?.error)}`);
  return hueco;
}

/** Reserva como el cerebro y anota la cita en `creadas`. */
async function agendarComoCerebro(creadas, hueco, extra = {}, conversacion = conversationId) {
  const r = await cerebro("/api/bot/bookings", {
    method: "POST",
    body: { conversationId: conversacion, startUtc: hueco.startUtc, ...extra },
  });
  if (r.json?.bookingId) creadas.push(r.json.bookingId);
  return r;
}

const marcaDeCita = async (id) => (await sql`SELECT source, sin_recordatorios, is_test FROM booking WHERE id = ${id ?? ""}`)[0];
const respondio = (r) => `status=${r.status} ${JSON.stringify(r.json)}`;
/** El perfil dice exactamente esto de los recordatorios. */
const anuncia = (perfil, recordatorios) =>
  perfil.status === 200 && JSON.stringify(perfil.json?.agenda) === JSON.stringify({ recordatorios });
/** La próxima cita de Ana, como la lee el cerebro. */
const proximaDeAna = async () => (await cerebro(`/api/bot/context?conversationId=${conversationId}`)).json?.booking?.next ?? null;

async function seccionBot() {
  console.log("== 070: el cerebro agenda y anota el rechazo de recordatorios ==");
  const creadas = [];
  let lab = null;
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    ok("recordatorios encendidos con recordatorio_cita", (await encenderRecordatorios()).status === 200);
    const perfil = await cerebro("/api/bot/profile");
    ok("el perfil dice que salen recordatorios, y con cuánta antelación",
      anuncia(perfil, { activos: true, antes: ["1 semana", "1 día", "1 hora"] }), respondio(perfil));

    console.log("-- Encendidos, pero con la plantilla sin aprobar");
    try {
      ok("Meta rechaza recordatorio_cita", await rechazarPlantilla(PLANTILLA_RECORDATORIO.name));
      const enPausa = await cerebro("/api/bot/profile");
      ok("el perfil no promete recordatorios que no van a salir",
        anuncia(enPausa, { activos: false, antes: ["1 semana", "1 día", "1 hora"] }), respondio(enPausa));
    } finally {
      ok("Meta vuelve a aprobar recordatorio_cita", await aprobarPlantilla(PLANTILLA_RECORDATORIO.name));
    }

    console.log("-- El paciente los rechaza");
    const rechazado = await huecoOfrecido();
    const noBooleano = await agendarComoCerebro(creadas, rechazado, { recordatoriosAceptados: "no" });
    ok("un `recordatoriosAceptados` que no es booleano ⇒ 422 y no agenda",
      noBooleano.status === 422 && !noBooleano.json?.bookingId, respondio(noBooleano));
    const sinEllos = await agendarComoCerebro(creadas, rechazado, { recordatoriosAceptados: false });
    const marcada = await marcaDeCita(sinEllos.json?.bookingId);
    ok("con `recordatoriosAceptados: false` ⇒ 201 y la cita queda sin recordatorios",
      sinEllos.status === 201 && marcada?.source === "ai" && marcada.sin_recordatorios === true,
      `${respondio(sinEllos)} ${JSON.stringify(marcada)}`);
    const callado = await barrerYMirar(unDiaAntes(rechazado));
    ok("a la hora de su recordatorio no sale nada", resumio(callado, { omitidos: 1 }) && callado.nuevas.length === 0, visto(callado));
    const filas = await filasDeEnvio(sinEllos.json?.bookingId ?? "");
    ok("queda omitido/cita_sin_recordatorios",
      filas.length === 1 && filas[0].minutos_antes === 1440 && filas[0].estado === "omitido" &&
        filas[0].motivo === "cita_sin_recordatorios", JSON.stringify(filas));
    await cancelarCita(sinEllos.json?.bookingId);

    console.log("-- Si no dice nada, los recibe");
    const porDefecto = await huecoOfrecido();
    const conEllos = await agendarComoCerebro(creadas, porDefecto);
    const normal = await marcaDeCita(conEllos.json?.bookingId);
    ok("omitido ⇒ 201 y la cita queda con recordatorios",
      conEllos.status === 201 && normal?.sin_recordatorios === false, `${respondio(conEllos)} ${JSON.stringify(normal)}`);
    const recien = await proximaDeAna();
    ok("el contexto trae la cita con su sede y ningún recordatorio enviado",
      recien?.id === conEllos.json?.bookingId && recien.sede === "Centro" &&
        JSON.stringify(recien.recordatoriosEnviados) === "[]", JSON.stringify(recien));
    const deAlta = await cerebro(`/api/bot/context?conversationId=${conversationId}`);
    ok("el contexto dice que el equipo no dio de baja a Ana",
      deAlta.json?.contact?.sinRecordatorios === false, respondio(deAlta));
    try {
      const baja = await guardarBajaDeAna(true);
      const deBaja = await cerebro(`/api/bot/context?conversationId=${conversationId}`);
      ok("dada de baja en su ficha, el contexto se lo dice al cerebro",
        baja.status === 200 && deBaja.json?.contact?.sinRecordatorios === true, respondio(deBaja));
    } finally {
      await guardarBajaDeAna(false);
    }
    const sale = await barrerYMirar(unDiaAntes(porDefecto));
    ok("a la hora de su recordatorio le sale a Ana",
      resumio(sale, { enviados: 1 }) && sale.nuevas.length === 1 && sale.nuevas[0].to === ANA.telefono &&
        sale.nuevas[0].body.template.name === PLANTILLA_RECORDATORIO.name, visto(sale));
    const avisada = await proximaDeAna();
    ok("tras el barrido el contexto dice cuál le salió y cuándo",
      avisada?.recordatoriosEnviados?.length === 1 && avisada.recordatoriosEnviados[0].antes === "1 día" &&
        !Number.isNaN(Date.parse(avisada.recordatoriosEnviados[0].enviadoAt)), JSON.stringify(avisada));
    const otroHueco = await huecoOfrecido();
    const movida = await cerebro("/api/bot/bookings", {
      method: "PATCH", body: { conversationId, startUtc: otroHueco.startUtc },
    });
    const despues = await proximaDeAna();
    ok("movida la cita, ya no lista el recordatorio del horario anterior",
      movida.status === 200 && despues?.id === conEllos.json?.bookingId && despues.startUtc === otroHueco.startUtc &&
        JSON.stringify(despues.recordatoriosEnviados) === "[]", `${respondio(movida)} ${JSON.stringify(despues)}`);
    await sql`UPDATE booking SET sede_id = NULL WHERE id = ${conEllos.json?.bookingId ?? ""}`;
    const sinSede = await proximaDeAna();
    ok("una cita sin sede sigue en el contexto, con `sede: null`",
      sinSede?.id === conEllos.json?.bookingId && sinSede.sede === null, JSON.stringify(sinSede));
    await cancelarCita(conEllos.json?.bookingId);

    console.log("-- Con los recordatorios apagados");
    const apagados = await guardarAjustes({ activos: false, minutos: [120, 2880] });
    const sinPromesa = await cerebro("/api/bot/profile");
    ok("el perfil dice que no salen, y trae igual la lista configurada",
      apagados.status === 200 && anuncia(sinPromesa, { activos: false, antes: ["2 días", "2 horas"] }),
      `guardar=${apagados.status} ${respondio(sinPromesa)}`);

    console.log("-- Una cita del Laboratorio agendada por el cerebro");
    ok("vuelven a encenderse", (await encenderRecordatorios()).status === 200);
    lab = await hiloDeLaboratorio("cerebro");
    const deLab = await huecoOfrecido(lab.hilo);
    const enPrueba = await agendarComoCerebro(creadas, deLab, { recordatoriosAceptados: true }, lab.hilo);
    const dePrueba = await marcaDeCita(enPrueba.json?.bookingId);
    ok("queda como cita de prueba, aunque acepte recordatorios",
      enPrueba.status === 201 && dePrueba?.is_test === true && dePrueba.sin_recordatorios === false,
      `${respondio(enPrueba)} ${JSON.stringify(dePrueba)}`);
    const nada = await barrerYMirar(unDiaAntes(deLab));
    ok("y nunca llega a Meta: ni mensaje ni registro",
      resumio(nada) && nada.nuevas.length === 0 && (await filasDeEnvio(enPrueba.json?.bookingId ?? "")).length === 0,
      visto(nada));
    await cancelarCita(enPrueba.json?.bookingId);
  } finally {
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
    // Después de cancelar: borrar el hilo del Laboratorio se lleva su cita.
    await lab?.borrar();
  }
}

/**
 * 072 (M1, M2): Meta no contesta. El wa-mock deja «colgado» el número (tarda 20 s,
 * más que el límite de 15 s del CRM) y anota igual lo que le llega: «salió, pero la
 * respuesta se perdió». El barrido deja `incierto` el recordatorio y no reclama el
 * siguiente de esa organización; cancelar o mover desde Citas termina y lo dice.
 */
async function seccionMetaNoContesta() {
  console.log("== 072: Meta no contesta ==");
  const creadas = [];
  let pagina = null;
  const colgar = (ids) => api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: ids } });
  const deUnDia = (filas) => filas.filter((f) => f.tipo === "recordatorio" && Number(f.minutos_antes) === 1440);
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    ok("recordatorios encendidos", (await encenderRecordatorios()).status === 200);
    ok("plantillas de aviso aprobadas y asignadas", (await configurarAvisos()).status === 200);
    const libres = await huecosEnVentana();
    const hA = libres[0];
    const hB = libres.find((h) => Date.parse(h.startUtc) > Date.parse(hA.startUtc) &&
      Date.parse(h.startUtc) - Date.parse(hA.startUtc) < 23 * HORA);
    if (!hB) throw new Error("no hay dos huecos a menos de 23 h en la ventana");
    const citaA = await agendarCita(creadas, hA);
    const citaB = await agendarCita(creadas, hB);
    // Vencen los dos recordatorios de 1 día, y nada más.
    const ahora = unDiaAntes(hB);

    // M2: un barrido con Meta colgado.
    ok("Meta queda colgado para el número", (await colgar([PN])).status === 200);
    const t0 = Date.now();
    const primero = await barrerYMirar(ahora);
    const msBarrido = Date.now() - t0;
    const filasA = deUnDia(await filasDeEnvio(citaA));
    const [colgada, libre] = filasA.length
      ? [{ cita: citaA, hueco: hA }, { cita: citaB, hueco: hB }]
      : [{ cita: citaB, hueco: hB }, { cita: citaA, hueco: hA }];
    const filaColgada = deUnDia(await filasDeEnvio(colgada.cita));
    ok("M2.1 el recordatorio sin respuesta queda incierto por meta_unavailable",
      filaColgada.length === 1 && filaColgada[0].estado === "incierto" && filaColgada[0].motivo === "meta_unavailable",
      JSON.stringify(filaColgada));
    ok("M2.2 y en ese barrido no se reclama el otro",
      primero.status === 200 && primero.resumen?.inciertos === 1 && primero.resumen?.enviados === 0 &&
        deUnDia(await filasDeEnvio(libre.cita)).length === 0 && primero.nuevas.length === 1,
      visto(primero));
    ok("M2.3 el barrido termina en menos de 25 s", msBarrido < 25000, `${msBarrido} ms`);

    // M2: Meta vuelve.
    ok("Meta vuelve a contestar", (await colgar([])).status === 200);
    const segundo = await barrerYMirar(ahora);
    const filaLibre = deUnDia(await filasDeEnvio(libre.cita));
    ok("M2.4 sale solo el pendiente, una vez, y el incierto no se reintenta",
      segundo.status === 200 && segundo.resumen?.enviados === 1 && segundo.resumen?.inciertos === 0 &&
        segundo.nuevas.length === 1 && filaLibre.length === 1 &&
        segundo.nuevas[0]?.body?.biz_opaque_callback_data === filaLibre[0].id &&
        deUnDia(await filasDeEnvio(colgada.cita))[0]?.estado === "incierto",
      visto(segundo));
    const enviando = await sql`SELECT id FROM envio_cita WHERE estado = 'enviando' AND booking_id IN ${sql(creadas)}`;
    ok("M2.5 ninguna fila queda «enviando»", enviando.length === 0, JSON.stringify(enviando));

    // M1: avisos desde Citas con Meta colgado (el propietario no necesita el hilo).
    pagina = await ctx.newPage();
    const antesM1 = (await plantillasDelOutbox()).length;
    ok("Meta colgado otra vez", (await colgar([PN])).status === 200);
    const [destino] = await huecos();
    let panel = await abrirCita(pagina, libre.hueco);
    const m = await pedirMover(pagina, panel, destino);
    ok("al mover, la casilla de aviso viene marcada", m.puede && m.marcada);
    const t1 = Date.now();
    const movida = await confirmarCambio(pagina, m.dialogo, "Mover cita");
    const msMover = Date.now() - t1;
    ok("M1.3 mover con Meta colgado termina y lo dice",
      movida.status === 200 && msMover < 25000 && movida.json?.aviso?.estado === "incierto" &&
        (await detalle(libre.cita))?.scheduledAtUtc === destino.startUtc &&
        (await loQueNoSalio(panel)) === "La cita quedó movida. No sabemos si le llegó el aviso: revisa la conversación.",
      `${cambio(movida)} ${msMover} ms`);
    panel = await abrirCita(pagina, colgada.hueco);
    const d = await pedirCancelar(pagina, panel);
    ok("al cancelar, la casilla de aviso viene marcada", d.puede && d.marcada);
    const t2 = Date.now();
    const cancelada = await confirmarCambio(pagina, d.dialogo, "Cancelar cita");
    const msCancelar = Date.now() - t2;
    ok("M1.1 cancelar con Meta colgado cierra el diálogo en menos de 25 s",
      cancelada.status === 200 && msCancelar < 25000 && (await detalle(colgada.cita))?.status === "cancelada",
      `${cambio(cancelada)} ${msCancelar} ms`);
    ok("M1.2 el aviso queda incierto y el panel lo dice",
      cancelada.json?.aviso?.estado === "incierto" &&
        (await loQueNoSalio(panel)) === "La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación.",
      await loQueNoSalio(panel));

    // M1.4: cuando Meta vuelve, nada se repite.
    ok("Meta contesta de nuevo", (await colgar([])).status === 200);
    await sleep(3000);
    const salidas = (await plantillasDelOutbox()).slice(antesM1);
    const de = (nombre) => salidas.filter((x) => x.body?.template?.name === nombre).length;
    const avisoCancelar = (await filasDeEnvio(colgada.cita)).filter((f) => f.tipo === "cancelacion");
    const avisoMover = (await filasDeEnvio(libre.cita)).filter((f) => f.tipo === "reprogramacion");
    ok("M1.4 cada aviso salió una sola vez y sigue incierto",
      de(PLANTILLA_CANCELACION.name) === 1 && de(PLANTILLA_REPROGRAMACION.name) === 1 &&
        avisoCancelar.length === 1 && avisoCancelar[0].estado === "incierto" &&
        avisoMover.length === 1 && avisoMover[0].estado === "incierto",
      JSON.stringify({ salidas: salidas.map((x) => x.body?.template?.name), avisoCancelar, avisoMover }));
  } finally {
    await colgar([]);
    if (pagina) await pagina.close();
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

/**
 * Q03: el recorrido completo por la UI, de configurar a dar de baja, encadenado
 * sobre la misma paciente. Cada paso a fondo ya tiene su sección; esta además
 * barre a 1 semana, para lo que la cita queda a más de 8 días. Imprime los ids
 * sintéticos como evidencia.
 */
async function seccionRecorrido() {
  console.log("== 070: recorrido completo por la UI ==");
  const creadas = [];
  const pagina = await ctx.newPage();
  const evidencia = (que, datos) => console.log(`  · ${que}: ${JSON.stringify(datos)}`);
  try {
    await borrarEnviosAMano();
    await borrarAjustesDeA();
    ok("de cero: sin las plantillas sugeridas y con WhatsApp conectado", await sinPlantillasSugeridas());
    await ponerHiloDeAnaEnCentro();
    await guardarBajaDeAna(false);
    evidencia("paciente", { contacto: contactId, conversacion: conversationId, sedes });

    console.log("-- Configurar desde cero");
    const v = await abrirRecordatorios(pagina);
    ok("empieza apagado", (await v.interruptor.getAttribute("aria-checked")) === "false");
    for (const [nombre] of SUGERIDAS) {
      await v.bloque(nombre).getByRole("button", { name: "Crear plantilla sugerida" }).click();
      await v.bloque(nombre).getByText("Pendiente de Meta", { exact: true }).waitFor({ timeout: 30000 });
    }
    for (const [, plantilla] of SUGERIDAS) ok(`Meta aprueba ${plantilla.name}`, await aprobarPlantilla(plantilla.name));
    await v.bloque("Recordatorio").getByRole("button", { name: "Actualizar estado" }).click();
    ok("con las plantillas aprobadas ya se deja encender", await until(async () => !(await v.interruptor.isDisabled())));
    await v.interruptor.click();
    const encendido = await guardarEnPantalla(pagina, v);
    const ajustes = encendido.recibido?.ajustes;
    ok("encendidos desde la pantalla: 1 semana, 1 día, 1 hora y las tres plantillas",
      encendido.status === 200 && ajustes.activos === true && JSON.stringify(ajustes.minutos) === "[10080,1440,60]" &&
        Boolean(ajustes.plantillaRecordatorioId && ajustes.plantillaCancelacionId && ajustes.plantillaReprogramacionId),
      guardadoVisto(encendido));

    console.log("-- Agendar a Ana en Norte desde el hilo");
    const lejanos = (await huecos()).filter((s) => {
      const dias = (Date.parse(s.startUtc) - Date.now()) / (24 * HORA);
      return dias > 8 && dias < 13;
    });
    const hueco = lejanos[0];
    const nuevo = lejanos.find((s) => s.dayIso > hueco?.dayIso && s.time !== hueco?.time);
    if (!nuevo) throw new Error("no hay dos días libres entre 8 y 13 días para el recorrido");
    const dialogo = await abrirDialogoAgendar(pagina, contactId);
    await dialogo.getByLabel("Sede", { exact: true }).selectOption({ label: "Norte" });
    const agendada = await confirmarEnDialogo(pagina, dialogo, hueco);
    if (agendada.id) creadas.push(agendada.id);
    ok("la cita queda en Norte", agendada.status === 201 && agendada.enviado?.sedeId === sedes.norte,
      `status=${agendada.status} ${JSON.stringify(agendada.enviado)}`);
    const cita = agendada.id;
    evidencia("cita", { id: cita, horario: hueco.startUtc, sede: "Norte" });

    console.log("-- Los tres recordatorios");
    for (const [antes, minutos] of [["1 semana", 10080], ["1 día", 1440], ["1 hora", 60]]) {
      const barrido = await barrerYMirar(Date.parse(hueco.startUtc) - minutos * 60_000);
      const [envio] = barrido.nuevas;
      const valores = parametros(envio);
      ok(`a ${antes} sale un solo recordatorio_cita a Ana, con la hora y la fecha de la cita`,
        resumio(barrido, { enviados: 1 }) && barrido.nuevas.length === 1 && envio.to === ANA.telefono &&
          envio.body.template.name === PLANTILLA_RECORDATORIO.name && valores[0] === ANA.nombre &&
          valores[2] === horaDicha(hueco.time) && valores[3] === fechaDicha(hueco.dayIso),
        visto(barrido));
      const fila = (await filasDeEnvio(cita)).find((f) => f.minutos_antes === minutos);
      evidencia(`recordatorio de ${antes}`,
        { envio: fila?.id, estado: fila?.estado, mensaje: fila?.message_id, wamid: envio?.waMessageId });
    }

    console.log("-- El detalle");
    const tituloNorte = `Cita — ${ANA.nombre} · Norte`;
    const tres = await enviosDe(cita);
    const vista = await verRecordatorios(pagina, hueco, tituloNorte);
    const enviados = ["1 semana", "1 día", "1 hora"]
      .map((antes, i) => `${antes} antes · Enviado ${momentoDicho(tres?.[i]?.enviadoAt ?? Date.now())}`);
    ok("el detalle muestra los tres como enviados, en la sede Norte",
      JSON.stringify(vista.lineas) === JSON.stringify(enviados) &&
        (await vista.panel.getByText("Sede: Norte", { exact: true }).count()) === 1,
      `${JSON.stringify(vista.lineas)} esperaba ${JSON.stringify(enviados)}`);
    await capturar(pagina, "q03-tres-enviados");

    console.log("-- Mover con aviso");
    const mover = await pedirMover(pagina, vista.panel, nuevo);
    ok("la casilla de aviso viene marcada", mover.puede && mover.marcada, JSON.stringify([mover.puede, mover.marcada]));
    const movida = await confirmarCambio(pagina, mover.dialogo, "Mover cita");
    ok("la cita queda en el horario nuevo y sale cita_reprogramada",
      movida.status === 200 && (await detalle(cita))?.scheduledAtUtc === nuevo.startUtc &&
        esAvisoDe(movida.nuevas, PLANTILLA_REPROGRAMACION, nuevo), cambio(movida));
    const trasMover = await enviosDe(cita);
    ok("los tres vuelven a quedar pendientes para el horario nuevo, con el aviso anotado",
      son(trasMover, "1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente", "reprogramacion:enviado"),
      enBreve(trasMover));
    evidencia("aviso de reprogramación", { mensaje: movida.json?.aviso?.messageId, horario: nuevo.startUtc });

    console.log("-- Cancelar con aviso");
    const cancelar = await pedirCancelar(pagina, vista.panel);
    const cancelada = await confirmarCambio(pagina, cancelar.dialogo, "Cancelar cita");
    ok("la cita queda cancelada y sale cita_cancelada",
      cancelada.status === 200 && (await detalle(cita))?.status === "cancelada" &&
        esAvisoDe(cancelada.nuevas, PLANTILLA_CANCELACION, nuevo), cambio(cancelada));
    const yaCancelada = await barrerYMirar(Date.parse(nuevo.startUtc) - 24 * HORA);
    ok("cancelada, a un día del horario nuevo ya no sale nada",
      resumio(yaCancelada) && yaCancelada.nuevas.length === 0, visto(yaCancelada));
    await capturar(pagina, "q03-movida-y-cancelada");
    evidencia("aviso de cancelación", { mensaje: cancelada.json?.aviso?.messageId });

    console.log("-- «No enviar recordatorios»");
    const marcar = await tocarBaja(pagina, await abrirBaja(pagina, contactId));
    ok("se marca en el panel del contacto", marcar.status === 200 && (await bajaDeAna()) === true, `status=${marcar.status}`);
    const sinEllos = await agendarCita(creadas, hueco);
    const aLaSemana = await barrerYMirar(Date.parse(hueco.startUtc) - 7 * 24 * HORA);
    const [omitido] = await filasDeEnvio(sinEllos);
    ok("su cita siguiente no recibe el de 1 semana: queda omitido/contacto_sin_recordatorios",
      resumio(aLaSemana, { omitidos: 1 }) && aLaSemana.nuevas.length === 0 && omitido?.estado === "omitido" &&
        omitido.motivo === "contacto_sin_recordatorios", `${visto(aLaSemana)} ${JSON.stringify(omitido)}`);
    evidencia("omitido por la baja", { cita: sinEllos, envio: omitido?.id });
  } finally {
    await pagina.close();
    await guardarBajaDeAna(false);
    await borrarAjustesDeA();
    await limpiarSeccion(creadas, null);
  }
}

async function main() {
  if (!(await seccionPreparacion())) return;
  // Cada tarea de la 070 agrega aquí su `await seccionX();`, en orden.
  await seccionSede();
  await seccionSedeUI();
  await seccionSedeOperador();
  await seccionAjustes();
  await seccionAutomaticos();
  await seccionRecordatorios();
  await seccionContactoSinRecordatorios();
  await seccionRecordatoriosEnCita();
  await seccionConciliar();
  await seccionFalloTardio();
  await seccionPantallaRecordatorios();
  await seccionAvisos();
  await seccionAvisosUI();
  await seccionBot();
  await seccionCarreraCancelar();
  await seccionRecorrido();
  await seccionMetaNoContesta();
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
