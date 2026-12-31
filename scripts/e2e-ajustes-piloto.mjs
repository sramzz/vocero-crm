/**
 * Self-test E2E de comportamiento — 081, Entrega 1: el horario de la semana en
 * «Disponibilidad», la vista previa de la plantilla y el color de acento en
 * Apariencia, con Playwright contra la app real.
 * Diseño: specs/081-ajustes-piloto-oral10-2/e2e.md § 4.1
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   horario   — la hoja «Horario de la semana»: abrir, guardar, cambios sin
 *               guardar, las direcciones viejas, un doctor inactivo y 390 px.
 *   plantilla — «Escribir primero» en Contactos y la plantilla de la Bandeja:
 *               campos con nombre y «Así lo leerá la persona».
 *   acento    — el color de acento en Apariencia, y Marca sin el selector.
 *
 * Las etiquetas son las del diseño: no se cambian sin cambiar la tabla. Corre
 * dos veces seguidas sobre la misma base. Con `CAPTURAS_DIR=<carpeta>` guarda
 * capturas de revisión (opcional).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-ajustes-piloto.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e`.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  BASE, C, CORRIDA, api, aprobar, conReintento, crearPlantilla, cuentaDeEquipo, encenderModo, guardias, limpiarEstado, navegador,
  nuevaSesion, ok, prepararBase, prepararCatalogo, prepararHorarios, resumen, secciones, sesionDelPropietario, sleep, sql, until,
} from "./lib/profesionales-e2e.mjs";

const VISTA = "/bookings/disponibilidad";
const PLAZO = 60000;
const PEDIDAS = secciones(["horario", "plantilla", "acento"]);

// ---------------------------------------------------------------------------
// Ayudantes
// ---------------------------------------------------------------------------

/** Como en e2e-disponibilidad-pantallas.mjs: nunca `networkidle` (el SSE no termina) y con un reintento. */
async function visitar(page, ruta) {
  const ir = () => page.goto(`${BASE}${ruta}`, { waitUntil: "load", timeout: 90000 });
  try {
    return await conReintento(ir, `GET ${ruta}`);
  } catch (e) {
    if (!/Timeout/.test(String(e?.message))) throw e;
    console.log(`  (la navegación a ${ruta} agotó el plazo: se espera a la app y se repite una vez)`);
    await until(async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200, 120000);
    return ir();
  }
}

const CAPTURAS = process.env.CAPTURAS_DIR ? path.resolve(process.env.CAPTURAS_DIR) : null;
async function capturar(page, nombre) {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), animations: "disabled" });
}

function exigir(r, estados, que) {
  if (!estados.includes(r.status)) throw new Error(`${que}: ${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
  return r.json;
}

const rutaDe = (page) => new URL(page.url()).pathname;
/** ¿Se llega a ver? Nunca lanza: la comprobación decide. */
const seVe = (localizador, ms = PLAZO) => localizador.first().waitFor({ timeout: ms }).then(() => true, () => false);
const boton = (donde, nombre) => donde.getByRole("button", { name: nombre, exact: true });
const campo = (donde, nombre) => donde.getByLabel(nombre, { exact: true });
const marcarPagina = (page) => page.evaluate(() => { window.__081 = 1; });
const noRecargo = (page) => page.evaluate(() => window.__081 === 1);
const sinDesplazamiento = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** La hoja se monta antes de que el editor termine de cargar: está lista cuando se ve su «Guardar». */
async function hojaLista(page) {
  const hoja = page.getByRole("dialog", { name: "Horario de la semana" });
  await hoja.getByRole("button", { name: "Guardar", exact: true }).waitFor({ timeout: 90000 });
  return hoja;
}

const SECCION = { plantilla: 1, atiende: 2, cerebro: 3 };
const telefono = (seccion, n) => `5730${SECCION[seccion]}${CORRIDA}${String(n).padStart(2, "0")}`; // 13 dígitos
async function persona(seccion, n, nombre = `Persona ${CORRIDA}-${SECCION[seccion]}${String(n).padStart(2, "0")}`) {
  const r = await api("/api/contacts", { method: "POST", body: { name: nombre, phone: telefono(seccion, n) } });
  if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${r.status}`);
  return { id: r.json.contact.id, telefono: telefono(seccion, n), nombre };
}

