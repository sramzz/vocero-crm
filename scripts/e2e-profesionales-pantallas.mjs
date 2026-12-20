/**
 * Self-test E2E de comportamiento — 075: lo que se VE de la agenda por
 * profesional, con Playwright contra la app real.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.6
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   ajustes — el menú con el vocabulario, y las pantallas Doctores,
 *             Consultorios, Tipos de cita y Sedes de Ajustes.
 *   horario — el editor del horario de un doctor y sus ausencias
 *             (/settings/profesionales/{id}).
 *   agendar — el diálogo «Agendar cita» del chat con tipo de cita y doctor.
 *
 * Cada sección prepara sus datos por API y usa el navegador solo para lo que
 * se ve. Selectores por rol y texto. Cada página se visita una vez en
 * `networkidle` antes de comprobar (regla 4). Con `CAPTURAS_DIR=<carpeta>`
 * guarda una captura por sección (opcional).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales-pantallas.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e` (ver scratch/app-075.sh).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  BASE,
  C,
  CORRIDA,
  DATOS,
  api,
  asumir,
  cuentaDeEquipo,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  prepararHorarios,
  until,
} from "./lib/profesionales-e2e.mjs";
import { semana, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["ajustes", "horario", "agendar"];

const FECHAS = semana(new Date());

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

const cuentas = { supervisor: null, operador: null };

// ---------------------------------------------------------------------------
// Ayudantes propios del guion
// ---------------------------------------------------------------------------

/** `ancho(page)`: la página no desborda a lo ancho (la de e2e-calendario.mjs). */
const ancho = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/**
 * Regla 4: la primera visita a cada página espera a que `next dev` la compile
 * antes de mirar nada. No puede ser `networkidle`: toda página con sesión abre
 * `/api/events` (SSE) y esa petición no termina nunca, así que `networkidle`
 * no llega (agota el plazo de `goto`). Se espera `domcontentloaded` y `load`;
 * lo que cada comprobación necesita (filas, botones) lo espera ella con su
 * propio plazo largo, que cubre también la hidratación.
 */
