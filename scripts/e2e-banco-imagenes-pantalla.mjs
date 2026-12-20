/**
 * Self-test E2E de comportamiento — 076: el banco de imágenes en la pantalla Agente (con navegador).
 * Guion: tests/e2e/us-banco-imagenes-pantalla.md · plan § 12.3
 *
 * Con Playwright, como lo haría una persona en `/agent` y en la bandeja, comprueba que:
 *  - se crea, edita, pausa y borra un álbum (con su confirmación) y un nombre repetido se rechaza con su motivo (B1, B6);
 *  - un operador no ve la pantalla ni las rutas del banco (P7);
 *  - la subida pide la casilla de permiso, sube varias a la vez o arrastrando, y dice por qué rechaza cada una (B2, B3);
 *  - el pie se guarda al salir del campo, el orden cambia y se conserva, y borrar una imagen pide confirmación (B4–B6);
 *  - la herramienta «Enviar imágenes» se enciende desde la misma pantalla (E5.4) y a 390 px no hay desplazamiento (P8);
 *  - una imagen enviada por el agente se ve en la bandeja y sigue viéndose si se borra del banco (E4.1, B6.2).
 *
 * Uso: node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes-pantalla.mjs
 * Requiere: app local viva con WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL → wa-mock, BOT_API_KEY, MEDIA_DIR,
 * una BD local migrada y Playwright (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional). Se puede repetir sobre la misma base.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const PN = "PN-076-BANCO";
const RUN = Date.now().toString(36);
const D = String(Date.now() % 100000).padStart(5, "0");
/** Un teléfono por persona y por corrida (12 dígitos, Colombia): ninguna corrida hereda los envíos de otra. */
const tel = (n) => `57300${D}${String(n).padStart(2, "0")}`;
// El PNG de 1×1 (70 bytes) que ya usa el quickstart.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = Buffer.from(PNG_B64, "base64");
const HTML = Buffer.from("<html><script>alert(1)</script></html>");
/** 5 MB + 1 byte que empieza como PNG: el navegador lo descarta por tamaño. */
const GRANDE = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)]);

// Guarda las credenciales del canal, vacía el mock y escribe en la base: nunca contra una instancia real.
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || process.env.WA_MOCK_ENABLED !== "true" || !local(process.env.DATABASE_URL ?? "http://sin-base")) {
  console.log("  FAIL este guion solo corre contra una app y una base locales con WA_MOCK_ENABLED=true");
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });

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

const xff = (red) => `10.${red}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: "es-CO",
  extraHTTPHeaders: { "x-forwarded-for": xff(77) },
});
const req = ctx.request;

/** Como `api` de e2e-meta-lenta (60 s de espera; JSON); comparte la sesión con la página. */
async function api(path, opts = {}, contexto = req) {
  const res = await contexto.fetch(`${BASE}${path}`, {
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

/** Sube bytes crudos a un álbum. */
async function subir(albumId, bytes, { tipo = "image/png", autorizo = true } = {}) {
  const res = await req.fetch(
    `${BASE}/api/agent/imagenes/albumes/${albumId}/imagenes${autorizo ? "?autorizo=1" : ""}`,
    {
      method: "POST",
      headers: { origin: BASE, "content-type": tipo },
      data: bytes,
      failOnStatusCode: false,
      timeout: 60000,
    },
  );
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

/** Lo que hace un cerebro: con la llave, sin sesión. */
async function bot(ruta, cuerpo, { llave = BOT_KEY } = {}) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}${ruta}`, {
    method: cuerpo === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(llave ? { "x-api-key": llave } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(60000),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, ms: Date.now() - t0 };
}
const enviarImagenes = (conversationId, albumId, cantidad) =>
  bot("/api/bot/images", { conversationId, albumId, ...(cantidad === undefined ? {} : { cantidad }) });
const albumes = async () => (await api("/api/agent/imagenes")).json?.albumes ?? [];
const albumDe = async (nombre) => (await albumes()).find((a) => a.nombre === nombre);
/** Escribe por el wa-mock y devuelve la conversación (por el nombre del contacto). */
async function conversacionDe(nombre, telefono) {
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from: telefono, name: nombre, text: `hola ${RUN}` },
  });
  let conv = null;
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.name === nombre) ?? null;
    return conv;
  });
  return conv;
}

/** Si un hilo quedó tomado (IA en pausa), el envío del cerebro contestaría `ai_paused`: se devuelve a la IA. */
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

