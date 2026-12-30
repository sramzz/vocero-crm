/**
 * Self-test E2E de comportamiento — 080: lo que se VE al agendar desde la
 * Semana de Citas, con Playwright contra la app real.
 * Diseño: specs/080-agendar-desde-la-semana/e2e.md § 4.2
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   ver       — la semana por doctor y consultorio: qué dice cada cita, el riel, el foco y la tira.
 *   franjas   — las horas libres del foco y lo que lee el operador.
 *   panel     — «Agendar cita»: persona, tipo, doctor, consultorio y guardar.
 *   hueco     — «Buscar hueco».
 *   accesible — teclado, nombres accesibles, tema oscuro y 390 px.
 *
 * Cada sección prepara sus datos por API y usa el navegador solo para lo que se
 * ve. Con `CAPTURAS_DIR=<carpeta>` guarda una captura por sección (opcional).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-agendar-semana-pantallas.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e` recién creada.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  BASE,
  C,
  CORRIDA,
  DATOS,
  api,
  conReintento,
  cuentaDeEquipo,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  omitir,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sesionDelPropietario,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["ver", "franjas", "panel", "hueco", "accesible"];

const { LUN, MAR } = semana(new Date());
const SEMANA_DE_LUN = `/bookings?vista=semana&fecha=${LUN}`;

const RUIZ = DATOS.profesionales.ruiz.nombre;
const GOMEZ = DATOS.profesionales.gomez.nombre;
const PEREZ = DATOS.profesionales.perez.nombre;
const C1 = DATOS.salas.c1.nombre;
const C2 = DATOS.salas.c2.nombre;
const L1 = DATOS.salas.l1.nombre;

const GENERAL = {
  profesional: { uno: "Profesional", varios: "Profesionales" },
  sala: { uno: "Sala", varios: "Salas" },
  servicio: { uno: "Servicio", varios: "Servicios" },
};
const CLINICA = {
  profesional: { uno: "Doctor", varios: "Doctores" },
  sala: { uno: "Consultorio", varios: "Consultorios" },
  servicio: { uno: "Tipo de cita", varios: "Tipos de cita" },
};

const cuentas = { supervisor: null, operador: null, laureles: null };

// ---------------------------------------------------------------------------
// Ayudantes propios del guion (e2e.md § 2)
// ---------------------------------------------------------------------------

const personas = new Map();
/** Un contacto creado a mano, sin chat. Con el mismo `n`, en la misma corrida, es la misma persona. */
async function personaSinChat(n, sesion = sesionDelPropietario()) {
  if (personas.has(n)) return personas.get(n);
  const nombre = `Persona ${CORRIDA}-${n}`;
  const telefono = `57301${CORRIDA}${n}`;
  const r = await api("/api/contacts", { method: "POST", body: { name: nombre, phone: telefono } }, sesion);
  if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${r.status} ${JSON.stringify(r.json)}`);
  const persona = { contactId: r.json.contact.id, nombre, telefono };
  personas.set(n, persona);
  return persona;
}

async function agendar(sesion, { contactId, dia, hora, servicio, profesional, sala }) {
  const r = await api(
    "/api/bookings",
    {
      method: "POST",
      body: { kind: "session", contactId, startUtc: utcDe(dia, hora), servicioId: servicio, profesionalId: profesional, salaId: sala },
    },
    sesion
  );
  return { status: r.status, json: r.json };
}

/** `agendar` cuando la cita es un dato de la sección y no lo que se prueba: devuelve su id o lanza. */
async function citaDePrueba(sesion, datos) {
  const r = await agendar(sesion, datos);
  if (r.status !== 201) throw new Error(`no se agendó la cita de prueba: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.booking.id;
}

const cita = async (id) =>
  (await sql`SELECT sala_id, profesional_id, sede_id, conversation_id, status,
      to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS scheduled_at FROM booking WHERE id = ${id}`)[0];

