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
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  prepararHorarios,
  resumen,
  secciones,
  sesionDelPropietario,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";
import { hoyEnBogota, semana, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["ver", "franjas", "panel", "hueco", "accesible"];

const { LUN, MAR, MIE, SAB } = semana(new Date());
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
// franjas
// ---------------------------------------------------------------------------

const cancelarPorSql = (id) => sql`UPDATE booking SET status = 'cancelada' WHERE id = ${id}`;

/** Las franjas libres de un día, «HH:mm|HH:mm», en orden. */
const franjasDe = async (page, dia) =>
  (await page.locator(`[data-day="${dia}"] [data-libre]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-libre"))))
    .map((marca) => marca.split("|").slice(1).join("-"))
    .sort();
const franja = (page, dia, tramo) => page.locator(`[data-libre="${dia}|${tramo.replace("-", "|")}"]`);
const panelDeAgendar = (page) => page.getByRole("dialog", { name: "Agendar cita", exact: true });
/** El detalle de una cita: el panel que empuja el calendario. */
const cerrarDetalle = async (page) => {
  const cerrar = page.getByRole("button", { name: "Cerrar el panel de la cita" });
  if (await cerrar.isVisible().catch(() => false)) await cerrar.click();
};
const opcion = (page, nombre) => panelDeAgendar(page).getByRole("radio", { name: nombre, exact: true });
const marcada = async (page, nombre) => (await opcion(page, nombre).getAttribute("aria-checked").catch(() => null)) === "true";

/** `page.click` en un punto de la columna de un día, a una hora (4 px por debajo de su línea). */
async function tocarHora(page, dia, hora) {
  const columna = page.locator(`[data-day="${dia}"]`);
  const ancho = (await columna.boundingBox()).width;
  await columna.click({ position: { x: ancho / 2, y: y(hora) + 4 } });
}

async function seccionFranjas() {
  console.log("== franjas ==");
  await limpiarEstado();
  const propietario = sesionDelPropietario();
  const valoracion = C.srv.valoracion;
  const p4 = await personaSinChat(4);
  const p5 = await personaSinChat(5, cuentas.laureles.sesion);
  const conChat = await pacienteNuevo(4);
  const deRuiz = { servicio: valoracion, profesional: C.prof.ruiz, sala: C.salas.c1 };
  const A = await citaDePrueba(propietario, { contactId: p4.contactId, dia: LUN, hora: "10:00", ...deRuiz });
  // Una persona de Laureles se agenda en Poblado: la lleva el propietario, que ve las dos sedes.
  const Z = await citaDePrueba(propietario, { contactId: p5.contactId, dia: LUN, hora: "15:00", ...deRuiz });
  const Y = await citaDePrueba(propietario, { contactId: conChat.contactId, dia: MIE, hora: "10:00", ...deRuiz });
  const page = await cuentas.operador.sesion.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  try {
    await abrirSemana(page);
    await enCita(page, A).waitFor({ timeout: 60000 });
    await enfocar(page, RUIZ);
    await page.locator(`[data-day="${LUN}"] [data-libre]`).first().waitFor({ timeout: 60000 });

    // -- V5: sombras y cabeceras --------------------------------------------------
    ok("V5 con foco se sombrea fuera del horario del doctor", (await page.locator(`[data-day="${LUN}"] [data-sombra="12:00|14:00"]`).count()) === 1);
    const cabecera = async (dia) => (await page.locator(`[data-resumen-dia="${dia}"]`).innerText()).trim();
    ok("V5 la cabecera dice No atiende el día que no trabaja", (await cabecera(SAB)) === "No atiende", await cabecera(SAB));
    ok("V5 la cabecera suma las horas libres", (await cabecera(LUN)) === "7 h libres", await cabecera(LUN));

    // -- L1, P7: lo libre y lo que lee el operador -----------------------------------
    const libresDeRuiz = await franjasDe(page, LUN);
    ok(
      "L1 las franjas libres del doctor rodean sus citas",
      JSON.stringify(libresDeRuiz) === JSON.stringify(["08:00-10:00", "10:30-12:00", "14:00-15:00", "15:30-18:00"]),
      libresDeRuiz.join(" ")
    );
    const nombreZ = (await enCita(page, Z).getAttribute("aria-label")) ?? "";
    const enTira = await page.locator("[data-tira]").locator(`[data-cita="${Z}"]`).count();
    const ocupados = await page.locator("[data-ocupado]").count();
    ok(
      "P7 el operador ve con nombre la cita de su sede de una persona que no ve",
      (await enCita(page, Z).isVisible()) && enTira === 0 && ocupados === 0 && [p5.nombre, `con ${RUIZ}`, C1].every((t) => nombreZ.includes(t)),
      `${nombreZ} tira=${enTira} ocupados=${ocupados}`
    );
    await capturar(page, "franjas-doctor");

    // -- P10: el resultado, según quién lleve el chat ------------------------------------
    await enCita(page, Z).click();
    const detalle = page.getByRole("dialog", { name: p5.nombre });
    await detalle.waitFor({ timeout: 20000 });
    const sinEnlace = (await detalle.getByRole("link", { name: "Abrir conversación" }).count()) === 0;
    await detalle.getByRole("button", { name: "Realizada", exact: true }).click();
    const realizada = await until(async () => (await cita(Z)).status === "realizada", 60000);
    const alertas = await detalle.getByRole("alert").count();
    ok(
      "P10 el operador marca Realizada desde el detalle de una cita sin chat de su sede",
      sinEnlace && realizada && alertas === 0,
      `sinEnlace=${sinEnlace} realizada=${realizada} alertas=${alertas}`
    );
    await cerrarDetalle(page);

    await enCita(page, Y).click();
    const detalleY = page.getByRole("dialog", { name: `Paciente ${CORRIDA}-4` });
    await detalleY.getByRole("button", { name: "Realizada", exact: true }).click();
    const alertaY = detalleY.getByRole("alert");
    await alertaY.waitFor({ timeout: 60000 }).catch(() => {});
    const dicho = (await alertaY.innerText().catch(() => "")).trim();
    ok(
      "P10 con chat el detalle dice que el resultado es de quien lleva la conversación",
      dicho === "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva." &&
        (await cita(Y)).status === "agendada",
      dicho
    );
    await cerrarDetalle(page);

    // -- L1: un consultorio ------------------------------------------------------------------
    await enfocar(page, C2);
    await franja(page, LUN, "08:00-13:00").waitFor({ timeout: 20000 }).catch(() => {});
    const libresDeC2 = await franjasDe(page, LUN);
    ok(
      "L1 con foco en un consultorio se ven sus franjas",
      JSON.stringify(libresDeC2) === JSON.stringify(["08:00-13:00", "14:00-15:00", "15:30-18:00"]),
      libresDeC2.join(" ")
    );

    // -- L4: tocar una hora --------------------------------------------------------------------
    await enfocar(page, RUIZ);
    await franja(page, LUN, "14:00-15:00").click({ position: { x: 20, y: 2 } });
    const panel = panelDeAgendar(page);
    await panel.waitFor({ timeout: 20000 });
    const elegida = await until(() => marcada(page, RUIZ), 60000);
    const [dia, hora] = [await panel.getByLabel("Día", { exact: true }).inputValue(), await panel.getByLabel("Hora", { exact: true }).inputValue()];
    ok("L4 tocar una franja abre el panel en esa hora", dia === LUN && hora === "14:00" && elegida, `dia=${dia} hora=${hora} ruiz=${elegida}`);
    await panel.getByRole("button", { name: "Cerrar", exact: true }).click();

    const ayer = sumarDias(hoyEnBogota(), -1);
    await abrirSemana(page, `/bookings?vista=semana&fecha=${ayer}`);
    await riel(page).waitFor({ timeout: 60000 });
    await page.locator('[data-contexto]').waitFor({ timeout: 60000 });
    await tocarHora(page, ayer, "10:00");
    const aviso = page.getByRole("status").filter({ hasText: "Esa hora ya pasó. Elige una desde ahora." });
    await aviso.waitFor({ timeout: 20000 }).catch(() => {});
    const dialogos = await panelDeAgendar(page).count();
    ok("L4 una hora pasada no abre el panel", (await aviso.count()) === 1 && dialogos === 0, `aviso=${await aviso.count()} dialogos=${dialogos}`);

    // -- P7: en vivo ------------------------------------------------------------------------------
    await abrirSemana(page);
    await enfocar(page, RUIZ);
    await franja(page, MAR, "08:00-12:00").waitFor({ timeout: 60000 });
    const N = await citaDePrueba(propietario, { contactId: p5.contactId, dia: MAR, hora: "09:00", ...deRuiz });
    const llego = await until(async () => (await enCita(page, N).count()) === 1 && !(await franjasDe(page, MAR)).includes("08:00-12:00"), 20000);
    const delMartes = await franjasDe(page, MAR);
    ok(
      "P7 una cita nueva de la sede aparece sin recargar",
      llego && delMartes.includes("08:00-09:00") && delMartes.includes("09:30-12:00"),
      delMartes.join(" ")
    );

    // -- R8: sin la ocupación ----------------------------------------------------------------------
    await page.route("**/api/agenda/ocupacion*", (r) => r.abort());
    try {
      await abrirSemana(page);
      await enCita(page, A).waitFor({ timeout: 60000 });
      await enfocar(page, RUIZ);
      const falla = page.getByText("No se pudieron calcular las horas libres.");
      await falla.waitFor({ timeout: 20000 }).catch(() => {});
      ok(
        "R8 si la ocupación falla la semana sigue",
        (await enCita(page, A).isVisible()) && (await falla.isVisible()) &&
          (await page.getByRole("button", { name: "Reintentar", exact: true }).isVisible()) && (await page.locator("[data-libre]").count()) === 0
      );
      await capturar(page, "franjas-sin-ocupacion");
    } finally {
      await page.unroute("**/api/agenda/ocupacion*");
    }
  } finally {
    await page.close().catch(() => {});
    // `limpiarEstado()` no toca una cita realizada, y seguiría ocupando su hora.
    await cancelarPorSql(Z);
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// panel
// ---------------------------------------------------------------------------

/** Lo que el negocio cargó para un tipo de cita (079). */
async function ponerPrecio(servicioId, { precioCentavos, sesiones }) {
  const r = await api(`/api/agenda/servicios/${servicioId}`, { method: "PATCH", body: { precioCentavos, sesiones } });
  if (r.status !== 200) throw new Error(`no se guardó el precio: ${r.status} ${JSON.stringify(r.json)}`);
  const leido = await api("/api/agenda/servicios");
  const tipo = leido.json?.servicios?.find((s) => s.id === servicioId);
  if (precioCentavos !== null && tipo?.precioCentavos !== precioCentavos) throw new Error(`el tipo no trae su precio: ${JSON.stringify(leido.json)}`);
}
const quitarPrecio = (servicioId) => ponerPrecio(servicioId, { precioCentavos: null, sesiones: null });

async function seccionPanel() {
  console.log("== panel ==");
  await limpiarEstado();
  const propietario = sesionDelPropietario();
  const valoracion = C.srv.valoracion;
  const deRuiz = { servicio: valoracion, profesional: C.prof.ruiz, sala: C.salas.c1 };
  const p3 = await personaSinChat(3);
  const p5 = await personaSinChat(5, cuentas.laureles.sesion);
  await pacienteNuevo(2);
  const conChat = `Paciente ${CORRIDA}-2`;
  const nueva = `Nueva ${CORRIDA}`;
  const telefonoNuevo = `57302${CORRIDA}7`;
  await citaDePrueba(propietario, { contactId: p5.contactId, dia: LUN, hora: "15:00", ...deRuiz });
  await ponerPrecio(C.srv.sonrisa, { precioCentavos: 180000000, sesiones: 2 });

  const page = await cuentas.operador.sesion.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const panel = panelDeAgendar(page);
  const persona = panel.getByLabel("Persona", { exact: true });
  const encontrada = (nombre) => panel.locator("[data-persona]").filter({ hasText: nombre });
  const cambiar = () => panel.getByRole("button", { name: "Cambiar", exact: true }).click();
  const estado = (texto) => panel.getByRole("status").filter({ hasText: texto });
  const elegirPersona = async (texto, nombre = texto) => {
    await persona.fill(texto);
    await encontrada(nombre).first().click({ timeout: 60000 });
  };
  const tipo = panel.getByLabel("Tipo de cita", { exact: true });
  const hora = panel.getByLabel("Hora", { exact: true });
  const verTermina = (h) => until(() => panel.getByText(`Termina a las ${h}.`, { exact: true }).isVisible(), 60000);
  const boton = panel.getByRole("button", { name: "Agendar cita", exact: true });
  const abrirEn = async (tramo) => {
    await franja(page, LUN, tramo).click({ position: { x: 20, y: 2 } });
    await panel.waitFor({ timeout: 20000 });
  };

  try {
    await abrirSemana(page);
    await enfocar(page, RUIZ);
    await franja(page, LUN, "14:00-15:00").waitFor({ timeout: 60000 });
    const rejilla = page.locator("[data-semana-recursos]");
    const antes = await rejilla.boundingBox();
    await abrirEn("14:00-15:00");
    const despues = await rejilla.boundingBox();
    ok(
      "G1 el panel ocupa el lugar del riel y la rejilla no se mueve",
      Math.abs(antes.x - despues.x) <= 1 && Math.abs(antes.width - despues.width) <= 1 && !(await riel(page).isVisible()),
      `x ${antes.x}→${despues.x} ancho ${antes.width}→${despues.width}`
    );
    ok("M1 el panel dice que agendar no envía mensajes", await panel.getByText("Agendar aquí no le envía ningún mensaje a la persona.").isVisible());

    // -- G2, P8, M2: la persona ------------------------------------------------------
    await elegirPersona(p3.nombre);
    ok(
      "G2 buscar encuentra a la persona por nombre",
      (await panel.getByText(p3.nombre, { exact: true }).isVisible()) && (await panel.getByRole("button", { name: "Cambiar", exact: true }).isVisible())
    );
    const avisoP3 = estado(`Todavía no hay chat con ${p3.nombre}: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.`);
    await avisoP3.waitFor({ timeout: 60000 }).catch(() => {});
    ok("M2 con una persona sin chat el panel avisa que no le llegará nada", (await avisoP3.count()) === 1);
    await capturar(page, "panel-con-persona");

    await cambiar();
    await persona.fill(`1${CORRIDA}3`);
    await encontrada(p3.nombre).first().waitFor({ timeout: 60000 }).catch(() => {});
    ok("G2 buscar encuentra por teléfono", (await panel.locator("[data-persona]").count()) === 1 && (await encontrada(p3.nombre).count()) === 1);

    await persona.fill(p5.nombre);
    const crearlo = panel.getByRole("button", { name: `Crear a “${p5.nombre}”`, exact: true });
    await crearlo.waitFor({ timeout: 20000 }).catch(() => {});
    // La lista anterior se va cuando llega la respuesta de esta búsqueda.
    const vacia = await until(async () => (await panel.locator("[data-persona]").count()) === 0, 20000);
    ok("P8 una persona que el operador no ve no sale al buscarla", vacia && (await crearlo.isVisible()), `vacia=${vacia}`);

    await persona.fill("");
    await elegirPersona(conChat);
    await until(async () => !(await panel.getByText("no le van a llegar").isVisible().catch(() => false)), 5000);
    await verTermina("14:30");
    ok("M2 con una persona con chat no dice nada de recordatorios", (await panel.getByText("no le van a llegar").count()) === 0);

    // -- G3: crear ----------------------------------------------------------------------
    const crear = async (nombre) => {
      await cambiar();
      await persona.fill(nombre);
      await panel.getByRole("button", { name: `Crear a “${nombre}”`, exact: true }).click();
      await panel.getByLabel("Teléfono con indicativo").fill(telefonoNuevo);
      const [respuesta] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith("/api/contacts") && r.request().method() === "POST", { timeout: 90000 }),
        panel.getByRole("button", { name: "Crear y elegir", exact: true }).click(),
      ]);
      return respuesta.status();
    };
    const creada = await crear(nueva);
    const avisoNueva = estado(`Todavía no hay chat con ${nueva}`);
    await avisoNueva.waitFor({ timeout: 20000 }).catch(() => {});
    ok(
      "G3 crear a una persona nueva desde el panel",
      creada === 201 && (await panel.getByText(nueva, { exact: true }).isVisible()) && (await avisoNueva.count()) === 1,
      `estado=${creada}`
    );
    const repetida = await crear(`Otra ${CORRIDA}`);
    const mismaPersona = await until(() => panel.getByText(nueva, { exact: true }).isVisible(), 60000);
    const filas = await sql`SELECT count(*)::int AS n FROM contact WHERE phone = ${telefonoNuevo}`;
    ok("G3 un teléfono repetido elige al que ya existe", repetida === 409 && mismaPersona && filas[0].n === 1, `estado=${repetida} filas=${filas[0].n}`);

    // -- G4, G11: el tipo -------------------------------------------------------------------
    const texto = await tipo.evaluate((el) => el.selectedOptions[0]?.textContent);
    ok("G4 el tipo llega con el de por defecto y dice cuándo termina", texto === "Valoración · 30 min" && (await verTermina("14:30")), texto);
    await tipo.selectOption({ label: "Diseño de sonrisa · 60 min" });
    const conSesenta = await verTermina("15:00");
    const linea = (await panel.locator("[data-detalle-tipo]").innerText().catch(() => "")).trim();
    ok(
      "G11 el panel muestra el precio y las sesiones del tipo",
      /^Precio: .*1[.,]800[.,]000.* · 2 sesiones$/.test(linea) && conSesenta,
      linea
    );
    await tipo.selectOption({ label: "Valoración · 30 min" });
    const conTreinta = await verTermina("14:30");
    ok("G4 cambiar el tipo cambia la hora de fin", conSesenta && conTreinta, `15:00=${conSesenta} 14:30=${conTreinta}`);
    ok("G11 un tipo sin precio ni sesiones no muestra la línea", (await panel.locator("[data-detalle-tipo]").count()) === 0);

    // -- G5, G6, G12: con quién y en dónde -----------------------------------------------------
    const describe = (nombre) => opcion(page, nombre).evaluate((el) => document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent ?? "");
    await until(() => marcada(page, C1), 60000);
    const porQue = (await panel.locator("[data-motivo-sugerencia]").innerText().catch(() => "")).trim();
    ok("G12 el panel dice por qué se sugiere al doctor", (await marcada(page, RUIZ)) && porQue === `Se ofrece a ${RUIZ} porque va primero en el orden.`, porQue);
    const deGomez = await describe(GOMEZ);
    const dePerez = await describe(PEREZ);
    ok(
      "G5 el doctor que no puede sale deshabilitado con su motivo",
      (await opcion(page, GOMEZ).getAttribute("aria-disabled")) === "true" && deGomez === "Atiende de 08:00 a 13:00." && dePerez === "No atiende el lunes.",
      `Gómez="${deGomez}" Pérez="${dePerez}"`
    );
    const [deC1, deC2] = [await describe(C1), await describe(C2)];
    ok("G6 el consultorio sugerido llega elegido", (await marcada(page, C1)) && deC1 === "Sugerencia" && deC2 === "Libre", `C1="${deC1}" C2="${deC2}"`);
    await opcion(page, C2).click();
    ok("G6 se puede elegir otro consultorio libre", await until(() => marcada(page, C2), 10000));

    // -- G7: el bloque de lo elegido -------------------------------------------------------------
    const fantasma = page.locator(`[data-day="${LUN}"] [data-fantasma]`);
    const valido = (v) => until(async () => (await fantasma.getAttribute("data-valido")) === v, 60000);
    const bien = await valido("true");
    const dice = await fantasma.innerText();
    ok("G7 el bloque fantasma sigue lo elegido", bien && dice.includes("14:00") && (dice.includes(C2) || dice.includes("C2")), dice.replace(/\s+/g, " "));
    await capturar(page, "panel-fantasma");
    await hora.selectOption("15:00");
    const alerta = panel.getByRole("alert").filter({ hasText: "Nadie puede a esa hora. Prueba con otra hora." });
    await alerta.waitFor({ timeout: 60000 }).catch(() => {});
    ok(
      "G7 una hora que nadie puede lo dice y marca el fantasma",
      (await alerta.count()) === 1 && (await valido("false")) && (await boton.isDisabled())
    );
    await capturar(page, "panel-nadie-puede");

    // -- G8: guardar -------------------------------------------------------------------------------
    await hora.selectOption("14:00");
    await until(async () => (await opcion(page, C2).getAttribute("aria-disabled")) === "false", 60000);
    await opcion(page, C2).click();
    await until(() => boton.isEnabled(), 60000);
    const [post] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST", { timeout: 90000 }),
      boton.click(),
    ]);
    const id = (await post.json().catch(() => null))?.booking?.id ?? "";
    const enLaBase = await cita(id);
    const aviso = page.getByRole("status").filter({ hasText: `Cita agendada: ${nueva}, lunes, ` });
    await aviso.waitFor({ timeout: 20000 }).catch(() => {});
    const dicho = (await aviso.innerText().catch(() => "")).trim();
    const pintada = await until(async () => (await enCita(page, id).count()) === 1, 60000);
    ok(
      "G8 Agendar cita crea la cita en el consultorio elegido",
      post.status() === 201 && enLaBase?.sala_id === C.salas.c2 && pintada && dicho.endsWith(` a las 14:00, con ${RUIZ} en ${C2}.`) &&
        (await page.getByRole("button", { name: "Ver cita", exact: true }).isVisible()),
      `estado=${post.status()} pintada=${pintada} «${dicho}»`
    );
    await capturar(page, "panel-agendada");

    // -- G9: alguien se adelanta ----------------------------------------------------------------------
    await abrirEn("15:30-18:00");
    await elegirPersona(p3.nombre);
    await until(() => boton.isEnabled(), 60000);
    const contar = async () => (await sql`SELECT count(*)::int AS n FROM booking WHERE contact_id = ${p3.contactId}`)[0].n;
    const citasAntes = await contar();
    // En el otro consultorio: el 1 está en limpieza hasta las 15:40.
    await citaDePrueba(propietario, { contactId: p5.contactId, dia: LUN, hora: "15:30", ...deRuiz, sala: C.salas.c2 });
    const [rechazo] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST", { timeout: 90000 }),
      boton.click(),
    ]);
    const ocupada = panel.getByRole("alert").filter({ hasText: "Ese horario acaba de ocuparse." });
    await ocupada.waitFor({ timeout: 20000 }).catch(() => {});
    ok(
      "G9 si alguien ocupa la hora, el panel lo dice y no crea nada",
      rechazo.status() === 409 && (await ocupada.count()) === 1 && (await panel.isVisible()) && (await contar()) === citasAntes,
      `estado=${rechazo.status()} alerta=${await ocupada.count()}`
    );
    await panel.getByRole("button", { name: "Cerrar", exact: true }).click();

    // -- G10, G12: elegir a otro doctor -----------------------------------------------------------------
    const verTodo = page.locator("[data-contexto]").getByRole("button", { name: "Ver todo", exact: true });
    await verTodo.click();
    await tocarHora(page, LUN, "09:00");
    await until(async () => (await opcion(page, GOMEZ).getAttribute("aria-disabled").catch(() => null)) === "false", 60000);
    await opcion(page, GOMEZ).click();
    const conFoco = await until(async () => (await rejilla.getAttribute("data-foco")) === `profesional:${C.prof.gomez}`, 10000);
    ok("G10 elegir un doctor en el panel mueve el foco", conFoco, `${await rejilla.getAttribute("data-foco")}`);
    await panel.getByRole("button", { name: "Cerrar", exact: true }).click();
    await verTodo.click();
    await tocarHora(page, LUN, "09:30");
    const motivo = panel.locator("[data-motivo-sugerencia]");
    await motivo.waitFor({ timeout: 60000 }).catch(() => {});
    const deQuien = (await motivo.innerText().catch(() => "")).trim();
    await opcion(page, GOMEZ).click();
    const sinLinea = await until(async () => (await motivo.count()) === 0, 10000);
    ok("G12 al elegir a otro doctor la línea de sugerencia desaparece", deQuien.includes(RUIZ) && sinLinea, deQuien);
    await panel.getByRole("button", { name: "Cerrar", exact: true }).click();

    // -- G1: con teclado, ida y vuelta --------------------------------------------------------------------
    await enfocar(page, RUIZ);
    const primera = franja(page, LUN, "08:00-12:00");
    await primera.waitFor({ timeout: 20000 });
    await primera.focus();
    await page.keyboard.press("Enter");
    await panel.waitFor({ timeout: 20000 });
    await page.keyboard.press("Escape");
    const cerrado = await until(async () => (await panel.count()) === 0, 10000);
    const vuelve = await primera.evaluate((el) => document.activeElement === el);
    ok("G1 Esc cierra el panel y el foco vuelve", cerrado && vuelve, `cerrado=${cerrado} vuelve=${vuelve}`);
  } finally {
    await page.close().catch(() => {});
    await quitarPrecio(C.srv.sonrisa);
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// hueco
// ---------------------------------------------------------------------------

const buscador = (page) => page.getByRole("dialog", { name: "Buscar hueco", exact: true });
const abrirBuscador = async (page) => {
  await page.getByRole("button", { name: "Buscar hueco", exact: true }).click();
  await buscador(page).waitFor({ timeout: 20000 });
};

async function seccionHueco() {
  console.log("== hueco ==");
  await limpiarEstado();
  const page = await cuentas.operador.sesion.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const buscar = buscador(page);
  const tipoDe = (texto) => buscar.getByRole("button", { name: texto, exact: true });
  const filas = buscar.locator("[data-hueco-fila]");
  const textos = async () => (await filas.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  let consultas = 0;
  page.on("response", (r) => {
    if (r.url().includes("/api/calendar/availability")) consultas++;
  });

  try {
    await abrirSemana(page);
    await abrirBuscador(page);
    await tipoDe("Valoración · 30 min").waitFor({ timeout: 60000 }).catch(() => {});
    ok(
      "H1 Buscar hueco lista los tipos de cita",
      (await tipoDe("Valoración · 30 min").count()) === 1 && (await tipoDe("Endodoncia · 90 min").count()) === 1
    );

    await tipoDe("Valoración · 30 min").click();
    await filas.first().waitFor({ timeout: 60000 }).catch(() => {});
    const primeras = await textos();
    ok(
      "H2 salen como mucho 8 horas con doctor y consultorio",
      primeras.length >= 1 && primeras.length <= 8 &&
        primeras.every((t) => [RUIZ, GOMEZ, PEREZ].some((d) => t.includes(d)) && t.includes(", hasta las ")),
      primeras.join(" | ")
    );
    const enRejilla = await page.locator("[data-hueco]").count();
    ok("H2 las horas se dibujan en la rejilla", enRejilla === primeras.length, `rejilla=${enRejilla} filas=${primeras.length}`);
    await capturar(page, "hueco-lista");

    const antes = consultas;
    const tarde = buscar.getByRole("button", { name: "Tarde", exact: true });
    await tarde.click();
    const deTarde = async () => (await textos()).map((t) => t.slice(0, 5));
    const soloTarde = await until(async () => { const h = await deTarde(); return h.length > 0 && h.every((x) => x >= "12:00"); }, 10000);
    ok("H3 Tarde deja solo horas desde las 12:00 sin volver a consultar", soloTarde && consultas === antes, `${(await deTarde()).join(" ")} consultas=${consultas - antes}`);

    const primera = (await deTarde())[0];
    await filas.first().click();
    const panel = panelDeAgendar(page);
    await panel.waitFor({ timeout: 20000 });
    const marcados = async () => panel.locator('[role="radio"][aria-checked="true"]').count();
    await until(async () => (await marcados()) === 2, 60000);
    const tipo = await panel.getByLabel("Tipo de cita", { exact: true }).evaluate((el) => el.selectedOptions[0]?.textContent);
    const hora = await panel.getByLabel("Hora", { exact: true }).inputValue();
    const volver = panel.getByRole("button", { name: "Volver a los huecos", exact: true });
    ok(
      "H4 tocar una hora abre el panel con todo puesto",
      tipo === "Valoración · 30 min" && hora === primera && (await marcados()) === 2 && (await volver.isVisible()),
      `tipo=${tipo} hora=${hora}/${primera} marcados=${await marcados()}`
    );
    await volver.click();
    await filas.first().waitFor({ timeout: 20000 }).catch(() => {});
    ok(
      "H4 Volver a los huecos regresa a la lista",
      (await filas.count()) > 0 && (await tarde.getAttribute("aria-pressed")) === "true",
      `filas=${await filas.count()}`
    );

    await buscar.getByRole("button", { name: "Cambiar", exact: true }).click();
    await tipoDe("Ortodoncia · 60 min").click();
    await tarde.click();
    const nada = buscar.getByText("No quedan huecos de Ortodoncia en la tarde esta semana. Prueba con todo el día.", { exact: true });
    await nada.waitFor({ timeout: 60000 }).catch(() => {});
    const siguiente = buscar.getByRole("button", { name: "Buscar en la semana siguiente", exact: true });
    ok("H5 sin horas lo dice y ofrece la semana siguiente", (await nada.count()) === 1 && (await siguiente.isVisible()));
    await capturar(page, "hueco-sin-horas");
    await siguiente.click();
    const otra = sumarDias(LUN, 7);
    const avanzo = await until(async () => new URL(page.url()).searchParams.get("fecha") === otra, 20000);
    ok("H5 Buscar en la semana siguiente avanza la semana", avanzo, page.url());

    await buscar.getByRole("button", { name: "Cerrar", exact: true }).click();
    await abrirSemana(page);
    await enfocar(page, GOMEZ);
    await abrirBuscador(page);
    await tipoDe("Valoración · 30 min").click({ timeout: 60000 });
    await filas.first().waitFor({ timeout: 60000 }).catch(() => {});
    const deGomez = await textos();
    ok("H6 con foco en un doctor solo salen sus horas", deGomez.length > 0 && deGomez.every((t) => t.includes(GOMEZ)), deGomez.join(" | "));
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// accesible
// ---------------------------------------------------------------------------

const APARIENCIA_DE_VOCERO = { tema: "menta", letra: "urbanist", tamano: "normal", densidad: "normal" };
let aparienciaDeAntes = null;
/** El negocio en el tema «noche»: las cuentas de prueba no eligieron uno propio y ven el del negocio. */
async function temaOscuro() {
  // `null` si el negocio nunca eligió: vale la de Vocero, y con ella se deja.
  aparienciaDeAntes = (await api("/api/settings/appearance")).json.apariencia ?? APARIENCIA_DE_VOCERO;
  await ponerApariencia({ ...aparienciaDeAntes, tema: "noche" });
}
async function ponerApariencia({ tema, letra, tamano, densidad }) {
  const r = await api("/api/settings/appearance", { method: "PUT", body: { tema, letra, tamano, densidad } });
  if (r.status !== 200) throw new Error(`no se guardó la apariencia: ${r.status} ${JSON.stringify(r.json)}`);
}
const temaDeAntes = () => (aparienciaDeAntes ? ponerApariencia(aparienciaDeAntes) : undefined);

async function seccionAccesible() {
  console.log("== accesible ==");
  await limpiarEstado();
  const p6 = await personaSinChat(6);
  const A = await citaDePrueba(sesionDelPropietario(), {
    contactId: p6.contactId, dia: LUN, hora: "10:00", servicio: C.srv.valoracion, profesional: C.prof.ruiz, sala: C.salas.c1,
  });
  const page = await cuentas.operador.sesion.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const panel = panelDeAgendar(page);

  try {
    await abrirSemana(page);
    await fila(page, RUIZ).focus();
    await page.keyboard.press("Enter");
    ok("X1 el riel se usa con teclado", await until(() => presionada(page, RUIZ), 10000));

    const primera = page.locator(`[data-day="${LUN}"] [data-libre]`).first();
    await primera.waitFor({ timeout: 60000 });
    const nombre = (await primera.getAttribute("aria-label")) ?? "";
    ok("X2 cada franja tiene su nombre accesible", /^Agendar con Dra\. Ruiz, lunes, \d{1,2} de \p{L}+, libre de 08:00 a 10:00$/u.test(nombre), nombre);

    await primera.focus();
    await page.keyboard.press("Enter");
    await panel.waitFor({ timeout: 20000 });
    const enPersona = await panel.getByLabel("Persona", { exact: true }).evaluate((el) => document.activeElement === el);
    ok("X1 una franja abre el panel con Enter y el cursor queda en Persona", enPersona);

    await until(() => marcada(page, C1), 60000);
    await opcion(page, C1).focus();
    await page.keyboard.press("ArrowDown");
    const enC2 = await until(() => marcada(page, C2), 10000);
    // Laureles no es de quien mira: después del 2 no hay más que volver al 1.
    await page.keyboard.press("ArrowDown");
    const vuelve = await until(() => marcada(page, C1), 10000);
    const conFoco = await opcion(page, C1).evaluate((el) => document.activeElement === el);
    ok("X1 las flechas cambian de consultorio saltando los que no se pueden", enC2 && vuelve && conFoco, `C2=${enC2} C1=${vuelve} foco=${conFoco}`);

    await panel.getByLabel("Tipo de cita", { exact: true }).selectOption({ label: "Ortodoncia · 60 min" });
    await panel.getByLabel("Hora", { exact: true }).selectOption("12:00");
    const alerta = panel.getByRole("alert");
    await until(async () => (await alerta.count()) > 0, 60000);
    const dicho = (await alerta.first().innerText().catch(() => "")).trim();
    ok("X2 el problema de la hora es una alerta", dicho !== "", dicho);

    await page.keyboard.press("Escape");
    const sinPanel = await until(async () => (await panel.count()) === 0, 10000);
    const sigue = await presionada(page, RUIZ);
    await page.keyboard.press("Escape");
    const suelto = await until(async () => !(await presionada(page, RUIZ)), 10000);
    ok("X1 Esc cierra primero el panel y después quita el foco", sinPanel && sigue && suelto, `panel=${sinPanel} foco=${sigue} suelto=${suelto}`);

    // -- X3: tema oscuro -------------------------------------------------------------------
    try {
      await temaOscuro();
      await abrirSemana(page);
      await enfocar(page, RUIZ);
      await page.locator("[data-libre]").first().waitFor({ timeout: 60000 }).catch(() => {});
      const tema = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
      const seVen = [];
      for (const que of [riel(page), page.locator("[data-libre]").first(), page.locator("[data-sombra]").first(), enCita(page, A)]) seVen.push(await que.isVisible());
      ok("X3 en tema oscuro la semana tiene todo y no se desborda", tema === "dark" && seVen.every(Boolean) && (await ancho(page)), `tema=${tema} visibles=${seVen}`);
      await capturar(page, "accesible-oscuro");
      await page.locator(`[data-day="${LUN}"] [data-libre]`).first().click({ position: { x: 20, y: 2 } });
      await until(() => marcada(page, C1), 60000);
      await capturar(page, "accesible-oscuro-panel");
      await page.keyboard.press("Escape");
    } finally {
      await temaDeAntes();
    }

    // -- X4: 390 px -------------------------------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await abrirSemana(page);
    const selector = page.getByLabel("Ver la semana de");
    await selector.waitFor({ timeout: 60000 });
    ok("X4 la semana cabe en 390 px", (await ancho(page)) && (await selector.isVisible()));
    await selector.selectOption({ label: RUIZ });
    const tramo = page.locator(`[data-day="${LUN}"] [data-libre]`).first();
    await tramo.waitFor({ timeout: 60000 });
    await tramo.click({ position: { x: 20, y: 2 } });
    await panel.waitFor({ timeout: 20000 });
    await until(() => marcada(page, C1), 60000);
    const caja = await panel.boundingBox();
    ok(
      "X4 el panel cabe en 390 px",
      (await ancho(page)) && caja.x >= 0 && caja.y >= 0 && caja.x + caja.width <= 390 && caja.y + caja.height <= 844,
      JSON.stringify(caja)
    );
    await capturar(page, "accesible-390-panel");
    await page.keyboard.press("Escape");
    await until(async () => (await panel.count()) === 0, 10000);
    await abrirBuscador(page);
    ok("X4 Buscar hueco cabe en 390 px", (await buscador(page).isVisible()) && (await ancho(page)));
    await capturar(page, "accesible-390-hueco");
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  ver: seccionVer,
  franjas: seccionFranjas,
  panel: seccionPanel,
  hueco: seccionHueco,
  accesible: seccionAccesible,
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