let pagina = null;
let paginaOperador = null;
let ctxOperador = null;

/** Un DataTransfer como el del sistema, con un `File` por cada `{ nombre, b64, tipo }`. */
const datos = (archivos) =>
  pagina.evaluateHandle((lista) => {
    const dt = new DataTransfer();
    for (const { nombre, b64, tipo } of lista) {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bytes], nombre, { type: tipo }));
    }
    return dt;
  }, archivos);
/** Suelta archivos sobre `destino`: `dragenter`, `dragover` y `drop`. */
const soltar = async (destino, archivos) => {
  const dt = await datos(archivos);
  await destino.dispatchEvent("dragenter", { dataTransfer: dt });
  await destino.dispatchEvent("dragover", { dataTransfer: dt });
  await destino.dispatchEvent("drop", { dataTransfer: dt });
  await dt.dispose();
};

const seccion = () => pagina.getByRole("region", { name: "Imágenes", exact: true });
const album = (nombre) => pagina.getByRole("region", { name: `Álbum ${nombre}`, exact: true });
const rejilla = (nombre) => album(nombre).getByRole("list", { name: "Imágenes del álbum" }).getByRole("listitem");
const pie = (nombre, n) => album(nombre).getByLabel(`Pie de la imagen ${n}`, { exact: true });
/**
 * Responde la próxima confirmación (`window.confirm`) y guarda su texto; se llama ANTES del clic y,
 * tras el clic, `await esperar()` espera la confirmación como mucho `ms`: si no sale ninguna, quita su
 * escucha (para que no atrape la de otro paso) y `texto()` se queda en «» — la comprobación falla con
 * su línea FAIL normal en vez de tumbar el guion.
 */
function confirmar(aceptar, ms = 5000) {
  let texto = "";
  let terminar;
  const visto = new Promise((resolver) => (terminar = resolver));
  const manejador = async (dialogo) => {
    clearTimeout(reloj);
    texto = dialogo.message();
    try {
      if (aceptar) await dialogo.accept();
      else await dialogo.dismiss();
    } catch {
      /* ya la había resuelto otra escucha */
    }
    terminar(true);
  };
  const reloj = setTimeout(() => {
    pagina.off("dialog", manejador);
    terminar(false);
  }, ms);
  pagina.once("dialog", manejador);
  return { texto: () => texto, esperar: () => visto };
}
/** Espera la respuesta de esa ruta mientras hace la acción (como P2.2 de la 072). */
const conRespuesta = (metodo, prefijo, accion) =>
  Promise.all([
    pagina.waitForResponse((x) => x.request().method() === metodo && new URL(x.url()).pathname.startsWith(prefijo), {
      timeout: 30000,
    }),
    accion(),
  ]).then(([res]) => res);
const anchoSobrante = () => pagina.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const cargo = (img) => img.evaluate((el) => el.complete && el.naturalWidth > 0);
/** Las miniaturas y las burbujas llevan `loading="lazy"`: fuera de la vista no cargan nunca. */
const cargada = async (img) => {
  await img.scrollIntoViewIfNeeded();
  return until(() => cargo(img), 15000);
};
/** ¿El texto de la región contiene `texto`? (esperando a que aparezca, hasta 15 s). */
const contiene = (locator, texto) => until(async () => ((await locator.textContent()) ?? "").includes(texto), 15000);

const A = {
  nombre: "Diseño de sonrisa",
  cuando: "Cuando pregunten por resultados o por el antes y después",
};

