/**
 * Self-test E2E de comportamiento — 078: lo que se VE de la disponibilidad por
 * fecha, con Playwright contra la app real.
 * Diseño: specs/078-disponibilidad-por-fecha/e2e.md § 4
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   vista      — el interruptor de Citas, los tres meses, los dibujos y el panel.
 *   seleccion  — elegir días con clic, arrastre, mayús y teclado.
 *   formulario — cargar días, los avisos, deshacer y lo que queda En Pendientes.
 *   series     — la repetición semanal y los grupos.
 *   noatiende  — las ausencias desde la vista y el enlace del editor semanal.
 *   copiar     — el horario de otro doctor, un día en otros y una fecha en otras.
 *   dia        — la vista Día de Citas: la reserva del consultorio y las sombras.
 *   ajustes    — los festivos y el tope de la agenda en Ajustes → Agenda.
 *   cuenta     — la cuenta del doctor: su vista y su semana.
 *   movil      — 390 px y el tema oscuro.
 *
 * Las etiquetas son las del diseño: no se cambian sin cambiar la tabla. Cada
 * sección prepara sus datos por la API y usa el navegador solo para lo que se
 * ve. Con `CAPTURAS_DIR=<carpeta>` guarda capturas de revisión (opcional).
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-disponibilidad-pantallas.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e`.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  BASE, C, PROPIETARIO, api, conReintento, cuentaDeEquipo, encenderModo, guardias, limpiarEstado, navegador, nuevaSesion, ok,
  prepararBase, prepararCatalogo, resumen, secciones, sesionDelPropietario, sql, until,
} from "./lib/profesionales-e2e.mjs";
import { diaDeSemana, hoyEnBogota, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";
import {
  LEJ1, LEJ2, LEJ3, LEJ4, NO_ATIENDE, bloquearSala, cargar, citaEn, exigir, filaDel, filasDe, franja, franjas,
  horizonte, prepararFechas,
} from "./lib/disponibilidad-e2e.mjs";

const HOY = hoyEnBogota();
const VISTA = "/bookings/disponibilidad";
const PLAZO = 60000;

/** Las cuentas que usan las secciones; las crea `main` una sola vez. */
const cuentas = {};

// ---------------------------------------------------------------------------
// Ayudantes
// ---------------------------------------------------------------------------

/**
 * La primera visita a cada página espera a que `next dev` la compile. No puede
 * ser `networkidle`: `/api/events` (SSE) no termina nunca. Lo que cada
 * comprobación necesita lo espera ella con su propio plazo.
 */
async function visitar(page, ruta) {
  const ir = () => page.goto(`${BASE}${ruta}`, { waitUntil: "load", timeout: 90000 });
  try {
    await conReintento(ir, `GET ${ruta}`);
  } catch (e) {
    if (!/Timeout/.test(String(e?.message))) throw e;
    console.log(`  (la navegación a ${ruta} agotó el plazo: se espera a la app y se repite una vez)`);
    await until(async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200, 120000);
    await ir();
  }
}

const CAPTURAS = process.env.CAPTURAS_DIR ? path.resolve(process.env.CAPTURAS_DIR) : null;
async function capturar(page, nombre) {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), animations: "disabled" });
}

const rutaDe = (page) => new URL(page.url()).pathname;
/** ¿Se llega a ver? Nunca lanza: la comprobación decide. */
const seVe = (localizador, ms = PLAZO) => localizador.first().waitFor({ timeout: ms }).then(() => true, () => false);
const celda = (page, dia) => page.locator(`[data-fecha="${dia}"]`);
const dibujo = (page, dia, clase) => celda(page, dia).locator(`[data-clase="${clase}"]`);
const elegidos = (page) => page.locator('[data-elegido="true"]').evaluateAll((dias) => dias.map((d) => d.dataset.fecha));
const dialogo = (page) => page.getByRole("dialog");
const boton = (donde, nombre) => donde.getByRole("button", { name: nombre, exact: true });
/** El calendario ya trae lo del rango a la vista. */
const alDia = (page) => page.locator('[aria-busy="false"] [data-mes]').first().waitFor({ timeout: PLAZO });

/** Abre la vista de un doctor y avanza hasta que se vean todos los días de la prueba. */
async function abrirVista(page, clave = "fechas", hasta = LEJ4) {
  await visitar(page, `${VISTA}?profesional=${C.prof[clave]}`);
  await alDia(page);
  for (let i = 0; i < 14 && (await celda(page, hasta).count()) === 0; i++) await boton(page, "Mes siguiente").click();
  await celda(page, hasta).waitFor({ timeout: PLAZO });
  await alDia(page);
}

