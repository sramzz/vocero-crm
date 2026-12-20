/**
 * Self-test E2E de comportamiento — 075: lo que se VE de la agenda por
 * profesional, con Playwright contra la app real.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.6
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   ajustes — el menú con el vocabulario, y las pantallas Doctores,
 *             Consultorios, Tipos de cita y Sedes de Ajustes.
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
  cuentaDeEquipo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sesionDelPropietario,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";

const SECCIONES = ["ajustes"];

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

const SECCION = { ajustes: seccionAjustes };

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