/** `ancho(page)`: la página no desborda a lo ancho (la de e2e-calendario.mjs). */
const ancho = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** Los píxeles de una hora «HH:mm» desde el borde de arriba de la columna del día (48 px por hora). */
const y = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return ((h * 60 + m) * 48) / 60;
};

/** Abre una página sin `networkidle` (el SSE no termina nunca): la de e2e-profesionales-pantallas.mjs. */
async function visitar(page, ruta) {
  const ir = async () => {
    await page.goto(`${BASE}${ruta}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForLoadState("load", { timeout: 90000 });
  };
  try {
    await conReintento(ir, `GET ${ruta}`);
  } catch (e) {
    if (!/Timeout/.test(String(e?.message))) throw e;
    console.log(`  (la navegación a ${ruta} agotó el plazo: se espera a la app y se repite una vez)`);
    await until(async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200, 120000);
    await ir();
  }
}

/** Carpeta de las capturas de revisión; sin `CAPTURAS_DIR` no se guarda ninguna. */
const CAPTURAS = process.env.CAPTURAS_DIR ? path.resolve(process.env.CAPTURAS_DIR) : null;
async function capturar(page, nombre) {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), animations: "disabled" });
}

const guardarVocabulario = (vocabulario) => api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario } });

const enCita = (page, id) => page.locator(`[data-cita="${id}"]`);
const riel = (page, nombre = "Doctores y consultorios") => page.getByRole("navigation", { name: nombre, exact: true });
/** La fila del riel de un doctor o un consultorio (su nombre accesible lleva además la cuenta). */
const fila = (page, nombre) => riel(page).getByRole("button", { name: nombre });
const presionada = async (page, nombre) => (await fila(page, nombre).getAttribute("aria-pressed")) === "true";

/** Abre la Semana de `LUN` y espera a que lleguen sus citas y el riel. */
async function abrirSemana(page, ruta = SEMANA_DE_LUN) {
  await visitar(page, ruta);
  await page.locator("[data-semana-recursos]").waitFor({ timeout: 90000 });
}

/** Pone el foco en un doctor o un consultorio desde el riel. */
async function enfocar(page, nombre) {
  if (!(await presionada(page, nombre))) await fila(page, nombre).click();
  if (!(await until(() => presionada(page, nombre), 10000))) throw new Error(`no se pudo poner el foco en ${nombre}`);
}

// ---------------------------------------------------------------------------
// ver
// ---------------------------------------------------------------------------

async function seccionVer() {
  console.log("== ver ==");
  await limpiarEstado();
  const propietario = sesionDelPropietario();
  const p0 = await personaSinChat(0);
  const p1 = await personaSinChat(1);
  const p2 = await personaSinChat(2);
  const valoracion = C.srv.valoracion;
  const A = await citaDePrueba(propietario, { contactId: p0.contactId, dia: LUN, hora: "09:00", servicio: valoracion, profesional: C.prof.ruiz, sala: C.salas.c1 });
  const B = await citaDePrueba(propietario, { contactId: p1.contactId, dia: LUN, hora: "09:00", servicio: valoracion, profesional: C.prof.gomez, sala: C.salas.c2 });
  const D = await citaDePrueba(propietario, { contactId: p2.contactId, dia: MAR, hora: "10:00", servicio: C.srv.sonrisa, profesional: C.prof.ruiz, sala: C.salas.c1 });
  const page = await propietario.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  try {
    await abrirSemana(page);
    await enCita(page, D).waitFor({ timeout: 60000 });

    // -- V1: qué dice cada cita ------------------------------------------------
    const nombreD = (await enCita(page, D).getAttribute("aria-label")) ?? "";
    ok(
      "V1 la cita dice persona, tipo, doctor y consultorio",
      [p2.nombre, "Diseño de sonrisa", `con ${RUIZ}`, C1, "de 10:00 a 11:00"].every((t) => nombreD.includes(t)),
      nombreD
    );
    // El nombre accesible lo dice todo aunque el bloque no lo enseñe: se mira que cada línea quepa entera.
    const recortado = async (id) => enCita(page, id).evaluate((bloque) => {
      const caja = bloque.getBoundingClientRect();
      return [...bloque.querySelectorAll("span")]
        .filter((el) => el.children.length === 0 && el.textContent.trim() && el.getClientRects().length > 0)
        .map((el) => ({ texto: el.textContent, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.height < 8 || r.top < caja.top - 1 || r.bottom > caja.bottom + 1)
        .map(({ texto }) => texto);
    });
    const recortes = [...(await recortado(A)), ...(await recortado(B)), ...(await recortado(D))];
    ok("V1 en el bloque caben enteras sus líneas", recortes.length === 0, recortes.join(" | "));
    const chip = (id) => enCita(page, id).locator("[data-sala-chip]");
    const visibles = [await chip(A).isVisible(), await chip(B).isVisible()];
    // `innerText`: el nombre entero y el abreviado están los dos en el bloque y el ancho decide cuál se pinta.
    const [salaA, salaB] = [(await chip(A).innerText()).trim(), (await chip(B).innerText()).trim()];
    ok(
      "V1 el consultorio nunca desaparece del bloque",
      visibles.every(Boolean) && [C1, "C1"].includes(salaA) && [C2, "C2"].includes(salaB),
      `visibles=${visibles} A="${salaA}" B="${salaB}"`
    );

    // -- V2, V4: el riel y la franja de contexto ---------------------------------
    const enElRiel = [];
    for (const nombre of ["Toda la semana", RUIZ, GOMEZ, PEREZ, C1, C2, L1]) enElRiel.push(await fila(page, nombre).count());
    ok("V2 el riel lista doctores y consultorios", (await riel(page).isVisible()) && enElRiel.every((n) => n === 1), enElRiel.join(","));
    const [deRuiz, deGomez] = [await fila(page, RUIZ).innerText(), await fila(page, GOMEZ).innerText()];
    ok("V2 cada fila cuenta sus citas de la semana", deRuiz.includes("2 sem.") && deGomez.includes("1 sem."), `Ruiz="${deRuiz}" Gómez="${deGomez}"`.replace(/\s+/g, " "));
    const contexto = page.locator("[data-contexto]");
    const sinFoco = (await contexto.innerText()).trim();
    ok(
      "V4 sin foco la franja de contexto cuenta las citas",
      sinFoco === "3 citas esta semana. Elige doctor o consultorio para ver sus horas libres.",
      sinFoco
    );
    await capturar(page, "ver-sin-foco");

    // -- V3, V4: el foco -----------------------------------------------------------
    await enfocar(page, RUIZ);
    const enTira = (id) => page.locator("[data-tira]").locator(`[data-cita="${id}"]`).count();
    const bEnLaTira = await until(async () => (await enTira(B)) === 1, 10000);
    ok("V3 tocar un doctor pone el foco y manda lo demás a la tira", (await presionada(page, RUIZ)) && bEnLaTira && (await enTira(A)) === 0, `B=${bEnLaTira} A=${await enTira(A)}`);
    const conFoco = (await contexto.innerText()).trim();
    ok(
      "V4 con foco la franja de contexto dice de quién y ofrece Ver todo",
      conFoco.startsWith(`${RUIZ}: 2 citas`) && (await contexto.getByRole("button", { name: "Ver todo", exact: true }).isVisible()),
      conFoco.replace(/\s+/g, " ")
    );
    await capturar(page, "ver-con-foco");
    await page.keyboard.press("Escape");
    const sinPresion = await until(async () => !(await presionada(page, RUIZ)), 10000);
    ok("V3 Esc quita el foco", sinPresion && (await page.locator("[data-tira]").count()) === 0, `soltado=${sinPresion}`);
    await enfocar(page, C2);
    await fila(page, C2).click();
    ok("V3 tocarlo otra vez quita el foco", await until(async () => !(await presionada(page, C2)), 10000));

    // -- V7: el filtro por doctor -----------------------------------------------------
    const filtro = page.getByLabel("Doctor", { exact: true });
    const enSemana = await filtro.count();
    await visitar(page, `/bookings?vista=mes&fecha=${LUN}`);
    const enMes = await until(() => filtro.isVisible(), 60000);
    ok("V7 en Semana ya no sale el filtro por doctor y en Mes sí", enSemana === 0 && enMes, `semana=${enSemana} mes=${enMes}`);

    // -- AO1: la vista de entrada no cambia [ya pasa] ------------------------------------
    await page.evaluate(() => window.localStorage.clear());
    await visitar(page, "/bookings");
    const dia = page.getByRole("button", { name: "Día", exact: true });
    ok("AO1 Citas sigue abriendo en Día con el modo encendido", await until(async () => (await dia.getAttribute("aria-pressed")) === "true", 60000));

    // -- V6: en menos de 1024 px, un selector ----------------------------------------------
    await page.setViewportSize({ width: 800, height: 900 });
    await abrirSemana(page);
    const selector = page.getByLabel("Ver la semana de");
    await selector.waitFor({ timeout: 60000 });
    const esSelect = await selector.evaluate((el) => el.tagName === "SELECT");
    const sinNavegacion = !(await riel(page).isVisible());
    await selector.selectOption({ label: GOMEZ });
    const focoDeGomez = await until(
      async () => (await page.locator("[data-semana-recursos]").getAttribute("data-foco")) === `profesional:${C.prof.gomez}`,
      10000
    );
    ok("V6 en 800 px el riel es el selector Ver la semana de", esSelect && sinNavegacion && focoDeGomez, `select=${esSelect} sinNav=${sinNavegacion} foco=${focoDeGomez}`);
    await capturar(page, "ver-800");
    await page.setViewportSize({ width: 1440, height: 900 });

    // -- V2: el supervisor, solo lo de su sede ------------------------------------------------
    const deSupervisor = await cuentas.supervisor.sesion.newPage();
    try {
      await deSupervisor.setViewportSize({ width: 1440, height: 900 });
      await abrirSemana(deSupervisor);
      await fila(deSupervisor, C1).waitFor({ timeout: 60000 });
      const ajenas = await fila(deSupervisor, L1).count();
      ok("V2 el supervisor ve solo lo de su sede", ajenas === 0, `L1=${ajenas}`);
    } finally {
      await deSupervisor.close().catch(() => {});
    }

    // -- X5: las palabras del negocio ------------------------------------------------------------
    try {
      await guardarVocabulario(GENERAL);
      await abrirSemana(page);
      ok("X5 con el vocabulario General el riel dice Profesionales y salas", await until(() => riel(page, "Profesionales y salas").isVisible(), 60000));
    } finally {
      await guardarVocabulario(CLINICA);
    }
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const porLlegar = (seccion, tarea) => async () => omitir(`${seccion}: llega en ${tarea}`);

const SECCION = {
  ver: seccionVer,
  franjas: porLlegar("franjas", "T27"),
  panel: porLlegar("panel", "T27"),
  hueco: porLlegar("hueco", "T30"),
  accesible: porLlegar("accesible", "T31"),
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  await prepararHorarios();
  await encenderModo();
  cuentas.supervisor = await cuentaDeEquipo("supervisor080@prueba.test", "supervisor", [C.sedes.poblado]);
  cuentas.operador = await cuentaDeEquipo("operador080@prueba.test", "operador", [C.sedes.poblado]);
  cuentas.laureles = await cuentaDeEquipo("laureles080@prueba.test", "supervisor", [C.sedes.laureles]);
  try {
    for (const nombre of corren) await SECCION[nombre]();
  } finally {
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => resumen())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