/** Con el ratón, de un día a otro. */
async function arrastrar(page, desde, hasta) {
  await celda(page, desde).scrollIntoViewIfNeeded();
  const centro = async (dia) => {
    const c = await celda(page, dia).boundingBox();
    return [c.x + c.width / 2, c.y + c.height / 2];
  };
  await page.mouse.move(...(await centro(desde)));
  await page.mouse.down();
  await page.mouse.move(...(await centro(hasta)), { steps: 6 });
  await page.mouse.up();
}

/** Los días que elige un arrastre, ya en el formulario. */
async function formularioDe(page, desde, hasta) {
  if (desde === hasta) await celda(page, desde).click();
  else {
    await arrastrar(page, desde, hasta);
    await boton(page, "Seguir").click();
  }
  const f = dialogo(page);
  await f.waitFor({ timeout: PLAZO });
  return f;
}

async function ponerHoras(f, inicio, fin) {
  await f.getByLabel("Franja 1: inicio", { exact: true }).fill(inicio);
  await f.getByLabel("Franja 1: fin", { exact: true }).fill(fin);
}

/** Guarda y devuelve lo que dice el aviso de la vista. */
async function guardarFormulario(page, f, nombre = "Guardar") {
  await boton(f, nombre).click({ timeout: PLAZO });
  const aviso = page.getByRole("status").filter({ hasText: /Guardado|Se guardaron/ });
  await aviso.waitFor({ timeout: PLAZO });
  return aviso.innerText();
}

/** Citas a más de 14 días: se agendan con el horizonte abierto y se devuelve. */
async function aCientoVeinte(fn) {
  await horizonte(120);
  try {
    return await fn();
  } finally {
    await horizonte(14);
  }
}

const ponerFestivos = async (festivos) =>
  exigir(await api("/api/agenda/festivos", { method: "PUT", body: { festivos } }), [200], "no se cargaron los festivos");

/** Cada sección parte limpia, con el modo encendido y el horizonte en 14; su página es del propietario. */
async function conPagina(nombre, fn) {
  console.log(`== ${nombre} ==`);
  await limpiarEstado();
  await prepararFechas();
  await encenderModo();
  await horizonte(14);
  const page = await sesionDelPropietario().newPage();
  try {
    await fn(page);
  } catch (e) {
    await capturar(page, `${nombre}-error`);
    throw e;
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------

const seccionVista = () => conPagina("vista", async (page) => {
  await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: C.salas.c2 });
  await cargar("fechas", [LEJ2], ["14:00", "17:00"]);
  await cargar("fechas", [LEJ3], null, { ...NO_ATIENDE, todoElDia: true, rangos: [] });
  await ponerFestivos([{ fecha: LEJ4, nombre: "Festivo de prueba" }]);

  await visitar(page, "/bookings");
  await page.getByRole("link", { name: "Disponibilidad", exact: true }).click({ timeout: PLAZO });
  const llego = await until(async () => rutaDe(page) === VISTA, PLAZO);
  const titulo = await seVe(page.getByRole("heading", { name: "Disponibilidad", exact: true }));
  ok("L1 Citas muestra el interruptor y lleva a Disponibilidad", llego && titulo, `ruta=${rutaDe(page)} título=${titulo}`);

  const deOperador = await cuentas.operador.sesion.newPage();
  try {
    await visitar(deOperador, "/bookings");
    // «Bloquear horario» es del mismo encabezado: cuando se ve, el interruptor ya se habría pintado.
    const pintado = await seVe(deOperador.getByRole("button", { name: "Bloquear horario", exact: true }));
    const enlaces = await deOperador.getByRole("link", { name: "Disponibilidad", exact: true }).count();
    await visitar(deOperador, VISTA);
    const vuelve = await until(async () => rutaDe(deOperador) === "/bookings", PLAZO);
    ok("L1 el operador no ve el interruptor y la ruta lo devuelve a Citas", pintado && enlaces === 0 && vuelve,
      `pintado=${pintado} enlaces=${enlaces} ruta=${rutaDe(deOperador)}`);
  } finally {
    await deOperador.close();
  }

  await visitar(page, `${VISTA}?profesional=${C.prof.fechas}`);
  await alDia(page);
  const meses = await page.getByRole("region").and(page.locator("[data-mes]")).count();
  const dias = await page.locator("[data-fecha]").evaluateAll((xs) => xs.map((x) => x.dataset.fecha));
  const domingos = dias.filter((d) => diaDeSemana(d) === "sun");
  ok("L2 se ven tres meses y solo los días que el negocio abre", meses === 3 && dias.length > 70 && domingos.length === 0,
    `meses=${meses} días=${dias.length} domingos=${domingos}`);
  const [a, m] = HOY.split("-").map(Number);
  const cuarto = new Date(Date.UTC(a, m - 1 + 3, 1)).toISOString().slice(0, 7);
  const antes = await page.locator(`[data-fecha^="${cuarto}"]`).count();
  await boton(page, "Mes siguiente").click();
  ok("L2 mes siguiente avanza el rango", antes === 0 && (await seVe(page.locator(`[data-fecha^="${cuarto}"]`))), `${cuarto} antes=${antes}`);

  await abrirVista(page);
  const fija = await until(async () => (await dibujo(page, LEJ1, "fija").innerText()).includes("Consultorio 2"), PLAZO);
  const otros = await Promise.all([dibujo(page, LEJ2, "cualquiera"), dibujo(page, LEJ3, "no-atiende")].map((d) => seVe(d)));
  const festivo = (await celda(page, LEJ4).getAttribute("data-festivo")) !== null;
  const nombre = await celda(page, LEJ1).getAttribute("aria-label");
  const fila = page.locator(`[data-profesional="${C.prof.fechas}"]`);
  const textoFila = await fila.innerText();
  const sinSemana = await seVe(page.getByRole("region", { name: "Cada semana", exact: true }).getByText("No tiene horario semanal. Solo atiende los días agregados.", { exact: true }));
  await capturar(page, "vista");

  // «Dra. Ruiz» sí tiene horario de cada semana.
  await page.locator(`[data-profesional="${C.prof.ruiz}"]`).click();
  const semanal = await seVe(dibujo(page, LEJ1, "semanal"));
  ok("L3 cada tipo se dibuja con su marca", fija && otros.every(Boolean) && festivo && semanal,
    `fija=${fija} cualquiera,no-atiende=${otros} festivo=${festivo} semanal=${semanal}`);
  ok("L3 el nombre del día dice lo que tiene", nombre?.includes("atiende 09:00–12:00"), String(nombre));
  ok("L4 el panel lista al doctor con +N días", textoFila.includes("Dra. Fechas") && textoFila.includes("+2 días"), textoFila);

  const semana = page.getByRole("region", { name: "Cada semana", exact: true });
  const lista = await until(async () => /Lunes[\s\S]*08:00–12:00/.test(await semana.innerText()), PLAZO);
  const campos = await page.getByRole("complementary").locator("input").count();
  await semana.getByRole("link", { name: "Editar horario semanal", exact: true }).click();
  const enEditor = await until(async () => rutaDe(page) === `/settings/profesionales/${C.prof.ruiz}`, PLAZO);
  ok("L5 cada semana es de solo lectura y enlaza al editor", lista && campos === 0 && enEditor, `lista=${lista} campos=${campos} ruta=${rutaDe(page)}`);
  ok("L5 sin horario semanal lo dice", sinSemana);
});