async function visitar(page, ruta) {
  await page.goto(`${BASE}${ruta}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForLoadState("load", { timeout: 90000 });
}

/** Carpeta de las capturas de revisión; sin `CAPTURAS_DIR` no se guarda ninguna. */
const CAPTURAS = process.env.CAPTURAS_DIR ? path.resolve(process.env.CAPTURAS_DIR) : null;
async function capturar(page, nombre) {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), animations: "disabled" });
}

const guardarVocabulario = (vocabulario) => api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario } });

/** ¿El menú de Ajustes tiene un enlace con exactamente ese texto? */
const enlaceDelMenu = (page, texto) => page.getByRole("navigation", { name: "Ajustes" }).getByRole("link", { name: texto, exact: true });

/** Los tres enlaces del catálogo, visibles, con esas palabras. */
async function menuTiene(page, palabras) {
  const visibles = [];
  for (const palabra of palabras) {
    visibles.push(await until(() => enlaceDelMenu(page, palabra).isVisible(), 15000));
  }
  return visibles.every(Boolean);
}

// ---------------------------------------------------------------------------
// ajustes
// ---------------------------------------------------------------------------

async function seccionAjustes() {
  console.log("== ajustes ==");
  await limpiarEstado();
  const { supervisor, operador } = cuentas;
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const nombreNuevo = `Dr. Relleno ${CORRIDA}`;

  try {
    // -- El menú usa las palabras del negocio -------------------------------
    await guardarVocabulario(GENERAL);
    await visitar(page, "/settings");
    ok(
      "C5 con General el menú dice Profesionales, Salas y Servicios",
      await menuTiene(page, ["Profesionales", "Salas", "Servicios"])
    );

    await guardarVocabulario(CLINICA);
    await visitar(page, "/settings");
    ok(
      "C5 con Clínica el menú dice Doctores, Consultorios y Tipos de cita",
      await menuTiene(page, ["Doctores", "Consultorios", "Tipos de cita"])
    );

    await guardarVocabulario({
      profesional: { uno: "Estilista", varios: "Estilistas" },
      sala: { uno: "Silla", varios: "Sillas" },
      servicio: { uno: "Servicio", varios: "Servicios" },
    });
    await visitar(page, "/settings");
    ok(
      "C5 con palabras propias el menú las usa",
      await menuTiene(page, ["Estilistas", "Sillas"])
    );

    // Desde Ajustes → Agenda, bloque «Palabras»: elegir «Clínica» y guardar.
    await guardarVocabulario(GENERAL);
    await visitar(page, "/settings/calendar");
    const palabras = page.getByRole("region", { name: "Palabras" });
    await palabras.waitFor({ timeout: 60000 });
    // Una marca en la ventana: si la página se recarga, desaparece.
    await page.evaluate(() => {
      window.__sinRecargar075 = true;
    });
    await palabras.getByRole("button", { name: "Clínica", exact: true }).click();
    const respuestaPalabras = page.waitForResponse(
      (r) => r.url().endsWith("/api/settings/vocabulario") && r.request().method() === "PUT"
    );
    await palabras.getByRole("button", { name: "Guardar", exact: true }).click();
    const guardadas = await respuestaPalabras;
    const cambio = await menuTiene(page, ["Doctores", "Consultorios", "Tipos de cita"]);
    const sinRecargar = await page.evaluate(() => window.__sinRecargar075 === true);
    ok(
      "C5 se elige el vocabulario en Ajustes → Agenda",
      guardadas.status() === 200 && cambio && sinRecargar,
      `PUT=${guardadas.status()} menú=${cambio} sinRecargar=${sinRecargar}`
    );
    await capturar(page, "ajustes-palabras");

    // -- Doctores ------------------------------------------------------------
    await guardarVocabulario(CLINICA);
    await visitar(page, "/settings/profesionales");
    const fila = (nombre) => page.getByRole("row", { name: nombre });
    await fila(DATOS.profesionales.ruiz.nombre).waitFor({ timeout: 60000 });
    const textoRuiz = await fila(DATOS.profesionales.ruiz.nombre).innerText();
    const filasDeLosTres = [DATOS.profesionales.ruiz.nombre, DATOS.profesionales.gomez.nombre, DATOS.profesionales.perez.nombre];
    const visibles = await Promise.all(filasDeLosTres.map((n) => fila(n).isVisible()));
    ok(
      "C1 Ajustes → Doctores lista a los tres con sus especialidades",
      visibles.every(Boolean) && textoRuiz.includes("Diseño de sonrisa") && textoRuiz.includes("Sin cuenta"),
      `visibles=${visibles.join(",")} ruiz="${textoRuiz.replace(/\s+/g, " ")}"`
    );
    await capturar(page, "ajustes-doctores");

    const agregar = page.getByRole("button", { name: "Agregar doctor" });
    await agregar.click();
    const dialogoNuevo = page.getByRole("dialog", { name: "Agregar doctor" });
    await dialogoNuevo.getByLabel("Nombre").fill(nombreNuevo);
    await dialogoNuevo.getByRole("checkbox", { name: DATOS.especialidades.general }).check();
    await dialogoNuevo.getByRole("button", { name: "Agregar", exact: true }).click();
    const aparece = await until(() => fila(nombreNuevo).isVisible(), 20000);
    ok("C1 Agregar doctor crea uno", aparece);
    // El de relleno no se queda activo: se da de baja por API.
    const relleno = ((await api("/api/agenda/profesionales?todos=1")).json?.profesionales ?? []).find((p) => p.nombre === nombreNuevo);
    if (relleno) await api(`/api/agenda/profesionales/${relleno.id}`, { method: "PATCH", body: { activo: false } });

    // El diálogo se cierra con Esc y el foco vuelve al botón.
    await agregar.click();
    const dialogoEsc = page.getByRole("dialog", { name: "Agregar doctor" });
    await dialogoEsc.waitFor({ state: "visible", timeout: 15000 });
    await page.keyboard.press("Escape");
    const cerrado = await until(async () => !(await dialogoEsc.isVisible()), 15000);
    const focoEnElBoton = await until(() => agregar.evaluate((el) => el === document.activeElement), 5000);
    ok("C1 el diálogo se cierra con Esc y el foco vuelve al botón", cerrado && focoEnElBoton, `cerrado=${cerrado} foco=${focoEnElBoton}`);

    // -- Consultorios --------------------------------------------------------
    await visitar(page, "/settings/salas");
    await page.getByRole("row", { name: DATOS.salas.l1.nombre }).waitFor({ timeout: 60000 });
    const salas = page.locator("main");
    const textoSalas = await salas.innerText();
    ok(
      "C2 Consultorios muestra equipamiento y limpieza",
      textoSalas.includes("Rayos X panorámico") && textoSalas.includes("Propio: 5 min") && textoSalas.includes("El de la agenda: 10 min"),
      textoSalas.replace(/\s+/g, " ").slice(0, 300)
    );
    await capturar(page, "ajustes-consultorios");

    // -- Tipos de cita -------------------------------------------------------
    await visitar(page, "/settings/servicios");
    await fila(DATOS.servicios.valoracion.nombre).waitFor({ timeout: 60000 });
    const textoValoracion = await fila(DATOS.servicios.valoracion.nombre).innerText();
    const textoEndodoncia = await fila(DATOS.servicios.endodoncia.nombre).innerText();
    ok(
      "C3 Tipos de cita marca el de por defecto y el solo personal",
      textoValoracion.includes("Por defecto") && textoEndodoncia.includes("Solo personal"),
      `valoración="${textoValoracion.replace(/\s+/g, " ")}" endodoncia="${textoEndodoncia.replace(/\s+/g, " ")}"`
    );
    await capturar(page, "ajustes-tipos-de-cita");

    // -- Sedes ---------------------------------------------------------------
    const nuevaDireccion = `Calle ${CORRIDA} # 1-1, Medellín`;
    try {
      await visitar(page, "/settings/sedes");
      const laureles = page.getByRole("listitem", { name: DATOS.sedes.laureles.nombre });
      await laureles.waitFor({ timeout: 60000 });
      const dialogoSede = page.getByRole("dialog", { name: `Editar ${DATOS.sedes.laureles.nombre}` });
      // La lista llega ya pintada por el servidor: antes de hidratar, el clic no abre nada y se repite.
      const abierto = await until(async () => {
        if (await dialogoSede.isVisible()) return true;
        await laureles.getByRole("button", { name: "Editar", exact: true }).click({ timeout: 2000 });
        return dialogoSede.isVisible();
      }, 60000);
      if (!abierto) throw new Error("no se abrió el diálogo de editar la sede");
      await dialogoSede.getByLabel("Dirección").fill(nuevaDireccion);
      const respuestaSede = page.waitForResponse(
        (r) => r.url().includes(`/api/settings/sedes/${C.sedes.laureles}`) && r.request().method() === "PATCH"
      );
      await dialogoSede.getByRole("button", { name: "Guardar", exact: true }).click();
      const editada = await respuestaSede;
      const visibleEnLista = await until(async () => (await laureles.innerText()).includes(nuevaDireccion), 15000);
      ok(
        "C4 Ajustes → Sedes edita la dirección",
        editada.status() === 200 && visibleEnLista,
        `PATCH=${editada.status()} enLista=${visibleEnLista}`
      );
    } finally {
      // La vuelve a la de la tabla de datos.
      await api(`/api/settings/sedes/${C.sedes.laureles}`, { method: "PATCH", body: DATOS.sedes.laureles });
    }

    // -- Agendar por doctor: el interruptor y los campos (R4, M4) -------------
    const modoInicial = (await api("/api/calendar/settings")).json?.settings?.agendarPorProfesional === true;
    try {
      await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
      await visitar(page, "/settings/calendar");
      const tarjeta = page.getByRole("region", { name: "Agendar por doctor", exact: true });
      await tarjeta.waitFor({ timeout: 60000 });
      const interruptor = tarjeta.getByRole("switch", { name: "Agendar por doctor", exact: true });
      const habilitado = await interruptor.isEnabled();
      const faltaConTodo = await page.getByText("Para encenderlo falta:", { exact: true }).count();
      ok(
        "R4 con todo cargado el interruptor Agendar por doctor se puede encender",
        habilitado && faltaConTodo === 0,
        `habilitado=${habilitado} falta=${faltaConTodo}`
      );
      await capturar(page, "ajustes-agendar-por-doctor");

      // Con el interruptor apagado la tarjeta de recordatorios es la de siempre: tres bloques, sin la cuarta plantilla ni los avisos automáticos.
      const cargada = await until(() => page.getByRole("region", { name: "Reprogramación", exact: true }).isVisible(), 60000);
      await sleep(1500); // si la cuarta plantilla fuera a pintarse, ya habría llegado
      const bloquesSiempre = await Promise.all(
        ["Recordatorio", "Cancelación", "Reprogramación"].map((n) => page.getByRole("region", { name: n, exact: true }).count())
      );
      const cuartoBloque = await page.getByRole("region", { name: "Misma hora, otro doctor", exact: true }).count();
      const sinAutomaticos = await page.getByRole("switch", { name: "Enviar los avisos de cambio sin preguntar", exact: true }).count();
      ok(
        "S6 con el interruptor apagado la tarjeta de recordatorios es la de siempre",
        cargada && bloquesSiempre.every((n) => n === 1) && cuartoBloque === 0 && sinAutomaticos === 0,
        `cargada=${cargada} bloques=${bloquesSiempre} cuarto=${cuartoBloque} automaticos=${sinAutomaticos}`
      );

      // Sin doctores activos: el servidor dice qué falta y el interruptor no se deja encender.
      try {
        for (const clave of Object.keys(DATOS.profesionales)) {
          await api(`/api/agenda/profesionales/${C.prof[clave]}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
        }
        await visitar(page, "/settings/calendar");
        await tarjeta.waitFor({ timeout: 60000 });
        const deshabilitado = await until(() => interruptor.isDisabled(), 15000);
        const dicePorQue = await until(() => page.getByText("Para encenderlo falta:", { exact: true }).isVisible(), 15000);
        ok(
          "R4 sin doctores activos el interruptor dice qué falta",
          deshabilitado && dicePorQue,
          `deshabilitado=${deshabilitado} dicePorQue=${dicePorQue}`
        );
      } finally {
        await prepararCatalogo();
      }

      // Con el modo encendido, el paso y la limpieza se llaman distinto.
      await encenderModo();
      await visitar(page, "/settings/calendar");
      const paso = await until(() => page.getByLabel("Cada cuánto empieza una cita", { exact: true }).isVisible(), 60000);
      const limpieza = await page.getByLabel("Limpieza tras cada cita", { exact: true }).isVisible();
      ok("M4 con el modo encendido los campos cambian de nombre", paso && limpieza, `paso=${paso} limpieza=${limpieza}`);

      // -- Los avisos: la cuarta plantilla y el interruptor de avisos automáticos (S6, S7) --
      const bloqueCambio = page.getByRole("region", { name: "Misma hora, otro doctor", exact: true });
      const conBloque = await until(() => bloqueCambio.isVisible(), 60000);
      // Con las palabras del negocio: «Quién atiende» se ofrece como variable, y la sugerida se puede crear.
      const textoBloque = conBloque ? await bloqueCambio.innerText() : "";
      const ofreceCrear = await bloqueCambio.getByRole("button", { name: "Crear plantilla sugerida" }).count();
      const yaCreada = textoBloque.includes("cita_cambio_profesional");
      ok(
        "S6 los avisos tienen el bloque Misma hora, otro doctor",
        conBloque && (ofreceCrear > 0 || yaCreada),
        `bloque=${conBloque} crear=${ofreceCrear} yaCreada=${yaCreada}`
      );
      await capturar(page, "ajustes-aviso-cambio-doctor");

      const avisosInicial = (await api("/api/calendar/settings")).json?.settings?.avisosAutomaticos === true;
      try {
        await api("/api/calendar/settings", { method: "PUT", body: { avisosAutomaticos: false } });
        await visitar(page, "/settings/calendar");
        const automaticos = page.getByRole("switch", { name: "Enviar los avisos de cambio sin preguntar", exact: true });
        await automaticos.waitFor({ timeout: 60000 });
        const empiezaApagado = (await automaticos.getAttribute("aria-checked")) === "false";
        const ayuda = await page
          .getByText('Al mover, cancelar o cambiar de doctor, la opción "lo envía el CRM" viene marcada. Si el envío falla, queda en Pendientes.', { exact: true })
          .count();
        const respuestaAvisos = page.waitForResponse(
          (r) => new URL(r.url()).pathname === "/api/calendar/settings" && r.request().method() === "PUT"
        );
        await automaticos.click();
        const guardadoAvisos = await respuestaAvisos;
        const quedoMarcado = await until(async () => (await automaticos.getAttribute("aria-checked")) === "true", 15000);
        const porApi = (await api("/api/calendar/settings")).json?.settings?.avisosAutomaticos === true;
        ok(
          "S7 el interruptor de avisos automáticos se guarda desde Ajustes",
          empiezaApagado && ayuda === 1 && guardadoAvisos.status() === 200 && quedoMarcado && porApi,
          `apagado=${empiezaApagado} ayuda=${ayuda} PUT=${guardadoAvisos.status()} marcado=${quedoMarcado} api=${porApi}`
        );
      } finally {
        await api("/api/calendar/settings", { method: "PUT", body: { avisosAutomaticos: avisosInicial } });
      }
    } finally {
      await prepararCatalogo();
      await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: modoInicial } });
    }

    // -- Permisos en pantalla ------------------------------------------------
    const delOperador = await operador.sesion.newPage();
    try {
      await visitar(delOperador, "/settings/profesionales");
      const redirigido = await until(async () => new URL(delOperador.url()).pathname !== "/settings/profesionales", 20000);
      await visitar(delOperador, "/settings");
      const conDoctores = await enlaceDelMenu(delOperador, "Doctores").count();
      ok(
        "C1 el operador no ve las pantallas del catálogo",
        redirigido && conDoctores === 0,
        `url=${new URL(delOperador.url()).pathname} enlacesDoctores=${conDoctores}`
      );
    } finally {
      await delOperador.close();
    }

    const delSupervisor = await supervisor.sesion.newPage();
    try {
      await visitar(delSupervisor, "/settings/salas");
      await delSupervisor.getByRole("row", { name: DATOS.salas.c1.nombre }).waitFor({ timeout: 60000 });
      const veC1 = await delSupervisor.getByRole("row", { name: DATOS.salas.c1.nombre, exact: true }).isVisible();
      const veC2 = await delSupervisor.getByRole("row", { name: DATOS.salas.c2.nombre, exact: true }).isVisible();
      const veL1 = await delSupervisor.getByRole("row", { name: DATOS.salas.l1.nombre, exact: true }).count();
      ok(
        "C2 el supervisor ve solo los consultorios de su sede",
        veC1 && veC2 && veL1 === 0,
        `c1=${veC1} c2=${veC2} l1=${veL1}`
      );
    } finally {
      await delSupervisor.close();
    }

    // -- 390 px --------------------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    const cabenTodas = [];
    for (const ruta of ["/settings/profesionales", "/settings/salas", "/settings/servicios"]) {
      await visitar(page, ruta);
      await page.getByRole("heading", { level: 3 }).first().waitFor({ timeout: 60000 });
      cabenTodas.push(`${ruta}=${await ancho(page)}`);
    }
    ok("C1 las tres pantallas caben en 390 px", cabenTodas.every((x) => x.endsWith("true")), cabenTodas.join(" "));
  } finally {
    // Lo que la sección cambió fuera de sus datos: el vocabulario vuelve a Clínica.
    await guardarVocabulario(CLINICA);
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// horario
// ---------------------------------------------------------------------------

/** Las franjas de un día tal como las ve la API: `["08:00-12:00", …]`, por hora de inicio. */
const franjasDelDia = async (profesionalId, dia) =>
  ((await api(`/api/agenda/profesionales/${profesionalId}/franjas`)).json?.franjas ?? [])
    .filter((f) => f.dia === dia)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .map((f) => `${f.inicio}-${f.fin}`);

/** Abre el editor de un doctor y espera a que termine de cargar («No atiende» solo existe ya cargado). */
async function abrirEditor(page, profesionalId) {
  await visitar(page, `/settings/profesionales/${profesionalId}`);
  await page.getByRole("heading", { name: "No atiende", exact: true }).waitFor({ timeout: 90000 });
}

const campo = (page, etiqueta) => page.getByLabel(etiqueta, { exact: true });
const botonGuardar = (page) => page.getByRole("button", { name: "Guardar", exact: true });
const esElPutDeFranjas = (profesionalId) => (r) =>
  r.url().includes(`/api/agenda/profesionales/${profesionalId}/franjas`) && r.request().method() === "PUT";

async function seccionHorario() {
  console.log("== horario ==");
  await limpiarEstado();
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const contacto = `ct_pant${CORRIDA}`;
  const cita = `bk_pant${CORRIDA}`;

  try {
    // -- D1: el turno partido ------------------------------------------------
    await abrirEditor(page, C.prof.ruiz);
    await page.getByRole("group", { name: "Lunes, franja 2", exact: true }).waitFor({ timeout: 30000 });
    const lunes = {
      inicio1: await campo(page, "Lunes, franja 1: inicio").inputValue(),
      fin1: await campo(page, "Lunes, franja 1: fin").inputValue(),
      inicio2: await campo(page, "Lunes, franja 2: inicio").inputValue(),
      fin2: await campo(page, "Lunes, franja 2: fin").inputValue(),
      sede1: await campo(page, "Lunes, franja 1: sede").evaluate((el) => el.selectedOptions[0]?.textContent),
      sede2: await campo(page, "Lunes, franja 2: sede").evaluate((el) => el.selectedOptions[0]?.textContent),
      tercera: await campo(page, "Lunes, franja 3: inicio").count(),
    };
    ok(
      "D1 el editor muestra el turno partido",
      lunes.inicio1 === "08:00" && lunes.fin1 === "12:00" && lunes.inicio2 === "14:00" && lunes.fin2 === "18:00" &&
        lunes.sede1 === DATOS.sedes.poblado.nombre && lunes.sede2 === DATOS.sedes.poblado.nombre && lunes.tercera === 0,
      JSON.stringify(lunes)
    );
    await capturar(page, "horario-turno-partido");

    // -- D1: dos franjas cruzadas no se guardan ------------------------------
    await campo(page, "Lunes, franja 2: inicio").fill("11:00");
    const respuestaCruce = page.waitForResponse(esElPutDeFranjas(C.prof.ruiz));
    await botonGuardar(page).click();
    const cruce = await respuestaCruce;
    const cuerpoCruce = await cruce.json().catch(() => null);
    const mensajeCruce = cuerpoCruce?.error?.message ?? "";
    const mensajeVisible =
      mensajeCruce !== "" && (await until(() => page.getByRole("alert").filter({ hasText: mensajeCruce }).isVisible(), 15000));
    const lunesTrasCruce = await franjasDelDia(C.prof.ruiz, "mon");
    ok(
      "D1 dos franjas cruzadas muestran el error y no se guarda",
      cruce.status() === 422 && cuerpoCruce?.error?.code === "franjas_invalidas" && mensajeVisible &&
        lunesTrasCruce.join(",") === "08:00-12:00,14:00-18:00",
      `PUT=${cruce.status()} código=${cuerpoCruce?.error?.code} visible=${mensajeVisible} servidor=${lunesTrasCruce.join(",")}`
    );

    // -- D4: una franja fuera del horario del negocio avisa ------------------
    try {
      await abrirEditor(page, C.prof.perez);
      await campo(page, "Sábado, franja 1: inicio").waitFor({ timeout: 30000 });
      await campo(page, "Sábado, franja 1: inicio").fill("07:00");
      const respuestaFuera = page.waitForResponse(esElPutDeFranjas(C.prof.perez));
      await botonGuardar(page).click();
      // El primer PUT es `?simular=1`; el segundo es el definitivo.
      await respuestaFuera;
      const guardado = await until(() => page.getByText("Horario guardado.").isVisible(), 20000);
      const aviso = await until(
        () => page.getByText("Hay horas fuera del horario de atención: no se ofrecerán.", { exact: true }).isVisible(),
        15000
      );
      const tramo = await page.getByText("Sábado de 07:00 a 08:00", { exact: true }).isVisible();
      ok("D4 una franja fuera del horario avisa", guardado && aviso && tramo, `guardado=${guardado} aviso=${aviso} tramo=${tramo}`);
      await capturar(page, "horario-fuera-del-horario");
    } finally {
      await prepararHorarios();
    }

    // -- D2: «Solo algunos» se guarda y se conserva al recargar --------------
    try {
      // Punto de partida: el jueves de Gómez atiende todo (el de la tabla de datos ya es solo Endodoncia).
      const deGomez = (await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`)).json?.franjas ?? [];
      await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`, {
        method: "PUT",
        body: { franjas: deGomez.map((f) => (f.dia === "thu" ? { ...f, servicioIds: null } : f)) },
      });
      await abrirEditor(page, C.prof.gomez);
      await campo(page, "Jueves, franja 1: Atiende").selectOption({ label: "Solo algunos…" });
      const delJueves = page.getByRole("group", { name: "Jueves, franja 1", exact: true });
      await delJueves.getByLabel(DATOS.servicios.endodoncia.nombre, { exact: true }).check();
      await botonGuardar(page).click();
      await page.getByText("Horario guardado.").waitFor({ timeout: 30000 });
      await abrirEditor(page, C.prof.gomez);
      await campo(page, "Jueves, franja 1: Atiende").waitFor({ timeout: 30000 });
      const modo = await campo(page, "Jueves, franja 1: Atiende").inputValue();
      const marcados = [];
      for (const [clave, servicio] of Object.entries(DATOS.servicios)) {
        if (await delJueves.getByLabel(servicio.nombre, { exact: true }).isChecked().catch(() => false)) marcados.push(clave);
      }
      const jueves = ((await api(`/api/agenda/profesionales/${C.prof.gomez}/franjas`)).json?.franjas ?? []).find((f) => f.dia === "thu");
      ok(
        "D2 Solo algunos se guarda y se conserva al recargar",
        modo === "algunos" && marcados.join(",") === "endodoncia" &&
          JSON.stringify(jueves?.servicioIds) === JSON.stringify([C.srv.endodoncia]),
        `modo=${modo} marcados=${marcados.join(",")} servidor=${JSON.stringify(jueves?.servicioIds)}`
      );
    } finally {
      await prepararHorarios();
    }

    // -- S2: un cambio que deja una cita fuera avisa y cambia el botón -------
    await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
      VALUES (${contacto}, ${C.organizationId}, ${`57300${CORRIDA}8`}, ${`Paciente hor ${CORRIDA}`})`;
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes,
                                   profesional_id, servicio_id, sede_id)
      VALUES (${cita}, ${C.organizationId}, 'session', 'agendada', 'manual', ${contacto},
              ${utcDe(FECHAS.LUN, "15:00")}::timestamp, 30, ${C.prof.ruiz}, ${C.srv.valoracion}, ${C.sedes.poblado})`;
    await abrirEditor(page, C.prof.ruiz);
    await campo(page, "Lunes, franja 2: inicio").waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Quitar franja 2 del lunes", exact: true }).click();
    await botonGuardar(page).click();
    const dialogo = page.getByRole("dialog", { name: "1 cita queda fuera del nuevo horario", exact: true });
    const avisoDeCita = await until(() => dialogo.isVisible(), 30000);
    const conContinuar = await dialogo.getByRole("button", { name: "Continuar", exact: true }).isVisible().catch(() => false);
    const nombraAlPaciente = (await dialogo.innerText().catch(() => "")).includes(`Paciente hor ${CORRIDA}`);
    // Mientras se decide, el servidor no cambió.
    const lunesConElDialogo = await franjasDelDia(C.prof.ruiz, "mon");
    ok(
      "S2 un cambio que deja citas fuera avisa y cambia el botón",
      avisoDeCita && conContinuar && nombraAlPaciente && lunesConElDialogo.join(",") === "08:00-12:00,14:00-18:00",
      `aviso=${avisoDeCita} continuar=${conContinuar} paciente=${nombraAlPaciente} servidor=${lunesConElDialogo.join(",")}`
    );
    await capturar(page, "horario-citas-fuera");
    if (avisoDeCita) await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();

    // -- D3: «No atiende» crea una ausencia y «Quitar» la borra --------------
    await abrirEditor(page, C.prof.ruiz);
    const motivo = `Congreso ${CORRIDA}`;
    await campo(page, "Fecha").fill(FECHAS.LUN);
    await campo(page, "Desde").fill("10:00");
    await campo(page, "Hasta").fill("12:00");
    await campo(page, "Motivo").fill(motivo);
    await page.getByRole("button", { name: "Guardar ausencia", exact: true }).click();
    const fila = page.getByRole("listitem").filter({ hasText: motivo });
    const aparece = await until(() => fila.isVisible(), 30000);
    const enApi = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivo);
    const textoFila = aparece ? (await fila.innerText()).replace(/\s+/g, " ") : "";
    await capturar(page, "horario-ausencia");
    await fila.getByRole("button", { name: "Quitar", exact: true }).click();
    const desaparece = await until(async () => (await fila.count()) === 0, 30000);
    const sobrante = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivo);
    ok(
      "D3 No atiende crea una ausencia y Quitar la borra",
      aparece && enApi.length === 1 && textoFila.includes("10:00 a 12:00") && desaparece && sobrante.length === 0,
      `aparece=${aparece} enApi=${enApi.length} fila="${textoFila}" desaparece=${desaparece} sobrante=${sobrante.length}`
    );

    // -- D3: una ausencia de varios días se guarda de una vez ----------------
    // Del lunes al miércoles de la semana siguiente a LUN, todo el día, a quien no tiene citas esos días.
    const primerDia = sumarDias(FECHAS.LUN, 7);
    const ultimoDia = sumarDias(FECHAS.LUN, 9);
    const motivoLargo = `Vacaciones ${CORRIDA}`;
    await abrirEditor(page, C.prof.ruiz);
    await campo(page, "Fecha").fill(primerDia);
    await campo(page, "Hasta el día").fill(ultimoDia);
    await page.getByLabel("Todo el día", { exact: true }).check();
    await campo(page, "Motivo").fill(motivoLargo);
    await page.getByRole("button", { name: "Guardar ausencia", exact: true }).click();
    const filaLarga = page.getByRole("listitem").filter({ hasText: motivoLargo });
    const apareceLarga = await until(() => filaLarga.first().isVisible(), 30000);
    const filasEnPantalla = await filaLarga.count();
    const textoLarga = apareceLarga ? (await filaLarga.first().innerText()).replace(/\s+/g, " ") : "";
    const largasEnApi = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivoLargo);
    const horasDeLaAusencia = largasEnApi.map((a) => (Date.parse(a.hastaUtc) - Date.parse(a.desdeUtc)) / 3_600_000);
    if (apareceLarga) await filaLarga.first().getByRole("button", { name: "Quitar", exact: true }).click();
    const seQuita = await until(async () => (await filaLarga.count()) === 0, 30000);
    const quedan = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivoLargo);
    ok(
      "D3 una ausencia de varios días se guarda de una vez",
      apareceLarga && filasEnPantalla === 1 && /^del .+ al .+/.test(textoLarga) && largasEnApi.length === 1 &&
        horasDeLaAusencia[0] === 72 && seQuita && quedan.length === 0,
      `aparece=${apareceLarga} filas=${filasEnPantalla} texto="${textoLarga}" api=${largasEnApi.length} horas=${horasDeLaAusencia.join(",")} quita=${seQuita} quedan=${quedan.length}`
    );

    // -- D1: cabe en 390 px --------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    const cabe = [];
    for (const [nombre, id] of [["ruiz", C.prof.ruiz], ["gomez", C.prof.gomez]]) {
      await abrirEditor(page, id);
      cabe.push(`${nombre}=${await ancho(page)}`);
    }
    ok("D1 el editor cabe en 390 px", cabe.every((x) => x.endsWith("true")), cabe.join(" "));
  } finally {
    // Lo que la sección dejó fuera de sus datos: la cita, la ausencia y las solicitudes se cancelan y el horario vuelve al de la tabla.
    await limpiarEstado();
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// agendar
// ---------------------------------------------------------------------------

const ajustarCalendario = (body) => api("/api/calendar/settings", { method: "PUT", body });

/** Las horas del motor, como las pide el diálogo: `GET /api/calendar/availability?<q>`. */
async function horasDe(q) {
  const r = await api(`/api/calendar/availability?${q}`);
  return r.json?.slots ?? [];
}

/** Quien lleva el hilo lo da por terminado: libera lo que la sección tomó. */
async function soltarHilo(conversationId) {
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    const r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "finalizar", version: hilo?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) return r;
    await sleep(300);
  }
}

/** Abre el hilo y el diálogo «Agendar cita» (como `abrirDialogoAgendar` de e2e-recordatorios.mjs). */
async function abrirDialogoAgendar(page, contactId) {
  await visitar(page, `/inbox?contact=${contactId}`);
  const dialogo = page.getByRole("dialog", { name: "Agendar cita" });
  // Antes de hidratar, el clic no abre nada: se repite hasta que el diálogo aparece.
  const abierto = await until(async () => {
    if (await dialogo.isVisible()) return true;
    await page.getByRole("button", { name: "Agendar cita", exact: true }).first().click({ timeout: 2000 });
    return dialogo.isVisible();
  }, 90000);
  if (!abierto) throw new Error("no se abrió el diálogo «Agendar cita»");
  await dialogo.getByRole("group", { name: "Horarios libres" }).waitFor({ timeout: 60000 });
  return dialogo;
}

/** Elige el día y la hora en el diálogo. */
async function elegirHora(dialogo, hueco) {
  await dialogo.locator(`[data-day="${hueco.dayIso}"]`).click();
  await dialogo.locator(`[data-start="${hueco.startUtc}"]`).click();
}

/** `POST /api/bookings` que dispara «Confirmar cita» (como `confirmarEnDialogo` de e2e-recordatorios.mjs). */
async function confirmar(page, dialogo) {
  // `waitForResponse` va después de abrir el diálogo y antes del clic (regla 5).
  const [respuesta] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/bookings", { timeout: 60000 }),
    dialogo.getByRole("button", { name: "Confirmar cita" }).click(),
  ]);
  const recibido = await respuesta.json().catch(() => null);
  return { enviado: respuesta.request().postDataJSON(), status: respuesta.status(), id: recibido?.booking?.id ?? null, json: recibido };
}

/** Los textos de las horas del grupo «Horarios libres» visible. */
const textosDeLasHoras = (dialogo) => dialogo.locator('[data-start]').allInnerTexts();

async function seccionAgendar() {
  console.log("== agendar ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MIE, MAR } = FECHAS;
  const { srv, prof } = C;
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const pacientes = [];
  for (let n = 0; n < 5; n++) {
    const p = await pacienteNuevo(n);
    const r = await asumir(p.conversationId);
    if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${r.status}`);
    pacientes.push(p);
  }
  const [A, B, Cc, D, E] = pacientes;

  try {
    // -- El diálogo pide primero el tipo de cita y el doctor (A1) -------------
    let dialogo = await abrirDialogoAgendar(page, A.contactId);
    const tipo = dialogo.getByLabel("Tipo de cita", { exact: true });
    const doctor = dialogo.getByLabel("Doctor", { exact: true });
    await tipo.waitFor({ timeout: 60000 });
    const elegidoTipo = await tipo.evaluate((el) => el.selectedOptions[0]?.textContent ?? "");
    const yTipo = (await tipo.boundingBox())?.y ?? Infinity;
    const yHoras = (await dialogo.getByRole("group", { name: "Horarios libres" }).boundingBox())?.y ?? -Infinity;
    ok(
      "A1 Agendar cita pide primero el tipo de cita",
      elegidoTipo.startsWith("Valoración") && yTipo < yHoras,
      `elegido="${elegidoTipo}" y(tipo)=${yTipo} y(horas)=${yHoras}`
    );
    const elegidoDoctor = await doctor.evaluate((el) => ({ valor: el.value, texto: el.selectedOptions[0]?.textContent ?? "" }));
    ok("A1 el doctor empieza en El que toque", elegidoDoctor.valor === "" && elegidoDoctor.texto === "El que toque", JSON.stringify(elegidoDoctor));

    // -- Cada hora dice con quién es (A1) -------------------------------------
    await tipo.selectOption({ label: "Diseño de sonrisa · 60 min" });
    const conQuien = await until(async () => {
      const textos = await textosDeLasHoras(dialogo);
      return textos.length > 0 && textos.every((t) => /con Dra?\./.test(t));
    }, 30000);
    ok("A1 cada hora dice con quién es", conQuien, JSON.stringify(await textosDeLasHoras(dialogo)));
    await capturar(page, "agendar-dialogo");

    // -- Agendar guarda el tipo, el doctor y la sala (A1) ---------------------
    const hueco = (await horasDe(`from=${LUN}&to=${LUN}&servicioId=${srv.sonrisa}&contactId=${A.contactId}&conversationId=${A.conversationId}`))[0];
    if (!hueco) throw new Error("no hay horas de Diseño de sonrisa para el lunes");
    await elegirHora(dialogo, hueco);
    const creada = await confirmar(page, dialogo);
    const [fila] = creada.id
      ? await sql`SELECT servicio_id, profesional_id, sala_id FROM booking WHERE id = ${creada.id}`
      : [];
    ok(
      "A1 agendar guarda tipo, doctor y sala",
      creada.status === 201 && fila?.servicio_id === srv.sonrisa && Boolean(fila?.profesional_id) && Boolean(fila?.sala_id) &&
        // La reserva va con quien se mostró en esa hora, no con lo que dice el selector («El que toque»).
        creada.enviado?.servicioId === srv.sonrisa && creada.enviado?.profesionalId === hueco.profesional?.id &&
        fila?.profesional_id === hueco.profesional?.id,
      `status=${creada.status} enviado=${JSON.stringify(creada.enviado)} fila=${JSON.stringify(fila)} hora=${hueco.profesional?.id}`
    );

    // -- Un doctor que no atiende el tipo lo dice (M1) ------------------------
    dialogo = await abrirDialogoAgendar(page, A.contactId);
    await dialogo.getByLabel("Tipo de cita", { exact: true }).selectOption({ label: "Endodoncia · 90 min" });
    await dialogo.getByLabel("Doctor", { exact: true }).selectOption({ label: DATOS.profesionales.ruiz.nombre });
    const noAtiende = await until(() => dialogo.getByText("Dra. Ruiz no atiende este tipo de cita.", { exact: true }).isVisible(), 30000);
    const horasEnPantalla = await dialogo.locator("[data-start]").count();
    ok("M1 un doctor que no atiende el tipo lo dice", noAtiende && horasEnPantalla === 0, `texto=${noAtiende} horas=${horasEnPantalla}`);

    // -- Con doctor habitual se ofrece primero (M2) ---------------------------
    await sql`UPDATE contact SET profesional_habitual_id = ${prof.ruiz} WHERE id = ${B.contactId}`;
    dialogo = await abrirDialogoAgendar(page, B.contactId);
    const linea = dialogo.getByText("Se ofrece primero a Dra. Ruiz", { exact: false });
    const lineaVisible = await until(() => linea.first().isVisible(), 30000);
    await dialogo.locator(`[data-day="${LUN}"]`).click();
    const todasDeRuiz = await until(async () => {
      const textos = await textosDeLasHoras(dialogo);
      return textos.length > 0 && textos.every((t) => t.includes("con Dra. Ruiz"));
    }, 30000);
    await dialogo.getByRole("button", { name: "Ver con cualquiera", exact: true }).click();
    // Con «cualquiera» el lunes ya trae horas de otro doctor (Gómez atiende de 12:00 a 13:00, cuando Ruiz no).
    const aparecenOtros = await until(async () => {
      await dialogo.locator(`[data-day="${LUN}"]`).click({ timeout: 2000 });
      return (await textosDeLasHoras(dialogo)).some((t) => /con Dr\. Gómez|con Dra\. Pérez/.test(t));
    }, 30000);
    ok(
      "M2 con habitual se ofrece primero",
      lineaVisible && todasDeRuiz && aparecenOtros,
      `línea=${lineaVisible} todasDeRuiz=${todasDeRuiz} otros=${aparecenOtros}`
    );

    // -- Si la hora se ocupa al confirmar, lo dice (M5) ------------------------
    dialogo = await abrirDialogoAgendar(page, Cc.contactId);
    const libre = (await horasDe(`from=${MIE}&to=${MIE}&servicioId=${srv.valoracion}&contactId=${Cc.contactId}&conversationId=${Cc.conversationId}`))[0];
    if (!libre) throw new Error("no hay horas de Valoración para el miércoles");
    await elegirHora(dialogo, libre);
    // Otra persona se queda con esa hora antes de que se confirme.
    const ganadora = await api("/api/bookings", {
      method: "POST",
      body: {
        kind: "session", contactId: D.contactId, conversationId: D.conversationId, startUtc: libre.startUtc,
        servicioId: srv.valoracion, profesionalId: libre.profesional?.id,
      },
    });
    const intento = await confirmar(page, dialogo);
    const aviso = await until(() => dialogo.getByText("Ese horario acaba de ocuparse.", { exact: true }).isVisible(), 20000);
    ok(
      "M5 si la hora se ocupa al confirmar, lo dice",
      ganadora.status === 201 && intento.status === 409 && aviso,
      `ganadora=${ganadora.status} confirmar=${intento.status} aviso=${aviso}`
    );

    // -- Con el interruptor apagado, el diálogo de siempre (R3) ---------------
    try {
      const apagar = await ajustarCalendario({ agendarPorProfesional: false });
      if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${apagar.status}`);
      const deSiempre = (await horasDe(`from=${MAR}&to=${MAR}`))[0];
      if (!deSiempre) throw new Error("la agenda de siempre no ofrece horas el martes");
      dialogo = await abrirDialogoAgendar(page, E.contactId);
      const sinTipo = await dialogo.getByLabel("Tipo de cita", { exact: true }).count();
      const sinDoctor = await dialogo.getByLabel("Doctor", { exact: true }).count();
      await elegirHora(dialogo, deSiempre);
      const siempre = await confirmar(page, dialogo);
      ok(
        "R3 con el interruptor apagado el diálogo es el de siempre", // [ya pasa]
        sinTipo === 0 && sinDoctor === 0 && siempre.status === 201 &&
          siempre.enviado?.servicioId === undefined && siempre.enviado?.profesionalId === undefined,
        `tipo=${sinTipo} doctor=${sinDoctor} status=${siempre.status} enviado=${JSON.stringify(siempre.enviado)}`
      );
    } finally {
      await encenderModo();
    }

    // -- 390 px ---------------------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    dialogo = await abrirDialogoAgendar(page, A.contactId);
    await dialogo.getByLabel("Tipo de cita", { exact: true }).waitFor({ timeout: 60000 });
    await dialogo.getByLabel("Doctor", { exact: true }).waitFor({ timeout: 60000 });
    const cabePagina = await ancho(page);
    const cabeDialogo = await dialogo.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    await capturar(page, "agendar-dialogo-390");
    ok("A1 el diálogo cabe en 390 px", cabePagina && cabeDialogo, `página=${cabePagina} diálogo=${cabeDialogo}`);
  } finally {
    for (const p of pacientes) await soltarHilo(p.conversationId);
    await limpiarEstado();
    await page.close();
  }
}

// ---------------------------------------------------------------------------

const SECCION = { ajustes: seccionAjustes, horario: seccionHorario, agendar: seccionAgendar };

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  cuentas.supervisor = await cuentaDeEquipo("supervisor075@prueba.test", "supervisor", [C.sedes.poblado]);
  cuentas.operador = await cuentaDeEquipo("operador075@prueba.test", "operador", [C.sedes.poblado]);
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
