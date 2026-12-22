/**
 * Self-test E2E de comportamiento — 072 (M3): la bandeja cuando Meta no contesta.
 * Guion: tests/e2e/us-meta-lenta.md
 *
 * Con el número del hilo «colgado» en el wa-mock (tarda 20 s en contestar,
 * más que el límite de 15 s del CRM), comprueba que:
 *  - «escribiendo…» (`/api/bot/typing`) contesta `ok:false` en menos de 7 s;
 *  - un envío desde la bandeja termina con 503 `meta_unavailable` y el aviso
 *    «Meta no respondió a tiempo…», sin dejar el hilo tomado;
 *  - la pantalla muestra ese aviso en un `role="alert"`;
 *  - cuando Meta vuelve, el envío sale en segundos.
 *
 * Uso: node --env-file=.env scripts/e2e-meta-lenta.mjs
 *      (en la 072: node --env-file=.env.e2e-072 scripts/e2e-meta-lenta.mjs)
 * Requiere: app local viva con WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL →
 * wa-mock, BOT_API_KEY, BD local migrada y Playwright
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-072-LENTA";
const LINA = { telefono: "573000720011", nombre: "Lina Lenta" };
const RUN = Date.now().toString(36);
const MENSAJE = "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";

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
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "es-CO",
  extraHTTPHeaders: { "x-forwarded-for": `10.72.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
});
const req = ctx.request;

/** Como `api` de e2e-recordatorios, con 60 s de espera: un envío colgado tarda hasta 31 s. */
async function api(path, opts = {}) {
  const res = await req.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { origin: BASE, "content-type": "application/json", ...opts.headers },
    data: opts.body,
    failOnStatusCode: false,
    timeout: 60000,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

/** Tomar el hilo choca con el reparto en segundo plano (`version_obsoleta`): se relee y se repite. */
async function asumir(conversationId) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asumir", version: hilo?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}

/**
 * Una corrida anterior dejó el hilo tomado (IA en pausa) y «escribiendo…» contestaría `ai_paused` sin
 * llamar a Meta: se devuelve a la IA para que M3.4 mida lo que dice medir. Con el hilo ya libre, no hace nada.
 */
async function devolverALaIA(conversationId) {
  const hilo = async () =>
    ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
  for (let intento = 0; intento < 8; intento++) {
    const actual = await hilo();
    if (actual && actual.aiEnabled && !actual.handoffAt) return true;
    const r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "devolver_ia", version: actual?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  const final = await hilo();
  return Boolean(final?.aiEnabled && !final?.handoffAt);
}

const colgar = (ids) => api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: ids } });
/** Lo que tarda y lo que responde. */
async function medir(promesa) {
  const t0 = Date.now();
  const r = await promesa;
  return { ms: Date.now() - t0, status: r.status, json: r.json };
}
let conv = null;
const enviar = (texto) => api(`/api/conversations/${conv.id}/messages`, { method: "POST", body: { text: texto } });
const enElOutbox = async (texto) =>
  ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.body?.text?.body === texto).length;