// ---------------------------------------------------------------------------

/** Si hoy es domingo el negocio no abre y el día no se ve: se abre mientras se mira. */
async function conHoyAbierto(fn) {
  if (diaDeSemana(HOY) !== "sun") return fn();
  const { weeklyHours } = (await api("/api/calendar/settings")).json.settings;
  const poner = (horas) => api("/api/calendar/settings", { method: "PUT", body: { weeklyHours: horas } });
  await poner({ ...weeklyHours, sun: [{ start: "08:00", end: "18:00" }] });
  try {
    return await fn();
  } finally {
    await poner(weeklyHours);
  }
}

const seccionSeleccion = () => conPagina("seleccion", async (page) => {
  await abrirVista(page);
  const f = dialogo(page);
  const dia = f.getByLabel("Día", { exact: true });
  await celda(page, LEJ2).click();
  const abierto = await seVe(page.getByRole("dialog", { name: "Agregar horario", exact: true }));
  const suDia = abierto ? await dia.inputValue() : null;
  ok("L6 un clic abre el formulario de ese día", abierto && suDia === LEJ2, `diálogo=${abierto} día=${suDia}`);
  await boton(f, "Cerrar").click();

  // De martes a viernes: el negocio abre los cuatro.
  const cuatro = [0, 1, 2, 3].map((n) => sumarDias(LEJ1, n));
  await arrastrar(page, cuatro[0], cuatro[3]);
  const barra = await seVe(page.getByText("4 días elegidos", { exact: true }));
  const porArrastre = await elegidos(page);
  await capturar(page, "seleccion-arrastre");
  ok("L6 arrastrar elige un rango", barra && porArrastre.join() === cuatro.join(), `barra=${barra} ${porArrastre}`);
  await boton(page, "Cancelar").click();

  await celda(page, cuatro[0]).click();
  await celda(page, cuatro[3]).click({ modifiers: ["Shift"] });
  await until(async () => (await elegidos(page)).length === 4, 10000);
  const porMayus = await elegidos(page);
  ok("L6 mayús + clic elige desde el último día", porMayus.join() === cuatro.join(), porMayus.join());
  await page.keyboard.press("Escape");
  await f.waitFor({ state: "detached", timeout: PLAZO });

  await celda(page, cuatro[0]).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const conTeclado = (await seVe(f)) ? await dia.inputValue() : null;
  await page.keyboard.press("Escape");
  const cierra = await until(async () => (await f.count()) === 0, 10000);
  ok("L6 con el teclado se elige y Escape cierra", conTeclado === cuatro[1] && cierra, `día=${conTeclado} cierra=${cierra}`);

  await conHoyAbierto(async () => {
    await visitar(page, `${VISTA}?profesional=${C.prof.fechas}`);
    await alDia(page);
    const hoy = celda(page, HOY);
    const [apagado, nombre] = [await hoy.getAttribute("aria-disabled"), await hoy.getAttribute("aria-label")];
    await hoy.click({ force: true });
    ok("F5 hoy no se puede elegir y dice por qué",
      apagado === "true" && nombre?.includes("hoy ya está en curso") && (await f.count()) === 0, `aria-disabled=${apagado} «${nombre}»`);
  });
});