try {
  console.log("== 076: el banco de imágenes en la pantalla ==");

  // Preparación (plan § 12.1).
  // 1. Entrar.
  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { ...credenciales, name: "Operador E2E" },
  });
  if (su.status >= 400) su = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  ok("registro o login del propietario", su.status < 400, `status=${su.status}`);

  // 2. El wa-mock sin números colgados.
  ok("el wa-mock no tiene números colgados al empezar", (await colgar([])).status === 200);

  // 3. WhatsApp contra el wa-mock.
  const wa = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-076-BANCO", phoneNumberId: PN, token: "tok-076-banco" },
  });
  ok("WhatsApp conectado contra el wa-mock", wa.status === 200, `status=${wa.status}`);

  // 4. El perfil del agente existe y el interruptor queda apagado (el guion hace de cerebro).
  const preset0 = await api("/api/agent/profile/preset", { method: "POST", body: { role: "calificador" } });
  const apagado = await api("/api/agent/profile", { method: "PUT", body: { enabled: false } });
  ok(
    "el perfil del agente existe y el interruptor queda apagado",
    preset0.status === 200 && apagado.status === 200,
    `preset=${preset0.status} put=${apagado.status}`,
  );

  // 5. Sin restos de corridas anteriores.
  for (const a of await albumes()) await api(`/api/agent/imagenes/albumes/${a.id}`, { method: "DELETE" });
  await sql`DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`;
  ok("no quedan álbumes de una corrida anterior", (await albumes()).length === 0);

  pagina = await ctx.newPage();
  await pagina.goto(`${BASE}/agent`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await seccion().waitFor({ state: "visible", timeout: 60000 });

  // ------------------------------------------------------------------------------------------
  // 1 · Álbumes [B1, B6.1, B6.3, P7, P8]
  console.log("\n-- 1 · Álbumes --");

  // 1. Sin álbumes.
  ok(
    "P8.1 sin álbumes, la sección lo dice",
    await contiene(seccion(), "Aún no hay álbumes"),
    (await seccion().textContent())?.slice(0, 200),
  );

  // 2. Crear.
  await seccion().getByRole("button", { name: "Nuevo álbum" }).click();
  const dialogo = pagina.getByRole("dialog", { name: "Nuevo álbum" });
  await dialogo.getByLabel("Nombre", { exact: true }).fill(A.nombre);
  await dialogo.getByLabel("Cuándo enviarlas", { exact: true }).fill(A.cuando);
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await album(A.nombre).waitFor({ state: "visible", timeout: 30000 });
  const creado = await albumDe(A.nombre);
  ok(
    "B1.1 desde la pantalla se crea un álbum con nombre y «Cuándo enviarlas»",
    (await contiene(album(A.nombre), A.cuando)) && (await contiene(album(A.nombre), "0 imágenes")) && creado?.cuando === A.cuando,
    JSON.stringify(creado),
  );

  // 3. Un nombre repetido (sin acentos mayúsculos: en un Postgres de locale `C`, `lower('DISEÑO')` deja la Ñ).
  await seccion().getByRole("button", { name: "Nuevo álbum" }).click();
  await dialogo.getByLabel("Nombre", { exact: true }).fill("DISEño DE SONRISA");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  const alertaDuplicado = dialogo.getByRole("alert").filter({ hasText: "Ya hay un álbum con ese nombre" });
  const sigueAbierto = await alertaDuplicado.waitFor({ state: "visible", timeout: 30000 }).then(() => true, () => false);
  ok(
    "B1.2 un nombre repetido se rechaza con su motivo, sin cerrar el diálogo",
    sigueAbierto && (await dialogo.isVisible()),
  );
  await pagina.keyboard.press("Escape");
  ok(
    "P8.2 Esc cierra el diálogo y el foco vuelve a «Nuevo álbum»",
    (await until(async () => !(await dialogo.isVisible()), 10000)) &&
      (await until(() => pagina.evaluate(() => Boolean(document.activeElement?.textContent?.includes("Nuevo álbum"))), 10000)),
  );

  // 4. Editar «Cuándo enviarlas».
  const cuando2 = `Cuando pidan fotos ${RUN}`;
  await album(A.nombre).getByRole("button", { name: "Editar", exact: true }).click();
  const dialogoEditar = pagina.getByRole("dialog", { name: "Editar álbum" });
  await dialogoEditar.getByLabel("Cuándo enviarlas", { exact: true }).fill(cuando2);
  await dialogoEditar.getByRole("button", { name: "Guardar" }).click();
  ok(
    "B1.1 «Editar» cambia «Cuándo enviarlas»",
    (await contiene(album(A.nombre), cuando2)) && (await until(async () => (await albumDe(A.nombre))?.cuando === cuando2, 10000)),
    JSON.stringify(await albumDe(A.nombre)),
  );

  // 5. Pausar y reanudar.
  const interruptor = () => album(A.nombre).getByRole("switch", { name: "Enviar", exact: true });
  await conRespuesta("PATCH", "/api/agent/imagenes/albumes/", () => interruptor().click());
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await album(A.nombre).waitFor({ state: "visible", timeout: 60000 });
  ok(
    "B6.1 el interruptor «Enviar» pausa el álbum y sigue en pausa al recargar",
    (await interruptor().getAttribute("aria-checked")) === "false" && (await albumDe(A.nombre))?.activo === false,
  );
  await conRespuesta("PATCH", "/api/agent/imagenes/albumes/", () => interruptor().click());
  ok(
    "B6.1 y lo reanuda",
    (await until(async () => (await interruptor().getAttribute("aria-checked")) === "true", 10000)) &&
      (await albumDe(A.nombre))?.activo === true,
  );

  // 6. El operador no tiene la pantalla.
  const rParaBorrar = await api("/api/agent/imagenes/albumes", { method: "POST", body: { nombre: "Para borrar" } });
  const albParaBorrar = rParaBorrar.json?.album;
  const imgParaBorrar = (await subir(albParaBorrar?.id, PNG)).json?.imagen;
  await subir(albParaBorrar?.id, PNG);
  const operador = { name: "Operador 076", email: "operador076@vocero.test", password: "password-e2e-076" };
  const rEquipo = await api("/api/settings/team", { method: "POST", body: operador });
  ctxOperador = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "es-CO",
    extraHTTPHeaders: { "x-forwarded-for": xff(77) },
  });
  const entra = await api(
    "/api/auth/sign-in/email",
    { method: "POST", body: { email: operador.email, password: operador.password } },
    ctxOperador.request,
  );
  paginaOperador = await ctxOperador.newPage();
  const rutaAgente = await paginaOperador.goto(`${BASE}/agent`, { waitUntil: "domcontentloaded", timeout: 90000 });
  ok(
    "P7.1 un operador no tiene la pantalla Agente: /agent → 404",
    (rEquipo.status === 201 || rEquipo.status === 409) && entra.status < 400 && rutaAgente?.status() === 404,
    `equipo=${rEquipo.status} entra=${entra.status} agent=${rutaAgente?.status()}`,
  );
  const opGet = await api("/api/agent/imagenes", {}, ctxOperador.request);
  const opPost = await api("/api/agent/imagenes/albumes", { method: "POST", body: { nombre: "Del operador" } }, ctxOperador.request);
  const opArchivo = await api(`/api/agent/imagenes/${imgParaBorrar?.id}/archivo`, {}, ctxOperador.request);
  ok(
    "P7.2 al operador, las rutas del banco le responden 403",
    opGet.status === 403 && opPost.status === 403 && opArchivo.status === 403,
    `get=${opGet.status} post=${opPost.status} archivo=${opArchivo.status}`,
  );
  await ctxOperador.close();
  ctxOperador = null;
  paginaOperador = null;

  // 7. Borrar un álbum, con su confirmación.
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await album("Para borrar").waitFor({ state: "visible", timeout: 60000 });
  const noBorrar = confirmar(false);
  await album("Para borrar").getByRole("button", { name: "Borrar álbum" }).click();
  await noBorrar.esperar();
  ok(
    "B6.3 al cancelar la confirmación, el álbum sigue",
    noBorrar.texto() === "Se borran sus 2 imágenes. Las ya enviadas siguen en sus chats." &&
      (await album("Para borrar").isVisible()) &&
      Boolean(await albumDe("Para borrar")),
    noBorrar.texto(),
  );
  const siBorrar = confirmar(true);
  await conRespuesta("DELETE", "/api/agent/imagenes/albumes/", () =>
    album("Para borrar").getByRole("button", { name: "Borrar álbum" }).click(),
  );
  await siBorrar.esperar();
  ok(
    "B6.3 al confirmar, el álbum y sus imágenes desaparecen",
    siBorrar.texto() === "Se borran sus 2 imágenes. Las ya enviadas siguen en sus chats." &&
      (await album("Para borrar").waitFor({ state: "detached", timeout: 15000 }).then(() => true, () => false)) &&
      !(await albumDe("Para borrar")),
  );

  // ------------------------------------------------------------------------------------------
  // 2 · Subida [B2, B3]
  console.log("\n-- 2 · Subida --");
  // El escucha va DESPUÉS de recargar y de ver el álbum: uno puesto antes atrapa peticiones de la página anterior.
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await album(A.nombre).waitFor({ state: "visible", timeout: 60000 });
  const posts = [];
  pagina.on(
    "request",
    (r) =>
      r.method() === "POST" &&
      /\/api\/agent\/imagenes\/albumes\/[^/]+\/imagenes/.test(new URL(r.url()).pathname) &&
      posts.push(r.url()),
  );
  const botonSubir = () => album(A.nombre).getByRole("button", { name: "Subir imágenes" });

  // 1. Sin la casilla, el botón está deshabilitado.
  ok("B3.1 sin la casilla, «Subir imágenes» está deshabilitado", await botonSubir().isDisabled());

  // 2. Soltar sin la casilla avisa y no sube nada.
  await soltar(album(A.nombre), [{ nombre: "suelta.png", b64: PNG_B64, tipo: "image/png" }]);
  const avisoPermiso = await album(A.nombre)
    .getByRole("alert")
    .filter({ hasText: "Marca primero que tienes permiso para compartirlas." })
    .waitFor({ state: "visible", timeout: 15000 })
    .then(() => true, () => false);
  await sleep(1000); // aquí sí: se comprueba que algo NO pasa
  ok("B3.1 sin la casilla, soltar avisa y no sube nada", avisoPermiso && posts.length === 0, `posts=${posts.length}`);

  // 3. Con la casilla, el botón se habilita.
  await album(A.nombre)
    .getByRole("checkbox", { name: "Tengo permiso para compartir estas imágenes con clientes" })
    .check();
  ok("B3.1 con la casilla, el botón se habilita", await until(async () => !(await botonSubir().isDisabled()), 10000));

  // 4. Elegir varias a la vez: las válidas suben, las otras dicen por qué.
  await album(A.nombre)
    .locator('input[type="file"]')
    .setInputFiles([
      { name: "caso1.png", mimeType: "image/png", buffer: PNG },
      { name: "falsa.png", mimeType: "image/png", buffer: HTML },
      { name: "caso2.png", mimeType: "image/png", buffer: PNG },
      { name: "grande.png", mimeType: "image/png", buffer: GRANDE },
      { name: "caso3.png", mimeType: "image/png", buffer: PNG },
    ]);
  await album(A.nombre).getByText("3 imágenes", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  ok(
    "B2.1 elegir varias a la vez sube las válidas",
    (await albumDe(A.nombre))?.imagenes?.length === 3,
    `imágenes=${(await albumDe(A.nombre))?.imagenes?.length}`,
  );
  const rechazadas = album(A.nombre).getByRole("list", { name: "Imágenes rechazadas" }).getByRole("listitem");
  await until(async () => (await rechazadas.count()) === 2, 15000);
  const lineas = await rechazadas.allTextContents();
  ok(
    "B2.5 cada rechazada dice por qué",
    lineas.length === 2 &&
      lineas.some((l) => l.includes("falsa.png — Formato no admitido")) &&
      lineas.some((l) => l.includes("grande.png — La imagen pasa del límite de 5 MB")),
    JSON.stringify(lineas),
  );
  ok("B2.4 la de más de 5 MB se descarta en el navegador, sin subirla", posts.length === 4, `posts=${posts.length}`);

  // 5. Arrastrar una imagen a la tarjeta.
  await soltar(album(A.nombre), [{ nombre: "caso4.png", b64: PNG_B64, tipo: "image/png" }]);
  await album(A.nombre).getByText("4 imágenes", { exact: true }).waitFor({ state: "visible", timeout: 30000 });
  ok(
    "B2.2 arrastrar una imagen a la tarjeta la sube",
    (await albumDe(A.nombre))?.imagenes?.length === 4,
    `imágenes=${(await albumDe(A.nombre))?.imagenes?.length}`,
  );

  // 6. Con 30 imágenes, subir se deshabilita.
  const rTreinta = await api("/api/agent/imagenes/albumes", { method: "POST", body: { nombre: "Treinta" } });
  for (let n = 0; n < 30; n++) await subir(rTreinta.json?.album?.id, PNG);
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await album("Treinta").waitFor({ state: "visible", timeout: 60000 });
  await album("Treinta")
    .getByRole("checkbox", { name: "Tengo permiso para compartir estas imágenes con clientes" })
    .check();
  ok(
    "B2.6 con 30 imágenes, subir se deshabilita y dice «Llegaste a 30»",
    (await album("Treinta").getByRole("button", { name: "Subir imágenes" }).isDisabled()) &&
      (await contiene(album("Treinta"), "Llegaste a 30")),
  );
  await api(`/api/agent/imagenes/albumes/${rTreinta.json?.album?.id}`, { method: "DELETE" });

  // 7. La ayuda y las miniaturas.
  ok(
    "P8.4 la ayuda de formatos está a la vista",
    await contiene(album(A.nombre), "JPEG, PNG o WebP, hasta 5 MB. Mejor si pesan menos de 500 KB."),
  );
  const miniaturas = rejilla(A.nombre).locator("img");
  const cantidadMiniaturas = await miniaturas.count();
  let cargaron = cantidadMiniaturas === 4;
  for (let n = 0; n < cantidadMiniaturas; n++) {
    const img = miniaturas.nth(n);
    cargaron &&= ((await img.getAttribute("src")) ?? "").startsWith("/api/agent/imagenes/") && (await cargada(img));
  }
  ok("P8.5 las miniaturas cargan desde el CRM", cargaron, `miniaturas=${cantidadMiniaturas}`);

  // ------------------------------------------------------------------------------------------
  // 3 · Pie, orden y borrar [B4.1, B5.1, B6.2, E5.4, P8]
  console.log("\n-- 3 · Pie, orden y borrar --");
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await rejilla(A.nombre).first().waitFor({ state: "visible", timeout: 60000 });
  // El escucha va DESPUÉS de la recarga.
  const patches = [];
  pagina.on(
    "request",
    (r) =>
      r.method() === "PATCH" && /^\/api\/agent\/imagenes\/img_/.test(new URL(r.url()).pathname) && patches.push(r.url()),
  );

  // 1. El pie se guarda al salir del campo o con Enter.
  await conRespuesta("PATCH", "/api/agent/imagenes/img_", async () => {
    await pie(A.nombre, 1).fill("Caso 1");
    await pie(A.nombre, 1).press("Tab");
  });
  await conRespuesta("PATCH", "/api/agent/imagenes/img_", async () => {
    await pie(A.nombre, 2).fill("Caso 2");
    await pie(A.nombre, 2).press("Enter");
  });
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await rejilla(A.nombre).first().waitFor({ state: "visible", timeout: 60000 });
  ok(
    "B4.1 el pie se guarda al salir del campo o con Enter, y sigue al recargar",
    (await pie(A.nombre, 1).inputValue()) === "Caso 1" && (await pie(A.nombre, 2).inputValue()) === "Caso 2",
    `${await pie(A.nombre, 1).inputValue()} / ${await pie(A.nombre, 2).inputValue()}`,
  );

  // 2. Salir del campo sin cambiar nada no guarda nada.
  const antesDeSalir = patches.length;
  await pie(A.nombre, 1).focus();
  await pie(A.nombre, 1).press("Tab");
  await sleep(1500); // aquí sí: se comprueba que algo NO pasa
  ok("B4.1 salir sin cambiar el pie no guarda nada", patches.length === antesDeSalir, `patches=${patches.length - antesDeSalir}`);

  // 3. En los extremos, subir o bajar está deshabilitado.
  ok(
    "B5.1 en los extremos, subir o bajar está deshabilitado",
    (await rejilla(A.nombre).first().getByRole("button", { name: "Subir en el orden" }).isDisabled()) &&
      (await rejilla(A.nombre).last().getByRole("button", { name: "Bajar en el orden" }).isDisabled()),
  );

  // 4. Subir la segunda cambia el orden y se conserva.
  await conRespuesta("PATCH", "/api/agent/imagenes/img_", () =>
    rejilla(A.nombre).nth(1).getByRole("button", { name: "Subir en el orden" }).click(),
  );
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await rejilla(A.nombre).first().waitFor({ state: "visible", timeout: 60000 });
  ok(
    "B5.1 «Subir en el orden» cambia el orden y se conserva al recargar",
    (await pie(A.nombre, 1).inputValue()) === "Caso 2" && (await pie(A.nombre, 2).inputValue()) === "Caso 1",
    `${await pie(A.nombre, 1).inputValue()} / ${await pie(A.nombre, 2).inputValue()}`,
  );
  await conRespuesta("PATCH", "/api/agent/imagenes/img_", () =>
    rejilla(A.nombre).nth(1).getByRole("button", { name: "Subir en el orden" }).click(),
  );
  await until(async () => (await pie(A.nombre, 1).inputValue()) === "Caso 1", 15000);

  // 5. Borrar una imagen, con su confirmación.
  const noBorrarImagen = confirmar(false);
  await rejilla(A.nombre).last().getByRole("button", { name: "Borrar imagen" }).click();
  await noBorrarImagen.esperar();
  ok(
    "B6.2 al cancelar, la imagen sigue",
    noBorrarImagen.texto() === "Se borra del banco. Las ya enviadas siguen en sus chats." &&
      (await album(A.nombre).getByText("4 imágenes", { exact: true }).isVisible()),
    noBorrarImagen.texto(),
  );
  const siBorrarImagen = confirmar(true);
  await conRespuesta("DELETE", "/api/agent/imagenes/img_", () =>
    rejilla(A.nombre).last().getByRole("button", { name: "Borrar imagen" }).click(),
  );
  await siBorrarImagen.esperar();
  ok(
    "B6.2 al confirmar, la imagen se borra",
    (await album(A.nombre).getByText("3 imágenes", { exact: true }).waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false)) &&
      (await albumDe(A.nombre))?.imagenes?.length === 3,
  );

  // 6. La herramienta «Enviar imágenes».
  const AVISO = "El agente no las enviará hasta que enciendas «Enviar imágenes» en las herramientas de arriba.";
  await api("/api/agent/profile", { method: "PUT", body: { tools: ["ficha", "etapa", "salida"] } });
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await seccion().waitFor({ state: "visible", timeout: 60000 });
  ok("P8.6 con la herramienta apagada y alguna imagen, la sección avisa", await contiene(seccion(), AVISO));
  const herramienta = pagina.getByRole("switch", { name: "Enviar imágenes", exact: true });
  await conRespuesta("PUT", "/api/agent/profile", () => herramienta.click());
  ok(
    "E5.4 el interruptor «Enviar imágenes» la enciende y el aviso se va",
    await until(async () => !((await seccion().textContent()) ?? "").includes(AVISO), 15000),
  );
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await seccion().waitFor({ state: "visible", timeout: 60000 });
  await herramienta.waitFor({ state: "visible", timeout: 60000 });
  ok("E5.4 sigue encendida al recargar", (await herramienta.getAttribute("aria-checked")) === "true");

  // 7. A 390 px no hay desplazamiento horizontal.
  await pagina.setViewportSize({ width: 390, height: 844 });
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await seccion().waitFor({ state: "visible", timeout: 60000 });
  await album(A.nombre).waitFor({ state: "visible", timeout: 60000 });
  const sobrante = await anchoSobrante();
  ok("P8.7 a 390 px de ancho no hay desplazamiento horizontal", sobrante <= 0, `sobran ${sobrante} px`);
  await pagina.setViewportSize({ width: 1440, height: 900 });

  // ------------------------------------------------------------------------------------------
  // 4 · El hilo [E4.1, B6.2]
  console.log("\n-- 4 · El hilo --");
  const iris = await conversacionDe(`Iris 076 ${RUN}`, tel(20));
  ok("la conversación de Iris entra con la IA activa", Boolean(iris) && (await devolverALaIA(iris.id)));
  const idDiseno = (await albumDe(A.nombre))?.id;
  const rIris = await enviarImagenes(iris.id, idDiseno, 1);
  await pagina.goto(`${BASE}/inbox?contact=${iris.contact.id}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  const imgHilo = pagina.getByRole("img", { name: "Caso 1" });
  await imgHilo.waitFor({ state: "visible", timeout: 60000 });
  ok(
    "E4.1 en la bandeja, la imagen de la IA se ve, con su pie",
    await cargada(imgHilo),
    `envío: status=${rIris.status} ${JSON.stringify(rIris.json)}`,
  );
  ok("E4.1 y lleva la marca de la IA", (await pagina.getByTitle("Respuesta generada por IA").count()) >= 1);

  // Borrar la imagen del banco no rompe el chat: la bandeja tiene su propia copia.
  const borra = await api(`/api/agent/imagenes/${rIris.json?.enviadas?.[0]?.imagenId}`, { method: "DELETE" });
  await pagina.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
  await imgHilo.waitFor({ state: "visible", timeout: 60000 });
  ok("B6.2 borrar la imagen del banco no rompe el chat", borra.status === 200 && (await cargada(imgHilo)), `delete=${borra.status}`);
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await colgar([]).catch(() => {});
  await sql`DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`.catch(() => {});
  await sql.end().catch(() => {});
  if (ctxOperador) await ctxOperador.close().catch(() => {});
  if (pagina) await pagina.close().catch(() => {});
  await browser.close().catch(() => {});
}

// Resumen.
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures === 0 ? 0 : 1);
