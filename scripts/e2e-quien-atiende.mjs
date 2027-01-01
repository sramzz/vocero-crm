/**
 * Self-test E2E de comportamiento — 081, Entrega 2: quién atiende la respuesta
 * al escribir primero desde Contactos, y lo que el cerebro ve de la plantilla.
 * Diseño: specs/081-ajustes-piloto-oral10-2/e2e.md § 4.2
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   atiende — «Agente» o «Yo»: lo que ofrece el GET, lo que hace el POST según
 *             la situación de la conversación, y el formulario de Contactos.
 *   cerebro — `conversation.plantillasEnviadas` en `GET /api/bot/context`.
 *
 * Las etiquetas son las del diseño: no se cambian sin cambiar la tabla. Corre
 * dos veces seguidas sobre la misma base. Con `CAPTURAS_DIR=<carpeta>` guarda
 * capturas de revisión (opcional).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-quien-atiende.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e`, y libre el puerto de `BRAIN_DISPATCH_URL`
 * (3261): ahí levanta el cerebro falso. Al terminar deja el agente apagado.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { levantarCerebroFalso } from "./lib/cerebro-falso.mjs";
import {
  BASE, C, CORRIDA, PN, api, aprobar, asumir, cerebro, conReintento, crearPlantilla, cuentaDeEquipo, encenderModo, guardias,
  limpiarEstado, navegador, ok, omitir, outbox, prepararBase, prepararCatalogo, prepararHorarios, resumen, secciones,
  sesionDelPropietario, sleep, sql, until,
} from "./lib/profesionales-e2e.mjs";

const PLAZO = 60000;
const PEDIDAS = secciones(["atiende", "cerebro"]);
const TEXTO_CAMBIO = "Cambió la atención de esta conversación. Vuelve a abrir el formulario.";

// ---------------------------------------------------------------------------
// Ayudantes
// ---------------------------------------------------------------------------

/** Como en e2e-ajustes-piloto.mjs: nunca `networkidle` (el SSE no termina) y con un reintento. */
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

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json)}`;
const rutaDe = (page) => new URL(page.url()).pathname;
/** ¿Se llega a ver? Nunca lanza: la comprobación decide. */
const seVe = (localizador, ms = PLAZO) => localizador.first().waitFor({ timeout: ms }).then(() => true, () => false);
const boton = (donde, nombre) => donde.getByRole("button", { name: nombre, exact: true });
const campo = (donde, nombre) => donde.getByLabel(nombre, { exact: true });
const radio = (donde, nombre) => donde.getByRole("radio", { name: nombre, exact: true });

const SECCION = { plantilla: 1, atiende: 2, cerebro: 3 };
const telefono = (seccion, n) => `5730${SECCION[seccion]}${CORRIDA}${String(n).padStart(2, "0")}`; // 13 dígitos
async function persona(seccion, n, nombre = `Persona ${CORRIDA}-${SECCION[seccion]}${String(n).padStart(2, "0")}`) {
  const r = await api("/api/contacts", { method: "POST", body: { name: nombre, phone: telefono(seccion, n) } });
  if (r.status !== 201) throw new Error(`no se creó ${nombre}: ${r.status}`);
  return { id: r.json.contact.id, telefono: telefono(seccion, n), nombre };
}

/** El interruptor del Agente. Encenderlo exige el `/health` del cerebro, que el CRM guarda 15 s. */
async function agente(enabled) {
  const fin = Date.now() + 25000;
  for (;;) {
    const r = await api("/api/agent/profile", { method: "PUT", body: { enabled } });
    if (r.status !== 409 || !enabled || Date.now() > fin) return r;
    await sleep(1000);
  }
}

const rutaInicio = (quien) => `/api/contacts/${quien.id}/start-conversation`;
const situacion = (quien, sesion) => api(rutaInicio(quien), {}, sesion);
const escribir = (quien, cuerpo, sesion) =>
  api(rutaInicio(quien), { method: "POST", body: { templateId: SALUDO.id, variables: ["Ana", "lunes", "10:00"], ...cuerpo } }, sesion);

let entrantes = 0;
/** La persona escribe por el wa-mock, y se espera a que el mensaje quede guardado. */
async function entrante(quien, texto = `Hola (${CORRIDA})`) {
  const waMessageId = `wamid.e2e.081.${quien.telefono}.${++entrantes}`;
  await api("/api/dev/wa-mock/inbound", {
    method: "POST", timeout: 180000,
    body: { phoneNumberId: PN, from: quien.telefono, name: quien.nombre, text: texto, waMessageId },
  });
  const llego = await until(async () => (await sql`SELECT 1 FROM message WHERE organization_id = ${C.organizationId} AND wa_message_id = ${waMessageId}`).length > 0);
  if (!llego) throw new Error(`no entró el mensaje de ${quien.nombre}`);
}

/** Lo que dice la base de la conversación de esa persona, o `null` si no tiene. */
async function hiloDe(quien) {
  const [fila] = await sql`SELECT c.id, c.ai_enabled, c.handoff_at, t.estado, t.member_id
    FROM conversation c LEFT JOIN trabajo_conversacion t ON t.conversation_id = c.id AND t.organization_id = c.organization_id
    WHERE c.organization_id = ${C.organizationId} AND c.contact_id = ${quien.id} AND NOT c.is_test`;
  return fila ?? null;
}
const conIa = (h) => h?.ai_enabled === true && h.handoff_at === null;
const sinResponsable = (h) => h !== null && h.member_id === null && (h.estado === null || h.estado === "finalizado");
const laLleva = (h, memberId) => h?.estado === "atencion" && h.member_id === memberId;
const cerrarVentana = (hilo) =>
  sql`UPDATE conversation SET last_inbound_at = now() - interval '2 days' WHERE organization_id = ${C.organizationId} AND id = ${hilo}`;

/** Las plantillas que salieron por WhatsApp hacia esa persona. */
const plantillasA = async (quien) => (await outbox()).filter((e) => e.type === "template" && e.to === quien.telefono);
/** Corre `fn` y dice cuántas entradas ganó el outbox. */
async function contandoSalidas(fn) {
  const antes = (await outbox()).length;
  const r = await fn();
  return { r, salieron: (await outbox()).length - antes };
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

/** Abre «Escribir primero» desde la fila de la persona y espera a que cargue. */
async function abrirFormulario(page, quien) {
  await visitar(page, "/contacts");
  const fila = page.getByRole("listitem").filter({ hasText: quien.nombre });
  await boton(fila.first(), "Escribir primero").click();
  const dialogo = page.getByRole("dialog", { name: "Escribir primero" });
  await dialogo.getByText("Cargando…", { exact: true }).waitFor({ state: "detached" });
  return dialogo;
}
/** Elige `saludo` y llena sus huecos (el nombre ya viene puesto). */
async function completar(dialogo) {
  await campo(dialogo, "Plantilla para iniciar").selectOption(SALUDO.id);
  await campo(dialogo, "Dato 2").fill("lunes");
  await campo(dialogo, "Dato 3").fill("10:00");
}
const enviarFormulario = (dialogo) => boton(dialogo, "Iniciar conversación").click();

let SALUDO;
let SUP;
let REC;
let YO;
let cerebroFalso;

// ---------------------------------------------------------------------------
// atiende
// ---------------------------------------------------------------------------

const seccionAtiende = () => conPagina("atiende", async (page) => {
  const encendido = await agente(true);
  ok("A0 el agente se pudo encender", encendido.status === 200, visto(encendido));
  if (encendido.status !== 200) return omitir("atiende: sin agente no hay nada que comprobar");

  const p = {};
  for (let n = 1; n <= 10; n++) p[n] = await persona("atiende", n);
  let r;
  let h;
  let dialogo;

  // -- A1, A2, A3: una persona sin conversación, con «Agente» ----------------
  r = await situacion(p[1]);
  ok("A1 el GET dice que Agente es la opción por defecto",
    r.status === 200 && r.json.situacion === "nueva" && r.json.opciones.agente.disponible === true && r.json.predeterminada === "agente", visto(r));

  dialogo = await abrirFormulario(page, p[1]);
  const grupo = dialogo.getByRole("group", { name: "Quién atiende la respuesta" });
  const marcados = (await seVe(grupo)) && [await radio(grupo, "Agente").isChecked(), await radio(grupo, "Yo").isChecked(), await grupo.getByRole("radio").count()];
  ok("A1 el formulario pregunta quién atiende con Agente elegido", String(marcados) === "true,false,2", `agente,yo,radios=${marcados}`);

  const antesDeP1 = (await plantillasA(p[1])).length;
  await completar(dialogo);
  await capturar(page, "atiende-agente");
  await enviarFormulario(dialogo);
  const confirma = await seVe(dialogo.getByText("Enviado. El agente contestará cuando la persona responda.", { exact: true }));
  const enlace = dialogo.getByRole("link", { name: "Ver conversación", exact: true });
  ok("A2 con Agente el formulario se queda en Contactos y enlaza la conversación",
    confirma && (await enlace.count()) === 1 && rutaDe(page) === "/contacts", `texto=${confirma} ruta=${rutaDe(page)}`);
  await capturar(page, "atiende-enviado");

  h = await hiloDe(p[1]);
  ok("A2 la conversación queda sin responsable y con la IA encendida", conIa(h) && sinResponsable(h), JSON.stringify(h));
  const salidas = await plantillasA(p[1]);
  ok("A2 la plantilla salió por WhatsApp", salidas.length === antesDeP1 + 1, `antes=${antesDeP1} ahora=${salidas.length}`);
  const [mensaje] = await sql`SELECT origin, author_user_id FROM message WHERE conversation_id = ${h?.id ?? ""} AND direction = 'out'`;
  ok("A2 el mensaje guarda quién lo envió", mensaje?.origin === "template" && Boolean(mensaje.author_user_id), JSON.stringify(mensaje));

  await enlace.click();
  await page.waitForURL((u) => u.pathname === "/inbox");
  const cabecera = page.getByText("En atención con IA", { exact: true });
  const conNombre = await seVe(page.getByRole("heading", { name: p[1].nombre }).or(page.getByText(p[1].nombre, { exact: true })));
  ok("A2 la Bandeja la muestra En atención con IA", conNombre && (await seVe(cabecera)), `nombre=${conNombre}`);
  await capturar(page, "atiende-bandeja");

  await entrante(p[1], `Sí, por favor (${CORRIDA})`);
  ok("A3 la respuesta de la persona llega al cerebro", await until(() => cerebroFalso.de(h.id).length > 0, 30000), `recibidos=${cerebroFalso.estado.recibidos.length}`);
  await sleep(5000);
  h = await hiloDe(p[1]);
  ok("A3 la respuesta no entra a la cola de personas (5 s)", h.estado !== "cola" && conIa(h), JSON.stringify(h));

  // -- A4, A12: con «Yo» -----------------------------------------------------
  r = await escribir(p[2], { atiende: "yo" });
  h = await hiloDe(p[2]);
  const hiloDeP2 = h?.id;
  ok("A4 con Yo la conversación queda con quien envió y la IA apagada",
    r.status === 200 && r.json.atiende === "yo" && laLleva(h, YO) && !conIa(h), `${visto(r)} ${JSON.stringify(h)}`);

  dialogo = await abrirFormulario(page, p[3]);
  await completar(dialogo);
  await radio(dialogo, "Yo").check();
  await enviarFormulario(dialogo);
  const aBandeja = await page.waitForURL((u) => u.pathname === "/inbox").then(() => true, () => false);
  h = await hiloDe(p[3]);
  ok("A4 con Yo la app va a la Bandeja", aBandeja && laLleva(h, YO), `ruta=${rutaDe(page)} ${JSON.stringify(h)}`);

  r = await escribir(p[4], {});
  h = await hiloDe(p[4]);
  ok("A12 sin atiende la ruta se comporta como hoy", r.status === 200 && laLleva(h, YO), `${visto(r)} ${JSON.stringify(h)}`); // [ya pasa]

  // -- A6: una propia vuelve al agente ---------------------------------------
  const propia = await situacion(p[4]);
  r = await escribir(p[4], { atiende: "agente", situacion: "propia" });
  h = await hiloDe(p[4]);
  ok("A6 una conversación propia vuelve al agente",
    propia.json?.situacion === "propia" && r.status === 200 && r.json.atiende === "agente" && !("aviso" in r.json) && sinResponsable(h) && conIa(h),
    `${visto(propia)} ${visto(r)} ${JSON.stringify(h)}`);

  dialogo = await abrirFormulario(page, p[2]);
  await completar(dialogo);
  await radio(dialogo, "Agente").check();
  const rutaSimulada = `**${rutaInicio(p[2])}`;
  await page.route(rutaSimulada, (ruta) =>
    ruta.request().method() === "POST"
      ? ruta.fulfill({ status: 200, json: { messageId: "msg_x", conversationId: hiloDeP2, atiende: "yo", aviso: "no_se_devolvio" } })
      : ruta.continue()
  );
  await enviarFormulario(dialogo);
  const avisa = await seVe(dialogo.getByText("Enviado, pero la conversación sigue contigo: devuélvela al agente desde la Bandeja.", { exact: true }));
  ok("A6 el formulario avisa cuando la conversación sigue contigo (respuesta simulada)", avisa && rutaDe(page) === "/contacts", `aviso=${avisa} ruta=${rutaDe(page)}`);
  await page.unroute(rutaSimulada);

  // -- A7: en pausa, sin responsable -----------------------------------------
  h = await hiloDe(p[1]);
  await cerrarVentana(h.id);
  await sql`UPDATE conversation SET ai_enabled = false WHERE organization_id = ${C.organizationId} AND id = ${h.id}`;
  const enPausa = await situacion(p[1]);
  r = await escribir(p[1], { atiende: "agente", situacion: "en_pausa" });
  h = await hiloDe(p[1]);
  ok("A7 una conversación en pausa sin responsable enciende la IA",
    enPausa.json?.situacion === "en_pausa" && r.status === 200 && conIa(h) && sinResponsable(h), `${visto(enPausa)} ${visto(r)} ${JSON.stringify(h)}`);

  // -- A10: la ventana abierta -----------------------------------------------
  await entrante(p[5]);
  let intento = await contandoSalidas(() => escribir(p[5], { atiende: "agente" }));
  ok("A10 con la ventana abierta el POST responde 409", intento.r.status === 409 && intento.r.json.error.code === "window_open" && intento.salieron === 0, `${visto(intento.r)} salieron=${intento.salieron}`); // [ya pasa]
  r = await situacion(p[5]);
  ok("A10 el GET dice que la ventana está abierta",
    r.json?.ventanaAbierta === true && ["agente", "yo"].every((o) => !r.json.opciones[o].disponible && r.json.opciones[o].motivo === "ventana_abierta"), visto(r));
  dialogo = await abrirFormulario(page, p[5]);
  const loDice = await seVe(dialogo.getByText(/^Esta persona te escribió hace menos de 24 h/));
  const sobra = [await campo(dialogo, "Plantilla para iniciar").count(), await dialogo.getByRole("button", { name: /Iniciar conversación|Falta:/ }).count()];
  ok("A10 el formulario lo dice al abrir", loDice && sobra.join() === "0,0", `texto=${loDice} selector,botón=${sobra}`);
  await capturar(page, "atiende-ventana");

  // -- A9, A8: otra persona la toma con el formulario abierto ----------------
  exigir(await escribir(p[6], { atiende: "agente" }), [200], "no se escribió a p6");
  const hiloDeP6 = (await hiloDe(p[6])).id;
  dialogo = await abrirFormulario(page, p[6]);
  await completar(dialogo);
  exigir(await asumir(hiloDeP6, SUP.sesion), [200], "el supervisor no tomó la conversación");
  intento = await contandoSalidas(async () => {
    await enviarFormulario(dialogo);
    return [await seVe(dialogo.getByText(TEXTO_CAMBIO, { exact: true })), await seVe(dialogo.getByText("La lleva otra persona del equipo.", { exact: true }))];
  });
  ok("A9 si la atención cambia con el formulario abierto, no se envía y lo dice",
    intento.r.every(Boolean) && intento.salieron === 0, `aviso,motivo=${intento.r} salieron=${intento.salieron}`);
  await capturar(page, "atiende-cambio");

  const ajena = await situacion(p[6]);
  intento = await contandoSalidas(() => escribir(p[6], { atiende: "yo" }));
  ok("A8 si la lleva otra persona no se puede con ninguna opción",
    ajena.json?.situacion === "de_otra_persona" && ["agente", "yo"].every((o) => ajena.json.opciones[o].motivo === "la_lleva_otra_persona") &&
      intento.r.status === 403 && intento.salieron === 0 && laLleva(await hiloDe(p[6]), SUP.memberId),
    `${visto(ajena)} ${visto(intento.r)} salieron=${intento.salieron}`);

  // -- A11: recepción --------------------------------------------------------
  const deRecepcion = await situacion(p[7], REC.sesion);
  r = await escribir(p[7], { atiende: "agente" }, REC.sesion);
  h = await hiloDe(p[7]);
  ok("A11 recepción no puede abrir una conversación nueva",
    deRecepcion.status === 200 && deRecepcion.json.situacion === "nueva" && deRecepcion.json.predeterminada === null &&
      ["agente", "yo"].every((o) => deRecepcion.json.opciones[o].motivo === "sin_permiso") && r.status === 403 && h === null,
    `${visto(deRecepcion)} ${visto(r)} hilo=${JSON.stringify(h)}`);

  // -- A5, A8, A4: con el agente apagado -------------------------------------
  exigir(await agente(false), [200], "no se apagó el agente");
  r = await situacion(p[8]);
  ok("A5 con el agente apagado, Agente no está disponible y Yo es la opción por defecto",
    r.json?.opciones?.agente?.disponible === false && r.json.opciones.agente.motivo === "agente_apagado" && r.json.predeterminada === "yo", visto(r));
  intento = await contandoSalidas(() => escribir(p[8], { atiende: "agente" }));
  h = await hiloDe(p[8]);
  ok("A5 pedir Agente con el agente apagado da 409",
    intento.r.status === 409 && intento.r.json.error.code === "agente_no_disponible" && intento.salieron === 0 && h === null,
    `${visto(intento.r)} salieron=${intento.salieron} hilo=${JSON.stringify(h)}`);
  dialogo = await abrirFormulario(page, p[8]);
  await radio(dialogo, "Yo").waitFor();
  const elegidos = [await radio(dialogo, "Agente").isDisabled(), await dialogo.getByText("El agente está apagado.", { exact: true }).count(), await radio(dialogo, "Yo").isChecked()];
  ok("A5 el formulario muestra el motivo y elige Yo", elegidos.join() === "true,1,true", `deshabilitada,motivo,yo=${elegidos}`);
  await capturar(page, "atiende-apagado");

  await entrante(p[9]);
  await until(async () => (await hiloDe(p[9]))?.estado === "cola");
  h = await hiloDe(p[9]);
  await cerrarVentana(h.id);
  // Con el agente apagado el motivo sería ese, que va antes (contrato § 2.1).
  exigir(await agente(true), [200], "no se volvió a encender el agente");
  r = await situacion(p[9]);
  ok("A8 en la cola, Agente no está disponible y Yo sí",
    r.json?.situacion === "en_cola" && r.json.opciones.agente.motivo === "espera_a_una_persona" && r.json.opciones.yo.disponible === true, `${visto(r)} ${JSON.stringify(h)}`);
  intento = await contandoSalidas(() => escribir(p[9], { atiende: "yo", situacion: "en_cola" }));
  h = await hiloDe(p[9]);
  ok("A4 Yo toma una conversación de la cola y envía", intento.r.status === 200 && laLleva(h, YO) && intento.salieron === 1, `${visto(intento.r)} salieron=${intento.salieron} ${JSON.stringify(h)}`);

  await sql`UPDATE contact SET ai_paused = true WHERE organization_id = ${C.organizationId} AND id = ${p[10].id}`;
  r = await situacion(p[10]);
  ok("A5 con la persona en pausa el motivo es contacto_en_pausa", r.json?.opciones?.agente?.motivo === "contacto_en_pausa" && r.json.predeterminada === "yo", visto(r));

  // -- A13: la Bandeja no cambia ---------------------------------------------
  r = await api(`/api/conversations/${hiloDeP2}/messages/template`, { method: "POST", body: { templateId: SALUDO.id, variables: ["Ana", "lunes", "10:00"] } });
  h = await hiloDe(p[2]);
  ok("A13 una plantilla desde la Bandeja no cambia quién atiende", r.status >= 200 && r.status < 300 && laLleva(h, YO), `${visto(r)} ${JSON.stringify(h)}`); // [ya pasa]
});

// ---------------------------------------------------------------------------
// cerebro
// ---------------------------------------------------------------------------

async function seccionCerebro() {
  console.log("== cerebro ==");
  exigir(await agente(true), [200], "no se encendió el agente");
  const contexto = async (hilo) => exigir(await cerebro(`/api/bot/context?conversationId=${hilo}`), [200], "no se leyó el contexto").conversation;
  const c1 = await persona("cerebro", 1);
  const c2 = await persona("cerebro", 2);

  await entrante(c1);
  const sinPlantillas = await contexto((await hiloDe(c1)).id);
  ok("X2 sin plantillas el campo no viene", !("plantillasEnviadas" in sinPlantillas), JSON.stringify(sinPlantillas));

  const { conversationId: hilo } = exigir(await escribir(c2, { atiende: "agente" }), [200], "no se escribió a c2");
  const conPlantilla = await contexto(hilo);
  const lista = conPlantilla.plantillasEnviadas ?? [];
  const [una] = lista;
  ok("X1 el contexto trae la plantilla enviada", lista.length === 1 && new Date(una.at).toISOString() === una.at, JSON.stringify(lista));
  ok("X1 el texto es el rellenado",
    Boolean(una?.texto.includes("Hola Ana,") && una.texto.includes("el lunes a las 10:00") && !una.texto.includes("{{")), JSON.stringify(una));

  await entrante(c2, `Sí, por favor (${CORRIDA})`);
  const trasResponder = (await contexto(hilo)).plantillasEnviadas;
  ok("X1 después de responder la persona, la plantilla sigue en el contexto", JSON.stringify(trasResponder) === JSON.stringify(lista), JSON.stringify(trasResponder));

  const respuesta = await cerebro("/api/bot/messages", { method: "POST", body: { conversationId: hilo, text: "Con gusto te ayudo con tu cita." } });
  const trasContestar = (await contexto(hilo)).plantillasEnviadas;
  ok("X2 cuando el agente contesta, la plantilla sigue en el contexto", respuesta.status === 200 && lista.length === 1 && JSON.stringify(trasContestar) === JSON.stringify(lista), `${visto(respuesta)} ${JSON.stringify(trasContestar)}`);

  const llaves = (o) => Object.keys(o).filter((k) => k !== "plantillasEnviadas").sort().join();
  ok("X4 el resto del contexto no cambió", "plantillasEnviadas" in conPlantilla && llaves(conPlantilla) === llaves(sinPlantillas), `${llaves(conPlantilla)} | ${llaves(sinPlantillas)}`);
}

// ---------------------------------------------------------------------------

async function main() {
  await guardias({ profesionales: true });
  await prepararBase();
  await prepararCatalogo();
  await limpiarEstado();
  await prepararHorarios();
  await encenderModo();
  const [propietario] = await sql`SELECT id FROM member WHERE organization_id = ${C.organizationId} AND role = 'owner'`;
  YO = propietario.id;

  SALUDO = await crearPlantilla("saludo", "Hola {{1}}, te escribimos de la clínica.\nTu cita es el {{2}} a las {{3}}.");
  const sinSaludo = await crearPlantilla("sin_saludo", "Recordatorio: {{1}} tiene cita pendiente.");
  for (const t of [SALUDO, sinSaludo]) if (!(await aprobar(t.name))) throw new Error(`no se aprobó ${t.name}`);
  SUP = await cuentaDeEquipo(`sup081-${CORRIDA}@prueba.test`, "supervisor", Object.values(C.sedes));
  // Un operador lleva exactamente una sede: la predeterminada, donde nace cada persona.
  REC = await cuentaDeEquipo(`rec081-${CORRIDA}@prueba.test`, "member", [C.sedes.poblado]);

  cerebroFalso = await levantarCerebroFalso({ base: BASE, botKey: process.env.BOT_API_KEY, responder: "ninguna" });
  try {
    if (PEDIDAS.includes("atiende")) await seccionAtiende();
    if (PEDIDAS.includes("cerebro")) await seccionCerebro();
  } finally {
    await agente(false);
    await cerebroFalso.apagar();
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