// ---------------------------------------------------------------------------

const seccionFormulario = () => conPagina("formulario", async (page) => {
  const [mie, jue] = [sumarDias(LEJ3, 1), sumarDias(LEJ3, 2)];
  const viernes = sumarDias(LEJ2, 1);
  const conCita = sumarDias(LEJ4, 1);
  await cargar("fechas", [mie], ["09:00", "12:00"]);
  await cargar("fechas", [conCita], ["09:00", "12:00"]);
  await ponerFestivos([{ fecha: LEJ4, nombre: "Festivo de prueba" }]);
  await aCientoVeinte(async () => {
    await citaEn(utcDe(conCita, "09:00"), "fechas", "periodoncia");
    // El jueves `LEJ2`, una cita de «Dra. Ruiz» queda en `c2`: `c1` está fuera de servicio esa hora.
    await bloquearSala("c1", utcDe(LEJ2, "15:00"), 60);
    await citaEn(utcDe(LEJ2, "15:00"), "ruiz", "valoracion");
  });
  await abrirVista(page);

  const uno = await formularioDe(page, LEJ1, LEJ1);
  await ponerHoras(uno, "09:00", "12:00");
  ok("L7 la nota dice cuándo lo ofrecerá el agente", await seVe(uno.getByText("El agente los ofrecerá cuando falten 14 días")));
  await guardarFormulario(page, uno);
  const dibujado = await seVe(dibujo(page, LEJ1, "cualquiera"));
  ok("F1 guardar un día lo dibuja en el calendario", dibujado);
  const guardada = await filaDel("fechas", LEJ1);
  await boton(page, "Deshacer").click();
  const borrado = await until(async () => (await dibujo(page, LEJ1, "cualquiera").count()) === 0, PLAZO);
  const queda = await filaDel("fechas", LEJ1);
  ok("L8 deshacer quita lo recién guardado", guardada !== null && borrado && queda === null, `borrado=${borrado} fila=${JSON.stringify(queda)}`);

  // Martes, miércoles (ya tiene 09:00–12:00) y jueves.
  const tres = await formularioDe(page, LEJ3, jue);
  await ponerHoras(tres, "09:00", "12:00");
  const dos = await seVe(boton(tres, "Guardar 2 días"));
  const omite = await seVe(tres.getByText("Se omite 1 día"));
  await capturar(page, "formulario-omitidos");
  ok("F6 con varios días el botón dice Guardar N días y lista los omitidos", dos && omite, `botón=${dos} omitidos=${omite}`);
  await page.keyboard.press("Escape");

  const dosDias = await formularioDe(page, LEJ2, viernes);
  await ponerHoras(dosDias, "14:00", "16:00");
  const sala = dosDias.getByRole("group", { name: "Consultorio", exact: true }).getByRole("button", { name: /Consultorio 2/ });
  const dicho = await until(async () => /Ocupada|Libre 1 de 2/.test(await sala.innerText()), PLAZO);
  const textoSala = (await sala.innerText()).split("\n").filter(Boolean);
  ok("K4 el consultorio ocupado dice su motivo", dicho && textoSala.length >= 3, textoSala.join(" | "));
  await sala.click();
  await dosDias.getByText("queda con cualquiera libre").waitFor({ timeout: PLAZO });
  const aviso = await guardarFormulario(page, dosDias, "Guardar 2 días");
  const [filaJ, filaV] = [await filaDel("fechas", LEJ2), await filaDel("fechas", viernes)];
  ok("K4 el aviso dice qué día quedó con cualquiera libre",
    aviso.includes("queda con cualquiera libre") && filaJ?.sala_id === null && filaV?.sala_id === C.salas.c2, `${aviso} jueves=${filaJ?.sala_id} viernes=${filaV?.sala_id}`);

  const enFestivo = await formularioDe(page, LEJ4, LEJ4);
  const dice = await seVe(enFestivo.getByText("es festivo"));
  const deja = await until(() => boton(enFestivo, "Guardar").isEnabled(), PLAZO);
  ok("G2 un festivo avisa y deja guardar", dice && deja, `aviso=${dice} guardar=${deja}`);
  await page.keyboard.press("Escape");

  const suyo = await formularioDe(page, conCita, conCita);
  await boton(suyo, "Quitar día").click();
  const avisa = await seVe(suyo.getByText("1 cita queda por fuera"));
  await boton(suyo, "Continuar").click();
  const pendiente = await seVe(dibujo(page, conCita, "pendiente"));
  const sigue = await filaDel("fechas", conCita);
  await capturar(page, "formulario-pendiente");
  ok("Y2 con citas afectadas avisa y el día queda En Pendientes", avisa && pendiente && sigue !== null, `aviso=${avisa} pendiente=${pendiente} fila=${sigue !== null}`);
});

