/**
 * Self-test E2E de comportamiento — 072 (P1, P2): la ficha atada al contacto.
 * Guion: tests/e2e/us-panel-contacto.md
 *
 * Con dos contactos que comparten la clave «alergia» en su ficha, comprueba en
 * la pantalla que, al cambiar de contacto:
 *  - mientras se lee el nuevo, la ficha dice «Cargando la ficha…» y no enseña
 *    ni deja agregar nada (P1.1);
 *  - el borrador a medias del anterior no pasa al nuevo ni sale ningún PATCH (P1.2);
 *  - la lectura tardía del anterior no se pinta sobre el nuevo (P1.3);
 *  - si la lectura falla, la ficha lo dice y no se puede agregar (P2.1);
 *  - si guardar las notas falla, el motivo sale en un `role="alert"` (P2.2).
 * Lo mismo, en el cajón del trato del tablero (P1.4, P2.1).
 *
 * Uso: node --env-file=.env scripts/e2e-panel-contacto.mjs
 *      (en la 072: node --env-file=.env.e2e-072 scripts/e2e-panel-contacto.mjs)
 * Requiere: app local viva con WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL →
 * wa-mock, BD local migrada y Playwright (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
 * Se puede repetir sobre la misma base: las fichas se devuelven a su estado
 * inicial antes de empezar.
 */
import { chromium } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const PN = "PN-072-PANEL";
const ANA = { telefono: "573000720001", nombre: "Ana Panel", ficha: { alergia: "penicilina" } };
const BETO = { telefono: "573000720002", nombre: "Beto Panel", ficha: { alergia: "ninguna", presupuesto: "200" } };
const RUN = Date.now().toString(36);
const CARGANDO = "Cargando la ficha…";
const NO_LEIDA = "No pudimos leer la ficha. Recarga la página para verla y editarla.";

// Escribe en la base y en los ajustes de WhatsApp: nunca contra una instancia real.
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

/** Como `api` de e2e-recordatorios, con 60 s de espera. */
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

const seVe = (locator, ms = 30000) => locator.first().waitFor({ timeout: ms }).then(() => true, () => false);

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
/** Entrega lo que el servidor contestó al interceptar, no lo que conteste al soltar. */
const loLeidoAlPedir = async (route) => {
  const leida = await route.fetch();
  return () => route.fulfill({ response: leida });
};

/** Pasa al hilo de ese contacto desde la lista, sin recargar la página. */
const elegirHilo = (pagina, nombre) =>
  pagina.getByRole("listitem").getByRole("button").filter({ hasText: nombre }).first().click();

const fichaDe = async (id) => (await api(`/api/contacts/${id}`)).json?.contact?.ficha ?? null;
const region = (donde) => donde.getByRole("region", { name: "Ficha" });
const textoDe = (locator) => locator.innerText().catch(() => "");
/** Dos fichas son la misma si tienen las mismas claves y valores, en cualquier orden. */
const mismaFicha = (a, b) =>
  JSON.stringify(Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y))) ===
  JSON.stringify(Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y)));

