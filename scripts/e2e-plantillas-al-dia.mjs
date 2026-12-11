/**
 * Self-test E2E de comportamiento — 073, Plantillas al día: el texto que Meta
 * aprobó llega al CRM (guion tests/e2e/us-plantillas-al-dia.md).
 *
 * Reproduce el caso de Oral 10: una plantilla se edita «en el Administrador de
 * WhatsApp» (aquí, el panel simulado del wa-mock) y el CRM seguía mostrando el
 * texto viejo. «Actualizar desde Meta» ahora trae también el texto.
 *
 * Uso: node --env-file=.env scripts/e2e-plantillas-al-dia.mjs
 *      (pnpm test:e2e:plantillas-al-dia)
 * Requiere: app local viva con AGENDA=on, WA_MOCK_ENABLED=true,
 * META_GRAPH_BASE_URL → wa-mock, BD migrada y Playwright
 * (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";

// Vacía el wa-mock y guarda credenciales del canal: nunca contra una instancia real.
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || process.env.WA_MOCK_ENABLED !== "true") {
  console.log("  ✗ este guion solo corre contra una app local con WA_MOCK_ENABLED=true");
  process.exit(1);
}

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

/** Una IP distinta por corrida: el límite de inicios de sesión (10 cada 10 min) es por IP. */
const t = Date.now();
const IP = `10.73.${Math.floor(t / 256) % 256}.${t % 256}`;
let cookie = "";

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      "x-forwarded-for": IP,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (setCookie.length) {
    cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  }
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}

const stamp = Date.now().toString(36);
const WABA = `WABA-073-${stamp}`;
const NAME = `aviso_073_${stamp}`;
const LANG = "es";
const EMAIL = "e2e@vocero.test";
const PASSWORD = "password-e2e-123";

const CUERPO_1 = "Hola {{1}}, tu cita quedó cancelada.";
const CUERPO_2 = "Hola {{1}},\n\nTu cita quedó cancelada.";
const CUERPO_3 = "Hola {{1}}, tu cita del {{2}} quedó cancelada.";
const CUERPO_4 = "Hola {{1}}, tu cita del {{2}} a las {{3}} quedó cancelada.";

/** Cambia (o aprueba) la plantilla en el «panel de Meta» del mock, sin webhook. */
const enMeta = (extra = {}) =>
  api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: JSON.stringify({ wabaId: WABA, name: NAME, language: LANG, event: "APPROVED", notify: false, ...extra }),
  });
const sync = async () => (await api("/api/templates/sync", { method: "POST" })).json;
const mia = async () => ((await api("/api/templates")).json?.templates ?? []).find((x) => x.name === NAME);
const esMia = (x) => x.name === NAME;