// ---------------------------------------------------------------------------

const seccionSeries = () => conPagina("series", async (page) => {
  // Un grupo de dos días que la serie (martes y jueves) no usa.
  const [mie, vie] = [sumarDias(LEJ1, 1), sumarDias(LEJ1, 3)];
  await cargar("fechas", [mie, vie], ["09:00", "12:00"]);
  await abrirVista(page);
  await boton(page, "Agregar").click();
  const f = dialogo(page);
  await f.getByLabel("Repetir", { exact: true }).selectOption({ label: "Cada semana" });
  const semana = f.getByRole("group", { name: "Días de la semana", exact: true });
  for (const b of await semana.getByRole("button").all()) {
    const nombre = await b.getAttribute("aria-label");
    const debe = nombre === "Martes" || nombre === "Jueves";
    if (((await b.getAttribute("aria-pressed")) === "true") !== debe) await b.click();
  }
  await f.getByLabel("Desde", { exact: true }).fill(LEJ1);
  await f.getByLabel("Hasta", { exact: true }).fill(LEJ4);
  const regla = await seVe(f.getByText("Cada martes y jueves, hasta el"));
  await capturar(page, "series-regla");
  ok("E1 la frase dice la regla", regla);
  await guardarFormulario(page, f, "Guardar la serie");
  await dibujo(page, LEJ3, "cualquiera").waitFor({ timeout: PLAZO });

  await celda(page, LEJ3).click();
  const opciones = f.getByRole("group", { name: "¿Qué quieres cambiar?", exact: true });
  const deSerie = (await seVe(opciones)) ? await opciones.getByRole("button").allInnerTexts() : [];
  const siguientes = await page.getByText(/este y los siguientes/i).count();
  ok("E3 al editar un día de una serie se elige Solo este día o Toda la serie",
    deSerie.join() === "Solo este día,Toda la serie" && siguientes === 0, `${deSerie} siguientes=${siguientes}`);
  await page.keyboard.press("Escape");

  await celda(page, mie).click();
  const losDos = await seVe(boton(opciones, "Los 2 días"));
  const deGrupo = losDos ? await opciones.getByRole("button").allInnerTexts() : [];
  ok("E4 en un grupo se elige Solo este día o Los N días", deGrupo.join() === "Solo este día,Los 2 días", deGrupo.join());
});

// ---------------------------------------------------------------------------

const seccionNoAtiende = () => conPagina("noatiende", async (page) => {
  await abrirVista(page);
  const f = await formularioDe(page, LEJ1, LEJ1);
  await boton(f, "No atiende").click();
  await f.getByLabel("Todo el día", { exact: true }).check();
  await guardarFormulario(page, f);
  const rayado = await seVe(dibujo(page, LEJ1, "no-atiende"));
  await capturar(page, "noatiende");
  ok("U1 No atiende todo el día se dibuja rayado", rayado);

  await visitar(page, `/settings/profesionales/${C.prof.fechas}`);
  const titulo = await seVe(page.getByText("No atiende", { exact: true }));
  const deAntes = await boton(page, "Guardar ausencia").count();
  await page.getByRole("link", { name: "Agregar ausencia", exact: true }).click();
  const abierta = await seVe(page.getByRole("dialog", { name: "Nueva ausencia", exact: true }));
  const url = new URL(page.url());
  ok("U4 el editor semanal enlaza a la vista en No atiende",
    titulo && deAntes === 0 && abierta && url.pathname + url.search === `${VISTA}?profesional=${C.prof.fechas}&accion=no-atiende`,
    `título=${titulo} «Guardar ausencia»=${deAntes} formulario=${abierta} url=${url.pathname}${url.search}`);

  await visitar(page, "/bookings");
  const bloquear = page.getByRole("dialog", { name: "Bloquear horario" });
  // Antes de hidratar el clic no abre nada: se repite.
  const abre = await until(async () => {
    if (await bloquear.isVisible()) return true;
    await boton(page, "Bloquear horario").click({ timeout: 3000 }).catch(() => {});
    return bloquear.isVisible();
  }, PLAZO);
  const aplica = abre && (await seVe(bloquear.getByLabel("Aplica a", { exact: true })));
  ok("U4 el diálogo Bloquear de Citas sigue igual", aplica, `abre=${abre} aplica=${aplica}`); // [ya pasa]
});