/** Cada sección en su página del propietario; si algo lanza, queda la captura. */
async function conPagina(nombre, fn) {
  console.log(`== ${nombre} ==`);
  const page = await sesionDelPropietario().newPage();
  page.setDefaultTimeout(PLAZO);
  try {
    await fn(page);
  } catch (e) {
    await capturar(page, `${nombre}-error`).catch(() => {});
    throw e;
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// horario
// ---------------------------------------------------------------------------

const seccionHorario = () => conPagina("horario", async (page) => {
  const DOC = C.prof.ruiz;
  const OTRO = C.prof.gomez;
  const franjas = async (id = DOC) => exigir(await api(`/api/agenda/profesionales/${id}/franjas`), [200], "no se leyó el horario").franjas;
  const activar = (id, activo) => api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { activo } });

  // La segunda corrida empieza como la primera: sin el sábado que esta sección añade.
  const deEntrada = await franjas();
  if (deEntrada.some((f) => f.dia === "sat" || f.dia === "sun")) {
    exigir(
      await api(`/api/agenda/profesionales/${DOC}/franjas`, { method: "PUT", body: { franjas: deEntrada.filter((f) => f.dia !== "sat" && f.dia !== "sun") } }),
      [200], "no se limpió el horario"
    );
  }
  const alta = exigir(
    await api("/api/agenda/profesionales", { method: "POST", body: { nombre: `Doctor inactivo ${CORRIDA}`, especialidadIds: [C.esp.general] } }),
    [201], "no se creó el doctor inactivo"
  );
  const INACTIVO = alta.profesional.id;
  exigir(await activar(INACTIVO, false), [200], "no se desactivó");

  const enElPanel = (id) => page.locator(`button[data-profesional="${id}"]`);
  const cadaSemana = page.getByRole("region", { name: "Cada semana", exact: true });
  const hoja = page.getByRole("dialog", { name: "Horario de la semana" });
  const pregunta = page.getByText("Tienes cambios sin guardar en el horario de la semana.", { exact: true });
  const guardado = () => hoja.getByText("Horario guardado.", { exact: true });
  const abrirHoja = async () => {
    await boton(page, "Editar horario semanal").click();
    return hojaLista(page);
  };
  const guardar = async () => {
    await boton(hoja, "Guardar").click();
    return seVe(guardado());
  };

  // -- H1: abrir la hoja -----------------------------------------------------
  await visitar(page, `${VISTA}?profesional=${DOC}`);
  await boton(page, "Editar horario semanal").waitFor();
  await marcarPagina(page);
  await abrirHoja();
  ok("H1 Editar horario semanal abre la hoja sin cambiar de ruta", rutaDe(page) === VISTA && (await noRecargo(page)), `ruta=${rutaDe(page)}`);
  await capturar(page, "horario-1440");

  await page.setViewportSize({ width: 1280, height: 800 });
  const cajaDe = async () => hoja.boundingBox();
  const derechas = () => page.locator("[data-mes]").evaluateAll((ms) => ms.map((m) => Math.round(m.getBoundingClientRect().right)));
  await until(async () => (await derechas()).every((x) => x > 0), 10000);
  const [enAncho, meses, cabe1280] = [await cajaDe(), await derechas(), await sinDesplazamiento(page)];
  ok("H1 en 1280 px la hoja y el calendario se ven a la vez", meses.length === 3 && meses.every((x) => x <= enAncho.x) && cabe1280,
    `meses=${meses} hoja x=${enAncho.x} cabe=${cabe1280}`);
  await capturar(page, "horario-1280");

  await page.setViewportSize({ width: 1024, height: 768 });
  const [enMediana, cabe1024] = [await cajaDe(), await sinDesplazamiento(page)];
  ok("H1 en 1024 px la hoja va encima sin desplazamiento horizontal",
    (await hoja.isVisible()) && Math.abs(enMediana.width - 460) <= 1 && Math.round(enMediana.x + enMediana.width) === 1024 && cabe1024,
    `hoja=${JSON.stringify(enMediana)} cabe=${cabe1024}`);
  await capturar(page, "horario-1024");
  await page.setViewportSize({ width: 1440, height: 900 });

  // -- H2: lo mismo que hacía el editor -----------------------------------------
  const controles = {
    copiarDe: await seVe(campo(hoja, "Copiar horario de…")),
    inicio: await campo(hoja, "Lunes, franja 1: inicio").isVisible(),
    otra: await boton(hoja, "+ otra franja del lunes").isVisible(),
    copiarA: await boton(hoja, "Copiar el lunes a…").isVisible(),
    guardar: await boton(hoja, "Guardar").isVisible(),
  };
  ok("H2 la hoja tiene los controles del editor", Object.values(controles).every(Boolean), JSON.stringify(controles));
  const titulos = await hoja.getByRole("heading", { name: "Horario de la semana", exact: true }).count();
  ok("H2 la hoja muestra un solo título", titulos === 1, `títulos=${titulos}`);

  const atiende = campo(hoja, "Lunes, franja 1: Atiende");
  await atiende.selectOption({ label: "Solo algunos…" });
  const casillas = await hoja.getByRole("group", { name: "Lunes, franja 1", exact: true }).getByRole("checkbox").count();
  ok("H2 Solo algunos muestra los tipos del doctor en la hoja", casillas > 0, `casillas=${casillas}`);
  await atiende.selectOption({ label: "Todo" });

  // -- H3: guardar pone al día la pantalla ----------------------------------------
  const filasAntes = await cadaSemana.locator("li").count();
  await boton(hoja, "+ otra franja del sábado").click();
  await campo(hoja, "Sábado, franja 1: inicio").fill("08:00");
  await campo(hoja, "Sábado, franja 1: fin").fill("12:00");
  const guardoSabado = await guardar();
  const sumoUna = await until(async () => (await cadaSemana.locator("li").count()) === filasAntes + 1, PLAZO);
  ok("H3 guardar actualiza Cada semana sin recargar", guardoSabado && Boolean(sumoUna) && (await noRecargo(page)) && rutaDe(page) === VISTA,
    `guardó=${guardoSabado} filas antes=${filasAntes} ahora=${await cadaSemana.locator("li").count()}`);
  const sabado = (await franjas()).filter((f) => f.dia === "sat").map((f) => `${f.inicio}-${f.fin}`);
  ok("H3 el horario quedó guardado", sabado.join() === "08:00-12:00", sabado.join());

  const fueraDeHorario = hoja.getByText("Hay horas fuera del horario de atención: no se ofrecerán.", { exact: true });
  await boton(hoja, "+ otra franja del domingo").click();
  await campo(hoja, "Domingo, franja 1: inicio").fill("09:00");
  await campo(hoja, "Domingo, franja 1: fin").fill("10:00");
  await boton(hoja, "Guardar").click();
  ok("H2 una franja fuera del horario de atención avisa en la hoja", await seVe(fueraDeHorario));

  await boton(hoja, "Quitar franja 1 del domingo").click();
  const sinCampo = await until(async () => (await campo(hoja, "Domingo, franja 1: inicio").count()) === 0, 10000);
  await boton(hoja, "Guardar").click();
  const sinAviso = await until(async () => (await fueraDeHorario.count()) === 0, PLAZO);
  const domingos = (await franjas()).filter((f) => f.dia === "sun").length;
  ok("H2 Quitar franja quita la fila y se guarda", Boolean(sinCampo) && Boolean(sinAviso) && domingos === 0,
    `sinCampo=${Boolean(sinCampo)} sinAviso=${Boolean(sinAviso)} domingos=${domingos}`);

  // -- H5: cambios sin guardar ------------------------------------------------------
  await visitar(page, `${VISTA}?profesional=${DOC}`);
  await boton(page, "Editar horario semanal").waitFor();
  await abrirHoja();
  await boton(hoja, "Cerrar").click();
  const cerroSolo = await until(async () => (await hoja.count()) === 0, 10000);
  ok("H5 sin cambios la hoja cierra sin preguntar", Boolean(cerroSolo) && (await pregunta.count()) === 0, `cerró=${Boolean(cerroSolo)}`);

  await abrirHoja();
  const fin = campo(hoja, "Lunes, franja 1: fin");
  const finDeAntes = await fin.inputValue();
  await fin.fill("11:30");
  await boton(hoja, "Cerrar").click();
  const pregunto = await seVe(pregunta, 10000);
  ok("H5 cerrar con cambios pregunta antes de descartar", pregunto && (await hoja.isVisible()), `pregunta=${pregunto}`);
  await capturar(page, "horario-cambios-sin-guardar");

  const seguir = async () => {
    await boton(page, "Seguir editando").click();
    return until(async () => (await pregunta.count()) === 0, 10000);
  };
  await seguir();
  ok("H5 Seguir editando conserva el cambio", (await fin.inputValue()) === "11:30", `fin=${await fin.inputValue()}`);

  await page.keyboard.press("Escape");
  const conEsc = await seVe(pregunta, 10000);
  await sleep(1000);
  const sigue = await pregunta.isVisible();
  const hojaDebajo = await hoja.isVisible();
  await page.keyboard.press("Escape");
  const cierraLaPregunta = await until(async () => (await pregunta.count()) === 0, 10000);
  await sleep(500);
  ok("H5 Esc con cambios pregunta y no cierra la hoja", conEsc && sigue && hojaDebajo && Boolean(cierraLaPregunta) && (await hoja.isVisible()),
    `pregunta=${conEsc} sigue=${sigue} hoja=${hojaDebajo} segundo Esc=${Boolean(cierraLaPregunta)} hoja al final=${await hoja.isVisible()}`);

  await enElPanel(OTRO).click();
  const alCambiar = await seVe(pregunta, 10000);
  const elegido = await enElPanel(DOC).getAttribute("aria-pressed");
  ok("H5 cambiar de doctor con cambios pregunta", alCambiar && elegido === "true", `pregunta=${alCambiar} DOC aria-pressed=${elegido}`);
  await seguir();

  await boton(page, "Agregar").click();
  const alAgregar = await seVe(pregunta, 10000);
  const formularios = await page.getByRole("dialog", { name: "Agregar horario", exact: true }).count();
  ok("H5 Agregar con cambios pregunta", alAgregar && formularios === 0, `pregunta=${alAgregar} formularios=${formularios}`);
  await seguir();

  await boton(hoja, "Cerrar").click();
  await boton(page, "Descartar cambios").click();
  const descarto = await until(async () => (await hoja.count()) === 0, 10000);
  const enServidor = (await franjas()).filter((f) => f.dia === "mon").map((f) => f.fin);
  ok("H5 Descartar cambios cierra la hoja y no guarda", Boolean(descarto) && enServidor.includes(finDeAntes) && !enServidor.includes("11:30"),
    `cerró=${Boolean(descarto)} servidor=${enServidor}`);

  // -- H6: las ausencias, en un solo lugar ----------------------------------------------
  await abrirHoja();
  const restos = {
    encabezado: await hoja.getByRole("heading", { name: "No atiende", exact: true }).count(),
    lista: (await hoja.getByText("Ausencias por venir").count()) + (await hoja.getByRole("list", { name: "Ausencias por venir" }).count()),
    enlace: await hoja.getByText("Agregar ausencia").count(),
  };
  ok("H6 la hoja no lista ausencias ni tiene Agregar ausencia", Object.values(restos).every((n) => n === 0), JSON.stringify(restos));
  await visitar(page, `${VISTA}?profesional=${DOC}&accion=no-atiende`);
  ok("H6 accion=no-atiende sigue abriendo el formulario", await seVe(page.getByRole("dialog", { name: "Nueva ausencia", exact: true }))); // [ya pasa]

  // -- H7: las direcciones viejas --------------------------------------------------------
  await visitar(page, `/settings/profesionales/${DOC}`);
  await hojaLista(page);
  const url = new URL(page.url());
  ok("H7 la dirección vieja del editor redirige a la hoja",
    url.pathname === VISTA && url.searchParams.get("profesional") === DOC && url.searchParams.get("accion") === "semana", `${url.pathname}${url.search}`);
  const noExiste = await visitar(page, "/settings/profesionales/prof_no_existe");
  ok("H7 un doctor que no existe sigue dando 404", noExiste?.status() === 404, `status=${noExiste?.status()}`); // [ya pasa]
  await visitar(page, `${VISTA}/semana`);
  const aDoctores = await until(async () => rutaDe(page) === "/settings/profesionales", PLAZO);
  ok("H7 quien no es doctor va a Doctores desde la dirección de la cuenta", Boolean(aDoctores), `ruta=${rutaDe(page)}`); // [ya pasa]

  // -- H8: la fila de Doctores -------------------------------------------------------------
  const enlace = page.locator(`a[href="${VISTA}?profesional=${DOC}"]`);
  const hayEnlace = await seVe(enlace);
  const texto = hayEnlace ? (await enlace.first().innerText()).trim() : null;
  const viejos = await page.getByRole("link", { name: "Horario", exact: true }).count();
  ok("H8 la fila de Doctores enlaza a Disponibilidad", texto === "Disponibilidad" && viejos === 0, `enlace=${texto} «Horario»=${viejos}`);

  // -- H9: un doctor inactivo -----------------------------------------------------------------
  const avisoInactivo = page.getByText("Inactivo: no se ofrece hasta que lo actives.", { exact: true });
  await visitar(page, `${VISTA}?profesional=${INACTIVO}`);
  const conAviso = await seVe(avisoInactivo);
  const textoInactivo = conAviso ? await enElPanel(INACTIVO).innerText() : "";
  ok("H9 un doctor inactivo se abre por enlace con su aviso", conAviso && textoInactivo.includes(" · inactivo"), `aviso=${conAviso} panel=${JSON.stringify(textoInactivo)}`);
  await capturar(page, "horario-inactivo");

  await abrirHoja();
  await boton(hoja, "+ otra franja del lunes").click();
  await campo(hoja, "Lunes, franja 1: inicio").fill("09:00");
  await campo(hoja, "Lunes, franja 1: fin").fill("10:00");
  const guardoInactivo = await guardar();
  const delInactivo = (await franjas(INACTIVO)).map((f) => `${f.dia} ${f.inicio}-${f.fin}`);
  ok("H9 el horario de un doctor inactivo se puede guardar", guardoInactivo && delInactivo.join() === "mon 09:00-10:00", `guardó=${guardoInactivo} servidor=${delInactivo}`);

  // «Guardar» vuelve a leer: la hoja se cierra cuando ya no hay nada pendiente.
  await boton(hoja, "Cerrar").click();
  await enElPanel(DOC).click();
  const saleDeLaLista = await until(async () => (await enElPanel(DOC).getAttribute("aria-pressed")) === "true" && (await enElPanel(INACTIVO).count()) === 0, PLAZO);
  ok("H9 al elegir otro doctor el inactivo sale de la lista", Boolean(saleDeLaLista), `botones del inactivo=${await enElPanel(INACTIVO).count()}`);

  const activos = Object.values(C.prof);
  try {
    for (const id of activos) exigir(await activar(id, false), [200], `no se desactivó ${id}`);
    await visitar(page, `${VISTA}?profesional=${INACTIVO}`);
    const seAbre = await seVe(avisoInactivo);
    const vacio = await page.getByText(/^Sin (doctores|profesionales)$/i).count();
    ok("H9 sin doctores activos, el inactivo se abre igual", seAbre && vacio === 0, `aviso=${seAbre} estado vacío=${vacio}`);
  } finally {
    for (const id of activos) exigir(await activar(id, true), [200], `no se volvió a activar ${id}`);
  }

  // -- H10: en el teléfono ---------------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await visitar(page, `${VISTA}?profesional=${DOC}&accion=semana`);
  await hojaLista(page);
  const [enTelefono, cabe390] = [await cajaDe(), await sinDesplazamiento(page)];
  ok("H10 en 390 px la hoja ocupa la pantalla", enTelefono.width === 390 && enTelefono.y === 0 && cabe390, `hoja=${JSON.stringify(enTelefono)} cabe=${cabe390}`);
  const g = await boton(hoja, "Guardar").boundingBox();
  ok("H10 en 390 px Guardar queda a la vista", g !== null && g.y >= 0 && g.y + g.height <= 844, `guardar=${JSON.stringify(g)}`);
  await capturar(page, "horario-390");
});

