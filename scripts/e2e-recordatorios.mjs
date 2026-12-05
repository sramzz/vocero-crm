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
 * META_GRAPH_BASE_URL → wa-mock, BD migrada y Playwright
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const AGENDA = /^(on|1|true|si|sí|yes)$/i.test((process.env.AGENDA ?? "").trim());
const TZ_NEGOCIO = "America/Bogota";
const TZ_NAVEGADOR = "Asia/Tokyo";
const PN = "PN-E2E-070";
const CORRIDA = Date.now();
/** Teléfono sintético. */
const ANA = { telefono: "573000000001", nombre: "Ana Pérez" };

// Guarda las credenciales del canal y vacía el mock: nunca contra una instancia real.
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname) || process.env.WA_MOCK_ENABLED !== "true") {
  console.log("  FAIL este guion solo corre contra una app local con WA_MOCK_ENABLED=true");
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
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  timezoneId: TZ_NAVEGADOR,
  locale: "es-CO",
  // El límite de intentos de acceso es por IP: cada corrida lleva la suya.
  extraHTTPHeaders: { "x-forwarded-for": `10.70.${Math.floor(CORRIDA / 256) % 256}.${CORRIDA % 256}` },
});
const req = ctx.request;

async function api(path, opts = {}) {
  const res = await req.fetch(`${BASE}${path}`, {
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

  return Boolean(sedes.centro && sedes.norte && contactId && conversationId);
}

async function main() {
  if (!(await seccionPreparacion())) return;
  // Cada tarea de la 070 agrega aquí su `await seccionX();`, en orden.
}

try {
  await main();
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await browser.close();
}

console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures ? 1 : 0);