async function main() {
  console.log("== Preparación: operador, mock limpio y conexión ==");
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, name: "Operador E2E" }),
  });
  if (!su.res.ok) {
    su = await api("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
  }
  ok("registro o login del operador", su.res.ok, JSON.stringify(su.json));

  const limpio = await api("/api/dev/wa-mock/outbox", { method: "DELETE" });
  ok("el wa-mock empieza limpio", limpio.res.ok);

  const conexion = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: JSON.stringify({ wabaId: WABA, phoneNumberId: `PN-073-${stamp}`, token: "tok-073", messagingAccountId: "" }),
  });
  ok("la conexión de WhatsApp se guarda", conexion.res.ok, JSON.stringify(conexion.json));

  console.log("== 1. Crear la plantilla y aprobarla en Meta ==");
  const crear = await api("/api/templates", {
    method: "POST",
    body: JSON.stringify({ name: NAME, language: LANG, category: "UTILITY", body: CUERPO_1, examples: ["Ana"] }),
  });
  ok("la plantilla se crea", crear.res.ok, JSON.stringify(crear.json));
  const aprobada = await enMeta();
  ok("el mock la aprueba", aprobada.res.ok);
  const s1 = await sync();
  ok("el primer sync actualiza al menos una fila", (s1?.updated ?? 0) >= 1, JSON.stringify(s1));
  ok("el estado solo no cuenta como texto nuevo", Array.isArray(s1?.textos) && !s1.textos.some(esMia), JSON.stringify(s1?.textos));
  ok("la fila queda aprobada", (await mia())?.status === "approved");

  console.log("== 2. Cambiar el texto en Meta (AC1) ==");
  await enMeta({ body: CUERPO_2 });
  const s2 = await sync();
  const t2 = s2?.textos?.find(esMia);
  ok(
    "el sync reporta el texto nuevo con 1 → 1 variables",
    t2?.language === LANG && t2?.variablesAntes === 1 && t2?.variablesAhora === 1,
    JSON.stringify(s2)
  );
  ok("el CRM muestra el cuerpo de Meta, byte a byte", (await mia())?.body === CUERPO_2, JSON.stringify((await mia())?.body));
  const rec = await api("/api/calendar/recordatorios");
  const deRec = rec.json?.plantillas?.find(esMia);
  ok("la vista previa de Recordatorios lee el cuerpo nuevo", deRec?.body === CUERPO_2, `status ${rec.res.status} ${JSON.stringify(deRec)}`);

  console.log("== 3. Sin cambios en Meta (AC5) ==");
  const s3 = await sync();
  ok("el segundo sync responde updated 0 y textos vacío", s3?.updated === 0 && Array.isArray(s3?.textos) && s3.textos.length === 0, JSON.stringify(s3));

  console.log("== 4. De una a dos variables ==");
  await enMeta({ body: CUERPO_3 });
  const s4 = await sync();
  const t4 = s4?.textos?.find(esMia);
  ok("el sync reporta 1 → 2 variables", t4?.variablesAntes === 1 && t4?.variablesAhora === 2, JSON.stringify(s4));
  ok("el CRM guarda el cuerpo de dos variables", (await mia())?.body === CUERPO_3);

  console.log("== 5. Un texto que Vocero no sabría enviar no pisa al bueno (AC3) ==");
  await enMeta({ body: "Hola {{1}} y {{3}}" });
  const s5 = await sync();
  ok("no entra en textos", !s5?.textos?.some(esMia), JSON.stringify(s5));
  ok("el cuerpo del CRM no cambia", (await mia())?.body === CUERPO_3);
  await enMeta({ body: CUERPO_3 });
  await sync();

  console.log("== 6. En el navegador: Ajustes → Plantillas ==");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      extraHTTPHeaders: { "x-forwarded-for": IP },
    });
    const login = await ctx.request.post(`${BASE}/api/auth/sign-in/email`, {
      headers: { origin: BASE },
      data: { email: EMAIL, password: PASSWORD },
    });
    ok("el navegador inicia sesión", login.ok());
    const page = await ctx.newPage();
    // `networkidle` no sirve aquí: el SSE de la app mantiene una conexión abierta para siempre.
    // En su lugar se cuentan los sync en vuelo: la pantalla sincroniza en silencio al montarse
    // (y en desarrollo puede hacerlo dos veces) y hay que dejarla terminar antes de tocar Meta.
    let enVuelo = 0;
    let terminados = 0;
    const esSync = (r) => r.url().endsWith("/api/templates/sync");
    page.on("request", (r) => esSync(r) && enVuelo++);
    page.on("requestfinished", (r) => esSync(r) && (enVuelo--, terminados++));
    page.on("requestfailed", (r) => esSync(r) && (enVuelo--, terminados++));
    await page.goto(`${BASE}/settings/templates`);
    // La lista pinta el cuerpo de dos variables (el que dejó el paso 4).
    const lista = page.locator("li", { hasText: NAME });
    await lista.getByText(CUERPO_3, { exact: true }).waitFor({ timeout: 30000 });
    ok("la lista muestra el cuerpo de dos variables", true);
    for (let quieto = 0; quieto < 4; ) {
      await new Promise((r) => setTimeout(r, 250));
      quieto = enVuelo === 0 && terminados > 0 ? quieto + 1 : 0;
    }
    ok("el sync silencioso del montaje terminó", terminados >= 1 && enVuelo === 0);

    const boton = page.getByRole("button", { name: "Actualizar desde Meta" });
    ok("el botón se llama «Actualizar desde Meta»", (await boton.count()) === 1);
    ok(
      "su title dice que trae el estado y el texto",
      (await boton.getAttribute("title")) === "Trae de Meta el estado y el texto de cada plantilla"
    );
    ok("ya no existe «Actualizar estado»", (await page.getByRole("button", { name: "Actualizar estado" }).count()) === 0);

    // Recién ahora, Meta cambia a tres variables.
    await enMeta({ body: CUERPO_4 });
    await boton.click();
    await page.getByText(new RegExp(`Texto nuevo de Meta: .*${NAME}`)).waitFor({ timeout: 30000 });
    ok("el mensaje nombra la plantilla con texto nuevo", true);
    await page.getByText(new RegExp(`${NAME}.*pasó de 2 a 3 variables`)).waitFor({ timeout: 30000 });
    ok("el aviso ámbar dice que pasó de 2 a 3 variables", true);
    const aviso = page.getByRole("status").filter({ hasText: "pasó de 2 a 3 variables" });
    ok("el aviso lleva la ruta a Recordatorios y avisos", ((await aviso.textContent()) ?? "").includes("Ajustes → Agenda → Recordatorios y avisos"));
    await lista.getByText(CUERPO_4, { exact: true }).waitFor({ timeout: 30000 });
    ok("la lista muestra el cuerpo de tres variables", true);
    ok("y el servidor también lo tiene", (await mia())?.body === CUERPO_4);
    await ctx.close();
  } catch (err) {
    ok("el recorrido del navegador termina sin error", false, String(err?.message ?? err).split("\n")[0]);
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (err) {
  failures++;
  console.log(`  ✗ el guion se cayó — ${String(err?.message ?? err).split("\n")[0]}`);
}
console.log(`\n${checks - failures}/${checks} comprobaciones`);
process.exit(failures ? 1 : 0);