// ---------------------------------------------------------------------------
// plantilla
// ---------------------------------------------------------------------------

const LISTO_PARA_ENVIAR = "Iniciar conversación";

/** Abre «Escribir primero» desde la fila de la persona y espera sus plantillas. */
async function escribirA(page, quien) {
  await visitar(page, "/contacts");
  const fila = page.getByRole("listitem").filter({ hasText: quien.nombre });
  await fila.first().getByRole("button", { name: "Escribir primero" }).click();
  const dialogo = page.getByRole("dialog", { name: "Escribir primero" });
  await campo(dialogo, "Plantilla para iniciar").waitFor();
  return dialogo;
}

const globoDe = (donde) => donde.locator("[data-vista-previa]");
const marcasDe = (donde) => donde.locator("[data-vista-previa] [data-falta]");
const seLee = async (donde, texto) => (await donde.innerText()).includes(texto);

/** El último mensaje que salió para esa persona, como quedó guardado. */
async function ultimoSaliente(contactId) {
  const filas = await sql`SELECT m.text FROM message m JOIN conversation c ON c.id = m.conversation_id
    WHERE c.organization_id = ${C.organizationId} AND c.contact_id = ${contactId} AND m.direction = 'out'
    ORDER BY m.created_at DESC LIMIT 1`;
  return filas[0]?.text ?? null;
}