// ---------------------------------------------------------------------------

const seccionCopiar = () => conPagina("copiar", async (page) => {
  const enLaApi = async () => exigir(await api(`/api/agenda/profesionales/${C.prof.fechas}/franjas`), [200], "no se leyó el horario").franjas;
  const valor = (campo) => page.getByLabel(campo, { exact: true }).inputValue({ timeout: 2000 }).catch(() => null);
  const horasDel = async (dia) =>
    [await valor(`${dia}, franja 1: inicio`), await valor(`${dia}, franja 1: fin`), await valor(`${dia}, franja 2: inicio`), await valor(`${dia}, franja 2: fin`)].join();
  const deRuiz = "08:00,12:00,14:00,18:00";

  await visitar(page, `/settings/profesionales/${C.prof.fechas}`);
  await page.getByLabel("Copiar horario de…", { exact: true }).selectOption({ label: "Dra. Ruiz" }, { timeout: PLAZO });
  await page.getByText("Horario copiado de Dra. Ruiz").waitFor({ timeout: PLAZO });
  const [lunes, viernes, sinGuardar] = [await horasDel("Lunes"), await horasDel("Viernes"), await enLaApi()];
  await boton(page, "Guardar").click();
  await page.getByText("Horario guardado.", { exact: true }).waitFor({ timeout: PLAZO });
  const guardado = await enLaApi();
  ok("X1 copiar el horario de otro doctor llena el editor sin guardar",
    lunes === deRuiz && viernes === deRuiz && sinGuardar.length === 0 && guardado.length === 10,
    `lunes=${lunes} viernes=${viernes} antes=${sinGuardar.length} después=${guardado.length}`);

  // El martes y el miércoles parten con otras horas: se reemplazan, no se suman.
  await franjas("fechas", [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"), franja("tue", "09:00", "10:00"), franja("thu", "15:00", "16:00")]);
  await visitar(page, `/settings/profesionales/${C.prof.fechas}`);
  await boton(page, "Copiar el lunes a…").click({ timeout: PLAZO });
  const copia = page.getByRole("group", { name: "Copiar el lunes a…", exact: true });
  await copia.getByLabel("Martes", { exact: true }).check();
  await copia.getByLabel("Miércoles", { exact: true }).check();
  await capturar(page, "copiar-dia");
  await boton(copia, "Copiar").click();
  await until(async () => (await horasDel("Miércoles")) === deRuiz, 10000);
  const vistos = [await horasDel("Martes"), await horasDel("Miércoles"), await horasDel("Jueves")];
  await boton(page, "Guardar").click();
  await page.getByText("Horario guardado.", { exact: true }).waitFor({ timeout: PLAZO });
  const semana = await enLaApi();
  const de = (dia) => semana.filter((f) => f.dia === dia).map((f) => `${f.inicio},${f.fin}`).sort().join();
  ok("X2 copiar un día a otros días los reemplaza",
    vistos[0] === deRuiz && vistos[1] === deRuiz && vistos[2].startsWith("15:00,16:00") && ["mon", "tue", "wed"].every((d) => de(d) === deRuiz) && de("thu") === "15:00,16:00",
    `${vistos.join(" / ")} API mar=${de("tue")} mié=${de("wed")} jue=${de("thu")}`);

  await franjas("fechas", []);
  await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: C.salas.c2 });
  await abrirVista(page);
  await boton(page.getByRole("region", { name: "Días agregados", exact: true }), "Copiar a otros días").click({ timeout: PLAZO });
  const f = page.getByRole("dialog", { name: "Copiar a otros días", exact: true });
  await f.waitFor({ timeout: PLAZO });
  const otros = [LEJ2, sumarDias(LEJ2, 1)];
  for (const dia of otros) await celda(page, dia).click();
  await guardarFormulario(page, f, "Guardar 2 días");
  const filas = await filasDe("fechas");
  ok("X3 copiar una fecha a otros días crea fechas nuevas",
    filas.length === 3 && filas.map((x) => x.fecha).join() === [LEJ1, ...otros].join() && filas.every((x) => x.inicio === "09:00" && x.fin === "12:00" && x.sala_id === C.salas.c2),
    JSON.stringify(filas));
});