let pagina = null;
try {
  console.log("== 072: Meta no contesta (la bandeja) ==");

  // 1. Entrar.
  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { ...credenciales, name: "Operador E2E" },
  });
  if (su.status >= 400) su = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  ok("registro o login del propietario", su.status < 400, `status=${su.status}`);

  // 2. Preparar.
  ok("el wa-mock no tiene números colgados al empezar", (await colgar([])).status === 200);
  const wa = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-072-LENTA", phoneNumberId: PN, token: "tok-072-lenta" },
  });
  ok("WhatsApp conectado contra el wa-mock", wa.status === 200, `status=${wa.status}`);
  const entrante = await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from: LINA.telefono, name: LINA.nombre, text: `hola ${RUN}` },
  });
  ok("Lina escribe por el wa-mock", entrante.status === 200, `status=${entrante.status}`);
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.name === LINA.nombre) ?? null;
    return conv;
  });
  ok("queda guardada la conversación de Lina", Boolean(conv));

  if (conv) {
    ok("el hilo de Lina arranca con la IA activa", await devolverALaIA(conv.id));

    // 3. M3.4 «escribiendo…», antes de tomar el hilo (al tomarlo, la IA se pausa
    // y la ruta contestaría `ai_paused` sin llamar a Meta).
    const escribiendo = () =>
      fetch(`${BASE}/api/bot/typing`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": process.env.BOT_API_KEY },
        body: JSON.stringify({ conversationId: conv.id }),
        signal: AbortSignal.timeout(30000),
      });
    // Primero con Meta respondiendo: la primera llamada hace que `next dev` compile la
    // ruta (unos 2 s), y M3.4 debe medir la espera a Meta, no la compilación.
    const previa = await escribiendo();
    const jsonPrevio = await previa.json().catch(() => null);
    ok(
      "con Meta respondiendo, «escribiendo…» contesta ok:true",
      previa.status === 200 && jsonPrevio?.ok === true,
      `status=${previa.status} ${JSON.stringify(jsonPrevio)}`
    );
    await colgar([PN]);
    const t = Date.now();
    const res = await escribiendo();
    const json = await res.json().catch(() => null);
    const msEscribiendo = Date.now() - t;
    ok(
      "M3.4 «escribiendo…» con Meta colgado contesta ok:false en menos de 7 s",
      res.status === 200 && json?.ok === false && json?.reason === "meta_error" && msEscribiendo < 7000,
      `status=${res.status} ${JSON.stringify(json)} ${msEscribiendo} ms`
    );
    await colgar([]);

    // 4. Tomar el hilo.
    const toma = await asumir(conv.id);
    ok("el propietario toma el hilo de Lina", toma.status === 200, `status=${toma.status}`);

    // 5. Control.
    const control = await medir(enviar(`control ${RUN}`));
    ok("con Meta respondiendo, un envío sale en menos de 5 s", control.status === 200 && control.ms < 5000,
      `status=${control.status} ${control.ms} ms`);

    // 6. M3.1 y M3.2.
    await colgar([PN]);
    const [uno, dos] = await Promise.all([medir(enviar(`uno ${RUN}`)), medir(enviar(`dos ${RUN}`))]);
    const [primero, segundo] = uno.ms <= dos.ms ? [uno, dos] : [dos, uno];
    ok(
      "M3.1 el primero que termina: 503 meta_unavailable con el aviso, en menos de 20 s",
      primero.status === 503 &&
        primero.json?.error?.code === "meta_unavailable" &&
        primero.json?.error?.message === MENSAJE &&
        primero.ms < 20000,
      `status=${primero.status} ${JSON.stringify(primero.json)} ${primero.ms} ms`
    );
    ok(
      "M3.2 el hilo queda libre: el segundo también termina, en menos de 40 s",
      segundo.status === 503 && segundo.ms < 40000,
      `status=${segundo.status} ${segundo.ms} ms`
    );
    ok(
      "los dos llegaron a Meta: pudieron haber salido",
      (await enElOutbox(`uno ${RUN}`)) === 1 && (await enElOutbox(`dos ${RUN}`)) === 1
    );

    // 7. M3.3 en la pantalla, con Meta todavía colgado.
    pagina = await ctx.newPage();
    await pagina.goto(`${BASE}/inbox?contact=${conv.contact.id}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    const campo = pagina.getByPlaceholder("Escribe una respuesta");
    await campo.waitFor({ state: "visible", timeout: 60000 });
    await campo.fill(`pantalla ${RUN}`);
    await pagina.getByRole("button", { name: "Enviar", exact: true }).click();
    ok(
      "M3.3 la bandeja muestra el aviso en un role=alert",
      await pagina
        .getByRole("alert")
        .filter({ hasText: MENSAJE })
        .first()
        .waitFor({ timeout: 40000 })
        .then(() => true, () => false)
    );

    // 8. M3.2, cuando Meta vuelve.
    await colgar([]);
    const devuelta = await medir(enviar(`de vuelta ${RUN}`));
    ok(
      "M3.2 con Meta de vuelta, el envío sale en menos de 5 s",
      devuelta.status === 200 && devuelta.ms < 5000 && (await enElOutbox(`de vuelta ${RUN}`)) === 1,
      `status=${devuelta.status} ${devuelta.ms} ms`
    );
  }
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await colgar([]).catch(() => {});
  if (pagina) await pagina.close().catch(() => {});
  await browser.close();
}

// 9. Resumen.
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures === 0 ? 0 : 1);