const seccionPlantilla = () => conPagina("plantilla", async (page) => {
  const saludo = await crearPlantilla("saludo", "Hola {{1}}, te escribimos de la clínica.\nTu cita es el {{2}} a las {{3}}.");
  const sinSaludo = await crearPlantilla("sin_saludo", "Recordatorio: {{1}} tiene cita pendiente.");
  for (const t of [saludo, sinSaludo]) if (!(await aprobar(t.name))) throw new Error(`no se aprobó ${t.name}`);
  const conNombre = await persona("plantilla", 0);
  const otra = await persona("plantilla", 1);
  const sinNombre = await persona("plantilla", 9, telefono("plantilla", 9));

  let dialogo = await escribirA(page, conNombre);
  const arriba = await dialogo.innerText();
  ok("P9 la frase de arriba vale para cualquier persona",
    arriba.includes("No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada.") && !/nunca te ha escrito/i.test(arriba),
    arriba.slice(0, 200)
  );

  await campo(dialogo, "Plantilla para iniciar").selectOption(saludo.id);
  const region = await seVe(dialogo.getByRole("region", { name: "Así lo leerá la persona" }));
  let globo = await globoDe(dialogo).innerText();
  ok("P1 la vista previa muestra el texto con sus saltos de línea", region && globo.includes("te escribimos de la clínica.\nTu cita es el"), JSON.stringify(globo));

  const nombre = await campo(dialogo, "Nombre de la persona").inputValue();
  ok("P2 el nombre de la persona viene puesto", nombre === "Persona" && globo.startsWith("Hola Persona,"), `campo=${nombre} globo=${JSON.stringify(globo)}`);

  const datos = [await campo(dialogo, "Dato 2").count(), await campo(dialogo, "Dato 3").count()];
  const pistas = [await seLee(dialogo, "Va después de “Tu cita es el”"), await seLee(dialogo, "Va después de “a las”")];
  ok("P3 los otros huecos se llaman Dato N y dicen dónde van", datos.join() === "1,1" && pistas.every(Boolean), `campos=${datos} pistas=${pistas}`);

  const falta = boton(dialogo, "Falta: Dato 2, Dato 3");
  const apagado = (await seVe(falta, 5000)) && (await falta.isDisabled());
  const marcas = await marcasDe(dialogo).count();
  ok("P5 con un hueco vacío el botón dice qué falta", apagado && marcas === 2, `deshabilitado=${apagado} marcas=${marcas}`);
  await capturar(page, "plantilla-faltan");

  const posts = [];
  const anotar = (r) => { if (r.method() === "POST") posts.push(new URL(r.url()).pathname); };
  page.on("request", anotar);
  await campo(dialogo, "Dato 2").fill("lunes");
  const cambio = await until(async () => (await globoDe(dialogo).innerText()).includes("Tu cita es el lunes"), 5000);
  const queda = await marcasDe(dialogo).count();
  page.off("request", anotar);
  ok("P4 escribir cambia la vista previa", Boolean(cambio) && queda === 1 && posts.length === 0, `cambió=${Boolean(cambio)} marcas=${queda} posts=${posts}`);

  ok("P6 la nota de encabezado, pie y botones está", await seLee(dialogo, "Si la plantilla tiene encabezado, pie o botones en Meta, también le llegan."));

  await campo(dialogo, "Dato 3").fill("10:00");
  await boton(dialogo, LISTO_PARA_ENVIAR).waitFor();
  globo = await globoDe(dialogo).innerText();
  await capturar(page, "plantilla-completa");
  await boton(dialogo, LISTO_PARA_ENVIAR).click();
  await page.waitForURL((u) => u.pathname === "/inbox");
  await until(async () => (await ultimoSaliente(conNombre.id)) !== null);
  const salio = await ultimoSaliente(conNombre.id);
  ok("P1 lo enviado es lo que mostró la vista previa", salio === globo && globo.includes("el lunes a las 10:00."), `vista=${JSON.stringify(globo)} enviado=${JSON.stringify(salio)}`);

  dialogo = await escribirA(page, otra);
  await campo(dialogo, "Plantilla para iniciar").selectOption(sinSaludo.id);
  const dato1 = await seVe(campo(dialogo, "Dato 1"), 5000);
  const conSaludo = await campo(dialogo, "Nombre de la persona").count();
  const pista = await seLee(dialogo, "Va antes de “tiene cita pendiente”");
  ok("P3 sin saludo todos los huecos son Dato N", dato1 && conSaludo === 0 && pista, `dato1=${dato1} nombre=${conSaludo} pista=${pista}`);

  dialogo = await escribirA(page, sinNombre);
  await campo(dialogo, "Plantilla para iniciar").selectOption(saludo.id);
  const vacio = await campo(dialogo, "Nombre de la persona").inputValue();
  const pide = await seVe(dialogo.getByRole("button", { name: /^Falta: Nombre de la persona/ }), 5000);
  ok("P7 un contacto sin nombre deja el campo vacío", vacio === "" && pide, `campo=${JSON.stringify(vacio)} botón=${pide}`);

  await visitar(page, `/inbox?contact=${conNombre.id}`);
  await campo(page, "Plantilla aprobada").selectOption(saludo.id);
  const enBandeja = await campo(page, "Nombre de la persona").inputValue();
  const vista = await seVe(page.getByRole("region", { name: "Así lo leerá la persona" }));
  const atiende = await page.getByText("Quién atiende la respuesta").count();
  await capturar(page, "plantilla-bandeja");
  // La tarjeta del chat recorta: se baja como lo haría una persona, por la zona que se desplaza, y el botón debe quedar a la vista.
  const alcanza = await boton(page, "Falta: Dato 2, Dato 3").evaluate((b) => {
    let zona = b.parentElement;
    while (zona && !/auto|scroll/.test(getComputedStyle(zona).overflowY)) zona = zona.parentElement;
    if (zona) zona.scrollTop = zona.scrollHeight;
    const caja = b.getBoundingClientRect();
    return caja.bottom <= Math.min(window.innerHeight, b.closest('[role="region"]').getBoundingClientRect().bottom);
  });
  ok("P8 la Bandeja usa el mismo formulario", enBandeja === "Persona" && vista && atiende === 0 && alcanza, `campo=${enBandeja} vista=${vista} atiende=${atiende} botón a la vista=${alcanza}`);
  await capturar(page, "plantilla-bandeja-abajo");
});

