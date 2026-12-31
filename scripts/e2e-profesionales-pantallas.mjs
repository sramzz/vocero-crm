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
 *   citas   — la pantalla Citas: la vista Día por doctor y por consultorio,
 *             el selector de sede y el filtro por doctor de Mes y Lista.
 *   detalle — el panel de la cita: quién, dónde y qué; «Cambiar» doctor o consultorio, «Mover a»
 *             del mismo doctor, bloquear un consultorio y el título del evento de Google.
 *   ficha   — el doctor habitual en el panel del contacto del chat.
 *   pendientes — el panel «Pendientes» de Citas: el contador del botón y del menú, los avisos por WhatsApp,
 *             «Resolver» una solicitud del doctor, retirarla desde su editor, «Entendido» y las citas de
 *             doctores que ya no atienden.
 *   doctor  — la cuenta del doctor (rol «profesional»): Mis citas y Mi disponibilidad,
 *             el menú que solo tiene esas dos y las páginas de chats que la devuelven.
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
  aprobar,
  asumir,
  crearPlantilla,
  conReintento,
  cuentaDeEquipo,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  outbox,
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

const SECCIONES = ["ajustes", "horario", "agendar", "citas", "detalle", "ficha", "pendientes", "doctor"];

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
  const ir = async () => {
    await page.goto(`${BASE}${ruta}`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForLoadState("load", { timeout: 90000 });
  };
  // `next dev` se reinicia solo cuando se acerca a su límite de memoria: una navegación que lo atraviesa se corta
  // (conexión rechazada o plazo agotado). Se espera a que la app vuelva y se repite UNA vez; otro error se propaga.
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

/** 081 — La hoja «Horario de la semana» de «Disponibilidad»: se monta antes de que el editor cargue. */
const hojaDelHorario = (page) => page.getByRole("dialog", { name: "Horario de la semana", exact: true });
/** Abre el editor de un doctor por su dirección de siempre (redirige a la hoja) y espera a que termine de cargar. */
async function abrirEditor(page, profesionalId) {
  await visitar(page, `/settings/profesionales/${profesionalId}`);
  await hojaDelHorario(page).getByRole("button", { name: "Guardar", exact: true }).waitFor({ timeout: 90000 });
}

const campo = (page, etiqueta) => page.getByLabel(etiqueta, { exact: true });
const botonGuardar = (page) => page.getByRole("button", { name: "Guardar", exact: true });
const esElPutDeFranjas = (profesionalId) => (r) =>
  r.url().includes(`/api/agenda/profesionales/${profesionalId}/franjas`) && r.request().method() === "PUT";

/** 078 (U4), 081 (H6) — La vista «Disponibilidad» con «Nueva ausencia» abierta para ese doctor. */
async function nuevaAusencia(page, profesionalId) {
  await visitar(page, `/bookings/disponibilidad?profesional=${profesionalId}&accion=no-atiende`);
  const formulario = page.getByRole("dialog", { name: "Nueva ausencia", exact: true });
  await formulario.waitFor({ timeout: 90000 });
  return formulario;
}
/** Todo el día viene marcado: con horas, se desmarca y se escribe la franja. */
async function ponerHoras(formulario, inicio, fin) {
  await campo(formulario, "Todo el día").uncheck();
  await campo(formulario, "Franja 1: inicio").fill(inicio);
  await campo(formulario, "Franja 1: fin").fill(fin);
}
/** Guarda y espera el aviso de la vista. */
async function guardarFormulario(page, formulario, boton = "Guardar") {
  await formulario.getByRole("button", { name: boton, exact: true }).click({ timeout: 60000 });
  await page.getByRole("status").filter({ hasText: "Guardado:" }).waitFor({ timeout: 60000 });
}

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
    // 081: se carga, se ve y se quita en la vista «Disponibilidad», en el bloque «No atiende» del panel.
    const enElPanel = (motivo) => page.getByRole("region", { name: "No atiende", exact: true }).locator("li[data-entrada]").filter({ hasText: motivo });
    const motivo = `Congreso ${CORRIDA}`;
    const nueva = await nuevaAusencia(page, C.prof.ruiz);
    await campo(nueva, "Día").fill(FECHAS.LUN);
    await ponerHoras(nueva, "10:00", "12:00");
    await campo(nueva, "Motivo").fill(motivo);
    await guardarFormulario(page, nueva);
    const fila = enElPanel(motivo);
    const aparece = await until(() => fila.isVisible(), 30000);
    const enApi = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivo);
    const textoFila = aparece ? (await fila.innerText()).replace(/\s+/g, " ") : "";
    await capturar(page, "horario-ausencia");
    await fila.getByRole("button", { name: "Quitar", exact: true }).click();
    const desaparece = await until(async () => (await fila.count()) === 0, 30000);
    const sobrante = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivo);
    ok(
      "D3 No atiende crea una ausencia y Quitar la borra",
      aparece && enApi.length === 1 && textoFila.includes("10:00–12:00") && desaparece && sobrante.length === 0,
      `aparece=${aparece} enApi=${enApi.length} fila="${textoFila}" desaparece=${desaparece} sobrante=${sobrante.length}`
    );

    // -- D3: una ausencia de varios días se guarda de una vez ----------------
    // Del lunes al miércoles de la semana siguiente a LUN, todo el día, a quien no tiene citas esos días.
    // 078: los tres días se eligen en el calendario y cada uno es una ausencia de la misma serie (U1).
    const primerDia = sumarDias(FECHAS.LUN, 7);
    const ultimoDia = sumarDias(FECHAS.LUN, 9);
    const motivoLargo = `Vacaciones ${CORRIDA}`;
    const larga = await nuevaAusencia(page, C.prof.ruiz);
    const dia = (fecha) => page.locator(`[data-fecha="${fecha}"]`);
    await dia(primerDia).click();
    await dia(ultimoDia).click({ modifiers: ["Shift"] });
    await campo(larga, "Motivo").fill(motivoLargo);
    await guardarFormulario(page, larga, "Guardar 3 días");
    const filaLarga = enElPanel(motivoLargo);
    const apareceLarga = await until(() => filaLarga.first().isVisible(), 30000);
    const filasEnPantalla = await filaLarga.count();
    const largasEnApi = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivoLargo);
    const horasDeLaAusencia = largasEnApi.map((a) => (Date.parse(a.hastaUtc) - Date.parse(a.desdeUtc)) / 3_600_000);
    const [{ series }] = await sql`SELECT count(DISTINCT serie_fecha_id)::int AS series FROM booking
      WHERE organization_id = ${C.organizationId} AND notes = ${motivoLargo} AND serie_fecha_id IS NOT NULL`;
    // El panel enseña los tres días como una sola entrada; el contrato dice que comparten serie.
    const rango = new URLSearchParams({ profesionalId: C.prof.ruiz, from: primerDia, to: ultimoDia });
    const deLaSerie = ((await api(`/api/agenda/disponibilidad?${rango}`)).json?.ausencias ?? []).filter((a) => a.motivo === motivoLargo);
    const mismaSerie = deLaSerie.length === 3 && deLaSerie[0].serieId && new Set(deLaSerie.map((a) => a.serieId)).size === 1;
    // «Quitar» un grupo pregunta antes cuáles: abre su formulario con «Los 3 días» elegido.
    await filaLarga.getByRole("button", { name: "Quitar", exact: true }).click();
    await page.getByRole("dialog", { name: "Editar ausencia", exact: true }).getByRole("button", { name: "Quitar los 3 días", exact: true }).click({ timeout: 30000 });
    const seQuita = await until(async () => (await filaLarga.count()) === 0, 30000);
    const quedan = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).filter((a) => a.motivo === motivoLargo);
    ok(
      "D3 una ausencia de varios días se guarda de una vez",
      apareceLarga && filasEnPantalla === 1 && mismaSerie && largasEnApi.length === 3 && horasDeLaAusencia.every((h) => h === 24) &&
        series === 1 && seQuita && quedan.length === 0,
      `aparece=${apareceLarga} filas=${filasEnPantalla} mismaSerie=${Boolean(mismaSerie)} api=${largasEnApi.length} horas=${horasDeLaAusencia.join(",")} series=${series} quita=${seQuita} quedan=${quedan.length}`
    );

    // -- D3: una ausencia que pisa una cita avisa cuántas caen ----------------
    // Una cita de Ruiz el miércoles; se carga por pantalla una ausencia ese día y se cancela el aviso.
    await sql`INSERT INTO booking (id, organization_id, kind, status, source, contact_id, scheduled_at, duration_minutes,
                                   profesional_id, servicio_id, sede_id)
      VALUES (${`${cita}m`}, ${C.organizationId}, 'session', 'agendada', 'manual', ${contacto},
              ${utcDe(FECHAS.MIE, "10:00")}::timestamp, 30, ${C.prof.ruiz}, ${C.srv.valoracion}, ${C.sedes.poblado})`;
    const ausenciasAntes = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).length;
    const motivoPisa = `Pisa ${CORRIDA}`;
    const conAviso = await nuevaAusencia(page, C.prof.ruiz);
    await campo(conAviso, "Día").fill(FECHAS.MIE);
    await ponerHoras(conAviso, "09:00", "12:00");
    await campo(conAviso, "Motivo").fill(motivoPisa);
    await conAviso.getByRole("button", { name: "Guardar", exact: true }).click({ timeout: 60000 });
    const avisoDeCitas = conAviso.getByRole("alert").filter({ hasText: "1 cita queda por fuera." });
    const avisaCuantas = await until(() => avisoDeCitas.isVisible(), 30000);
    const nombraPaciente = avisaCuantas && (await avisoDeCitas.innerText().catch(() => "")).includes(`Paciente hor ${CORRIDA}`);
    // Mientras se decide, nada se guardó.
    const ausenciasConElDialogo = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []).length;
    await capturar(page, "horario-ausencia-pisa-citas");
    if (avisaCuantas) await avisoDeCitas.getByRole("button", { name: "Cancelar", exact: true }).click();
    const seCerro = await until(async () => !(await avisoDeCitas.isVisible()), 15000);
    const ausenciasDespues = ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).json?.ausencias ?? []);
    ok(
      "D3 una ausencia que pisa citas avisa cuántas caen",
      avisaCuantas && nombraPaciente && seCerro && ausenciasConElDialogo === ausenciasAntes &&
        ausenciasDespues.length === ausenciasAntes && !ausenciasDespues.some((a) => a.motivo === motivoPisa),
      `aviso=${avisaCuantas} paciente=${nombraPaciente} cerró=${seCerro} antes=${ausenciasAntes} conDialogo=${ausenciasConElDialogo} después=${ausenciasDespues.length}`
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
    // Desde la 079 el selector ya no ofrece a quien no hace el tipo. El aviso
    // sigue siendo la red para quien trae el doctor elegido de antes o recibe
    // unas opciones sin `profesionalIds`: aquí se le quitan a la respuesta.
    const DISPONIBILIDAD = /\/api\/calendar\/availability/;
    await page.route(DISPONIBILIDAD, async (ruta) => {
      const respuesta = await ruta.fetch();
      const json = await respuesta.json().catch(() => null);
      for (const servicio of json?.opciones?.servicios ?? []) delete servicio.profesionalIds;
      await ruta.fulfill({ response: respuesta, json });
    });
    dialogo = await abrirDialogoAgendar(page, A.contactId);
    await dialogo.getByLabel("Tipo de cita", { exact: true }).selectOption({ label: "Endodoncia · 90 min" });
    await dialogo.getByLabel("Doctor", { exact: true }).selectOption({ label: DATOS.profesionales.ruiz.nombre });
    const noAtiende = await until(() => dialogo.getByText("Dra. Ruiz no atiende este tipo de cita.", { exact: true }).isVisible(), 30000);
    const horasEnPantalla = await dialogo.locator("[data-start]").count();
    ok("M1 un doctor que no atiende el tipo lo dice", noAtiende && horasEnPantalla === 0, `texto=${noAtiende} horas=${horasEnPantalla}`);
    await page.unroute(DISPONIBILIDAD);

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
// citas
// ---------------------------------------------------------------------------

/** El nombre con que el paciente `n` aparece en las celdas (`pacienteNuevo`). */
const nombreDe = (n) => `Paciente ${CORRIDA}-${n}`;

/** Las columnas que pinta la vista Día, por su nombre accesible, en orden. */
const columnasEnPantalla = (page) => page.locator("[data-recurso]").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));

/** Espera a que la vista Día por recurso haya pintado (en dev, la primera vez compila la ruta). */
async function abrirDiaPorRecurso(page, dia) {
  await visitar(page, `/bookings?vista=dia&fecha=${dia}`);
  await page.locator("[data-rejilla-recursos]").waitFor({ timeout: 90000 });
}

/** ¿Está esa persona dentro de esa columna? */
const enColumna = (page, columnaId, nombre) => page.locator(`[data-recurso="${columnaId}"]`).getByText(nombre, { exact: true }).count();

