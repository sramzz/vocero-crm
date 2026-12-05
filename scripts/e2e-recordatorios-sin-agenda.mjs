/**
 * Self-test E2E — 070 Q01: con la agenda apagada, la feature no existe.
 * Guion: tests/e2e/us-recordatorios.md («Con la agenda apagada»).
 *
 * Necesita la app levantada SIN agenda. La variable del proceso manda sobre
 * `.env` (Next no la pisa), así que no hay que tocar ese archivo:
 *
 *   AGENDA=off pnpm dev --port 3270 > /tmp/sin-agenda.log 2>&1 &
 *   DEV_LOG=/tmp/sin-agenda.log pnpm test:e2e:recordatorios:sin-agenda
 *
 * `DEV_LOG` es el log de ese servidor: ahí se comprueba que el barrido de
 * recordatorios no arrancó. Al terminar, reinicia la app como siempre.
 * Con la agenda encendida, lo mismo lo cubre `pnpm test:e2e:recordatorios`.
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const DEV_LOG = process.env.DEV_LOG;
const PN = "PN-E2E-070";
const CORRIDA = Date.now();
/** Teléfono sintético. */
const PACIENTE = { telefono: "573000000077", nombre: "Paciente Sin Agenda" };

// Guarda las credenciales del canal: nunca contra una instancia real.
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
async function until(fn, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    try {
      if (await fn()) return true;
    } catch {
      /* reintenta */
    }
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
}

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "es-CO",
  // El límite de intentos de acceso es por IP: cada corrida lleva la suya.
  extraHTTPHeaders: { "x-forwarded-for": `10.77.${Math.floor(CORRIDA / 256) % 256}.${CORRIDA % 256}` },
});

async function api(path, opts = {}) {
  const res = await ctx.request.fetch(`${BASE}${path}`, {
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
const cerebro = (path) => api(path, { headers: { "x-api-key": process.env.BOT_API_KEY ?? "" } });
const respondio = (r) => `status=${r.status} ${JSON.stringify(r.json)}`;

async function main() {
  console.log("== 070: con la agenda apagada ==");
  const marca = `/api/health?sin-agenda=${CORRIDA}`;
  const salud = await api(marca);
  ok("la app responde y corre sin agenda", salud.status === 200 && salud.json?.features?.agenda === false, respondio(salud));
  if (salud.json?.features?.agenda !== false) {
    console.log("  (levántala con AGENDA=off, como dice la cabecera de este guion)");
    return;
  }

  console.log("-- El barrido no arranca");
  ok("DEV_LOG apunta al log del servidor", Boolean(DEV_LOG));
  if (DEV_LOG) {
    // La petición marcada prueba que el log es el de este servidor y no uno viejo.
    const delServidor = await until(() => readFileSync(DEV_LOG, "utf8").includes(marca), 15000);
    const log = delServidor ? readFileSync(DEV_LOG, "utf8") : "";
    ok("el log es el de este arranque, con su instrumentación", log.includes("/instrumentation"), log.slice(0, 400));
    ok("sin la línea «[boot] recordatorios de cita»", delServidor && !log.includes("[boot] recordatorios de cita"));
  }

  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let sesion = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  if (sesion.status >= 400) {
    sesion = await api("/api/auth/sign-up/email", { method: "POST", body: { ...credenciales, name: "Operador E2E" } });
  }
  ok("registro o login del propietario", sesion.status < 400, `status=${sesion.status}`);
  if (sesion.status >= 400) return;

  console.log("-- Las rutas nuevas no existen");
  const leer = await api("/api/calendar/recordatorios");
  ok("GET /api/calendar/recordatorios ⇒ 404", leer.status === 404, respondio(leer));
  const guardar = await api("/api/calendar/recordatorios", { method: "PUT", body: { activos: false } });
  ok("PUT /api/calendar/recordatorios ⇒ 404", guardar.status === 404, respondio(guardar));
  const barrer = await api("/api/dev/recordatorios/barrer", { method: "POST", body: { ahora: new Date().toISOString() } });
  ok("POST /api/dev/recordatorios/barrer ⇒ 404", barrer.status === 404, respondio(barrer));

  console.log("-- En la pantalla no aparece");
  const pagina = await ctx.newPage();
  try {
    await pagina.goto(`${BASE}/settings/whatsapp`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const ajustes = pagina.getByRole("navigation", { name: "Ajustes" });
    await ajustes.getByRole("link", { name: "WhatsApp" }).waitFor({ timeout: 90000 });
    ok("Ajustes no ofrece «Agenda»", (await ajustes.getByRole("link", { name: "Agenda", exact: true }).count()) === 0,
      await ajustes.innerText());
    const agenda = await pagina.goto(`${BASE}/settings/calendar`, { waitUntil: "domcontentloaded", timeout: 90000 });
    ok("Ajustes → Agenda responde 404 y no trae la tarjeta de recordatorios",
      agenda?.status() === 404 && (await pagina.getByText("Recordatorios y avisos").count()) === 0,
      `status=${agenda?.status()}`);

    const wa = await api("/api/settings/whatsapp", {
      method: "PUT",
      body: { wabaId: "WABA-E2E-070", phoneNumberId: PN, token: "tok-e2e" },
    });
    const texto = `Hola, tengo una pregunta (${CORRIDA})`;
    await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: PN, from: PACIENTE.telefono, name: PACIENTE.nombre, text: texto,
        waMessageId: `wamid.e2e.070.sin-agenda.${CORRIDA}` },
    });
    let hilo = null;
    const llego = wa.status === 200 && (await until(async () => {
      hilo = ((await api("/api/conversations")).json?.conversations ?? [])
        .find((c) => c.contact?.phone === PACIENTE.telefono) ?? null;
      return hilo;
    }));
    ok("entra un paciente por el wa-mock", llego, `wa=${wa.status}`);
    if (!llego) return;

    await pagina.goto(`${BASE}/inbox?contact=${hilo.contact.id}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const ia = pagina.getByText("IA en esta conversación");
    const conPanel = await until(async () => {
      if (await ia.isVisible()) return true;
      await pagina.getByRole("button", { name: "Mostrar detalles" }).click({ timeout: 2000 });
      return false;
    }, 90000);
    ok("el panel del contacto no ofrece «No enviar recordatorios»",
      conPanel && (await pagina.getByText("No enviar recordatorios").count()) === 0, `panel=${conPanel}`);

    console.log("-- El cerebro no oye hablar de recordatorios");
    const perfil = await cerebro("/api/bot/profile");
    ok("GET /api/bot/profile no trae `agenda`",
      perfil.status === 200 && Boolean(perfil.json?.profile) && !("agenda" in perfil.json), respondio(perfil));
    const contexto = await cerebro(`/api/bot/context?conversationId=${hilo.id}`);
    ok("GET /api/bot/context no trae `contact.sinRecordatorios`",
      contexto.status === 200 && contexto.json?.contact?.id === hilo.contact.id && !("sinRecordatorios" in contexto.json.contact),
      respondio(contexto));
  } finally {
    await pagina.close();
  }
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