// ---------------------------------------------------------------------------

const seccionDia = () => conPagina("dia", async (page) => {
  await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: C.salas.c2 });
  await visitar(page, `/bookings?vista=dia&fecha=${LEJ1}`);
  const columna = (id) => page.locator(`[data-recurso="${id}"]`);
  const suya = columna(C.prof.fechas);
  await until(async () => {
    if ((await suya.count()) === 0) await boton(page, "Por doctor").click({ timeout: 3000 }).catch(() => {});
    return (await suya.count()) === 1;
  }, PLAZO);
  const hay = await seVe(suya);
  // La columna mide las 24 horas: de 9/24 a 12/24 de su alto son las horas de la fecha.
  const medida = !hay ? null : await suya.evaluate((el) => {
    const c = el.getBoundingClientRect();
    const [desde, hasta] = [c.top + (c.height * 9) / 24 + 2, c.top + (c.height * 12) / 24 - 2];
    const sombras = [...el.querySelectorAll("[data-sombra]")].map((s) => s.getBoundingClientRect());
    return { sombras: sombras.length, encima: sombras.filter((s) => s.top < hasta && s.bottom > desde).length };
  });
  await capturar(page, "dia-por-doctor");
  // Con sombras a los lados: sin ninguna, la comprobación no diría nada.
  ok("AO3 la columna del doctor no sombrea las horas de su fecha suelta", medida !== null && medida.sombras > 0 && medida.encima === 0, JSON.stringify(medida));

  await boton(page, "Por consultorio").click();
  const reserva = columna(C.salas.c2).locator("[data-reserva]");
  const texto = (await seVe(reserva)) ? await reserva.innerText() : "";
  await capturar(page, "dia-por-consultorio");
  ok("K5 la vista por consultorio dibuja la reserva", texto.includes("Reservado") && texto.includes("Dra. Fechas"), texto);
});

// ---------------------------------------------------------------------------

const seccionAjustes = () => conPagina("ajustes", async (page) => {
  await visitar(page, "/settings/calendar");
  const tarjeta = page.getByRole("region", { name: "Festivos", exact: true });
  await tarjeta.getByText("Todavía no hay festivos.", { exact: true }).waitFor({ timeout: PLAZO });
  await tarjeta.getByLabel("Fecha", { exact: true }).fill(LEJ4);
  await tarjeta.getByLabel("Nombre", { exact: true }).fill("Festivo de prueba");
  await boton(tarjeta, "Agregar festivo").click();
  const fila = tarjeta.getByRole("listitem").filter({ hasText: "Festivo de prueba" });
  const aparece = await seVe(fila);
  await capturar(page, "ajustes-festivos");
  const leer = async () => exigir(await api("/api/agenda/festivos"), [200], "no se leyeron los festivos").festivos;
  const puesto = await leer();
  await boton(fila, "Quitar Festivo de prueba").click();
  const desaparece = await until(async () => (await fila.count()) === 0, PLAZO);
  const quedan = await leer();
  ok("G1 se agrega y se quita un festivo en Ajustes",
    aparece && puesto.length === 1 && puesto[0].fecha === LEJ4 && desaparece && quedan.length === 0,
    `aparece=${aparece} API=${JSON.stringify(puesto)} desaparece=${desaparece} quedan=${quedan.length}`);

  try {
    const tope = page.locator("#ahead");
    const max = await tope.getAttribute("max");
    await tope.fill("120");
    const respuesta = page.waitForResponse((r) => r.url().endsWith("/api/calendar/settings") && r.request().method() === "PUT", { timeout: PLAZO });
    // El primero es el de la agenda; los demás son de las tarjetas de abajo.
    await boton(page, "Guardar").first().click();
    const put = (await respuesta).status();
    const dias = (await api("/api/calendar/settings")).json?.settings?.maxDaysAhead;
    ok("H1 el campo Agenda abierta admite 120", max === "120" && put === 200 && dias === 120, `max=${max} PUT=${put} API=${dias}`);
  } finally {
    await horizonte(14);
  }
});

// ---------------------------------------------------------------------------

