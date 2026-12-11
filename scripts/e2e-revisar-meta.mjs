/**
 * Self-test E2E de comportamiento — 074, «Revisar la conexión con Meta»
 * (guion tests/e2e/us-revisar-meta.md).
 *
 * Reproduce, contra el wa-mock, el caso de Oral 10 de antes del arreglo: la
 * cuenta del WABA ID sin plantillas y bloqueada por el método de pago
 * (141006), una cuenta ajena que sí las tiene, el número limitado y con el
 * nombre rechazado. Comprueba los veredictos, que nada de lo que sale lleva un
 * secreto, que revisar NO cambia nada en Meta, los fallos y cuelgues, el
 * límite de 6 por minuto y la tarjeta en el navegador.
 *
 * Uso: PLAYWRIGHT_CHROMIUM_EXECUTABLE=<headless shell> \
 *        node --env-file=.env scripts/e2e-revisar-meta.mjs
 * Requiere: app corriendo con WA_MOCK_ENABLED=true y META_GRAPH_BASE_URL al
 * wa-mock, BD migrada. El límite de la ruta es de 6 revisiones por minuto por
 * organización: entre dos corridas, esperar 60 s.
 *
 * NUNCA imprime el verify token, el token ni una URL de webhook: `ok()` solo
 * recibe la etiqueta, y toda comprobación con el verify token va como
 * `VERIFY && !texto.includes(VERIFY)`.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const VERIFY = process.env.META_WEBHOOK_VERIFY_TOKEN ?? "";

let failures = 0;
let checks = 0;
function ok(label, cond) {
  checks++;
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.log(`  ✗ ${label}`);
  }
}

// Las frases de TEXTOS (src/lib/revisar-meta.ts). Un .mjs no importa TypeScript:
// si cambias una allí, cámbiala aquí también.
const FRASE_ENTRANTES_OK = "Los mensajes de este número llegan a este CRM.";
const FRASE_ENVIOS_BLOQUEADO =
  "Meta bloquea los mensajes que inicia el negocio (plantillas, recordatorios, avisos). Mira el error.";
const FRASE_PLANTILLAS_FALTAN =
  "A una cuenta le faltan plantillas del CRM. Si Meta las busca ahí, esos envíos fallan con #132001.";

const stamp = Date.now().toString();
const PN = `PN-074-${stamp}`;
const WABA = `9${stamp}01`;
const EXTRA = `9${stamp}03`;
const AVISO = `aviso_074_${stamp}`;

// Las dos respuestas del caso de Oral 10 (health_status por dentro), con los IDs cambiados.
const SALUD_BLOQUEADA = {
  can_send_message: "BLOCKED",
  entities: [
    {
      entity_type: "WABA",
      id: "900000000000001",
      can_send_message: "BLOCKED",
      errors: [
        {
          error_code: 141006,
          error_description:
            "There is an error with the payment method. This will block business initiated conversations.",
          possible_solution:
            "There was an error with your payment method. Please add a new payment method to the account.",
        },
      ],
    },
    { entity_type: "BUSINESS", id: "900000000000002", can_send_message: "AVAILABLE" },
    { entity_type: "APP", id: "900000000000003", can_send_message: "AVAILABLE" },
  ],
};
const SALUD_LIMITADA = {
  can_send_message: "LIMITED",
  entities: [
    {
      entity_type: "PHONE_NUMBER",
      id: "900000000000004",
      can_send_message: "LIMITED",
      can_receive_call_sip: "BLOCKED",
      errors: [
        {
          error_code: 138024,
          error_description: "WhatsApp Business calling cannot use SIP because it is not enabled",
          possible_solution: "Configure SIP using {PHONE_NUMBER_ID}/settings API",
        },
      ],
      additional_info: [
        "Your display name has not been approved yet. Your message limit will increase after the display name is approved.",
      ],
    },
    { entity_type: "WABA", id: "900000000000005", can_send_message: "AVAILABLE" },
  ],
};

// Una IP distinta por corrida: el límite de inicios de sesión es por IP.
const a = Math.floor(Date.now() / 1000) % 250;
const b = Date.now() % 250;
const IP = `10.74.${a}.${b}`;

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
});
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 1600 },
  locale: "es",
  extraHTTPHeaders: { "x-forwarded-for": IP },
});
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
const req = ctx.request;

async function api(path, opts = {}) {
  const res = await req.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { origin: BASE, "content-type": "application/json", "x-forwarded-for": IP },
    data: opts.body,
    failOnStatusCode: false,
  });
  let json = null;
  let text = "";
  try {
    text = await res.text();
    json = text ? JSON.parse(text) : null;
  } catch {
    /* sin cuerpo JSON */
  }
  return { status: res.status(), json, text };
}
const sembrar = (body) => api("/api/dev/wa-mock/revisar", { method: "POST", body });
const revisar = (cuenta) =>
  api(`/api/settings/whatsapp/revisar${cuenta ? `?cuenta=${cuenta}` : ""}`);