async function seccionCitas() {
  console.log("== citas ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MAR } = FECHAS;
  const { srv, prof } = C;
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const rellenos = [];
  const pacientes = [];

  try {
    // -- Los datos: ocho citas por API y una ausencia de Ruiz ---------------------
    for (let n = 0; n < 8; n++) {
      const p = await pacienteNuevo(n);
      // Agendar a mano exige llevar el chat: el propietario toma cada hilo (y los suelta al final).
      const r = await asumir(p.conversationId);
      if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${r.status}`);
      pacientes.push(p);
    }
    const citas = [
      [0, LUN, "09:00", "ruiz"],
      [1, LUN, "09:00", "gomez"],
      [2, LUN, "10:00", "ruiz"],
      [3, LUN, "10:30", "gomez"],
      [4, MAR, "09:00", "ruiz"],
      [5, MAR, "10:00", "gomez"],
      [6, MAR, "15:00", "ruiz"],
      [7, MAR, "14:00", "gomez"],
    ];
    const deRuiz = citas.filter((c) => c[3] === "ruiz").map((c) => nombreDe(c[0]));
    const deGomez = citas.filter((c) => c[3] === "gomez").map((c) => nombreDe(c[0]));
    for (const [n, dia, hora, doctor] of citas) {
      const r = await api("/api/bookings", {
        method: "POST",
        body: {
          kind: "session", contactId: pacientes[n].contactId, conversationId: pacientes[n].conversationId,
          startUtc: utcDe(dia, hora), servicioId: srv.valoracion, profesionalId: prof[doctor],
        },
      });
      if (r.status !== 201) throw new Error(`no se agendó a ${nombreDe(n)} el ${dia} ${hora}: ${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
    }
    const ausencia = await api("/api/agenda/ausencias", {
      method: "POST",
      body: { profesionalId: prof.ruiz, desdeUtc: utcDe(LUN, "16:00"), hastaUtc: utcDe(LUN, "18:00"), motivo: `Reunión ${CORRIDA}` },
    });
    if (ausencia.status !== 200) throw new Error(`no se cargó la ausencia: ${ausencia.status} ${JSON.stringify(ausencia.json?.error ?? null)}`);

    // -- V1: la vista Día viene por doctor ------------------------------------
    // Sin vista en la URL (ni una guardada), con el modo encendido Citas abre en Día.
    await visitar(page, "/bookings");
    const abreEnDia = await until(() => page.evaluate(() => new URLSearchParams(window.location.search).get("vista") === "dia"), 90000);
    await abrirDiaPorRecurso(page, LUN);
    const porDoctor = page.getByRole("button", { name: "Por doctor", exact: true });
    const porConsultorio = page.getByRole("button", { name: "Por consultorio", exact: true });
    const columnas = await columnasEnPantalla(page);
    const esperadas = [DATOS.profesionales.ruiz.nombre, DATOS.profesionales.gomez.nombre, DATOS.profesionales.perez.nombre];
    const activo = await porDoctor.getAttribute("aria-pressed");
    const otro = await porConsultorio.getAttribute("aria-pressed");
    await capturar(page, "citas-dia-por-doctor");
    ok(
      "V1 la vista Día viene por doctor",
      abreEnDia && activo === "true" && otro === "false" && JSON.stringify(columnas) === JSON.stringify(esperadas),
      `abreEnDia=${abreEnDia} porDoctor=${activo} porConsultorio=${otro} columnas=${JSON.stringify(columnas)}`
    );

    // -- V1: cada cita está en la columna de su doctor ----------------------------
    const dentro = async (dia) => {
      const lista = citas.filter((c) => c[1] === dia);
      const vistas = [];
      for (const [n, , , doctor] of lista) {
        const enSu = await enColumna(page, prof[doctor], nombreDe(n));
        const enLasOtras = (await Promise.all(Object.entries(prof).filter(([k]) => k !== doctor).map(([, id]) => enColumna(page, id, nombreDe(n)))))
          .reduce((a, b) => a + b, 0);
        vistas.push(`${n}:${doctor}=${enSu}/otras=${enLasOtras}`);
      }
      return { bien: vistas.every((v) => /=1\/otras=0$/.test(v)), vistas };
    };
    const lunes = await dentro(LUN);
    await abrirDiaPorRecurso(page, MAR);
    const martes = await dentro(MAR);
    ok(
      "V1 cada cita está en la columna de su doctor",
      lunes.bien && martes.bien,
      `lunes=${lunes.vistas.join(" ")} martes=${martes.vistas.join(" ")}`
    );

    // -- V1: la ausencia se ve como «No atiende» ------------------------------------
    await abrirDiaPorRecurso(page, LUN);
    const enRuiz = page.locator(`[data-recurso="${prof.ruiz}"]`).getByText("No atiende", { exact: true });
    const veLaAusencia = await until(() => enRuiz.first().isVisible(), 30000);
    const enLasOtras = await page.locator(`[data-recurso="${prof.gomez}"], [data-recurso="${prof.perez}"]`).getByText("No atiende", { exact: true }).count();
    ok("V1 la ausencia se ve como No atiende", veLaAusencia && enLasOtras === 0, `ruiz=${veLaAusencia} deLosDemás=${enLasOtras}`);

    // -- V1: el supervisor ve la ausencia de un doctor de su sede, y no la de otro ---------------
    // La ausencia se guarda con el doctor y SIN sede: el supervisor la ve por quién la ve, no por dónde está.
    const paginaSupervisor = await cuentas.supervisor.sesion.newPage();
    let deLaureles = null;
    try {
      const nuevo = await api("/api/agenda/profesionales", {
        method: "POST",
        body: { nombre: `Dr. Laureles ${CORRIDA}`, especialidadIds: [C.esp.general], orden: 30 },
      });
      if (nuevo.status !== 201) throw new Error(`no se creó el doctor de Laureles: ${nuevo.status}`);
      deLaureles = nuevo.json.profesional.id;
      rellenos.push(deLaureles);
      const franjas = await api(`/api/agenda/profesionales/${deLaureles}/franjas`, {
        method: "PUT",
        body: { franjas: [{ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: C.sedes.laureles, servicioIds: null }] },
      });
      if (franjas.status !== 200) throw new Error(`no se cargó el horario del doctor de Laureles: ${franjas.status}`);
      const ausenciaLaureles = await api("/api/agenda/ausencias", {
        method: "POST",
        body: { profesionalId: deLaureles, desdeUtc: utcDe(LUN, "16:00"), hastaUtc: utcDe(LUN, "18:00"), motivo: `Laureles ${CORRIDA}` },
      });
      if (ausenciaLaureles.status !== 200) throw new Error(`no se cargó la ausencia del doctor de Laureles: ${ausenciaLaureles.status}`);
      const delSupervisor = await api(`/api/bookings?from=${LUN}&to=${LUN}`, {}, cuentas.supervisor.sesion);
      const ausencias = (delSupervisor.json?.bookings ?? []).filter((b) => b.kind === "block" && b.profesional);
      const deQuienes = ausencias.map((b) => b.profesional.id);
      await abrirDiaPorRecurso(paginaSupervisor, LUN);
      const enRuizSup = paginaSupervisor.locator(`[data-recurso="${prof.ruiz}"]`).getByText("No atiende", { exact: true });
      const laVe = await until(() => enRuizSup.first().isVisible(), 30000);
      const columnasDelSupervisor = await columnasEnPantalla(paginaSupervisor);
      await capturar(paginaSupervisor, "citas-ausencia-del-supervisor");
      ok(
        "V1 el supervisor ve las ausencias de los doctores de su sede y no las de otra",
        delSupervisor.status === 200 && deQuienes.includes(prof.ruiz) && !deQuienes.includes(deLaureles) && laVe &&
          !columnasDelSupervisor.includes(`Dr. Laureles ${CORRIDA}`),
        `status=${delSupervisor.status} ausenciasDe=${JSON.stringify(deQuienes)} ruiz=${prof.ruiz} laureles=${deLaureles} enLaColumnaDeRuiz=${laVe}`
      );
    } finally {
      if (deLaureles) await api(`/api/agenda/profesionales/${deLaureles}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
      await paginaSupervisor.close();
    }

    // -- V1: por consultorio se ve la limpieza ------------------------------------
    await porConsultorio.click();
    const columnasSala = await until(async () => (await columnasEnPantalla(page)).length === 3, 15000);
    const nombresSala = await columnasEnPantalla(page);
    const limpiezas = await until(async () => (await page.locator("[data-limpieza]").count()) >= 1, 15000);
    const dice = await page.locator("[data-limpieza]").first().innerText().catch(() => "");
    const guardada = await page.evaluate(() => window.localStorage.getItem("vocero:citas:recurso"));
    await capturar(page, "citas-dia-por-consultorio");
    // La elección se recuerda: recargada, la vista sigue por consultorio.
    await abrirDiaPorRecurso(page, LUN);
    const sigue = await until(async () => (await porConsultorio.getAttribute("aria-pressed")) === "true", 15000);
    ok(
      "V1 por consultorio se ve la limpieza",
      columnasSala && limpiezas && dice === "Limpieza" && guardada === "sala" && sigue &&
        // Por sede (Laureles antes que Poblado), orden y nombre: el orden de `listarSalas`.
        JSON.stringify(nombresSala) === JSON.stringify([DATOS.salas.l1.nombre, DATOS.salas.c1.nombre, DATOS.salas.c2.nombre]),
      `columnas=${JSON.stringify(nombresSala)} limpiezas=${limpiezas} texto="${dice}" guardada=${guardada} sigue=${sigue}`
    );
    await porDoctor.click();
    await until(async () => (await porDoctor.getAttribute("aria-pressed")) === "true", 15000);

    // -- V1: con dos sedes hay selector de sede ------------------------------------
    const sede = page.getByLabel("Sede", { exact: true });
    const hayElSelector = await until(() => sede.isVisible(), 15000);
    const opciones = hayElSelector ? await sede.locator("option").allInnerTexts() : [];
    await sede.selectOption({ label: DATOS.sedes.laureles.nombre });
    // En Laureles solo atiende Gómez (los martes y jueves).
    const soloGomez = await until(async () => JSON.stringify(await columnasEnPantalla(page)) === JSON.stringify([DATOS.profesionales.gomez.nombre]), 15000);
    await sede.selectOption({ label: "Todas" });
    const todos = await until(async () => (await columnasEnPantalla(page)).length === 3, 15000);
    ok(
      "V1 con dos sedes hay selector de sede",
      hayElSelector && JSON.stringify([...opciones].sort()) === JSON.stringify(["Todas", DATOS.sedes.laureles.nombre, DATOS.sedes.poblado.nombre].sort()) && soloGomez && todos,
      `selector=${hayElSelector} opciones=${JSON.stringify(opciones)} enLaureles=${soloGomez} vueltaATodas=${todos}`
    );

    // -- V2: el filtro de doctor vale en Mes y Lista (en Semana, desde la 080, manda el riel) --
    const rutas = {
      Mes: `/bookings?vista=mes&fecha=${LUN}`,
      Lista: `/bookings?vista=lista&desde=${LUN}&hasta=${MAR}`,
    };
    const filtrado = [];
    for (const [vista, ruta] of Object.entries(rutas)) {
      await visitar(page, ruta);
      const filtro = page.getByLabel("Doctor", { exact: true });
      await filtro.waitFor({ timeout: 90000 });
      // Las citas del rango ya llegaron (la de Ruiz del lunes a las 09:00 está en las dos vistas).
      // (En la Lista la celda dice el título entero, «Valoración — Paciente …»: el nombre se busca como texto contenido.)
      await page.getByText(nombreDe(0)).first().waitFor({ timeout: 60000 });
      const pedidas = [];
      const alPedir = (r) => {
        if (new URL(r.url()).pathname === "/api/bookings") pedidas.push(r.url());
      };
      page.on("request", alPedir);
      await filtro.selectOption({ label: DATOS.profesionales.ruiz.nombre });
      const sinLasDeGomez = await until(async () => {
        const visibles = await Promise.all(deGomez.map((n) => page.getByText(n).count()));
        return visibles.every((v) => v === 0);
      }, 15000);
      const conLasDeRuiz = await Promise.all(deRuiz.map((n) => page.getByText(n).count()));
      page.off("request", alPedir);
      filtrado.push(`${vista}: sinGómez=${sinLasDeGomez} deRuiz=${conLasDeRuiz.map((v) => (v > 0 ? 1 : 0)).join("")} pedidas=${pedidas.length}`);
      await capturar(page, `citas-filtro-${vista.toLowerCase()}`);
    }
    ok(
      "V2 el filtro de doctor vale en Mes y Lista",
      filtrado.every((f) => f.includes("sinGómez=true") && f.includes("deRuiz=1111") && f.endsWith("pedidas=0")),
      filtrado.join(" | ")
    );

    // -- V1: doce columnas caben sin romper la página --------------------------------
    try {
      for (let i = 1; i <= 9; i++) {
        const nuevo = await api("/api/agenda/profesionales", {
          method: "POST",
          body: { nombre: `Dr. Relleno ${CORRIDA}-${i}`, especialidadIds: [C.esp.general], orden: 10 + i },
        });
        if (nuevo.status !== 201) throw new Error(`no se creó el doctor de relleno ${i}: ${nuevo.status}`);
        rellenos.push(nuevo.json.profesional.id);
        const franjas = await api(`/api/agenda/profesionales/${nuevo.json.profesional.id}/franjas`, {
          method: "PUT",
          body: { franjas: [{ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: C.sedes.poblado, servicioIds: null }] },
        });
        if (franjas.status !== 200) throw new Error(`no se cargó el horario del relleno ${i}: ${franjas.status}`);
      }
      await abrirDiaPorRecurso(page, LUN);
      const doce = await until(async () => (await columnasEnPantalla(page)).length === 12, 30000);
      const cabePagina = await ancho(page);
      // La rejilla hace scroll propio, con la columna de horas fija.
      const conScroll = await page.locator("[data-rejilla-recursos]").evaluate((el) => el.scrollWidth > el.clientWidth);
      await capturar(page, "citas-doce-columnas");
      ok("V1 doce columnas caben sin romper la página", doce && cabePagina && conScroll, `columnas=${doce} páginaCabe=${cabePagina} rejillaConScroll=${conScroll}`);
    } finally {
      for (const id of rellenos) await api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
    }

    // -- V1: Citas cabe en 390 px ----------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    const cabe = [];
    await abrirDiaPorRecurso(page, LUN);
    cabe.push(`dia=${await ancho(page)}`);
    await visitar(page, `/bookings?vista=semana&fecha=${LUN}`);
    await page.getByLabel("Ver la semana de").waitFor({ timeout: 90000 });
    cabe.push(`semana=${await ancho(page)}`);
    await capturar(page, "citas-390");
    ok("V1 Citas cabe en 390 px", cabe.every((x) => x.endsWith("true")), cabe.join(" "));
    await page.setViewportSize({ width: 1440, height: 900 });

    // -- R3: con el interruptor apagado, Citas es la de siempre ------------------------
    try {
      const apagar = await ajustarCalendario({ agendarPorProfesional: false });
      if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${apagar.status}`);
      const siempre = [];
      for (const ruta of [`/bookings?vista=dia&fecha=${LUN}`, `/bookings?vista=semana&fecha=${LUN}`, `/bookings?vista=lista&desde=${LUN}&hasta=${MAR}`]) {
        await visitar(page, ruta);
        // Las citas del rango ya llegaron: sin selector que valga, lo que se ve es lo de hoy.
        await page.getByText(nombreDe(0)).first().waitFor({ timeout: 90000 });
        const nuevos = await page.getByRole("button", { name: /^Por (doctor|consultorio)$/ }).count()
          + (await page.getByLabel("Sede", { exact: true }).count())
          + (await page.getByLabel("Doctor", { exact: true }).count())
          + (await page.locator("[data-rejilla-recursos]").count());
        siempre.push(`${ruta.split("&")[0].split("=")[1]}: nuevos=${nuevos}`);
      }
      ok(
        "R3 con el interruptor apagado Citas es la de siempre", // [ya pasa]
        siempre.every((x) => x.endsWith("nuevos=0")),
        siempre.join(" | ")
      );
    } finally {
      await encenderModo();
    }
  } finally {
    for (const id of rellenos) await api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
    for (const p of pacientes) await soltarHilo(p.conversationId);
    await limpiarEstado();
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// detalle
// ---------------------------------------------------------------------------

const GOOGLE_DE_PRUEBA = { clientId: "cliente-prueba", clientSecret: "secreto-prueba", refreshToken: "refresco-prueba" };

/** Los eventos que Google (el mock) guarda ahora. */
const eventosDeGoogle = async () => (await api("/api/dev/google-mock/_state")).json?.events ?? [];

/** Abre el panel de la cita tocándola en la vista Día: se repite el clic hasta que el panel aparece (antes de hidratar no abre nada). */
async function abrirPanelDeCita(page, citaId) {
  const panel = page.locator('aside[role="dialog"]');
  const abierto = await until(async () => {
    if ((await panel.count()) > 0 && (await panel.isVisible())) return true;
    await page.locator(`[data-cita="${citaId}"]`).first().click({ timeout: 3000 }).catch(() => {});
    return (await panel.count()) > 0 && (await panel.isVisible());
  }, 60000);
  if (!abierto) throw new Error(`no se abrió el panel de la cita ${citaId}`);
  return panel;
}

async function seccionDetalle() {
  console.log("== detalle ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MAR, MIE } = FECHAS;
  const { srv, prof, salas } = C;
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const otraPestana = await propietario.newPage();
  const paginaSupervisor = await cuentas.supervisor.sesion.newPage();
  const pacientes = [];
  const citas = [];
  let googleConectado = false;
  const pestanas = [page, otraPestana, paginaSupervisor];

  /** Agenda una cita de Valoración con ese doctor y la deja anotada. */
  async function citaDe(n, dia, hora, doctor) {
    const paciente = pacientes[n];
    const r = await api("/api/bookings", {
      method: "POST",
      body: {
        kind: "session", contactId: paciente.contactId, conversationId: paciente.conversationId,
        startUtc: utcDe(dia, hora), servicioId: srv.valoracion, profesionalId: prof[doctor],
      },
    });
    if (r.status !== 201) throw new Error(`no se agendó a ${nombreDe(n)}: ${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
    citas[n] = r.json.booking.id;
    return r.json.booking.id;
  }
  const fila = async (id) =>
    (await sql`SELECT profesional_id, sala_id, scheduled_at, status FROM booking WHERE id = ${id}`)[0] ?? null;
  const dato = (panel, clave) => panel.locator(`[data-detalle="${clave}"]`);
  // La fila es «Etiqueta: valor» y puede llevar el botón «Cambiar»: se lee solo `dt` y `dd`.
  const texto = async (loc) =>
    (await loc.count()) > 0
      ? `${(await loc.first().locator("dt").innerText()).trim()} ${(await loc.first().locator("dd").innerText()).trim()}`
      : "";
  /** Lo que `GET …/opciones` dice, como lo ve esa sesión. */
  const opcionesPorApi = async (citaId, sesion) => {
    const r = await api(`/api/bookings/${citaId}/opciones`, {}, sesion);
    return { status: r.status, profesionales: (r.json?.profesionales ?? []).map((p) => p.id).sort(), salas: (r.json?.salas ?? []).map((s) => s.id).sort() };
  };
  const opcionesEnPantalla = async (dialogo) =>
    (await dialogo.locator("[data-opcion]").evaluateAll((els) => els.map((el) => el.getAttribute("data-opcion")))).sort();
  const cambiarProfesional = (panel) => panel.getByRole("button", { name: "Cambiar doctor", exact: true });
  const cambiarSala = (panel) => panel.getByRole("button", { name: "Cambiar consultorio", exact: true });
  const dialogoDeCambio = (page2, que) => page2.locator(`[data-detalle="dialogo-cambiar-${que}"]`);
  /** Abre «Cambiar» y espera a que el diálogo esté (el clic se repite hasta que aparece). */
  async function abrirCambio(page2, panel, que) {
    const dialogo = dialogoDeCambio(page2, que);
    const boton = que === "profesional" ? cambiarProfesional(panel) : cambiarSala(panel);
    const abierto = await until(async () => {
      if (await dialogo.isVisible()) return true;
      await boton.click({ timeout: 3000 }).catch(() => {});
      return dialogo.isVisible();
    }, 30000);
    if (!abierto) throw new Error(`no se abrió «Cambiar ${que}»`);
    return dialogo;
  }
  /** Espera a que el diálogo termine de leer sus opciones (hay al menos una, o el texto de que no hay). */
  const opcionesListas = (dialogo) =>
    until(async () => (await dialogo.locator("[data-opcion]").count()) > 0 || (await dialogo.getByText(/Nadie más|No hay otra opción/).count()) > 0, 30000);
  const alAbrirDia = async (page2, dia) => {
    await visitar(page2, `/bookings?vista=dia&fecha=${dia}`);
    await page2.locator("[data-rejilla-recursos]").waitFor({ timeout: 90000 });
  };
  const radioDe = (dialogo, nombre) => dialogo.getByRole("radio", { name: nombre, exact: true });
  const AVISO_CRM = "WhatsApp, lo envía el CRM";
  const AVISO_RECEPCION = "Recepción habla con el cliente";
  const AVISO_NINGUNO = "No avisar";

  try {
    for (let n = 0; n < 4; n++) {
      const p = await pacienteNuevo(n);
      const r = await asumir(p.conversationId);
      if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${r.status}`);
      pacientes.push(p);
    }
    // A: la que se lee y se cambia de doctor · B: se le cambia el consultorio · C: se reprograma y se bloquea su consultorio.
    await citaDe(0, LUN, "09:00", "ruiz");
    await citaDe(1, LUN, "10:00", "ruiz");
    await citaDe(2, MAR, "09:00", "ruiz");
    const [A, B, Cc] = citas;

    // -- V3: el detalle muestra tipo, doctor, consultorio y sede --------------------------
    await alAbrirDia(page, LUN);
    const panel = await abrirPanelDeCita(page, A);
    const sedeDice = await until(async () => (await panel.getByText("Sede: Poblado", { exact: true }).count()) > 0, 15000);
    const servicioDice = await texto(dato(panel, "servicio"));
    const doctorDice = await texto(dato(panel, "profesional"));
    const salaDice = await texto(dato(panel, "sala"));
    await capturar(page, "detalle-cita");
    ok(
      "V3 el detalle muestra tipo, doctor, consultorio y sede",
      sedeDice && servicioDice === "Tipo de cita: Valoración" && doctorDice === `Doctor: ${DATOS.profesionales.ruiz.nombre}` &&
        salaDice === `Consultorio: ${DATOS.salas.c1.nombre}`,
      `sede=${sedeDice} tipo="${servicioDice}" doctor="${doctorDice}" consultorio="${salaDice}"`
    );

    // -- V3: el título lleva doctor y consultorio ---------------------------------------------
    const titulo = (await panel.getAttribute("aria-label")) ?? "";
    ok(
      "V3 el título lleva doctor y consultorio",
      titulo.includes(DATOS.profesionales.ruiz.nombre) && titulo.includes("Consultorio"),
      `aria-label="${titulo}"`
    );
    await page.keyboard.press("Escape");

    // -- A4: Cambiar doctor lista solo a quien puede (el supervisor, sin llevar el chat) -------
    await alAbrirDia(paginaSupervisor, LUN);
    const panelS = await abrirPanelDeCita(paginaSupervisor, A);
    const dialogoS = await abrirCambio(paginaSupervisor, panelS, "profesional");
    const listas = await opcionesListas(dialogoS);
    const enPantalla = await opcionesEnPantalla(dialogoS);
    const porApi = await opcionesPorApi(A, cuentas.supervisor.sesion);
    await capturar(paginaSupervisor, "detalle-cambiar-doctor");
    ok(
      "A4 Cambiar doctor lista solo a quien puede",
      listas && porApi.status === 200 && JSON.stringify(enPantalla) === JSON.stringify(porApi.profesionales) &&
        enPantalla.includes(prof.gomez) && !enPantalla.includes(prof.ruiz) && !enPantalla.includes(prof.perez),
      `pantalla=${JSON.stringify(enPantalla)} api=${JSON.stringify(porApi.profesionales)} status=${porApi.status}`
    );

    // -- A4: elegir doctor pide cómo se avisa ------------------------------------------------------
    await dialogoS.locator(`[data-opcion="${prof.gomez}"]`).click();
    const verLasTres = await until(async () => (await dialogoS.getByRole("radio").count()) === 3, 30000);
    const nombresDeAviso = verLasTres ? await dialogoS.getByRole("radio").evaluateAll((els) => els.map((el) => el.closest("label")?.innerText.trim())) : [];
    ok(
      "A4 elegir doctor pide cómo se avisa",
      verLasTres && JSON.stringify(nombresDeAviso) === JSON.stringify([AVISO_CRM, AVISO_RECEPCION, AVISO_NINGUNO]),
      `opciones=${JSON.stringify(nombresDeAviso)}`
    );

    // -- S7: sin avisos automáticos se preelige Recepción ---------------------------------------------
    const marcadaSin = await until(async () => radioDe(dialogoS, AVISO_RECEPCION).isChecked(), 30000);
    const crmMarcado = await radioDe(dialogoS, AVISO_CRM).isChecked();
    ok("S7 sin avisos automáticos se preelige Recepción", marcadaSin && !crmMarcado, `recepción=${marcadaSin} crm=${crmMarcado}`);
    await paginaSupervisor.keyboard.press("Escape");

    // -- S7: con avisos automáticos se preelige el CRM -----------------------------------------------
    // «Plantilla lista»: la del cambio de doctor aprobada y elegida; sin ella el CRM no puede avisar.
    try {
      const plantilla = await crearPlantilla(
        "cita_cambio_profesional",
        "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí."
      );
      if (!(await aprobar(plantilla.name))) throw new Error(`no se aprobó ${plantilla.name}`);
      const elegida = await api("/api/calendar/recordatorios", {
        method: "PUT",
        body: { plantillaCambioProfesionalId: plantilla.id, variablesCambioProfesional: ["nombre", "hora", "fecha", "profesional"] },
      });
      if (elegida.status !== 200) throw new Error(`no se eligió la plantilla de cambio de doctor: ${elegida.status} ${JSON.stringify(elegida.json?.error ?? null)}`);
      const encender = await ajustarCalendario({ avisosAutomaticos: true });
      if (encender.status !== 200) throw new Error(`no se encendieron los avisos automáticos: ${encender.status}`);
      await alAbrirDia(paginaSupervisor, LUN);
      const panelS2 = await abrirPanelDeCita(paginaSupervisor, A);
      const dialogoS2 = await abrirCambio(paginaSupervisor, panelS2, "profesional");
      await opcionesListas(dialogoS2);
      await dialogoS2.locator(`[data-opcion="${prof.gomez}"]`).click();
      await dialogoS2.getByRole("radio").first().waitFor({ timeout: 30000 });
      const crmElegido = await until(async () => radioDe(dialogoS2, AVISO_CRM).isChecked(), 30000);
      const recepcionElegida = await radioDe(dialogoS2, AVISO_RECEPCION).isChecked();
      await capturar(paginaSupervisor, "detalle-aviso-crm");
      ok("S7 con avisos automáticos se preelige el CRM", crmElegido && !recepcionElegida, `crm=${crmElegido} recepción=${recepcionElegida}`);
    } finally {
      await ajustarCalendario({ avisosAutomaticos: false });
      await api("/api/calendar/recordatorios", { method: "PUT", body: { plantillaCambioProfesionalId: null, variablesCambioProfesional: [] } });
    }

    // -- A4: la cita cambia de columna en otra pestaña sin recargar ----------------------------------
    await alAbrirDia(paginaSupervisor, LUN);
    await alAbrirDia(otraPestana, LUN);
    await otraPestana.evaluate(() => {
      window.__sinRecargar = true;
    });
    const enRuizAntes = await until(async () => (await enColumna(otraPestana, prof.ruiz, nombreDe(0))) === 1, 60000);
    const panelS3 = await abrirPanelDeCita(paginaSupervisor, A);
    const dialogoS3 = await abrirCambio(paginaSupervisor, panelS3, "profesional");
    await opcionesListas(dialogoS3);
    await dialogoS3.locator(`[data-opcion="${prof.gomez}"]`).click();
    await radioDe(dialogoS3, AVISO_RECEPCION).waitFor({ timeout: 30000 });
    const [reasignada] = await Promise.all([
      paginaSupervisor.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${A}`, { timeout: 60000 }),
      dialogoS3.getByRole("button", { name: "Cambiar", exact: true }).click(),
    ]);
    const enviado = reasignada.request().postDataJSON();
    const pasoAGomez = await until(async () => (await enColumna(otraPestana, prof.gomez, nombreDe(0))) === 1 && (await enColumna(otraPestana, prof.ruiz, nombreDe(0))) === 0, 10000);
    const sinRecargar = await otraPestana.evaluate(() => window.__sinRecargar === true);
    const guardada = await fila(A);
    ok(
      "A4 la cita cambia de columna en otra pestaña sin recargar",
      enRuizAntes && reasignada.status() === 200 && enviado?.action === "reassign" && enviado?.profesionalId === prof.gomez &&
        enviado?.aviso === "recepcion" && guardada?.profesional_id === prof.gomez && pasoAGomez && sinRecargar,
      `antesEnRuiz=${enRuizAntes} status=${reasignada.status()} enviado=${JSON.stringify(enviado)} base=${guardada?.profesional_id} enGómez=${pasoAGomez} sinRecargar=${sinRecargar}`
    );

    // -- A4: Cambiar consultorio no pide aviso ------------------------------------------------------
    await alAbrirDia(page, LUN);
    const panelB = await abrirPanelDeCita(page, B);
    const dialogoSala = await abrirCambio(page, panelB, "sala");
    const salasListas = await opcionesListas(dialogoSala);
    const salasPantalla = await opcionesEnPantalla(dialogoSala);
    const salasApi = await opcionesPorApi(B, propietario);
    const [cambioSala] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${B}`, { timeout: 60000 }),
      dialogoSala.locator(`[data-opcion="${salas.c2}"]`).click(),
    ]);
    const enviadoSala = cambioSala.request().postDataJSON();
    const pidioAviso = (await dialogoSala.locator('[data-detalle="aviso"]').count()) + (await dialogoSala.getByRole("radio").count());
    const guardadaSala = await fila(B);
    const ahoraDice = await until(async () => (await texto(dato(panelB, "sala"))) === `Consultorio: ${DATOS.salas.c2.nombre}`, 30000);
    ok(
      "A4 Cambiar consultorio no pide aviso",
      salasListas && JSON.stringify(salasPantalla) === JSON.stringify(salasApi.salas) && salasPantalla.includes(salas.c2) &&
        cambioSala.status() === 200 && JSON.stringify(Object.keys(enviadoSala).sort()) === JSON.stringify(["action", "salaId"]) &&
        pidioAviso === 0 && guardadaSala?.sala_id === salas.c2 && ahoraDice,
      `opciones=${JSON.stringify(salasPantalla)} api=${JSON.stringify(salasApi.salas)} status=${cambioSala.status()} enviado=${JSON.stringify(enviadoSala)} pasoDeAviso=${pidioAviso} base=${guardadaSala?.sala_id} panel=${ahoraDice}`
    );
    await page.keyboard.press("Escape");

    // -- A3: Reprogramar ofrece primero al mismo doctor ---------------------------------------------
    await alAbrirDia(page, MAR);
    const panelC = await abrirPanelDeCita(page, Cc);
    const pedidas = [];
    const alPedir = (r) => {
      const u = new URL(r.url());
      if (u.pathname === "/api/calendar/availability") pedidas.push(u.searchParams);
    };
    page.on("request", alPedir);
    await panelC.getByRole("button", { name: "Reprogramar", exact: true }).click();
    await until(async () => (await panelC.locator("[data-start]").count()) > 0, 60000);
    const horasDelMismo = await panelC.locator("[data-start]").allInnerTexts();
    const primera = pedidas[0];
    await capturar(page, "detalle-reprogramar");
    const delMismoDoctor =
      horasDelMismo.length > 0 && horasDelMismo.every((t) => t.includes(`con ${DATOS.profesionales.ruiz.nombre}`)) &&
      primera?.get("excludeBookingId") === Cc && primera?.get("profesionalId") === prof.ruiz;
    // «Ver con cualquier doctor» abre las de los demás, siempre con la misma cita por delante.
    await panelC.locator('[data-detalle="mover-cualquiera"]').click();
    // El panel abre en el primer día con horas, que puede ser HOY: un lunes por la tarde solo atiende Ruiz y las
    // de Gómez están en otro día. Se recorren los días que ofrece hasta ver una hora de otro doctor.
    const conOtros = await until(async () => {
      const dias = await panelC.locator("[data-day]").evaluateAll((els) => els.map((e) => e.getAttribute("data-day")));
      for (const d of dias) {
        await panelC.locator(`[data-day="${d}"]`).click({ timeout: 3000 }).catch(() => {});
        const t = await panelC.locator("[data-start]").allInnerTexts();
        if (t.some((x) => x.includes(`con ${DATOS.profesionales.gomez.nombre}`))) return true;
      }
      return false;
    }, 30000);
    page.off("request", alPedir);
    const ultima = pedidas.at(-1);
    ok(
      "A3 Reprogramar ofrece primero al mismo doctor",
      delMismoDoctor && conOtros && ultima?.get("excludeBookingId") === Cc && ultima?.get("cualquiera") === "1" && !ultima?.get("profesionalId"),
      `horas=${horasDelMismo.length} todasConRuiz=${horasDelMismo.every((t) => t.includes(DATOS.profesionales.ruiz.nombre))} primera=${primera?.toString()} conOtros=${conOtros} ultima=${ultima?.toString()}`
    );
    await page.keyboard.press("Escape");

    // -- M1: un consultorio bloqueado no se ofrece ----------------------------------------------------
    const dialogoBloqueo = page.getByRole("dialog", { name: "Bloquear horario" });
    /** Abre «Bloquear horario» y llena día, hora, duración y a qué aplica. */
    async function llenarBloqueo(dia, hora, minutos, salaId) {
      const abierto = await until(async () => {
        if (await dialogoBloqueo.isVisible()) return true;
        await page.getByRole("button", { name: "Bloquear horario", exact: true }).click({ timeout: 3000 }).catch(() => {});
        return dialogoBloqueo.isVisible();
      }, 60000);
      if (!abierto) throw new Error("no se abrió «Bloquear horario»");
      await dialogoBloqueo.getByLabel("Día", { exact: true }).fill(dia);
      await dialogoBloqueo.getByLabel("Hora", { exact: true }).fill(hora);
      await dialogoBloqueo.getByLabel("Duración", { exact: true }).selectOption(String(minutos));
      await dialogoBloqueo.getByLabel("Aplica a", { exact: true }).selectOption(salaId);
    }
    const alBloquear = (esperado) =>
      page
        .waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/bookings" && r.status() === esperado, { timeout: 30000 })
        .catch(() => null);
    let cierreDeC2 = false;
    try {
      // El consultorio 2 tiene ahora la cita B (se le cambió arriba): una sala con citas no se desactiva.
      const quitaB = await api(`/api/bookings/${B}`, { method: "PATCH", body: { action: "cancel" } });
      const desactivar = await api(`/api/agenda/salas/${salas.c2}`, { method: "PATCH", body: { activa: false } });
      cierreDeC2 = desactivar.status === 200;
      const entre = (lista) => lista.filter((h) => h.time >= "09:00" && h.time < "11:00").map((h) => h.time);
      const antes = entre(await horasDe(`from=${MIE}&to=${MIE}&servicioId=${srv.valoracion}`));
      await alAbrirDia(page, MIE);
      await llenarBloqueo(MIE, "09:00", 120, salas.c1);
      const [creado] = await Promise.all([alBloquear(201), dialogoBloqueo.getByRole("button", { name: "Bloquear", exact: true }).click()]);
      const enviadoBloqueo = creado?.request().postDataJSON();
      // Que el bloqueo quedó en ESE consultorio (no en toda la agenda): sin esto, bloquear todo también «pasaría».
      const idDelBloqueo = (await creado?.json().catch(() => null))?.booking?.id;
      const [delBloqueo] = idDelBloqueo ? await sql`SELECT sala_id FROM booking WHERE id = ${idDelBloqueo}` : [];
      const despues = entre(await horasDe(`from=${MIE}&to=${MIE}&servicioId=${srv.valoracion}`));
      const fuera = (await horasDe(`from=${MIE}&to=${MIE}&servicioId=${srv.valoracion}`)).some((h) => h.time >= "11:00");
      await capturar(page, "detalle-bloqueo");
      ok(
        "M1 un consultorio bloqueado no se ofrece",
        quitaB.status === 200 && cierreDeC2 && antes.length > 0 && creado?.status() === 201 && enviadoBloqueo?.salaId === salas.c1 && delBloqueo?.sala_id === salas.c1 && despues.length === 0 && fuera,
        `canceló B=${quitaB.status} desactivó=${desactivar.status} antes=${JSON.stringify(antes)} status=${creado?.status()} salaId=${enviadoBloqueo?.salaId} guardadoEn=${delBloqueo?.sala_id ?? "—"} después=${JSON.stringify(despues)} sigueDespuésDeLas11=${fuera}`
      );
    } finally {
      if (cierreDeC2) await api(`/api/agenda/salas/${salas.c2}`, { method: "PATCH", body: { activa: true } });
    }

    // -- M1: bloquear un consultorio con citas pide moverlas -----------------------------------------
    await alAbrirDia(page, MAR);
    await llenarBloqueo(MAR, "09:00", 60, salas.c1);
    const [choque] = await Promise.all([alBloquear(409), dialogoBloqueo.getByRole("button", { name: "Bloquear", exact: true }).click()]);
    const mensaje = dialogoBloqueo.getByText("Hay citas en esa sala a esa hora. Muévelas primero.", { exact: true });
    const seVe = await until(() => mensaje.isVisible(), 15000);
    const bloqueosDeMar = await sql`SELECT count(*)::int AS n FROM booking
      WHERE organization_id = ${C.organizationId} AND kind = 'block' AND status = 'agendada' AND sala_id = ${salas.c1}
        AND scheduled_at = ${utcDe(MAR, "09:00")}::timestamp`;
    ok(
      "M1 bloquear un consultorio con citas pide moverlas",
      choque?.status() === 409 && seVe && bloqueosDeMar[0].n === 0,
      `status=${choque?.status()} mensaje=${seVe} bloqueosCreados=${bloqueosDeMar[0].n}`
    );
    await page.keyboard.press("Escape");

    // -- V3: el evento de Google lleva doctor y consultorio -------------------------------------------
    const hayGoogleMock =
      process.env.GOOGLE_CAL_BASE_URL === `${BASE}/api/dev/google-mock` &&
      process.env.GOOGLE_OAUTH_BASE_URL === `${BASE}/api/dev/google-mock`;
    if (!hayGoogleMock) {
      ok("V3 el evento de Google lleva doctor y consultorio", false, "falta GOOGLE_CAL_BASE_URL / GOOGLE_OAUTH_BASE_URL del google-mock");
      ok("V3 al reasignar el título del evento cambia", false, "falta el google-mock");
    } else {
      const conectar = await api("/api/settings/google", { method: "PUT", body: GOOGLE_DE_PRUEBA });
      googleConectado = conectar.status === 200;
      const conector = await api("/api/calendar/settings", { method: "PUT", body: { connector: "google" } });
      const antes = (await eventosDeGoogle()).length;
      const D = await citaDe(3, LUN, "11:00", "ruiz");
      const [guardada] = await sql`SELECT external_ref FROM booking WHERE id = ${D}`;
      const enGoogle = (await eventosDeGoogle()).find((e) => e.id === guardada?.external_ref);
      ok(
        "V3 el evento de Google lleva doctor y consultorio",
        conectar.status === 200 && conector.status === 200 && Boolean(enGoogle) && String(enGoogle.summary).includes(DATOS.profesionales.ruiz.nombre) &&
          String(enGoogle.summary).includes("Consultorio"),
        `conectar=${conectar.status} conector=${conector.status} eventos ${antes}→${(await eventosDeGoogle()).length} summary="${enGoogle?.summary ?? "—"}"`
      );

      // -- V3: al reasignar el título del evento cambia ---------------------------------------------
      const reasignar = await api(`/api/bookings/${D}`, { method: "PATCH", body: { action: "reassign", profesionalId: prof.gomez, aviso: "ninguno" } });
      let despues = null;
      const cambio = await until(async () => {
        despues = (await eventosDeGoogle()).find((e) => e.id === guardada?.external_ref);
        return String(despues?.summary ?? "").includes(DATOS.profesionales.gomez.nombre);
      }, 20000);
      ok(
        "V3 al reasignar el título del evento cambia",
        reasignar.status === 200 && cambio && !String(despues?.summary).includes(DATOS.profesionales.ruiz.nombre),
        `reasignar=${reasignar.status} summary="${despues?.summary ?? "—"}"`
      );
    }
  } finally {
    await api("/api/calendar/settings", { method: "PUT", body: { connector: "enlace-fijo", avisosAutomaticos: false } });
    if (googleConectado) await api("/api/settings/google", { method: "DELETE" });
    await api(`/api/agenda/salas/${salas.c2}`, { method: "PATCH", body: { activa: true } });
    for (const p of pacientes) await soltarHilo(p.conversationId);
    await limpiarEstado();
    for (const p of pestanas) await p.close();
  }
}

// ---------------------------------------------------------------------------
// ficha
// ---------------------------------------------------------------------------

async function seccionFicha() {
  console.log("== ficha ==");
  await limpiarEstado();
  await encenderModo();
  const { prof } = C;
  const propietario = sesionDelPropietario();
  const page = await propietario.newPage();
  const paciente = await pacienteNuevo(0);
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo de ${paciente.telefono}: ${tomado.status}`);
  const rutaContacto = `/api/contacts/${paciente.contactId}`;
  const selector = () => page.getByLabel("Doctor habitual", { exact: true });
  /** El texto de la opción elegida; espera a que el panel pinte el selector. */
  const elegido = async () => {
    await selector().waitFor({ timeout: 90000 });
    return selector().evaluate((el) => el.selectedOptions[0]?.textContent ?? "");
  };
  /** Abre el hilo y espera a que el selector muestre `texto` (el panel lee el contacto después de pintarse). */
  const abrir = async (texto) => {
    await visitar(page, `/inbox?contact=${paciente.contactId}`);
    await selector().waitFor({ timeout: 90000 });
    return until(async () => (await elegido()) === texto, 30000);
  };

  try {
    await sql`UPDATE contact SET profesional_habitual_id = ${prof.ruiz} WHERE id = ${paciente.contactId}`;

    // -- A5: el panel del contacto muestra al habitual ---------------------------
    const muestra = await abrir(DATOS.profesionales.ruiz.nombre);
    // La lista de doctores llega con su propia petición: se espera a que esté entera.
    const textosDeOpciones = () => selector().evaluate((el) => [...el.options].map((o) => o.textContent));
    await until(async () => (await textosDeOpciones()).length >= 4, 30000);
    const opciones = await textosDeOpciones();
    await capturar(page, "ficha-habitual");
    ok(
      "A5 la ficha muestra el doctor habitual",
      muestra &&
        opciones[0] === "Sin asignar" &&
        [DATOS.profesionales.ruiz.nombre, DATOS.profesionales.gomez.nombre, DATOS.profesionales.perez.nombre].every((n) => opciones.includes(n)),
      `elegido="${await elegido()}" opciones=${JSON.stringify(opciones)}`
    );

    // -- A5: cambiarlo en la ficha se guarda ----------------------------------------
    const [cambio] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === rutaContacto, { timeout: 60000 }),
      selector().selectOption({ label: DATOS.profesionales.gomez.nombre }),
    ]);
    const enviado = cambio.request().postDataJSON();
    const trasCambiar = await abrir(DATOS.profesionales.gomez.nombre);
    const [fila] = await sql`SELECT profesional_habitual_id FROM contact WHERE id = ${paciente.contactId}`;
    ok(
      "A5 cambiar el habitual en la ficha se guarda",
      cambio.status() === 200 && enviado?.profesionalHabitualId === prof.gomez && trasCambiar && fila?.profesional_habitual_id === prof.gomez,
      `status=${cambio.status()} enviado=${JSON.stringify(enviado)} recargado=${trasCambiar} fila=${fila?.profesional_habitual_id}`
    );

    // -- A5: «Sin asignar» lo quita -----------------------------------------------------
    const [quita] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === rutaContacto, { timeout: 60000 }),
      selector().selectOption({ label: "Sin asignar" }),
    ]);
    const porApi = await api(rutaContacto);
    ok(
      "A5 quitar el habitual",
      quita.status() === 200 && porApi.status === 200 && porApi.json?.profesionalHabitual === null,
      `status=${quita.status()} GET=${JSON.stringify(porApi.json?.profesionalHabitual)}`
    );
  } finally {
    await sql`UPDATE contact SET profesional_habitual_id = NULL WHERE id = ${paciente.contactId}`;
    await soltarHilo(paciente.conversationId);
    await limpiarEstado();
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// pendientes
// ---------------------------------------------------------------------------

/** Una cuenta del equipo, una vez por corrida: cada inicio de sesión cuenta en el límite de 10 cada 10 minutos. */
const cuentasDelEquipo = new Map();
async function cuentaUnaVez(email, rol, sedeIds) {
  if (!cuentasDelEquipo.has(email)) cuentasDelEquipo.set(email, await cuentaDeEquipo(email, rol, sedeIds));
  return cuentasDelEquipo.get(email);
}

const rutaDeFranjas = (clave) => `/api/agenda/profesionales/${C.prof[clave]}/franjas`;
const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;
const plantillasEnviadas = async () => (await outbox()).filter((m) => m.type === "template");
const CUERPO_CANCELACION = "Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.";
const VARIABLES_DE_AVISO = ["nombre", "hora", "fecha"];
const horaBogota = (iso) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** Un paciente nuevo con su chat y una cita con ese chat (el hilo se suelta al terminar de agendar). */
async function pacienteConCita(n, dia, hora, doctor = C.prof.ruiz) {
  const paciente = await pacienteNuevo(n);
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo del paciente ${n}: ${tomado.status}`);
  const r = await api("/api/bookings", {
    method: "POST",
    body: {
      kind: "session",
      contactId: paciente.contactId,
      conversationId: paciente.conversationId,
      startUtc: utcDe(dia, hora),
      servicioId: C.srv.valoracion,
      profesionalId: doctor,
    },
  });
  await soltarHilo(paciente.conversationId);
  if (r.status !== 201) throw new Error(`no se agendó el paciente ${n}: ${visto(r)}`);
  return { ...paciente, citaId: r.json.booking.id, inicio: utcDe(dia, hora) };
}

/** La doctora suelta su lunes por la mañana: con citas encima responde 202 y queda la solicitud. */
async function ruizSueltaElLunes(sesionRuiz) {
  const vigentes = (await api(rutaDeFranjas("ruiz"), {}, sesionRuiz)).json?.franjas ?? [];
  const sinLaManana = vigentes.filter((f) => !(f.dia === "mon" && f.inicio === "08:00"));
  return api(rutaDeFranjas("ruiz"), { method: "PUT", body: { franjas: sinLaManana } }, sesionRuiz);
}

const botonPendientes = (page) => page.locator("button[data-pendientes]");
/** El número del botón «Pendientes» de Citas (null si no se pinta). */
const contadorDelBoton = async (page) =>
  (await page.locator('button[data-pendientes] [data-contador="pendientes"]').first().textContent({ timeout: 1000 }).catch(() => null))?.trim() ?? null;
/** El número de la entrada «Citas» del menú lateral. */
const contadorDelMenu = async (page) =>
  (await page.locator('nav[aria-label="Secciones"] [data-contador="pendientes"]:visible').first().textContent({ timeout: 1000 }).catch(() => null))?.trim() ?? null;
const totalDePendientes = async (sesion) => (await api("/api/agenda/pendientes/cuenta", {}, sesion)).json?.total;

/** Abre el panel «Pendientes» (el clic se repite hasta que aparece: antes de hidratar no abre nada) y espera a que cargue. */
async function abrirPendientes(page) {
  const dialogo = page.getByRole("dialog", { name: "Pendientes", exact: true });
  await botonPendientes(page).waitFor({ timeout: 90000 });
  for (let i = 0; i < 8 && !(await dialogo.isVisible()); i++) {
    await botonPendientes(page).click();
    await until(() => dialogo.isVisible(), 5000);
  }
  await until(async () => (await dialogo.getByText("Cargando…").count()) === 0, 30000);
  return dialogo;
}

const cerrarPendientes = async (page) => {
  const dialogo = page.getByRole("dialog", { name: "Pendientes", exact: true });
  if (await dialogo.isVisible()) await dialogo.getByRole("button", { name: "Cerrar", exact: true }).click();
  await until(async () => !(await dialogo.isVisible()), 10000);
};

async function seccionPendientes() {
  console.log("== pendientes ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, SAB } = FECHAS;
  const { prof } = C;
  const supervisor = cuentas.supervisor;
  const ruiz = await cuentaUnaVez(EMAIL_DOCTOR, "profesional", []);
  const vincular = await api(`/api/agenda/profesionales/${prof.ruiz}`, { method: "PATCH", body: { memberId: ruiz.memberId } });
  if (vincular.status !== 200) throw new Error(`no se vinculó la cuenta de Ruiz: ${visto(vincular)}`);
  const original = (await api("/api/calendar/recordatorios")).json?.ajustes ?? {};
  const pacientes = [];
  const citas = [];
  const conCita = async (n, dia, hora, doctor) => {
    const p = await pacienteConCita(n, dia, hora, doctor);
    pacientes.push(p);
    citas.push(p.citaId);
    return p;
  };
  const cancelarConRecepcion = (p) => api(`/api/bookings/${p.citaId}`, { method: "PATCH", body: { action: "cancel", aviso: "recepcion" } });

  const page = await sesionDelPropietario().newPage();

  try {
    // La plantilla de cancelación, aprobada y elegida: sin ella no se ofrece «Enviar aviso por WhatsApp».
    const plantilla = await crearPlantilla("pend_cancelada", CUERPO_CANCELACION);
    if (!(await aprobar(plantilla.name))) throw new Error(`no se aprobó ${plantilla.name}`);
    const elegida = await api("/api/calendar/recordatorios", {
      method: "PUT",
      body: {
        activos: false,
        plantillaCancelacionId: plantilla.id,
        variablesCancelacion: VARIABLES_DE_AVISO,
        plantillaReprogramacionId: null,
        variablesReprogramacion: [],
        plantillaCambioProfesionalId: null,
        variablesCambioProfesional: [],
      },
    });
    if (elegida.status !== 200) throw new Error(`no se dejó la plantilla de cancelación: ${visto(elegida)}`);

    // Los pacientes: dos avisos de recepción (uno que sale, uno que Meta rechaza), un cambio de doctor sin plantilla,
    // las dos citas de la mañana de Ruiz (y una de Gómez a las 11:00, que deja a esa hora sin nadie libre).
    const delAviso = await conCita(0, LUN, "15:00");
    const delCambio = await conCita(1, LUN, "08:00");
    const a = await conCita(2, LUN, "10:00");
    const b = await conCita(3, LUN, "11:00");
    await conCita(4, LUN, "11:00", prof.gomez);
    const rechazado = await conCita(6, LUN, "17:00");
    const delContador = await conCita(7, LUN, "14:00");
    const cuando = await conCita(5, LUN, "16:00");

    const rAviso = await cancelarConRecepcion(delAviso);
    const rRechazado = await cancelarConRecepcion(rechazado);
    const rCambio = await api(`/api/bookings/${delCambio.citaId}`, { method: "PATCH", body: { action: "reassign", profesionalId: prof.gomez, aviso: "crm" } });
    if (typeof rAviso.json?.pendienteId !== "string" || typeof rRechazado.json?.pendienteId !== "string" || typeof rCambio.json?.pendienteId !== "string") {
      throw new Error(`no nacieron los pendientes: ${visto(rAviso)} ${visto(rRechazado)} ${visto(rCambio)}`);
    }
    const primera = await ruizSueltaElLunes(ruiz.sesion);
    if (primera.status !== 202 || primera.json?.afectadas !== 2) throw new Error(`no nació la solicitud: ${visto(primera)} ${JSON.stringify(primera.json)}`);

    // -- S5: el contador del botón y del menú ---------------------------------------------
    await visitar(page, "/bookings");
    await botonPendientes(page).waitFor({ timeout: 90000 });
    const total = await totalDePendientes();
    const delBoton = await until(async () => (await contadorDelBoton(page)) === String(total), 30000);
    const delMenu = await until(async () => (await contadorDelMenu(page)) === String(total), 30000);
    await capturar(page, "pendientes-contador");
    ok(
      "S5 el menú muestra el contador de pendientes",
      typeof total === "number" && total >= 4 && delBoton && delMenu,
      `total=${total} botón=${await contadorDelBoton(page)} menú=${await contadorDelMenu(page)}`
    );

    // -- S5: sube sin recargar -------------------------------------------------------------
    const otroAviso = await cancelarConRecepcion(delContador);
    const subio = await until(async () => (await contadorDelBoton(page)) === String(total + 1), 12000);
    ok(
      "S5 el contador sube sin recargar",
      typeof otroAviso.json?.pendienteId === "string" && subio && (await totalDePendientes()) === total + 1,
      `antes=${total} ahora botón=${await contadorDelBoton(page)} api=${await totalDePendientes()}`
    );

    // -- Retirar desde el editor de la doctora ----------------------------------------------
    const doctora = await ruiz.sesion.newPage();
    try {
      await visitar(doctora, "/bookings/disponibilidad/semana");
      const retirar = doctora.getByRole("button", { name: "Retirar solicitud", exact: true });
      const visible = await retirar.waitFor({ timeout: 90000 }).then(() => true, () => false);
      const antesDeRetirar = await totalDePendientes();
      let respuesta = null;
      if (visible) {
        [respuesta] = await Promise.all([
          doctora.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.startsWith("/api/agenda/solicitudes/"), { timeout: 60000 }),
          retirar.click(),
        ]);
      }
      const dice = await doctora.getByText("Solicitud retirada: el horario sigue como estaba.").waitFor({ timeout: 30000 }).then(() => true, () => false);
      const sinBoton = await until(async () => (await retirar.count()) === 0, 15000);
      const [{ n: retiradas }] = await sql`SELECT count(*)::int AS n FROM solicitud_cambio WHERE organization_id = ${C.organizationId} AND estado = 'retirada'
        AND resuelta_at > now() - interval '5 minutes'`;
      const [{ n: abiertas }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda WHERE organization_id = ${C.organizationId} AND tipo = 'solicitud_cambio' AND estado = 'abierto'`;
      await capturar(doctora, "pendientes-retirar-desde-el-editor");
      ok(
        "S2 la doctora retira su solicitud desde el editor",
        visible && respuesta?.status() === 200 && dice && sinBoton && retiradas >= 1 && abiertas === 0 && (await franjasDelDia(prof.ruiz, "mon")).join(",") === "08:00-12:00,14:00-18:00",
        `botón=${visible} PATCH=${respuesta?.status()} dice=${dice} sinBoton=${sinBoton} retiradas=${retiradas} pendientesAbiertos=${abiertas}`
      );
      // El contador del propietario baja sin recargar: la solicitud ya no es un pendiente.
      const bajo = await until(async () => (await contadorDelBoton(page)) === String(antesDeRetirar - 1), 12000);
      ok("S5 el contador baja al retirar la solicitud", bajo, `antes=${antesDeRetirar} botón=${await contadorDelBoton(page)} api=${await totalDePendientes()}`);
    } finally {
      await doctora.close().catch(() => {});
    }

    // La doctora vuelve a pedirlo: esta solicitud sí se resuelve desde el panel.
    const segunda = await ruizSueltaElLunes(ruiz.sesion);
    if (segunda.status !== 202 || segunda.json?.afectadas !== 2) throw new Error(`no nació la segunda solicitud: ${visto(segunda)} ${JSON.stringify(segunda.json)}`);

    // -- S7: un aviso pendiente y sus botones -----------------------------------------------
    await visitar(page, "/bookings");
    let panel = await abrirPendientes(page);
    const filaAviso = panel.locator(`li[data-pendiente="${rAviso.json.pendienteId}"]`);
    await filaAviso.waitFor({ timeout: 30000 });
    const tres = {
      enviar: await filaAviso.getByRole("button", { name: "Enviar aviso por WhatsApp", exact: true }).count(),
      chat: await filaAviso.getByRole("link", { name: "Abrir chat", exact: true }).count(),
      avise: await filaAviso.getByRole("button", { name: "Ya le avisé", exact: true }).count(),
    };
    await capturar(page, "pendientes-panel");
    ok("S7 un aviso pendiente tiene sus tres botones", tres.enviar === 1 && tres.chat === 1 && tres.avise === 1, JSON.stringify(tres));

    // -- S7: el motivo cuando no se ofrece el aviso ---------------------------------------------
    const lista = ((await api("/api/agenda/pendientes")).json?.pendientes ?? []);
    const delApi = lista.find((p) => p.id === rCambio.json.pendienteId);
    const filaCambio = panel.locator(`li[data-pendiente="${rCambio.json.pendienteId}"]`);
    await filaCambio.waitFor({ timeout: 30000 });
    const textoCambio = (await filaCambio.innerText()).replace(/\s+/g, " ");
    ok(
      "S7 el pendiente que no ofrece el aviso dice por qué",
      delApi?.avisoDisponible === false && typeof delApi.avisoMotivo === "string" && delApi.avisoMotivo.length > 0 &&
        textoCambio.includes(delApi.avisoMotivo) && (await filaCambio.getByRole("button", { name: "Enviar aviso por WhatsApp", exact: true }).count()) === 0 &&
        (await filaCambio.getByRole("button", { name: "Ya le avisé", exact: true }).count()) === 1,
      `motivo="${delApi?.avisoMotivo}" fila="${textoCambio}"`
    );

    // -- S7: Meta rechaza el aviso ---------------------------------------------------------------
    const filaRechazada = panel.locator(`li[data-pendiente="${rRechazado.json.pendienteId}"]`);
    await filaRechazada.waitFor({ timeout: 30000 });
    await sql`UPDATE contact SET phone = 'no-es-un-telefono' WHERE id = ${rechazado.contactId}`;
    let intento = null;
    try {
      const enviarRechazado = filaRechazada.getByRole("button", { name: "Enviar aviso por WhatsApp", exact: true });
      const enviadosAntes = (await plantillasEnviadas()).length;
      [intento] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/agenda/pendientes/${rRechazado.json.pendienteId}`, { timeout: 60000 }),
        enviarRechazado.click(),
      ]);
      const alerta = await filaRechazada.getByRole("alert").waitFor({ timeout: 30000 }).then(() => true, () => false);
      const textoAlerta = alerta ? (await filaRechazada.getByRole("alert").innerText()).replace(/\s+/g, " ") : "";
      // En el instante en que se lee el motivo el botón ya no gira (el intento se gastó y se ofrece otra cosa): nunca «Enviando…».
      const girando = await filaRechazada.getByRole("button", { name: "Enviando…" }).count();
      const sigue = await filaRechazada.count();
      const [{ estado }] = await sql`SELECT estado FROM pendiente_agenda WHERE id = ${rRechazado.json.pendienteId}`;
      ok(
        "S7 si Meta rechaza el aviso la fila lo dice y el pendiente sigue abierto",
        (await intento.json())?.estado === "no_enviado" && alerta && /No se envió el aviso/.test(textoAlerta) && girando === 0 && sigue === 1 &&
          estado === "abierto" && (await plantillasEnviadas()).length === enviadosAntes,
        `PATCH=${intento.status()} ${textoAlerta} girando=${girando} fila=${sigue} base=${estado}`
      );
    } finally {
      await sql`UPDATE contact SET phone = ${rechazado.telefono} WHERE id = ${rechazado.contactId}`;
    }

    const tras = ((await api("/api/agenda/pendientes")).json?.pendientes ?? []).find((p) => p.id === rRechazado.json.pendienteId);
    const sigueOfreciendo = await until(async () => (await filaRechazada.getByRole("button", { name: "Enviar aviso por WhatsApp", exact: true }).count()) === 0, 15000);
    ok(
      "S7 después de un intento que falló el aviso no se ofrece otra vez",
      tras?.avisoDisponible === false && typeof tras.avisoMotivo === "string" && tras.avisoMotivo.startsWith("Ya hubo un intento") && sigueOfreciendo &&
        (await filaRechazada.getByRole("button", { name: "Ya le avisé", exact: true }).count()) === 1,
      `motivo="${tras?.avisoMotivo}" botón fuera=${sigueOfreciendo}`
    );

    // -- S7: Enviar aviso por WhatsApp lo envía y lo quita ---------------------------------------------
    const antesDelEnvio = (await plantillasEnviadas()).length;
    const [envio] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/agenda/pendientes/${rAviso.json.pendienteId}`, { timeout: 60000 }),
      filaAviso.getByRole("button", { name: "Enviar aviso por WhatsApp", exact: true }).click(),
    ]);
    const seFue = await until(async () => (await filaAviso.count()) === 0, 30000);
    const salidos = (await plantillasEnviadas()).slice(antesDelEnvio);
    ok(
      "S7 Enviar aviso por WhatsApp lo envía y lo quita",
      envio.status() === 200 && (await envio.json())?.estado === "enviado" && seFue && salidos.length === 1 && salidos[0].to === delAviso.telefono &&
        salidos[0].body?.template?.name === plantilla.name,
      `PATCH=${envio.status()} fila quitada=${seFue} envíos=${salidos.length} a=${salidos[0]?.to}`
    );
    await cerrarPendientes(page);

    // -- S4: Resolver abre la solicitud con sus citas ------------------------------------------------
    panel = await abrirPendientes(page);
    const filaSolicitud = panel.locator('li[data-tipo="solicitud_cambio"]').first();
    await filaSolicitud.waitFor({ timeout: 30000 });
    const dialogo = page.getByRole("dialog", { name: "Resolver solicitud", exact: true });
    for (let i = 0; i < 8 && !(await dialogo.isVisible()); i++) {
      await filaSolicitud.getByRole("button", { name: "Resolver", exact: true }).click();
      await until(() => dialogo.isVisible(), 5000);
    }
    const titulo = dialogo.getByRole("heading", { name: /^Dra\. Ruiz pide: / });
    const conTitulo = await titulo.waitFor({ timeout: 30000 }).then(() => true, () => false);
    const tarjetas = dialogo.locator("li[data-afectada]");
    await until(async () => (await tarjetas.count()) === 2, 30000);
    const idsDeTarjetas = await tarjetas.evaluateAll((els) => els.map((e) => e.getAttribute("data-afectada")));
    await capturar(page, "pendientes-resolver");
    ok(
      "S4 Resolver abre la solicitud con sus citas",
      conTitulo && idsDeTarjetas.length === 2 && idsDeTarjetas.includes(a.citaId) && idsDeTarjetas.includes(b.citaId),
      `título=${conTitulo} (${conTitulo ? await titulo.innerText() : ""}) tarjetas=${JSON.stringify(idsDeTarjetas)}`
    );

    // -- S4: Aprobar cambio está apagado hasta resolver todas ----------------------------------------------
    const aprobarCambio = dialogo.getByRole("button", { name: /^(Faltan? \d+ citas?|Aprobar cambio)$/ });
    ok(
      "S4 Aprobar cambio está apagado hasta resolver todas",
      (await aprobarCambio.isDisabled()) && (await aprobarCambio.innerText()).trim() === "Faltan 2 citas",
      `texto="${await aprobarCambio.innerText()}" apagado=${await aprobarCambio.isDisabled()}`
    );

    // -- S4: sin nadie libre Pasar a otro doctor está apagado ------------------------------------------------
    const tarjetaA = dialogo.locator(`li[data-afectada="${a.citaId}"]`);
    const tarjetaB = dialogo.locator(`li[data-afectada="${b.citaId}"]`);
    const pasarB = tarjetaB.getByRole("radio", { name: /Pasar a otro doctor/ });
    const nadie = await until(async () => /nadie puede/.test((await tarjetaB.innerText()).replace(/\s+/g, " ")), 30000);
    ok(
      "S4 sin nadie libre Pasar a otro doctor está apagado",
      nadie && (await pasarB.isDisabled()),
      `apagado=${await pasarB.isDisabled()} tarjeta="${(await tarjetaB.innerText()).replace(/\s+/g, " ").slice(0, 160)}"`
    );

    // -- S4: el botón Aplicar no se enciende sin elegir y dice lo que pasará ---------------------------------
    const aplicarA = tarjetaA.getByRole("button", { name: "Aplicar", exact: true });
    const apagadoAlInicio = await aplicarA.isDisabled();
    const pasarA = tarjetaA.getByRole("radio", { name: /Pasar a otro doctor/ });
    await until(async () => pasarA.isEnabled().catch(() => false), 30000);
    await pasarA.check();
    await tarjetaA.getByRole("button", { name: DATOS.profesionales.gomez.nombre, exact: true }).click();
    await tarjetaA.getByRole("radio", { name: "Recepción habla con el cliente" }).check();
    const dice = (await tarjetaA.locator("[data-que-pasara]").innerText()).replace(/\s+/g, " ");
    const [pasada] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${a.citaId}`, { timeout: 60000 }),
      aplicarA.click(),
    ]);
    const cuentaDeA = await sql`SELECT profesional_id FROM booking WHERE id = ${a.citaId}`;
    ok(
      "S4 Pasar a otro doctor aplica, lo dice antes y deja la tarjeta Resuelta",
      apagadoAlInicio && dice.includes(DATOS.profesionales.gomez.nombre) && pasada.status() === 200 && cuentaDeA[0]?.profesional_id === prof.gomez &&
        (await dialogo.locator(`li[data-resuelta="${a.citaId}"]`).waitFor({ timeout: 30000 }).then(() => true, () => false)),
      `Aplicar apagado=${apagadoAlInicio} dice="${dice}" PATCH=${pasada.status()} doctor=${cuentaDeA[0]?.profesional_id}`
    );

    // -- S4: mientras tanto se añade una cita: aprobar dice cuántas faltan y vuelve a pedir la solicitud -------
    const aplicarB = tarjetaB.getByRole("button", { name: "Aplicar", exact: true });
    await tarjetaB.getByRole("radio", { name: "Cancelar", exact: true }).check();
    await tarjetaB.getByRole("radio", { name: "Recepción habla con el cliente" }).check();
    const [cancelada] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${b.citaId}`, { timeout: 60000 }),
      aplicarB.click(),
    ]);
    // Con las dos resueltas, «Aprobar cambio» se enciende (la pantalla no sabe de la cita nueva).
    const aprobarListo = dialogo.getByRole("button", { name: "Aprobar cambio", exact: true });
    const enciende = await until(async () => aprobarListo.isEnabled().catch(() => false), 30000);
    ok(
      "S4 resolver las dos enciende Aprobar",
      cancelada.status() === 200 && enciende,
      `cancelar=${cancelada.status()} Aprobar habilitado=${enciende}`
    );
    // Mientras la pantalla estaba abierta, otra cita de Ruiz cae en la mañana que suelta (la pantalla no lo sabe).
    await sql`UPDATE booking SET scheduled_at = ${utcDe(LUN, "09:00")}::timestamptz WHERE id = ${cuando.citaId}`;
    const [intentoDeAprobar] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.startsWith("/api/agenda/solicitudes/"), { timeout: 60000 }),
      aprobarListo.click(),
    ]);
    const jsonDelIntento = await intentoDeAprobar.json().catch(() => ({}));
    const avisoFaltan = await dialogo.getByText(/Mientras tanto se añadió una cita que también hay que resolver\. Falta 1 cita\./).waitFor({ timeout: 30000 }).then(() => true, () => false);
    const tarjetaNueva = dialogo.locator(`li[data-afectada="${cuando.citaId}"]`);
    const aparece = await tarjetaNueva.waitFor({ timeout: 30000 }).then(() => true, () => false);
    const sigueApagado = await dialogo.getByRole("button", { name: "Falta 1 cita", exact: true }).isDisabled().catch(() => false);
    ok(
      "S4 si se añadió una cita mientras tanto, aprobar lo dice y vuelve a pedir la solicitud",
      intentoDeAprobar.status() === 409 && jsonDelIntento?.error?.code === "citas_sin_resolver" && avisoFaltan && aparece && sigueApagado,
      `PATCH=${intentoDeAprobar.status()} ${JSON.stringify(jsonDelIntento?.error?.code)} mensaje=${avisoFaltan} tarjeta nueva=${aparece} «Falta 1 cita» apagado=${sigueApagado}`
    );

    // -- S4: se resuelve la que faltaba y se aprueba ----------------------------------------------------------
    await tarjetaNueva.getByRole("radio", { name: "Cancelar", exact: true }).check();
    await tarjetaNueva.getByRole("radio", { name: "Recepción habla con el cliente" }).check();
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${cuando.citaId}`, { timeout: 60000 }),
      tarjetaNueva.getByRole("button", { name: "Aplicar", exact: true }).click(),
    ]);
    await until(async () => aprobarListo.isEnabled().catch(() => false), 30000);
    const [aprobada] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.startsWith("/api/agenda/solicitudes/"), { timeout: 60000 }),
      aprobarListo.click(),
    ]);
    const cerro = await until(async () => !(await dialogo.isVisible()), 30000);
    const avisoDeAprobar = await page.getByText("Cambio aprobado.").first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    ok(
      "S4 aprobar con todo resuelto aplica el horario y cierra",
      aprobada.status() === 200 && cerro && avisoDeAprobar && (await franjasDelDia(prof.ruiz, "mon")).join(",") === "14:00-18:00",
      `PATCH=${aprobada.status()} cerró=${cerro} aviso=${avisoDeAprobar} lunes=${(await franjasDelDia(prof.ruiz, "mon")).join(",")}`
    );
    await cerrarPendientes(page);

    // -- S4: otra persona ya la resolvió: se dice y se cierra -----------------------------------------------------
    // La doctora recupera su mañana y vuelve a pedir soltarla, con una cita encima; mientras el supervisor tiene abierta
    // la pantalla, otra persona rechaza la solicitud por API.
    await prepararHorarios();
    const d = await conCita(9, LUN, "10:00");
    const tercera = await ruizSueltaElLunes(ruiz.sesion);
    if (tercera.status !== 202) throw new Error(`no nació la tercera solicitud: ${visto(tercera)}`);
    panel = await abrirPendientes(page);
    const filaTercera = panel.locator('li[data-tipo="solicitud_cambio"]').first();
    await filaTercera.waitFor({ timeout: 30000 });
    for (let i = 0; i < 8 && !(await dialogo.isVisible()); i++) {
      await filaTercera.getByRole("button", { name: "Resolver", exact: true }).click();
      await until(() => dialogo.isVisible(), 5000);
    }
    await dialogo.locator(`li[data-afectada="${d.citaId}"]`).waitFor({ timeout: 30000 });
    const otraPersona = await api(`/api/agenda/solicitudes/${tercera.json.solicitudId}`, { method: "PATCH", body: { accion: "rechazar" } }, supervisor.sesion);
    await dialogo.getByRole("button", { name: "Rechazar", exact: true }).click();
    const [yaResuelta] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname.startsWith("/api/agenda/solicitudes/"), { timeout: 60000 }),
      dialogo.getByRole("button", { name: "Rechazar solicitud", exact: true }).click(),
    ]);
    const cerroYa = await until(async () => !(await dialogo.isVisible()), 30000);
    const diceYa = await page.getByText("Otra persona ya resolvió esta solicitud.").first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    ok(
      "S4 si otra persona ya la resolvió se dice y se cierra",
      otraPersona.status === 200 && yaResuelta.status() === 409 && cerroYa && diceYa,
      `otra=${otraPersona.status} PATCH=${yaResuelta.status()} cerró=${cerroYa} dice=${diceYa}`
    );
    await cerrarPendientes(page);

    // -- S5: Entendido resuelve un cambio aplicado ------------------------------------------------------------------
    // Sin citas encima, la doctora añade el sábado: se aplica y deja un aviso «cambio aplicado».
    const conSabado = [...((await api(rutaDeFranjas("ruiz"))).json?.franjas ?? []), { dia: "sat", inicio: "08:00", fin: "12:00", sedeId: C.sedes.poblado, servicioIds: null }];
    const sabado = await api(rutaDeFranjas("ruiz"), { method: "PUT", body: { franjas: conSabado } }, ruiz.sesion);
    const [{ id: avisoAplicado }] = await sql`SELECT id FROM pendiente_agenda
      WHERE organization_id = ${C.organizationId} AND tipo = 'cambio_aplicado' AND estado = 'abierto' LIMIT 1`;
    panel = await abrirPendientes(page);
    const filaAplicada = panel.locator(`li[data-pendiente="${avisoAplicado}"]`);
    const llegaAplicada = await filaAplicada.waitFor({ timeout: 30000 }).then(() => true, () => false);
    const [entendido] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/agenda/pendientes/${avisoAplicado}`, { timeout: 60000 }),
      filaAplicada.getByRole("button", { name: "Entendido", exact: true }).click(),
    ]);
    const quitada = await until(async () => (await filaAplicada.count()) === 0, 30000);
    ok(
      "S5 Entendido resuelve un cambio aplicado",
      [200, 202].includes(sabado.status) && llegaAplicada && entendido.status() === 200 && quitada,
      `PUT=${sabado.status} fila=${llegaAplicada} PATCH=${entendido.status()} quitada=${quitada}`
    );
    await cerrarPendientes(page);

    // -- S2: el supervisor retira una solicitud desde el editor del horario (no es su autor) ----------------------------------
    // Antes solo se había probado desde la cuenta de la doctora. Aquí la autora es Ruiz y quien retira es el supervisor
    // de Poblado, que puede porque aprobaría la solicitud (todas sus citas afectadas son de su sede).
    await prepararHorarios();
    await conCita(0, LUN, "09:00");
    const delSupervisor = await ruizSueltaElLunes(ruiz.sesion);
    if (delSupervisor.status !== 202) throw new Error(`no nació la solicitud para retirar: ${visto(delSupervisor)}`);
    const solicitudDelSupervisor = delSupervisor.json.solicitudId;
    const paginaSupervisor = await supervisor.sesion.newPage();
    try {
      await abrirEditor(paginaSupervisor, prof.ruiz);
      const retirarSup = paginaSupervisor.getByRole("button", { name: "Retirar solicitud", exact: true });
      const hayBoton = await retirarSup.waitFor({ timeout: 90000 }).then(() => true, () => false);
      const diceElPendiente = (await paginaSupervisor.getByText("Cambio pendiente del supervisor").count()) === 1;
      let respuestaSup = null;
      if (hayBoton) {
        [respuestaSup] = await Promise.all([
          paginaSupervisor.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/agenda/solicitudes/${solicitudDelSupervisor}`, { timeout: 60000 }),
          retirarSup.click(),
        ]);
      }
      const diceSup = await paginaSupervisor.getByText("Solicitud retirada: el horario sigue como estaba.").waitFor({ timeout: 30000 }).then(() => true, () => false);
      const sinBotonSup = await until(async () => (await retirarSup.count()) === 0, 15000);
      const [{ estado: estadoSup, autor }] = await sql`SELECT estado, autor_user_id AS autor FROM solicitud_cambio WHERE id = ${solicitudDelSupervisor}`;
      const [{ user_id: usuarioDelSupervisor }] = await sql`SELECT user_id FROM member WHERE id = ${supervisor.memberId}`;
      const [{ n: abiertasSup }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda WHERE solicitud_id = ${solicitudDelSupervisor} AND estado = 'abierto'`;
      await capturar(paginaSupervisor, "pendientes-retirar-desde-el-supervisor");
      ok(
        "S2 el supervisor retira la solicitud de la doctora desde el editor de su horario",
        hayBoton && diceElPendiente && respuestaSup?.status() === 200 && diceSup && sinBotonSup && estadoSup === "retirada" &&
          autor !== usuarioDelSupervisor && abiertasSup === 0 && (await franjasDelDia(prof.ruiz, "mon")).join(",") === "08:00-12:00,14:00-18:00",
        `botón=${hayBoton} aviso=${diceElPendiente} PATCH=${respuestaSup?.status()} dice=${diceSup} sinBoton=${sinBotonSup} estado=${estadoSup} autorEsElSupervisor=${autor === usuarioDelSupervisor} abiertos=${abiertasSup}`
      );
    } finally {
      await paginaSupervisor.close().catch(() => {});
    }

    // -- S4: un supervisor que no puede aprobar la ve sin botones y con quién la resuelve ------------------------------------
    // Gómez atiende en Poblado (lunes) y en Laureles (martes): su solicitud toca las dos sedes. El supervisor de Poblado la
    // ve (hay citas de su sede), pero no puede aprobarla porque otras citas afectadas son de Laureles.
    const sueltaRuizDelEditor = await api(`/api/agenda/profesionales/${prof.ruiz}`, { method: "PATCH", body: { memberId: null } });
    const vinculaGomez = await api(`/api/agenda/profesionales/${prof.gomez}`, { method: "PATCH", body: { memberId: ruiz.memberId } });
    if (sueltaRuizDelEditor.status !== 200 || vinculaGomez.status !== 200) throw new Error(`no se pasó la cuenta a Gómez: ${visto(sueltaRuizDelEditor)} ${visto(vinculaGomez)}`);
    try {
      await conCita(2, FECHAS.MAR, "10:00", prof.gomez);
      const vigentesDeGomez = (await api(rutaDeFranjas("gomez"), {}, ruiz.sesion)).json?.franjas ?? [];
      const sinLunesNiMartes = vigentesDeGomez.filter((f) => f.dia !== "mon" && f.dia !== "tue");
      const mixta = await api(rutaDeFranjas("gomez"), { method: "PUT", body: { franjas: sinLunesNiMartes } }, ruiz.sesion);
      if (mixta.status !== 202) throw new Error(`no nació la solicitud de dos sedes: ${visto(mixta)} ${JSON.stringify(mixta.json)}`);
      const solicitudMixta = mixta.json.solicitudId;
      const vistaDelSupervisor = await api(`/api/agenda/solicitudes/${solicitudMixta}`, {}, supervisor.sesion);
      const vistaDelPropietario = await api(`/api/agenda/solicitudes/${solicitudMixta}`);
      const sedesAfectadas = new Set((vistaDelPropietario.json?.solicitud?.afectadas ?? []).map((c) => c.sedeId ?? null));

      const paginaDeLaSede = await supervisor.sesion.newPage();
      try {
        await visitar(paginaDeLaSede, "/bookings");
        const panelDeLaSede = await abrirPendientes(paginaDeLaSede);
        const pendienteMixto = (await api("/api/agenda/pendientes", {}, supervisor.sesion)).json?.pendientes?.find((p) => p.solicitudId === solicitudMixta);
        const filaMixta = panelDeLaSede.locator(`li[data-pendiente="${pendienteMixto?.id}"]`);
        const hayFila = await filaMixta.waitFor({ timeout: 30000 }).then(() => true, () => false);
        const dialogoDeLaSede = paginaDeLaSede.getByRole("dialog", { name: "Resolver solicitud", exact: true });
        for (let i = 0; i < 8 && hayFila && !(await dialogoDeLaSede.isVisible()); i++) {
          await filaMixta.getByRole("button", { name: "Resolver", exact: true }).click();
          await until(() => dialogoDeLaSede.isVisible(), 5000);
        }
        const tarjetasVistas = dialogoDeLaSede.locator("li[data-afectada]");
        await until(async () => (await tarjetasVistas.count()) >= 2, 30000);
        const diceQuien = await dialogoDeLaSede.getByText("Lo resuelve quien supervisa la sede.", { exact: true }).waitFor({ timeout: 15000 }).then(() => true, () => false);
        const botones = {
          aprobar: await dialogoDeLaSede.getByRole("button", { name: /^(Aprobar cambio|Faltan? \d+ citas?)$/ }).count(),
          rechazar: await dialogoDeLaSede.getByRole("button", { name: "Rechazar", exact: true }).count(),
          aplicar: await dialogoDeLaSede.getByRole("button", { name: "Aplicar", exact: true }).count(),
          opciones: await dialogoDeLaSede.getByRole("radio").count(),
        };
        await capturar(paginaDeLaSede, "pendientes-solo-lectura");
        ok(
          "S4 el supervisor que no puede aprobar ve la solicitud sin botones y con quién la resuelve",
          vistaDelSupervisor.status === 200 && vistaDelSupervisor.json?.solicitud?.puedoAprobar === false && vistaDelPropietario.json?.solicitud?.puedoAprobar === true &&
            sedesAfectadas.size >= 2 && hayFila && diceQuien && (await tarjetasVistas.count()) >= 2 && Object.values(botones).every((n) => n === 0),
          `API supervisor=${vistaDelSupervisor.json?.solicitud?.puedoAprobar} propietario=${vistaDelPropietario.json?.solicitud?.puedoAprobar} sedes=${sedesAfectadas.size} fila=${hayFila} dice=${diceQuien} tarjetas=${await tarjetasVistas.count()} botones=${JSON.stringify(botones)}`
        );
        await dialogoDeLaSede.getByRole("button", { name: "Cerrar", exact: true }).first().click().catch(() => {});
      } finally {
        await paginaDeLaSede.close().catch(() => {});
        // La solicitud no se queda abierta para el resto de la sección: la retira quien sí puede.
        await api(`/api/agenda/solicitudes/${solicitudMixta}`, { method: "PATCH", body: { accion: "retirar" } });
      }
    } finally {
      await api(`/api/agenda/profesionales/${prof.gomez}`, { method: "PATCH", body: { memberId: null } });
      await prepararHorarios();
    }

    // -- S5: «Ya le avisé» sobre un pendiente que otra persona ya resolvió --------------------------------------------------
    const delTercero = await conCita(4, LUN, "15:00");
    const avisoDelTercero = await cancelarConRecepcion(delTercero);
    if (typeof avisoDelTercero.json?.pendienteId !== "string") throw new Error(`no nació el aviso: ${visto(avisoDelTercero)}`);
    const paginaViva = await supervisor.sesion.newPage();
    try {
      await visitar(paginaViva, "/bookings");
      const panelViejo = await abrirPendientes(paginaViva);
      const filaVieja = panelViejo.locator(`li[data-pendiente="${avisoDelTercero.json.pendienteId}"]`);
      const estabaAhi = await filaVieja.waitFor({ timeout: 30000 }).then(() => true, () => false);
      // Mientras la pantalla sigue abierta con la lista de antes, otra persona (el propietario) lo resuelve.
      const otraPersonaLoResuelve = await api(`/api/agenda/pendientes/${avisoDelTercero.json.pendienteId}`, { method: "PATCH", body: { accion: "resolver" } });
      const [intentoTardio] = await Promise.all([
        paginaViva.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/agenda/pendientes/${avisoDelTercero.json.pendienteId}`, { timeout: 60000 }),
        filaVieja.getByRole("button", { name: "Ya le avisé", exact: true }).click(),
      ]);
      const diceQueYaEstaba = await paginaViva.getByText("Ese pendiente ya estaba resuelto.").waitFor({ timeout: 15000 }).then(() => true, () => false);
      const filaSeFue = await until(async () => (await filaVieja.count()) === 0, 15000);
      const [{ estado: estadoDelAviso }] = await sql`SELECT estado FROM pendiente_agenda WHERE id = ${avisoDelTercero.json.pendienteId}`;
      await capturar(paginaViva, "pendientes-ya-resuelto-por-otra-persona");
      ok(
        "S5 «Ya le avisé» sobre un pendiente que otra persona ya resolvió lo dice y recarga la lista",
        estabaAhi && otraPersonaLoResuelve.status === 200 && intentoTardio.status() === 404 && diceQueYaEstaba && filaSeFue && estadoDelAviso === "resuelto",
        `estaba=${estabaAhi} otra=${otraPersonaLoResuelve.status} PATCH=${intentoTardio.status()} dice=${diceQueYaEstaba} filaFuera=${filaSeFue} base=${estadoDelAviso}`
      );
    } finally {
      await paginaViva.close().catch(() => {});
    }

    // -- C6: Pendientes muestra las citas de doctores que ya no atienden ----------------------------------------------------
    const dePerez = await conCita(8, SAB, "08:00", prof.perez);
    // Pérez tiene la cuenta del doctor (una cuenta, un solo {profesional}): al darlo de baja la cuenta sigue viva y se avisa.
    const sueltaRuiz = await api(`/api/agenda/profesionales/${prof.ruiz}`, { method: "PATCH", body: { memberId: null } });
    const vinculaPerez = await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { memberId: ruiz.memberId } });
    if (sueltaRuiz.status !== 200 || vinculaPerez.status !== 200) throw new Error(`no se pasó la cuenta a Pérez: ${visto(sueltaRuiz)} ${visto(vinculaPerez)}`);
    const baja = await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
    if (baja.status !== 200) throw new Error(`no se dio de baja a Pérez: ${visto(baja)}`);
    await visitar(page, "/bookings");
    panel = await abrirPendientes(page);
    const filaBaja = panel.locator('[data-fila="ya-no-atienden"]');
    const hayFila = await filaBaja.waitFor({ timeout: 30000 }).then(() => true, () => false);
    const textoBaja = hayFila ? (await filaBaja.innerText()).replace(/\s+/g, " ") : "";
    await capturar(page, "pendientes-ya-no-atienden");
    await filaBaja.getByRole("button", { name: "Ver", exact: true }).click();
    const cerroPanel = await until(async () => !(await panel.isVisible()), 15000);
    const filtro = page.getByLabel("Doctor", { exact: true });
    await filtro.waitFor({ timeout: 60000 });
    const filtrado = await until(async () => (await filtro.inputValue()) === "ya-no-atienden", 15000);
    const vistaLista = await page.getByRole("group", { name: "Vista" }).getByRole("button", { name: "Lista", exact: true }).getAttribute("aria-pressed");
    const veLaCita = await page.getByText(`Paciente ${CORRIDA}-8`).first().waitFor({ timeout: 30000 }).then(() => true, () => false);
    ok(
      "C6 Pendientes muestra las citas de doctores que ya no atienden",
      hayFila && /1 cita de Doctores que ya no atienden/i.test(textoBaja) && cerroPanel && filtrado && vistaLista === "true" && veLaCita,
      `fila="${textoBaja}" cerró=${cerroPanel} filtro=${filtrado} lista=${vistaLista} cita=${veLaCita}`
    );
    void dePerez;

    // -- C6: la fila del doctor dado de baja dice que su cuenta sigue viva -----------------------------------------------------
    await visitar(page, "/settings/profesionales");
    const filaPerez = page.getByRole("row", { name: DATOS.profesionales.perez.nombre });
    await filaPerez.waitFor({ timeout: 90000 });
    const textoPerez = (await filaPerez.innerText()).replace(/\s+/g, " ");
    const irAEquipo = await filaPerez.getByRole("link", { name: "Ir a Equipo", exact: true }).getAttribute("href");
    const filaGomez = (await page.getByRole("row", { name: DATOS.profesionales.gomez.nombre }).innerText()).replace(/\s+/g, " ");
    ok(
      "C6 un doctor dado de baja con cuenta dice que su cuenta sigue viva",
      textoPerez.includes("Su cuenta (") && textoPerez.includes("ya no ve citas") && textoPerez.includes("Ajustes → Equipo") && irAEquipo === "/settings/team" &&
        filaGomez.includes("Sin cuenta") && !filaGomez.includes("ya no ve citas"),
      `pérez="${textoPerez}" enlace=${irAEquipo} gómez="${filaGomez}"`
    );

    // -- S5: la lista no carga: se dice y se puede reintentar ----------------------------------------------------------------
    await visitar(page, "/bookings");
    const esLaLista = (u) => /^\/api\/agenda\/pendientes(\?.*)?$/.test(u.pathname + u.search);
    const cortarLaLista = (ruta) => ruta.abort();
    await page.route(esLaLista, cortarLaLista);
    panel = await abrirPendientes(page);
    const reintentar = panel.getByRole("button", { name: "Reintentar", exact: true });
    const avisaFallo = await reintentar.waitFor({ timeout: 30000 }).then(() => true, () => false);
    const diceElFallo = (await panel.getByText("No se pudieron cargar los pendientes.").count()) === 1;
    const sinVacio = (await panel.getByText("Nada pendiente.").count()) === 0;
    await page.unroute(esLaLista, cortarLaLista);
    await reintentar.click();
    const volvio = await until(async () => (await panel.locator("ul[aria-label='Pendientes abiertos'] li").count()) > 0 || (await panel.locator("[data-fila]").count()) > 0, 30000);
    ok(
      "S5 si la lista no carga dice «No se pudieron cargar» con Reintentar, no «Nada pendiente»",
      avisaFallo && diceElFallo && sinVacio && volvio && (await reintentar.count()) === 0,
      `reintentar=${avisaFallo} mensaje=${diceElFallo} sinVacio=${sinVacio} volvió=${volvio}`
    );

    // -- S5: con el interruptor apagado la pantalla es la de siempre ---------------------------------------------------------
    // El modo es la bandera Y el interruptor de Ajustes → Agenda: apagado el segundo no hay botón, ni número en el menú,
    // ni una sola petición a los pendientes (el servidor los cierra con 404 y no se le pregunta).
    await cerrarPendientes(page);
    const apagado = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
    const pidioConElInterruptorApagado = [];
    const alPedir = (r) => {
      const ruta = new URL(r.url()).pathname;
      if (ruta.startsWith("/api/agenda/pendientes")) pidioConElInterruptorApagado.push(`${r.method()} ${ruta}`);
    };
    page.on("request", alPedir);
    try {
      await visitar(page, "/bookings");
      await page.getByRole("button", { name: "Lista", exact: true }).first().waitFor({ timeout: 90000 });
      await page.locator("nav[aria-label='Secciones']:visible").first().waitFor({ timeout: 60000 });
      await sleep(3000);
      const conBoton = await botonPendientes(page).count();
      const conContador = await page.locator('[data-contador="pendientes"]').count();
      ok(
        "S5 con el interruptor apagado no hay botón Pendientes, ni contador, ni peticiones",
        apagado.status === 200 && conBoton === 0 && conContador === 0 && pidioConElInterruptorApagado.length === 0,
        `PUT=${apagado.status} botón=${conBoton} contador=${conContador} pedidas=${JSON.stringify(pidioConElInterruptorApagado)}`
      );
    } finally {
      page.off("request", alPedir);
      await encenderModo();
    }

    // -- S5: cabe en 390 px --------------------------------------------------------------------------------------------------------
    await cerrarPendientes(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await visitar(page, "/bookings");
    panel = await abrirPendientes(page);
    await panel.locator("[data-fila]").first().waitFor({ timeout: 30000 });
    const cabe = await ancho(page);
    const dentro = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth + 1;
    });
    await capturar(page, "pendientes-390");
    ok("S5 Pendientes cabe en 390 px", cabe && dentro, `ancho ok=${cabe} panel dentro=${dentro}`);
  } finally {
    await page.close().catch(() => {});
    for (const id of [prof.ruiz, prof.gomez, prof.perez]) await api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { memberId: null } }).catch(() => {});
    // Lo que la sección dejó: citas marcadas o movidas, el teléfono, los ajustes de recordatorios y los pendientes.
    for (const p of pacientes) {
      await sql`UPDATE contact SET phone = ${p.telefono} WHERE id = ${p.contactId}`.catch(() => {});
      await soltarHilo(p.conversationId).catch(() => {});
    }
    if (citas.length > 0) await sql`UPDATE booking SET status = 'cancelada' WHERE id IN ${sql(citas)} AND status <> 'cancelada'`;
    await api("/api/calendar/recordatorios", { method: "PUT", body: { activos: false } }).catch(() => {});
    await api("/api/calendar/recordatorios", {
      method: "PUT",
      body: {
        activos: original.activos ?? false,
        minutos: original.minutos,
        plantillaRecordatorioId: original.plantillaRecordatorioId ?? null,
        variablesRecordatorio: original.variablesRecordatorio ?? [],
        plantillaCancelacionId: original.plantillaCancelacionId ?? null,
        variablesCancelacion: original.variablesCancelacion ?? [],
        plantillaReprogramacionId: original.plantillaReprogramacionId ?? null,
        variablesReprogramacion: original.variablesReprogramacion ?? [],
        plantillaCambioProfesionalId: original.plantillaCambioProfesionalId ?? null,
        variablesCambioProfesional: original.variablesCambioProfesional ?? [],
      },
    }).catch(() => {});
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