const seccionCuenta = () => conPagina("cuenta", async () => {
  const vincular = (memberId) => api(`/api/agenda/profesionales/${C.prof.fechas}`, { method: "PATCH", body: { memberId } });
  exigir(await vincular(cuentas.doctora.memberId), [200], "no se vinculó la cuenta de Dra. Fechas");
  await cargar("fechas", [LEJ1], ["09:00", "12:00"]);
  const page = await cuentas.doctora.sesion.newPage();
  try {
    await visitar(page, "/bookings");
    await page.getByRole("link", { name: "Mi disponibilidad", exact: true }).first().click({ timeout: PLAZO });
    const titulo = await seVe(page.getByRole("heading", { name: "Disponibilidad", exact: true }));
    await alDia(page);
    const [otros, selectores] = [await page.locator("[data-profesional]").count(), await page.getByRole("combobox").count()];
    await capturar(page, "cuenta");
    ok("L1 Mi disponibilidad abre la vista fija en el doctor", rutaDe(page) === VISTA && titulo && otros === 0 && selectores === 0,
      `ruta=${rutaDe(page)} título=${titulo} doctores=${otros} selectores=${selectores}`);
    await page.getByRole("link", { name: "Editar horario semanal", exact: true }).click({ timeout: PLAZO });
    const suSemana = await until(async () => rutaDe(page) === `${VISTA}/semana`, PLAZO);
    const encabezado = await seVe(page.getByRole("heading", { name: "Horario de la semana", exact: true }));
    ok("L5 la cuenta del doctor edita su semana en su propia ruta", suSemana && encabezado, `ruta=${rutaDe(page)} título=${encabezado}`);
  } finally {
    await page.close();
    await vincular(null);
  }
});

// ---------------------------------------------------------------------------

/** El primer fondo que se pinta detrás de la vista. */
const fondo = (page) => page.getByRole("heading", { name: "Disponibilidad", exact: true }).evaluate((el) => {
  for (let e = el; e; e = e.parentElement) {
    const color = getComputedStyle(e).backgroundColor;
    if (color !== "transparent" && !/, 0\)$/.test(color)) return color;
  }
  return null;
});

const seccionMovil = () => conPagina("movil", async (page) => {
  await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: C.salas.c2 });
  await page.setViewportSize({ width: 390, height: 844 });
  await abrirVista(page);
  const doctor = page.getByRole("combobox", { name: "Doctor", exact: true });
  const elegido = (await seVe(doctor)) ? await doctor.inputValue() : null;
  const cabe = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  await celda(page, LEJ2).click();
  const hoja = dialogo(page);
  await hoja.waitFor({ timeout: PLAZO });
  const caja = await hoja.boundingBox();
  // El día que se abrió queda por encima de la hoja.
  const dia = await celda(page, LEJ2).boundingBox();
  await capturar(page, "movil");
  ok(
    "L9 en 390 px hay selector de doctor y hoja inferior",
    elegido === C.prof.fechas && cabe && caja.x === 0 && caja.width === 390 && Math.round(caja.y + caja.height) === 844 && caja.y > 200 && dia.y < caja.y,
    `selector=${elegido} cabe=${cabe} hoja=${JSON.stringify(caja)} día y=${dia.y}`
  );
  await page.keyboard.press("Escape");
  const claro = await fondo(page);

  // Como lo pone la app: la cookie, antes de abrir la página.
  const contexto = await nuevaSesion(78, PROPIETARIO);
  try {
    await contexto.addCookies([{ name: "vocero-theme", value: "dark", url: BASE }]);
    const oscura = await contexto.newPage();
    await abrirVista(oscura);
    await celda(oscura, LEJ1).click();
    await dialogo(oscura).waitFor({ timeout: PLAZO });
    const tema = await oscura.locator("html").getAttribute("data-theme");
    const oscuro = await fondo(oscura);
    const fijos = await oscura.locator('main [style*="#"]').count();
    await capturar(oscura, "movil-oscuro");
    ok("L9 en tema oscuro la vista cambia con los tokens de la app",
      tema === "dark" && claro !== null && oscuro !== null && claro !== oscuro && fijos === 0, `tema=${tema} claro=${claro} oscuro=${oscuro} fijos=${fijos}`);
  } finally {
    await contexto.close();
  }
});

// ---------------------------------------------------------------------------

const SECCION = {
  vista: seccionVista,
  seleccion: seccionSeleccion,
  formulario: seccionFormulario,
  series: seccionSeries,
  noatiende: seccionNoAtiende,
  copiar: seccionCopiar,
  dia: seccionDia,
  ajustes: seccionAjustes,
  cuenta: seccionCuenta,
  movil: seccionMovil,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(Object.keys(SECCION));
  await prepararBase();
  await prepararCatalogo();
  cuentas.operador = await cuentaDeEquipo("operador075@prueba.test", "operador", [C.sedes.poblado]);
  cuentas.doctora = await cuentaDeEquipo("doctora078@prueba.test", "profesional", []);
  // Los nombres que buscan los selectores: «Consultorio», «Por doctor».
  const clinica = {
    profesional: { uno: "Doctor", varios: "Doctores" }, sala: { uno: "Consultorio", varios: "Consultorios" }, servicio: { uno: "Tipo de cita", varios: "Tipos de cita" },
  };
  exigir(await api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario: clinica } }), [200], "no se puso el vocabulario");
  try {
    for (const nombre of corren) await SECCION[nombre]();
    await limpiarEstado();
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
