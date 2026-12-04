/**
 * Self-test E2E de comportamiento — 069 (B01–B04): editar en Agente →
 * Knowledge base. Guion: tests/e2e/us-kb-editar.md
 *
 * Conduce la app real con Playwright:
 *  - B01: el PATCH exige permiso (403), tipo guardado (422 con campo ajeno o
 *    vacío) y conserva id, tipo y orden;
 *  - B02: «Editar» junto a la papelera, solo la pregunta, recarga con el mismo
 *    id y la respuesta intacta, UN PATCH (ni DELETE ni POST); Cancelar no
 *    escribe;
 *  - B03: el editor de bloque; con el PATCH abortado el error queda en el
 *    editor con el borrador, y al volver la red Guardar actualiza la misma
 *    fila una vez;
 *  - B04: `GET /api/bot/profile` refleja la pregunta nueva una vez y «A las 9»
 *    antes del bloque; el contador de caracteres sube; un operador no ve
 *    «Editar» y su PATCH es 403.
 *
 * Uso: node --env-file=.env scripts/e2e-kb-editar.mjs (pnpm test:e2e:kb-editar)
 * Requiere: app viva con WA_MOCK_ENABLED=true, BD migrada, BOT_API_KEY y
 * Playwright. Crea (o reutiliza) sus cuentas; con un registro público cerrado,
 * úsalo contra una base sin organización o donde ya existan.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const PASSWORD = "password-e2e-069";
const DUENO = "kb-dueno@vocero.test";
const OPERADOR = "kb-operador@vocero.test";
const P_VIEJA = "¿Abren?";
const P_NUEVA = "¿A qué hora abren?";
const RESPUESTA = "A las 9";
const BLOQUE = "Horario de prueba";
const BLOQUE_NUEVO = "Horario de prueba: lunes a viernes";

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

async function api(ctx, ruta, { method = "GET", data, headers = {} } = {}) {
  const res = await ctx.request.fetch(`${BASE}${ruta}`, {
    method,
    data,
    headers: { origin: BASE, ...headers },
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

async function entrar(ctx, email, nombre) {
  let r = await api(ctx, "/api/auth/sign-up/email", { method: "POST", data: { email, password: PASSWORD, name: nombre } });
  if (r.status !== 200) r = await api(ctx, "/api/auth/sign-in/email", { method: "POST", data: { email, password: PASSWORD } });
  return r.status === 200;
}

const bot = async (ctx) => (await api(ctx, "/api/bot/profile", { headers: { "x-api-key": BOT_KEY } })).json;
const ocurrencias = (texto, parte) => texto.split(parte).length - 1;

async function main() {
  if (!BOT_KEY) {
    console.error("Falta BOT_API_KEY en el entorno.");
    process.exit(2);
  }
  const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });
  const navegador = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  try {
    console.log("== Preparación ==");
    const dueno = await navegador.newContext({ baseURL: BASE });
    ok("el propietario entra", await entrar(dueno, DUENO, "Dueño KB"));
    const [{ organization_id: orgId }] = await sql`
      SELECT m.organization_id FROM member m JOIN "user" u ON u.id = m.user_id WHERE u.email = ${DUENO} LIMIT 1`;
    await sql`DELETE FROM kb_entry WHERE organization_id = ${orgId}`;
    const qa = await api(dueno, "/api/kb", { method: "POST", data: { kind: "qa", question: P_VIEJA, answer: RESPUESTA } });
    const bloque = await api(dueno, "/api/kb", { method: "POST", data: { kind: "block", content: BLOQUE } });
    ok("P/R y bloque creados (201)", qa.status === 201 && bloque.status === 201);
    const qaId = qa.json.entry.id;
    const bloqueId = bloque.json.entry.id;
    const tamIni = (await api(dueno, "/api/kb/size")).json.chars;

    console.log("\n== B01: el PATCH valida por tipo ==");
    const quitar = (r) => r.status;
    ok("P/R con `content`: 422", quitar(await api(dueno, `/api/kb/${qaId}`, { method: "PATCH", data: { content: "x" } })) === 422);
    ok("P/R con pregunta vacía: 422", quitar(await api(dueno, `/api/kb/${qaId}`, { method: "PATCH", data: { question: "   " } })) === 422);
    ok("P/R con cuerpo vacío: 422", quitar(await api(dueno, `/api/kb/${qaId}`, { method: "PATCH", data: {} })) === 422);
    ok("bloque con `question`: 422", quitar(await api(dueno, `/api/kb/${bloqueId}`, { method: "PATCH", data: { question: "x" } })) === 422);
    ok("bloque vacío: 422", quitar(await api(dueno, `/api/kb/${bloqueId}`, { method: "PATCH", data: { content: "" } })) === 422);
    ok("entrada inexistente: 404", quitar(await api(dueno, "/api/kb/kb_no_existe", { method: "PATCH", data: { question: "x" } })) === 404);
    const [intacta] = await sql`SELECT question, answer FROM kb_entry WHERE id = ${qaId}`;
    ok("los rechazos no escribieron nada", intacta.question === P_VIEJA && intacta.answer === RESPUESTA);
    const ra = await api(dueno, `/api/kb/${qaId}`, { method: "PATCH", data: { answer: "A las 9:30" } });
    ok(
      "cambiar solo la respuesta conserva pregunta, id y tipo",
      ra.status === 200 && ra.json.entry.question === P_VIEJA && ra.json.entry.id === qaId && ra.json.entry.kind === "qa"
    );
    await api(dueno, `/api/kb/${qaId}`, { method: "PATCH", data: { answer: RESPUESTA } });

    console.log("\n== B02: editar solo la pregunta desde la pantalla ==");
    const pagina = await dueno.newPage();
    const escrituras = [];
    pagina.on("request", (req) => {
      if (/\/api\/kb(\/|$)/.test(new URL(req.url()).pathname) && req.method() !== "GET") {
        escrituras.push(`${req.method()} ${new URL(req.url()).pathname}`);
      }
    });
    await pagina.goto("/agent");
    const fila = (id) => pagina.locator(`[data-kb-entry="${id}"], [data-kb-editor="${id}"]`);
    await fila(qaId).waitFor();
    const papelera = fila(qaId).getByRole("button", { name: "Eliminar entrada" });
    const editar = fila(qaId).getByRole("button", { name: "Editar entrada" });
    ok("«Editar» y la papelera conviven en la entrada", (await papelera.count()) === 1 && (await editar.count()) === 1);
    await editar.click();
    ok("el editor precarga la pregunta", (await pagina.getByLabel("Pregunta", { exact: true }).inputValue()) === P_VIEJA);
    ok("el editor precarga la respuesta", (await pagina.getByLabel("Respuesta", { exact: true }).inputValue()) === RESPUESTA);
    await pagina.getByLabel("Pregunta", { exact: true }).fill(P_NUEVA);
    await pagina.getByRole("button", { name: "Guardar", exact: true }).click();
    await pagina.locator(`[data-kb-entry="${qaId}"]`).getByText(P_NUEVA, { exact: true }).waitFor();
    await pagina.reload();
    await pagina.getByText(P_NUEVA, { exact: true }).waitFor();
    const lista = (await api(dueno, "/api/kb")).json.entries;
    const qaDespues = lista.find((e) => e.id === qaId);
    ok("tras recargar: misma fila, pregunta nueva", qaDespues?.question === P_NUEVA && lista.length === 2);
    ok("la respuesta original sigue igual y el tipo no cambió", qaDespues?.answer === RESPUESTA && qaDespues?.kind === "qa");
    ok("el orden se conserva (P/R antes del bloque)", lista[0]?.id === qaId && lista[1]?.id === bloqueId);
    ok("la edición fue UN PATCH, sin borrar ni recrear", escrituras.length === 1 && escrituras[0] === `PATCH /api/kb/${qaId}`, JSON.stringify(escrituras));

    console.log("\n== B02: cancelar no escribe ==");
    escrituras.length = 0;
    await fila(bloqueId).getByRole("button", { name: "Editar entrada" }).click();
    ok("el editor de bloque precarga el texto", (await pagina.getByLabel("Texto", { exact: true }).inputValue()) === BLOQUE);
    await pagina.getByLabel("Texto", { exact: true }).fill("texto que se descarta");
    await pagina.getByRole("button", { name: "Cancelar", exact: true }).click();
    await fila(bloqueId).getByText(BLOQUE, { exact: true }).waitFor();
    ok("cancelar conserva el original", (await pagina.getByText("texto que se descarta").count()) === 0);
    ok("y no hace ninguna petición de escritura", escrituras.length === 0, JSON.stringify(escrituras));

    console.log("\n== B03: el PATCH falla, el borrador se conserva ==");
    escrituras.length = 0;
    const [{ updated_at: antes }] = await sql`SELECT updated_at FROM kb_entry WHERE id = ${bloqueId}`;
    let abortar = true;
    await pagina.route(`**/api/kb/${bloqueId}`, (route) => {
      if (abortar && route.request().method() === "PATCH") return route.abort("failed");
      return route.continue();
    });
    await fila(bloqueId).getByRole("button", { name: "Editar entrada" }).click();
    await pagina.getByLabel("Texto", { exact: true }).fill(BLOQUE_NUEVO);
    await pagina.getByRole("button", { name: "Guardar", exact: true }).click();
    const avisoEditor = pagina.locator(`[data-kb-editor="${bloqueId}"] [role="alert"]`);
    await avisoEditor.waitFor();
    ok("el error se muestra en el editor", (await avisoEditor.innerText()).length > 0);
    ok("el borrador sigue en el editor", (await pagina.getByLabel("Texto", { exact: true }).inputValue()) === BLOQUE_NUEVO);
    const [enFallo] = await sql`SELECT content, updated_at FROM kb_entry WHERE id = ${bloqueId}`;
    ok("nada se escribió", enFallo.content === BLOQUE && +enFallo.updated_at === +antes);
    abortar = false;
    await pagina.getByRole("button", { name: "Guardar", exact: true }).click();
    await pagina.locator(`[data-kb-entry="${bloqueId}"]`).getByText(BLOQUE_NUEVO, { exact: true }).waitFor();
    const filas = await sql`SELECT id, content FROM kb_entry WHERE organization_id = ${orgId} ORDER BY created_at`;
    ok("al volver la red, Guardar actualiza la MISMA fila", filas.length === 2 && filas[1].id === bloqueId && filas[1].content === BLOQUE_NUEVO);
    const exitosos = escrituras.filter((e) => e.startsWith("PATCH"));
    ok("sin duplicar ni borrar (1 intento fallido + 1 exitoso, ningún POST/DELETE)",
      escrituras.every((e) => e.startsWith("PATCH")) && exitosos.length === 2, JSON.stringify(escrituras));
    await pagina.unroute(`**/api/kb/${bloqueId}`);

    console.log("\n== B04: el cerebro lee lo nuevo ==");
    const perfil = await bot(dueno);
    const kb = perfil?.kb ?? perfil?.profile?.kb ?? JSON.stringify(perfil);
    ok("GET /api/bot/profile trae el conocimiento", typeof kb === "string" && kb.length > 0);
    ok("la pregunta nueva aparece una vez", ocurrencias(kb, P_NUEVA) === 1, kb);
    ok("la pregunta vieja ya no", ocurrencias(kb, `P: ${P_VIEJA}\n`) === 0);
    ok("«A las 9» va antes del bloque", kb.indexOf(RESPUESTA) !== -1 && kb.indexOf(RESPUESTA) < kb.indexOf(BLOQUE_NUEVO), kb);
    const tamFin = (await api(dueno, "/api/kb/size")).json.chars;
    ok("el contador de caracteres sube", tamFin > tamIni, `${tamIni} → ${tamFin}`);
    await pagina.reload();
    await pagina.getByText(`${tamFin.toLocaleString("es-MX")} caracteres`).waitFor({ timeout: 10000 }).then(
      () => ok("la pantalla muestra el contador nuevo tras recargar", true),
      () => ok("la pantalla muestra el contador nuevo tras recargar", false)
    );

    console.log("\n== B04: sin permiso ==");
    const alta = await api(dueno, "/api/settings/team", {
      method: "POST",
      data: { name: "Operador KB", email: OPERADOR, password: PASSWORD },
    });
    ok("operador creado o ya existente", alta.status === 201 || alta.status === 409, String(alta.status));
    const operador = await navegador.newContext({ baseURL: BASE });
    ok("el operador entra", await entrar(operador, OPERADOR, "Operador KB"));
    const p403 = await api(operador, `/api/kb/${qaId}`, { method: "PATCH", data: { question: "intruso" } });
    ok("su PATCH es 403", p403.status === 403, String(p403.status));
    ok("su lectura de la lista es 403", (await api(operador, "/api/kb")).status === 403);
    const pOp = await operador.newPage();
    await pOp.goto("/agent");
    ok("la pantalla Agente no le ofrece «Editar»", (await pOp.getByRole("button", { name: "Editar entrada" }).count()) === 0);
    const [{ question }] = await sql`SELECT question FROM kb_entry WHERE id = ${qaId}`;
    ok("la entrada quedó intacta", question === P_NUEVA);
  } finally {
    await navegador.close();
    await sql.end();
  }
  console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