const sinSecretos = (texto) =>
  !texto.includes("/api/webhooks/") && VERIFY !== "" && !texto.includes(VERIFY);

async function main() {
  console.log("== Preparación (no cuenta como revisión) ==");
  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let login = await req.post(`${BASE}/api/auth/sign-in/email`, {
    headers: { origin: BASE },
    data: credenciales,
    failOnStatusCode: false,
  });
  if (!login.ok()) {
    login = await req.post(`${BASE}/api/auth/sign-up/email`, {
      headers: { origin: BASE },
      data: { ...credenciales, name: "Operador E2E" },
      failOnStatusCode: false,
    });
  }
  ok("inicio de sesión del operador", login.ok());

  ok("el mock arranca limpio", (await api("/api/dev/wa-mock/outbox", { method: "DELETE" })).status === 200);

  const conexion = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: WABA, phoneNumberId: PN, token: "tok-074", messagingAccountId: "" },
  });
  ok("conexión guardada (el override del número queda en este CRM)", conexion.status === 200);

  const creada = await api("/api/templates", {
    method: "POST",
    body: {
      name: AVISO,
      language: "es",
      category: "UTILITY",
      body: "Hola {{1}}, tu cita quedó cancelada.",
      examples: ["Ana"],
    },
  });
  ok("plantilla del CRM creada", creada.status === 201 || creada.status === 200);
  await api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: { wabaId: WABA, name: AVISO, language: "es", event: "APPROVED", notify: false },
  });
  const sync = await api("/api/templates/sync", { method: "POST" });
  ok("la plantilla quedó aprobada en el CRM", sync.status === 200);

  const siembra = await sembrar({
    salud: { [WABA]: SALUD_BLOQUEADA, [PN]: SALUD_LIMITADA },
    nombres: { [PN]: { name_status: "DECLINED", verified_name: "Clínica Ejemplo" } },
    plantillasPorCuenta: { [WABA]: [] },
    infoCuentas: { [EXTRA]: { name: "Cuenta ajena", currency: "COP" } },
    suscripciones: { [EXTRA]: { overrideCallbackUri: null } },
  });
  ok("caso de Oral 10 sembrado en el mock", siembra.status === 200 && siembra.json?.ok === true);

  // Fotos para AC13: no se imprimen (la de webhooks lleva el verify token).
  const fotoWebhooks = (await api("/api/dev/wa-mock/webhooks")).text;
  const fotoExtra = (await api(`/api/dev/wa-mock/graph/v25.0/${EXTRA}/message_templates`)).text;

  const page = await ctx.newPage();
  const alCargar = [];
  page.on("request", (q) => {
    if (q.url().includes("/api/settings/whatsapp/revisar")) alCargar.push(q.url());
  });
  await page.goto(`${BASE}/settings/whatsapp`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.getByText("Revisar la conexión con Meta").first().waitFor({ timeout: 60_000 });
  ok("la tarjeta no revisa sola al abrir la pantalla", alCargar.length === 0);

  const t0 = Date.now();

  console.log("\n== Revisión 1: el caso de Oral 10 (AC1, AC4, AC5, AC6, AC8, AC9, AC12, AC13) ==");
  const r1 = await revisar(EXTRA);
  if (r1.status === 429) {
    console.log("Hubo revisiones en el último minuto: espera 60 s y vuelve a correr el guion");
    process.exit(1);
  }
  ok("responde 200", r1.status === 200);
  const d1 = r1.json;
  ok("«Mensajes que entran»: ok (AC1)", d1?.veredicto?.entrantes?.tipo === "ok");
  ok("«Envíos»: bloqueado (AC4)", d1?.veredicto?.envios === "bloqueado");
  ok("«Plantillas»: faltan (AC6)", d1?.veredicto?.plantillas === "faltan");
  const cuentaWaba = d1?.cuentas?.find((c) => c.papel === "whatsapp");
  const cuentaExtra = d1?.cuentas?.find((c) => c.papel === "extra");
  ok(
    "a la cuenta del WABA ID le falta la plantilla del CRM",
    Boolean(cuentaWaba?.plantillas?.valor?.faltan?.some((f) => f.name === AVISO && f.language === "es"))
  );
  ok("hay una cuenta «extra» con su salud y sus plantillas (AC8)", Boolean(cuentaExtra?.salud?.ok && cuentaExtra?.plantillas?.ok));
  ok(
    "a la cuenta extra no le falta la plantilla del CRM",
    cuentaExtra?.plantillas?.valor?.faltan?.every((f) => f.name !== AVISO) === true
  );
  ok(
    "el 141006 trae su explicación en español (AC4)",
    Boolean(cuentaWaba?.salud?.valor?.errores?.some((e) => e.codigo === 141006 && e.explicacion))
  );
  ok(
    "el 138024 va en «llamadas» y no en «errores» (AC5)",
    d1?.numero?.salud?.valor?.llamadas?.some((e) => e.codigo === 138024) === true &&
      !d1?.numero?.salud?.valor?.errores?.some((e) => e.codigo === 138024)
  );
  ok("el número está limitado y trae el aviso del nombre (AC5)", d1?.numero?.salud?.valor?.puedeEnviar === "LIMITED" && d1?.numero?.salud?.valor?.avisos?.length > 0);
  ok("el nombre para mostrar está DECLINED (AC9)", d1?.numero?.nombre?.valor?.estado === "DECLINED");
  ok("la respuesta no trae /api/webhooks/ ni el verify token (AC3)", sinSecretos(r1.text));

  const despuesWebhooks = (await api("/api/dev/wa-mock/webhooks")).text;
  const despuesExtra = (await api(`/api/dev/wa-mock/graph/v25.0/${EXTRA}/message_templates`)).text;
  ok("revisar no cambió suscripciones ni overrides en Meta (AC13)", despuesWebhooks === fotoWebhooks);
  ok("revisar no cambió las plantillas de la cuenta extra (AC13)", despuesExtra === fotoExtra);

  console.log("\n== Revisión 2: el número manda a otro host (AC3) ==");
  await sembrar({ overridesDeNumero: { [PN]: "https://otro.ejemplo/hook/SECRETO123" } });
  const r2 = await revisar();
  ok("«Mensajes que entran»: otro_destino con solo el host", r2.json?.veredicto?.entrantes?.tipo === "otro_destino" && r2.json?.veredicto?.entrantes?.host === "otro.ejemplo");
  ok("la respuesta no trae el secreto de esa URL", !r2.text.includes("SECRETO123") && sinSecretos(r2.text));

  console.log("\n== Revisión 3: ninguna app suscrita (AC2) ==");
  await sembrar({ overridesDeNumero: { [PN]: null }, suscripciones: { [WABA]: null } });
  const r3 = await revisar();
  ok("«Mensajes que entran»: sin_suscripcion", r3.json?.veredicto?.entrantes?.tipo === "sin_suscripcion");

  console.log("\n== Revisión 4: una cuenta responde 500 (AC10) ==");
  await sembrar({ fallan: [WABA] });
  const r4 = await revisar();
  const waba4 = r4.json?.cuentas?.find((c) => c.papel === "whatsapp");
  ok("responde 200 aunque falle una cuenta", r4.status === 200);
  ok(
    "las cuatro lecturas de esa cuenta traen su error",
    [waba4?.info, waba4?.suscripciones, waba4?.salud, waba4?.plantillas].every((l) => l?.ok === false)
  );
  ok("la salud del número se leyó igual", r4.json?.numero?.salud?.ok === true);

  console.log("\n== Revisión 5: Meta se cuelga con el número (AC10) ==");
  await sembrar({ fallan: [], colgadas: [PN] });
  const inicio5 = Date.now();
  const r5 = await revisar();
  const tardo = Date.now() - inicio5;
  ok("responde 200 en menos de 12 s", r5.status === 200 && tardo < 12_000);
  ok(
    "el override, la salud y el nombre del número dicen «Meta no respondió.»",
    [r5.json?.numero?.override, r5.json?.numero?.salud, r5.json?.numero?.nombre].every(
      (l) => l?.ok === false && l?.error === "Meta no respondió."
    )
  );
  await sembrar({ colgadas: [] });

  console.log("\n== Revisión 6: la tarjeta en el navegador (AC12, AC14) ==");
  await sembrar({ suscripciones: { [WABA]: { overrideCallbackUri: null } } });
  const reg = await api("/api/settings/webhook", { method: "POST" });
  ok("el override del número vuelve a este CRM", reg.status === 200);

  await page.getByLabel("Otra cuenta (opcional)").fill(EXTRA);
  await page.getByRole("button", { name: "Revisar ahora" }).click();
  const timeout = 30_000;
  const region = (nombre) => page.getByRole("region", { name: nombre });
  let pintado = true;
  try {
    await region("Mensajes que entran").getByText(FRASE_ENTRANTES_OK).waitFor({ timeout });
    await region("Envíos").getByText(FRASE_ENVIOS_BLOQUEADO).waitFor({ timeout });
    await region("Plantillas").getByText(FRASE_PLANTILLAS_FALTAN).waitFor({ timeout });
    await region("Nombre para mostrar").getByText("Rechazado", { exact: true }).waitFor({ timeout });
  } catch {
    pintado = false;
  }
  ok("los cuatro bloques pintan el caso de Oral 10 en una sola revisión", pintado);

  await page.getByRole("button", { name: "Copiar informe" }).click();
  const informe = await page.evaluate(() => navigator.clipboard.readText());
  ok("el informe copiado tiene su título y la cuenta extra", informe.includes("Revisión de la conexión con Meta") && informe.includes("Otra cuenta"));
  ok("el informe no lleva http, /api/webhooks/ ni el verify token (AC12)", !informe.includes("http") && sinSecretos(informe));

  console.log("\n== Revisión 7: el límite de 6 por minuto (AC11) ==");
  if (Date.now() - t0 > 55_000) {
    console.log("El guion tardó más de un minuto: el 429 ya no es comprobable");
    ok("el 429 sigue siendo comprobable (el guion cabe en un minuto)", false);
  } else {
    const r7 = await revisar();
    ok("la 7.ª revisión en un minuto responde 429", r7.status === 429);
  }
}

try {
  await main();
} catch (err) {
  failures++;
  console.log(`  ✗ el guion se cayó: ${err instanceof Error ? err.message.split("\n")[0] : "error"}`);
} finally {
  // Limpieza: vacía lo sembrado por la 074 y cierra el navegador.
  await api("/api/dev/wa-mock/revisar", { method: "DELETE" }).catch(() => {});
  await browser.close().catch(() => {});
}

console.log(`\n${failures ? "HAY FALLOS" : "TODO VERDE"} — ${checks - failures}/${checks} comprobaciones`);
process.exit(failures ? 1 : 0);