const EMAIL_DOCTOR = "ruiz075@prueba.test";

/** Las etiquetas de los enlaces del menú lateral (sin el logo). */
const enlacesDelMenu = (page) =>
  page.locator('nav[aria-label="Secciones"]:visible a').evaluateAll((els) =>
    els.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim()).filter(Boolean));

/** El pathname actual de la página. */
const rutaDe = (page) => new URL(page.url()).pathname;

async function seccionDoctor() {
  console.log("== doctor ==");
  await limpiarEstado();
  await encenderModo();
  const doctor = await cuentaUnaVez(EMAIL_DOCTOR, "profesional", []);
  const vincular = await api(`/api/agenda/profesionales/${C.prof.ruiz}`, { method: "PATCH", body: { memberId: doctor.memberId } });
  if (vincular.status !== 200) throw new Error(`no se vinculó la cuenta de Ruiz: ${vincular.status}`);
  const propio = await pacienteNuevo(8);
  const ajeno = await pacienteNuevo(9);
  // Para agendar a un paciente, quien agenda lleva su hilo (como en `ficha`).
  for (const p of [propio, ajeno]) {
    const tomado = await asumir(p.conversationId);
    if (tomado.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${tomado.status}`);
  }
  const agendar = async (paciente, dia, hora, profesionalId) => {
    const r = await api("/api/bookings", {
      method: "POST",
      body: { kind: "session", contactId: paciente.contactId, conversationId: paciente.conversationId, startUtc: utcDe(dia, hora), servicioId: C.srv.valoracion, profesionalId },
    });
    if (r.status !== 201) throw new Error(`no se agendó ${dia} ${hora}: status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
    return r.json.booking.id;
  };
  // Una cita de hoy que ya empezó (los botones «Asistió» se habilitan a la hora de inicio): se agenda por API y se adelanta por SQL.
  // Media hora antes de ahora, pero nunca antes de la medianoche de Bogotá: en la primera media hora del día caería en ayer
  // y Mis citas, que abre en hoy, no la mostraría.
  // La corrida anterior pudo quedar a medias (o terminar con una cita «realizada»: `limpiarEstado` solo cancela las
  // agendadas): se parte de un Ruiz sin otras citas de hoy ni de la tarde del lunes, o «1 cita» y «Mis citas» saldrían distintos.
  await sql`UPDATE booking SET status = 'cancelada'
    WHERE organization_id = ${C.organizationId} AND profesional_id = ${C.prof.ruiz} AND status IN ('agendada', 'realizada')
      AND scheduled_at >= now() - interval '2 days'`;
  const citaDeHoy = await agendar(propio, FECHAS.LUN, "09:00", C.prof.ruiz);
  await sql`UPDATE booking SET scheduled_at = GREATEST(
      (now() AT TIME ZONE 'UTC') - interval '30 minutes',
      date_trunc('day', now() AT TIME ZONE 'America/Bogota') AT TIME ZONE 'America/Bogota' AT TIME ZONE 'UTC'
    ) WHERE id = ${citaDeHoy}`;
  // Una cita futura de Ruiz dentro de la franja de la tarde (para S2) y una de Gómez (ajena).
  const citaDeLaTarde = await agendar(propio, FECHAS.LUN, "15:00", C.prof.ruiz);
  const citaAjena = await agendar(ajeno, FECHAS.LUN, "10:00", C.prof.gomez);
  const [inicio] = await sql`SELECT to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS iso FROM booking WHERE id = ${citaDeHoy}`;
  const horaLocal = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(inicio.iso));
  const nombrePropio = `Paciente ${CORRIDA}-8`;
  const nombreAjeno = `Paciente ${CORRIDA}-9`;

  const page = await doctor.sesion.newPage();
  /** Lo que el servidor le cerró al doctor mientras miraba las pantallas: ninguna petición debe dar 403. */
  const cerradas = [];
  page.on("response", (r) => {
    if (r.status() === 403 && r.url().startsWith(`${BASE}/api/`)) cerradas.push(`${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  /** Lo que el doctor pidió de los pendientes de la agenda: nada (no ve el panel ni el contador). */
  const pidioPendientes = [];
  page.on("request", (r) => {
    const ruta = new URL(r.url()).pathname;
    if (ruta.startsWith("/api/agenda/pendientes")) pidioPendientes.push(`${r.method()} ${ruta}`);
  });

  try {
    // -- P2: al entrar cae en Mis citas ---------------------------------------
    await visitar(page, "/");
    const cae = await until(async () => rutaDe(page) === "/bookings", 60000);
    const titulo = await page.getByRole("heading", { name: "Mis citas", exact: true }).waitFor({ timeout: 90000 }).then(() => true, () => false);
    ok("P2 al entrar cae en Mis citas", cae && titulo, `ruta=${rutaDe(page)} titulo=${titulo}`);

    // -- P1: el menú ------------------------------------------------------------
    await until(async () => (await page.locator('nav[aria-label="Secciones"]:visible a').count()) > 0, 45000);
    const menu = (await enlacesDelMenu(page)).filter((t) => !/vocero/i.test(t));
    const prohibidos = [];
    for (const nombre of ["Bandeja", "Pipeline", "Contactos", "Resultados", "Ajustes", "Equipo"]) {
      if ((await page.getByRole("link", { name: nombre, exact: true }).count()) > 0) prohibidos.push(nombre);
    }
    const cuenta = await page.getByRole("button", { name: "Tu cuenta" }).count();
    ok(
      "P1 el menú solo tiene Mis citas y Mi disponibilidad",
      JSON.stringify(menu.slice().sort()) === JSON.stringify(["Mi disponibilidad", "Mis citas"]) && prohibidos.length === 0 && cuenta === 1,
      `menu=${JSON.stringify(menu)} enlaces cerrados=${JSON.stringify(prohibidos)} «Tu cuenta»=${cuenta}`
    );
    // La barra de comandos y la ayuda de atajos hablan solo de sus dos pantallas.
    await page.keyboard.press("Control+k");
    const barra = page.getByRole("dialog", { name: "Barra de comandos" });
    const abre = await until(() => barra.isVisible(), 15000);
    const opciones = (await barra.getByRole("option").allTextContents()).map((t) => t.trim());
    await barra.getByRole("combobox").fill("Bandeja");
    await sleep(500);
    const conBandeja = await barra.getByRole("option").count();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+?");
    const ayuda = page.getByRole("dialog", { name: "Atajos de teclado" });
    const abreAyuda = await until(() => ayuda.isVisible(), 15000);
    const ayudaConBandeja = await ayuda.getByText("Bandeja", { exact: true }).count();
    await page.keyboard.press("Escape");
    ok(
      "P1 la barra de comandos y la ayuda de atajos solo hablan de sus pantallas",
      abre && opciones.length === 2 && opciones.some((t) => t.includes("Mis citas")) && opciones.some((t) => t.includes("Mi disponibilidad")) &&
        conBandeja === 0 && abreAyuda && ayudaConBandeja === 0,
      `barra=${abre} opciones=${JSON.stringify(opciones)} «Bandeja»=${conBandeja} ayuda=${abreAyuda} ayuda con Bandeja=${ayudaConBandeja}`
    );

    // -- P1: las páginas de chats lo devuelven -----------------------------------
    const devueltas = [];
    for (const ruta of ["/inbox", "/contacts", "/pipeline", "/results"]) {
      await visitar(page, ruta);
      let fuera = await until(async () => rutaDe(page) !== ruta, 45000);
      if (!fuera) {
        // La redirección es del servidor: si `next dev` se reinició justo aquí (le pasa al final del guion, cuando
        // llega a su límite de memoria), la página se queda a medias. Se espera a la app y se visita una vez más.
        await until(async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) }).catch(() => null))?.status === 200, 120000);
        await visitar(page, ruta).catch(() => {});
        fuera = await until(async () => rutaDe(page) !== ruta, 45000);
      }
      devueltas.push(`${ruta}→${rutaDe(page)}${fuera ? "" : " (NO)"}`);
    }
    ok("P1 las páginas de chats lo devuelven", devueltas.every((d) => !d.includes("(NO)")), devueltas.join(" "));

    // -- P2: Mis citas muestra paciente, tipo, hora y consultorio ------------------
    await visitar(page, "/bookings");
    const fila = page.locator(`li[data-cita="${citaDeHoy}"]`);
    const llega = await fila.waitFor({ timeout: 90000 }).then(() => true, () => false);
    const textoFila = llega ? (await fila.innerText()).replace(/\s+/g, " ") : "";
    const textoPagina = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    await capturar(page, "doctor-mis-citas");
    ok(
      "P2 Mis citas muestra paciente, tipo, hora y consultorio",
      llega && textoFila.includes(nombrePropio) && textoFila.includes("Valoración") && textoFila.includes(horaLocal) && textoFila.includes("Consultorio 1") &&
        !textoPagina.includes(nombreAjeno) && !new RegExp(`57300${CORRIDA}`).test(textoPagina),
      `fila="${textoFila}" hora esperada=${horaLocal} ajeno visible=${textoPagina.includes(nombreAjeno)}`
    );

    // -- P2: marcar Asistió desde la pantalla ----------------------------------------
    const asistio = fila.getByRole("button", { name: "Asistió", exact: true });
    await until(async () => asistio.isEnabled().catch(() => false), 30000);
    const [marca] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "PATCH" && new URL(r.url()).pathname === `/api/bookings/${citaDeHoy}`, { timeout: 60000 }),
      asistio.click(),
    ]);
    const cambia = await until(async () => (await fila.getAttribute("data-estado")) === "realizada", 30000);
    const chip = await fila.getByTestId("estado-de-la-cita").innerText().catch(() => "");
    const [enBase] = await sql`SELECT status FROM booking WHERE id = ${citaDeHoy}`;
    ok(
      "P2 marcar Asistió desde la pantalla",
      marca.status() === 200 && cambia && chip.trim() === "Realizada" && enBase?.status === "realizada",
      `PATCH=${marca.status()} estado en pantalla=${cambia} chip="${chip}" base=${enBase?.status}`
    );

    // -- P2: no hay botones de mover ni cancelar ---------------------------------------
    const sobran = await page.getByRole("button", { name: /reprogramar|mover|cancelar|reasignar|cambiar/i }).count();
    const enlacesSobran = await page.getByRole("link", { name: /reprogramar|mover|cancelar/i }).count();
    ok("P2 no hay botones de mover ni cancelar", sobran === 0 && enlacesSobran === 0, `botones=${sobran} enlaces=${enlacesSobran}`);

    // -- P3: Mi disponibilidad ----------------------------------------------------------
    await page.getByRole("link", { name: "Mi disponibilidad", exact: true }).first().click();
    const enDisponibilidad = await until(async () => rutaDe(page) === "/bookings/disponibilidad", 60000);
    // 078 (L1): el menú abre la vista de tres meses; 081 (H4): su semana se edita en una hoja, sin salir de ahí.
    const vista = await page.getByRole("heading", { name: "Disponibilidad", exact: true }).waitFor({ timeout: 90000 }).then(() => true, () => false);
    await page.getByRole("button", { name: "Editar horario semanal", exact: true }).click({ timeout: 90000 });
    const enLaHoja = await hojaDelHorario(page).getByRole("button", { name: "Guardar", exact: true }).waitFor({ timeout: 90000 }).then(() => true, () => false);
    const editor = await campo(page, "Lunes, franja 2: inicio").waitFor({ timeout: 90000 }).then(() => true, () => false);
    const encabezado = await page.getByRole("heading", { name: "Horario de la semana", exact: true }).count();
    const inicio1 = editor ? await campo(page, "Lunes, franja 1: inicio").inputValue() : null;
    await capturar(page, "doctor-mi-disponibilidad");
    ok(
      "P3 Mi disponibilidad abre la hoja de su horario",
      enDisponibilidad && vista && enLaHoja && rutaDe(page) === "/bookings/disponibilidad" && editor && encabezado === 1 && inicio1 === "08:00",
      `menú=${enDisponibilidad} vista=${vista} hoja=${enLaHoja} ruta=${rutaDe(page)} editor=${editor} encabezado=${encabezado} lunes 1 inicio=${inicio1}`
    );

    // -- S2: un cambio con citas dice «Pendiente del supervisor» ----------------------
    // Antes de hidratar, los clics no hacen nada (y «Guardar» sigue apagado): se repite hasta que aparece el aviso.
    const dialogo = page.getByRole("dialog", { name: "1 cita queda fuera del nuevo horario", exact: true });
    const quitarFranja = page.getByRole("button", { name: "Quitar franja 2 del lunes", exact: true });
    let aviso = false;
    for (let intento = 0; intento < 8 && !aviso; intento++) {
      if ((await quitarFranja.count()) > 0) await quitarFranja.click();
      if (await botonGuardar(page).isEnabled().catch(() => false)) await botonGuardar(page).click();
      aviso = await until(() => dialogo.isVisible(), 6000);
    }
    const botonEnviar = dialogo.getByRole("button", { name: "Enviar al supervisor", exact: true });
    const conEnviar = aviso && (await botonEnviar.isVisible().catch(() => false));
    const sinContinuar = (await dialogo.getByRole("button", { name: "Continuar", exact: true }).count()) === 0;
    let enviado = null;
    if (conEnviar) {
      [enviado] = await Promise.all([
        page.waitForResponse(esElPutDeFranjas(C.prof.ruiz), { timeout: 60000 }),
        botonEnviar.click(),
      ]);
    }
    const pendiente = await page.getByText(/pendiente del supervisor/i).first().waitFor({ timeout: 30000 }).then(() => true, () => false);
    const lunesEnBase = await franjasDelDia(C.prof.ruiz, "mon");
    const [{ n: solicitudes }] = await sql`SELECT count(*)::int AS n FROM solicitud_cambio WHERE organization_id = ${C.organizationId} AND estado = 'pendiente'`;
    await capturar(page, "doctor-pendiente-del-supervisor");
    ok(
      "S2 un cambio con citas dice Pendiente del supervisor",
      conEnviar && sinContinuar && enviado?.status() === 202 && pendiente && lunesEnBase.join(",") === "08:00-12:00,14:00-18:00" && solicitudes === 1,
      `aviso=${aviso} enviar=${conEnviar} sinContinuar=${sinContinuar} PUT=${enviado?.status()} texto=${pendiente} servidor=${lunesEnBase.join(",")} solicitudes=${solicitudes}`
    );

    // -- P1: sin turno no hay control de presencia --------------------------------------
    await visitar(page, "/bookings");
    await page.getByRole("heading", { name: "Mis citas", exact: true }).waitFor({ timeout: 90000 });
    const turno = await page.getByRole("group", { name: "Mi turno" }).count();
    ok("P1 sin turno no hay control de presencia", turno === 0, `controles de turno=${turno}`);

    // -- P1: nada de lo que pidió el navegador dio 403 ---------------------------------------
    ok("P1 las dos pantallas no piden nada que el servidor le cierre", cerradas.length === 0, JSON.stringify([...new Set(cerradas)]));
    ok("P1 el doctor no pide los pendientes ni su contador", pidioPendientes.length === 0, JSON.stringify([...new Set(pidioPendientes)]));
    const contadorDelDoctor = await page.locator('[data-contador="pendientes"], button[data-pendientes]').count();
    ok("P1 el doctor no ve el botón ni el contador de Pendientes", contadorDelDoctor === 0, `elementos=${contadorDelDoctor}`);

    // -- P2: cabe en 390 px ------------------------------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await visitar(page, "/bookings");
    await page.getByRole("heading", { name: "Mis citas", exact: true }).waitFor({ timeout: 90000 });
    await page.locator(`li[data-cita="${citaDeHoy}"]`).waitFor({ timeout: 60000 });
    const cabe = await ancho(page);
    await capturar(page, "doctor-mis-citas-390");
    ok("P2 Mis citas cabe en 390 px", cabe, `ancho ok=${cabe}`);
  } finally {
    await page.close().catch(() => {});
    await api(`/api/agenda/profesionales/${C.prof.ruiz}`, { method: "PATCH", body: { memberId: null } }).catch(() => {});
    // `limpiarEstado` solo cancela las citas agendadas: la que se marcó «realizada» se cancela aquí.
    await sql`UPDATE booking SET status = 'cancelada' WHERE id IN (${citaDeHoy}, ${citaDeLaTarde}, ${citaAjena})`;
    await soltarHilo(propio.conversationId);
    await soltarHilo(ajeno.conversationId);
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const SECCION = { ajustes: seccionAjustes, horario: seccionHorario, agendar: seccionAgendar, citas: seccionCitas, detalle: seccionDetalle, ficha: seccionFicha, pendientes: seccionPendientes, doctor: seccionDoctor };

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  // Una corrida cortada a medias (`pendientes` o `doctor` vinculan la cuenta de Ruiz) no deja a nadie con cuenta:
  // las pantallas de `ajustes` y `ficha` parten de doctores «Sin cuenta».
  for (const id of Object.values(C.prof)) {
    const suelta = await api(`/api/agenda/profesionales/${id}`, { method: "PATCH", body: { memberId: null } });
    if (suelta.status !== 200) throw new Error(`no se soltó la cuenta de ${id}: ${suelta.status}`);
  }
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