// ---------------------------------------------------------------------------
// acento
// ---------------------------------------------------------------------------

const DE_FABRICA = "#0d5bff";
const CIRUELA = "Ciruela";
const APARIENCIA = "/settings/appearance";
const RUTA_MARCA = "/api/settings/branding";

const acentoDe = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
const marca = async (sesion) => exigir(await api(RUTA_MARCA, {}, sesion), [200], "no se leyó la marca").branding;
const elegirTema = (page, nombre) => page.getByRole("radio", { name: nombre, exact: true }).click();

/** `--accent` de la pantalla de entrada para quien no tiene sesión. */
async function acentoDeEntrada() {
  const contexto = await nuevaSesion(81);
  try {
    const page = await contexto.newPage();
    await visitar(page, "/login");
    return await acentoDe(page);
  } finally {
    await contexto.close();
  }
}

const seccionAcento = () => conPagina("acento", async (page) => {
  const SUP = await cuentaDeEquipo(`sup081-${CORRIDA}@prueba.test`, "supervisor", Object.values(C.sedes));
  try {
    const antes = await marca();
    const entradaAntes = await acentoDeEntrada();
    await visitar(page, APARIENCIA);
    const acentoAntes = await acentoDe(page);

    const titulo = await seVe(page.getByRole("heading", { name: "Color de acento", exact: true }));
    const colores = [];
    for (const n of ["Azul Vocero", "Azul acero", "Grafito", "Verde apagado", CIRUELA]) colores.push(await boton(page, n).count());
    const propio = await campo(page, "Personalizado").count();
    const muestra = await page.getByRole("region", { name: "Muestra del color" }).count();
    const guardar = await boton(page, "Guardar color").count();
    ok("M1 el propietario ve Color de acento en Apariencia",
      titulo && colores.every((n) => n === 1) && propio === 1 && muestra === 1 && guardar === 1,
      `título=${titulo} colores=${colores} personalizado=${propio} muestra=${muestra} guardar=${guardar}`
    );
    await capturar(page, "acento-apariencia");

    await boton(page, CIRUELA).click();
    await boton(page, "Guardar color").click();
    const dice = await seVe(page.getByText("Color guardado ✓"));
    await capturar(page, "acento-guardado");
    const despues = await marca();
    await visitar(page, "/contacts");
    const acentoNuevo = await acentoDe(page);
    ok("M2 guardar el color cambia el acento de la app",
      dice && despues.accent !== antes.accent && acentoNuevo !== "" && acentoNuevo !== acentoAntes,
      `aviso=${dice} guardado=${antes.accent}→${despues.accent} --accent=${acentoAntes}→${acentoNuevo}`
    );
    const resto = (m) => JSON.stringify([m.name, m.currency, m.favicon ?? null]);
    ok("M2 guardar el color conserva nombre, moneda y favicon", resto(despues) === resto(antes), `${resto(antes)} → ${resto(despues)}`);

    const entradaDespues = await acentoDeEntrada();
    ok("M2 la pantalla de entrada usa el color nuevo", entradaDespues !== "" && entradaDespues !== entradaAntes, `${entradaAntes} → ${entradaDespues}`);

    await visitar(page, APARIENCIA);
    const temaEs = (id) => until(() => page.evaluate((x) => document.documentElement.getAttribute("data-tema") === x, id), 10000);
    await elegirTema(page, "Vocero");
    const enVocero = (await temaEs("vocero")) ? await acentoDe(page) : null;
    await elegirTema(page, "Papel");
    const enPapel = (await temaEs("papel")) ? await acentoDe(page) : null;
    const trasTema = (await marca()).accent;
    await elegirTema(page, "Vocero");
    await temaEs("vocero");
    ok("M5 cambiar a otro tema claro conserva el acento", Boolean(enVocero) && enVocero === enPapel && trasTema === despues.accent, `vocero=${enVocero} papel=${enPapel} guardado=${trasTema}`); // [ya pasa]

    await visitar(page, "/settings/branding");
    await boton(page, "Guardar marca").waitFor();
    const quedan = [
      await page.getByText("Color de acento", { exact: true }).count(),
      await page.getByText("Personalizado").count(),
      await page.getByText("Botón de ejemplo").count(),
      // Otras tarjetas de la página sí hablan del color de la marca: se mira solo la de «Marca del CRM».
      await page.getByText(/^Este CRM es tuyo: .*tu color/).count(),
    ];
    const enlace = await page.getByRole("link", { name: "El color de acento ahora se cambia en Apariencia." }).getAttribute("href");
    ok("M4 Marca ya no tiene el selector y enlaza a Apariencia", quedan.every((n) => n === 0) && enlace === APARIENCIA, `quedan=${quedan} enlace=${enlace}`);
    await capturar(page, "acento-marca");

    await boton(page, "Guardar marca").click();
    const guardada = await seVe(page.getByText("Marca guardada ✓"));
    const trasNombre = await marca();
    ok("M4 guardar el nombre en Marca conserva el color", guardada && trasNombre.accent === despues.accent, `aviso=${guardada} accent=${trasNombre.accent}`);

    const vacio = await api(RUTA_MARCA, { method: "PUT", body: {} });
    ok("M2 un cuerpo vacío da 422", vacio.status === 422, `status=${vacio.status}`);
    const { name, accent, currency } = trasNombre;
    const completo = await api(RUTA_MARCA, { method: "PUT", body: { name, accent, currency } });
    ok("M2 el cuerpo completo sigue valiendo", completo.status === 200, `status=${completo.status}`); // [ya pasa]

    const suya = await SUP.sesion.newPage();
    suya.setDefaultTimeout(PLAZO);
    await visitar(suya, APARIENCIA);
    const frase = await seVe(suya.getByText("El color de acento es el mismo para todo el equipo: lo elige el propietario."));
    const suBoton = await boton(suya, "Guardar color").count();
    ok("M3 quien no es propietario no ve la tarjeta y lee la frase", frase && suBoton === 0, `frase=${frase} botón=${suBoton}`);
    await capturar(suya, "acento-supervisor");

    const prohibido = await api(RUTA_MARCA, { method: "PUT", body: { accent: "#112233" } }, SUP.sesion);
    const intacto = (await marca()).accent;
    ok("M6 un supervisor recibe 403 al guardar el color", prohibido.status === 403 && intacto === despues.accent, `status=${prohibido.status} accent=${intacto}`); // [ya pasa]
  } finally {
    exigir(await api(RUTA_MARCA, { method: "PUT", body: { accent: DE_FABRICA } }), [200], "el color no volvió al de fábrica");
    await SUP.sesion.close();
  }
});

// ---------------------------------------------------------------------------

async function main() {
  await guardias({ profesionales: true });
  await prepararBase();
  await prepararCatalogo();
  await limpiarEstado();
  await prepararHorarios();
  await encenderModo();
  try {
    if (PEDIDAS.includes("horario")) await seccionHorario();
    if (PEDIDAS.includes("plantilla")) await seccionPlantilla();
    if (PEDIDAS.includes("acento")) await seccionAcento();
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