/** Abre la bandeja en ese contacto con el panel a la vista; devuelve la región de la ficha. */
async function abrirPanel(pagina, contactId) {
  await pagina.goto(`${BASE}/inbox?contact=${contactId}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const aLaVista = region(pagina);
  const listo = await until(async () => {
    if (await aLaVista.isVisible()) return true;
    // A pantalla ancha el panel recuerda si alguien lo cerró.
    await pagina.getByRole("button", { name: "Mostrar detalles" }).click({ timeout: 2000 });
    return false;
  }, 90000);
  if (!listo) throw new Error("no se pudo abrir la ficha en el panel del contacto");
  return aLaVista;
}

const ana = { ...ANA, contactId: null };
const beto = { ...BETO, contactId: null };
const rutaDeAna = (url) => url.pathname === `/api/contacts/${ana.contactId}`;
/** La lectura de Ana falla con 500; todo lo demás sigue su camino. */
const lecturaDeAnaFalla = (route) =>
  route.request().method() === "GET" ? route.fulfill({ status: 500, body: "{}" }) : route.continue();

let pagina = null;
try {
  console.log("== 072: la ficha atada al contacto (panel y notas) ==");

  // Entrar.
  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { ...credenciales, name: "Operador E2E" },
  });
  if (su.status >= 400) su = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  ok("registro o login del propietario", su.status < 400, `status=${su.status}`);

  // Preparar.
  const wa = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-072-PANEL", phoneNumberId: PN, token: "tok-072-panel" },
  });
  ok("WhatsApp conectado contra el wa-mock", wa.status === 200, `status=${wa.status}`);
  for (const p of [ana, beto]) {
    const entrante = await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: PN, from: p.telefono, name: p.nombre, text: "hola" },
    });
    ok(`${p.nombre} escribe por el wa-mock`, entrante.status === 200, `status=${entrante.status}`);
  }
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    for (const p of [ana, beto]) p.contactId = convs.find((c) => c.contact?.name === p.nombre)?.contact?.id ?? null;
    return ana.contactId && beto.contactId;
  });
  ok("quedan guardadas las conversaciones de Ana y de Beto", Boolean(ana.contactId && beto.contactId));

  if (ana.contactId && beto.contactId) {
    // Las fichas arrancan siempre iguales, también en una segunda corrida: lo que sobre se borra.
    for (const p of [ana, beto]) {
      const actual = (await fichaDe(p.contactId)) ?? {};
      const parche = { ...p.ficha };
      for (const clave of Object.keys(actual)) if (!(clave in p.ficha)) parche[clave] = null;
      const r = await api(`/api/contacts/${p.contactId}`, { method: "PATCH", body: { ficha: parche } });
      ok(`la ficha de ${p.nombre} se guarda`, r.status === 200, `status=${r.status}`);
    }
    const leads = await Promise.all([ana, beto].map(async (p) => (await api(`/api/contacts/${p.contactId}`)).json?.lead?.id));
    ok("los dos contactos nacen con lead", leads.every(Boolean), JSON.stringify(leads));
    ok(
      "las dos fichas quedan como se sembraron",
      mismaFicha(await fichaDe(ana.contactId), ana.ficha) && mismaFicha(await fichaDe(beto.contactId), beto.ficha)
    );

    pagina = await ctx.newPage();
    const parches = [];
    pagina.on("request", (r) => {
      if (r.method() !== "PATCH" || !/^\/api\/contacts\//.test(new URL(r.url()).pathname)) return;
      if ("ficha" in (r.postDataJSON() ?? {})) parches.push(new URL(r.url()).pathname);
    });

    // 1 · Cargando y borrador (P1.1, P1.2).
    console.log("-- Al cambiar de contacto: cargando y borrador");
    const fichaAna = await abrirPanel(pagina, ana.contactId);
    await seVe(fichaAna.getByText("penicilina"));
    await region(pagina).getByRole("button", { name: "Editar Alergia" }).first().click();
    await region(pagina).getByLabel("Valor de Alergia").fill("amoxicilina");
    const lecturaDeBeto = await retenerDeContacto(pagina, beto.contactId, "GET", loLeidoAlPedir);
    await elegirHilo(pagina, beto.nombre);
    await lecturaDeBeto.interceptada();
    const mientrasCarga = await textoDe(region(pagina));
    const agregarMientras = await region(pagina).getByRole("button", { name: "Agregar" }).count();
    ok(
      "P1.1 mientras carga Beto, la ficha dice «Cargando la ficha…» sin datos de Ana ni «Agregar»",
      mientrasCarga.includes(CARGANDO) && !mientrasCarga.includes("penicilina") && agregarMientras === 0,
      `agregar=${agregarMientras} texto=${JSON.stringify(mientrasCarga)}`
    );
    lecturaDeBeto.soltar();
    await seVe(region(pagina).getByText("ninguna"));
    await lecturaDeBeto.quitar();
    const borradorEnBeto = await region(pagina).getByLabel("Valor de Alergia").count();
    const fichaAnaTrasCambiar = await fichaDe(ana.contactId);
    const fichaBetoTrasCambiar = await fichaDe(beto.contactId);
    ok(
      "P1.2 el borrador de Ana no pasa a Beto y no sale ningún PATCH",
      borradorEnBeto === 0 &&
        parches.length === 0 &&
        mismaFicha(fichaAnaTrasCambiar, ana.ficha) &&
        mismaFicha(fichaBetoTrasCambiar, beto.ficha),
      `borrador=${borradorEnBeto} parches=${JSON.stringify(parches)} ana=${JSON.stringify(fichaAnaTrasCambiar)} beto=${JSON.stringify(fichaBetoTrasCambiar)}`
    );

    // 2 · Lectura tardía (P1.3). Con Beto a la vista.
    console.log("-- Una lectura tardía del contacto anterior");
    const lecturaTardiaDeAna = await retenerDeContacto(pagina, ana.contactId, "GET", loLeidoAlPedir);
    await elegirHilo(pagina, ana.nombre);
    await lecturaTardiaDeAna.interceptada();
    await elegirHilo(pagina, beto.nombre);
    await seVe(region(pagina).getByText("ninguna"));
    lecturaTardiaDeAna.soltar();
    // No hay condición que esperar: se deja pasar el tiempo en que la respuesta tardía podría pintarse.
    await sleep(1500);
    await lecturaTardiaDeAna.quitar();
    const tardia = await textoDe(region(pagina));
    ok(
      "P1.3 la lectura tardía de Ana no se pinta sobre Beto",
      tardia.includes("ninguna") && !tardia.includes("penicilina"),
      JSON.stringify(tardia)
    );

    // 3 · Lectura que falla (P2.1, panel).
    console.log("-- Una lectura que falla");
    await pagina.route(rutaDeAna, lecturaDeAnaFalla);
    await elegirHilo(pagina, ana.nombre);
    await seVe(region(pagina).getByText(NO_LEIDA));
    const sinLeer = await textoDe(region(pagina));
    const agregarSinLeer = await region(pagina).getByRole("button", { name: "Agregar" }).count();
    ok(
      "P2.1 si la lectura falla, la ficha lo dice y no se puede agregar",
      sinLeer.includes(NO_LEIDA) && !sinLeer.includes("Todavía vacía") && agregarSinLeer === 0,
      `agregar=${agregarSinLeer} texto=${JSON.stringify(sinLeer)}`
    );
    await pagina.unroute(rutaDeAna, lecturaDeAnaFalla);

    // 4 · Notas que no se guardan (P2.2, regresión de c94ac3a).
    console.log("-- Notas que no se guardan");
    const fichaParaNotas = await abrirPanel(pagina, ana.contactId);
    // Con la ficha leída, el panel ya trae también las notas: si no, la lectura pisaría lo escrito.
    await seVe(fichaParaNotas.getByText("penicilina"));
    const campoNotas = pagina.locator('textarea[placeholder^="Lo fijo del cliente"]');
    await campoNotas.waitFor({ state: "visible", timeout: 30000 });
    await campoNotas.fill(`nota 072 ${RUN}`);
    const esPatchDeAna = (url) => url.pathname === `/api/contacts/${ana.contactId}`;
    const patchFalla = (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "prueba", message: "Sin conexión con el servidor (prueba 072)" } }),
          })
        : route.continue();
    await pagina.route(esPatchDeAna, patchFalla);
    const guardarNotas = pagina.getByRole("button", { name: "Guardar notas del contacto" });
    await guardarNotas.click();
    const avisoDeNotas = pagina.getByRole("alert").filter({ hasText: "Sin conexión con el servidor (prueba 072)" });
    ok("P2.2 si guardar las notas falla, el motivo sale en un role=alert", await seVe(avisoDeNotas, 15000));
    await pagina.unroute(esPatchDeAna, patchFalla);
    // Al hacer clic, el panel borra el aviso antes de guardar: «ya no está» se cumple enseguida, así que
    // se espera la respuesta del PATCH antes de leer las notas.
    const [respuesta] = await Promise.all([
      pagina.waitForResponse((x) => x.request().method() === "PATCH" && esPatchDeAna(new URL(x.url())), {
        timeout: 15000,
      }),
      guardarNotas.click(),
    ]);
    const notasGuardadas = (await api(`/api/contacts/${ana.contactId}`)).json?.contact?.notes ?? null;
    ok(
      "P2.2 y desaparece al guardar bien",
      respuesta.status() === 200 && (await avisoDeNotas.count()) === 0 && notasGuardadas === `nota 072 ${RUN}`,
      `status=${respuesta.status()} alertas=${await avisoDeNotas.count()} notas=${JSON.stringify(notasGuardadas)}`
    );

    // 5 · Cajón del trato (P1.4, P2.1 del cajón).
    console.log("-- El cajón del trato");
    await pagina.goto(`${BASE}/pipeline`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await pagina.getByRole("button", { name: `Abrir el trato de ${ana.nombre}` }).click();
    const cajonAna = pagina.getByRole("dialog", { name: `Trato de ${ana.nombre}` });
    await seVe(region(cajonAna).getByText("penicilina"));
    const lecturaDeBetoEnCajon = await retenerDeContacto(pagina, beto.contactId, "GET", loLeidoAlPedir);
    // El cajón abierto tapa el tablero: se llega al trato de Beto con el teclado.
    await pagina.getByRole("button", { name: `Abrir el trato de ${beto.nombre}` }).focus();
    await pagina.keyboard.press("Enter");
    await lecturaDeBetoEnCajon.interceptada();
    const cajonBeto = pagina.getByRole("dialog", { name: `Trato de ${beto.nombre}` });
    await seVe(region(cajonBeto));
    const cajonCargando = await textoDe(region(cajonBeto));
    const agregarEnCajon = await region(cajonBeto).getByRole("button", { name: "Agregar" }).count();
    ok(
      "P1.4 el cajón de Beto dice «Cargando la ficha…» y no muestra la de Ana",
      cajonCargando.includes(CARGANDO) && !cajonCargando.includes("penicilina") && agregarEnCajon === 0,
      `agregar=${agregarEnCajon} texto=${JSON.stringify(cajonCargando)}`
    );
    lecturaDeBetoEnCajon.soltar();
    await seVe(region(cajonBeto).getByText("ninguna"));
    await lecturaDeBetoEnCajon.quitar();
    // Lectura que falla en el cajón.
    await pagina.route(rutaDeAna, lecturaDeAnaFalla);
    await pagina.getByRole("button", { name: `Abrir el trato de ${ana.nombre}` }).focus();
    await pagina.keyboard.press("Enter");
    await seVe(region(cajonAna).getByText(NO_LEIDA));
    const cajonSinLeer = await textoDe(region(cajonAna));
    ok("P2.1 en el cajón, si la lectura falla, la ficha lo dice", cajonSinLeer.includes(NO_LEIDA), JSON.stringify(cajonSinLeer));
    await pagina.unroute(rutaDeAna, lecturaDeAnaFalla);
  }
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  if (pagina) await pagina.close().catch(() => {});
  await browser.close();
}

// Resumen.
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures === 0 ? 0 : 1);
