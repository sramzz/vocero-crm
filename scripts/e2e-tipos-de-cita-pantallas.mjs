/**
 * Self-test E2E de comportamiento — 079: lo que se VE de los tipos de cita y
 * de la preferencia entre doctores, con Playwright contra la app real.
 * Diseño: specs/079-tipos-de-cita-y-preferencia/e2e.md § 4.2
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   tipos       — Ajustes → Tipos de cita, agrupados por especialidad; las
 *                 especialidades se crean, se renombran y se borran ahí.
 *   ficha       — la ficha del doctor: lo que atiende.
 *   horario     — «Solo algunos» lista solo lo que el doctor atiende.
 *   agendar     — el diálogo «Agendar cita»: quién hace ese tipo.
 *   preferencia — «A quién se ofrece primero» y la regla de la agenda.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`. Los datos se
 * preparan por API; el navegador se usa solo para lo que se ve.
 *
 * Uso: node --env-file=.env.e2e-079 scripts/e2e-tipos-de-cita-pantallas.mjs
 * Requiere la app local en :3290 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_079_e2e` (ver scratch/app-079.sh).
 */
import {
  BASE,
  C,
  CORRIDA,
  DATOS,
  api,
  asumir,
  conReintento,
  encenderModo,
  guardias,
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
import { semana, utcDe } from "./lib/profesionales-fechas.mjs";
import { C79, DATOS_079, agendar, limpiarEstado079, prepararCatalogo079 } from "./lib/tipos-de-cita-e2e.mjs";

const SECCIONES = ["tipos", "ficha", "horario", "agendar", "preferencia"];
const FECHAS = semana(new Date());

/** Los nombres de la clínica de prueba, como salen en pantalla. */
const { ruiz: RUIZ, gomez: GOMEZ, perez: PEREZ } = Object.fromEntries(
  Object.entries(DATOS.profesionales).map(([clave, d]) => [clave, d.nombre])
);

// ---------------------------------------------------------------------------
// Ayudantes propios del guion
// ---------------------------------------------------------------------------

/** La primera visita espera a que `next dev` compile la página (la de e2e-profesionales-pantallas.mjs). */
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

/** El texto de un elemento, en una sola línea. */
const textoDe = async (locator) => (await locator.innerText()).replace(/\s+/g, " ").trim();

/** ¿El texto de ese elemento cumple la condición antes de `ms`? */
const dice = (locator, cumple, ms = 20000) => until(async () => cumple(await textoDe(locator)), ms);

/** Pulsa el botón hasta que su diálogo se abre (antes de hidratar, el clic no hace nada). */
async function abrir(page, boton, nombre) {
  const dialogo = page.getByRole("dialog", { name: nombre, exact: true });
  const abierto = await until(async () => {
    if (await dialogo.isVisible()) return true;
    await boton.click({ timeout: 2000 });
    return dialogo.isVisible();
  }, 60000);
  if (!abierto) throw new Error(`no se abrió el diálogo «${nombre}»`);
  return dialogo;
}

/** Hace `accion` y espera la respuesta de esa llamada a la API. */
async function conRespuesta(page, metodo, ruta, accion) {
  const [respuesta] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === metodo && new URL(r.url()).pathname === ruta, { timeout: 60000 }),
    accion(),
  ]);
  return respuesta.status();
}

/** Lo que Ajustes → Doctores deja por API: los tipos que un doctor NO atiende. */
async function excluir(profesionalId, serviciosExcluidos) {
  const r = await api(`/api/agenda/profesionales/${profesionalId}`, { method: "PATCH", body: { serviciosExcluidos } });
  if (r.status !== 200) throw new Error(`no se guardaron las exclusiones: ${r.status} ${JSON.stringify(r.json?.error)}`);
}

// ---------------------------------------------------------------------------
// tipos
// ---------------------------------------------------------------------------

async function seccionTipos() {
  console.log("== tipos ==");
  await limpiarEstado079();
  const { esp } = C;
  const { prof } = C;
  const { resina } = DATOS_079;
  const { resina: idResina } = C79.srv;
  const page = await sesionDelPropietario().newPage();
  const grupo = (id) => page.locator(`[data-testid="grupo-especialidad"][data-especialidad="${id}"]`);
  const fila = (nombre) => page.getByRole("row", { name: nombre, exact: true });
  const nueva = `079 Pantalla ${CORRIDA}`;

  try {
    // -- Los grupos (ES1, ES3) --------------------------------------------------
    await visitar(page, "/settings/servicios");
    await fila(resina.nombre).waitFor({ timeout: 60000 });
    const deSonrisa = await textoDe(grupo(esp.sonrisa));
    const deOrtodoncia = await textoDe(grupo(esp.ortodoncia));
    ok(
      "ES1 hay un grupo por especialidad con sus tipos",
      deSonrisa.includes("Diseño de sonrisa") && deSonrisa.includes(resina.nombre) && deOrtodoncia.includes("Ortodoncia"),
      `sonrisa="${deSonrisa.slice(0, 200)}" ortodoncia="${deOrtodoncia.slice(0, 200)}"`
    );
    ok("ES1 el grupo dice quién lo atiende", deSonrisa.includes(`Lo atienden: ${RUIZ}, ${GOMEZ}`), deSonrisa.slice(0, 200));
    const ultimo = page.getByTestId("grupo-especialidad").last();
    const deSin = await textoDe(ultimo);
    ok(
      "ES3 los tipos sin especialidad van al final con su aviso",
      (await ultimo.getAttribute("data-especialidad")) === "sin" && deSin.includes("Valoración") &&
        deSin.includes("Lo puede atender cualquier doctor. Asígnale una especialidad."),
      deSin.slice(0, 200)
    );

    // -- Las especialidades se gestionan aquí (ES2) -----------------------------
    const crear = await abrir(page, page.getByRole("button", { name: "Agregar especialidad", exact: true }), "Agregar especialidad");
    await crear.getByLabel("Nombre", { exact: true }).fill(nueva);
    await crear.getByRole("button", { name: "Agregar", exact: true }).click();
    const suGrupo = (nombre) => page.getByTestId("grupo-especialidad").filter({ has: page.getByRole("heading", { name: nombre, exact: true }) });
    const aparece = await dice(suGrupo(nueva), (t) => t.includes("Nadie activo tiene esta especialidad."));
    ok("ES2 se crea una especialidad desde la pantalla", aparece);

    const renombrar = await abrir(page, page.getByRole("button", { name: `Renombrar ${nueva}`, exact: true }), `Renombrar ${nueva}`);
    await renombrar.getByLabel("Nombre", { exact: true }).fill(`${nueva} b`);
    await renombrar.getByRole("button", { name: "Guardar", exact: true }).click();
    ok("ES2 se renombra desde la pantalla", await until(() => suGrupo(`${nueva} b`).isVisible()));

    const enUso = await abrir(page, page.getByRole("button", { name: "Borrar Diseño de sonrisa", exact: true }), "Borrar Diseño de sonrisa");
    await enUso.getByRole("button", { name: "Borrar", exact: true }).click();
    const avisa = await until(() =>
      enUso.getByText("Tiene tipos de cita o doctores: muévelos o quítalos antes.", { exact: true }).isVisible());
    await enUso.getByRole("button", { name: "Cancelar", exact: true }).click();
    ok("ES2 borrar una con tipos avisa", avisa && (await grupo(esp.sonrisa).isVisible()), `aviso=${avisa}`);

    const vacia = await abrir(page, page.getByRole("button", { name: `Borrar ${nueva} b`, exact: true }), `Borrar ${nueva} b`);
    await vacia.getByRole("button", { name: "Borrar", exact: true }).click();
    ok("ES2 se borra la vacía", await until(async () => (await suGrupo(`${nueva} b`).count()) === 0));

    // -- El precio y las sesiones (TC1, TC2) ------------------------------------
    const editar = (nombre) => abrir(page, fila(nombre).getByRole("button", { name: "Editar", exact: true }), `Editar ${nombre}`);
    const guardar = (dialogo) => conRespuesta(page, "PATCH", `/api/agenda/servicios/${idResina}`, () =>
      dialogo.getByRole("button", { name: "Guardar", exact: true }).click());
    const enLaBase = async () => (await sql`SELECT precio_centavos::text AS precio, sala_ids FROM servicio WHERE id = ${idResina}`)[0];

    let dialogo = await editar(resina.nombre);
    await dialogo.getByLabel("Precio", { exact: true }).fill("1.950.000");
    const conPrecio = await guardar(dialogo);
    const seVe = await dice(fila(resina.nombre), (t) => /1[.,]950[.,]000/.test(t));
    const guardado = (await enLaBase()).precio;
    ok("TC1 el precio se escribe y se ve en la fila", conPrecio === 200 && seVe && guardado === "195000000", `PATCH=${conPrecio} fila=${seVe} base=${guardado}`);

    dialogo = await editar(resina.nombre);
    const enviados = [];
    const anotar = (r) => { if (r.method() === "PATCH") enviados.push(r.url()); };
    page.on("request", anotar);
    await dialogo.getByLabel("Precio", { exact: true }).fill("abc");
    await dialogo.getByRole("button", { name: "Guardar", exact: true }).click();
    const loDice = await until(() => dialogo.getByText("Escribe un precio o déjalo vacío.", { exact: true }).isVisible());
    page.off("request", anotar);
    ok("TC1 un precio que no es un número no se envía", loDice && enviados.length === 0, `aviso=${loDice} enviados=${enviados.length}`);
    await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();
    ok("TC2 las sesiones se ven en la fila", (await textoDe(fila(resina.nombre))).includes("2 sesiones"), await textoDe(fila(resina.nombre)));

    // -- Los consultorios (TC3) -------------------------------------------------
    dialogo = await editar(resina.nombre);
    await dialogo.getByLabel("Dónde se hace", { exact: true }).selectOption({ label: "Solo en algunos…" });
    await dialogo.getByRole("checkbox", { name: "Consultorio 2 · Poblado", exact: true }).check();
    const conSala = await guardar(dialogo);
    const nombraSala = await dice(fila(resina.nombre), (t) => t.includes("Consultorio 2"));
    const salas = (await enLaBase()).sala_ids;
    ok(
      "TC3 se eligen los consultorios y la fila los nombra",
      conSala === 200 && nombraSala && JSON.stringify(salas) === JSON.stringify([C.salas.c2]),
      `PATCH=${conSala} fila=${nombraSala} base=${JSON.stringify(salas)}`
    );

    // -- Ocultar al agente (TC4) ------------------------------------------------
    dialogo = await editar(resina.nombre);
    await dialogo.getByRole("switch", { name: "Ocultar al agente", exact: true }).click();
    const agendable = dialogo.getByRole("switch", { name: "El agente puede agendarlo", exact: true });
    const [apagado, bloqueado] = [(await agendable.getAttribute("aria-checked")) === "false", await agendable.isDisabled()];
    ok("TC4 ocultar al agente apaga y bloquea que lo agende", apagado && bloqueado, `apagado=${apagado} bloqueado=${bloqueado}`);
    const oculto = await guardar(dialogo);
    ok("TC4 la fila dice que está oculto", oculto === 200 && (await dice(fila(resina.nombre), (t) => t.includes("Oculto al agente"))), `PATCH=${oculto}`);
    dialogo = await editar("Valoración");
    const noSePuede = await dialogo.getByRole("switch", { name: "Ocultar al agente", exact: true }).isDisabled();
    const porQue = await dialogo.getByText("El que se agenda por defecto no se puede ocultar.", { exact: true }).isVisible();
    ok("TC4 el de por defecto no se puede ocultar", noSePuede && porQue, `deshabilitado=${noSePuede} texto=${porQue}`);
    await dialogo.getByRole("button", { name: "Cancelar", exact: true }).click();

    // -- Duplicar (TC5) ---------------------------------------------------------
    const copia = await abrir(page, fila(resina.nombre).getByRole("button", { name: "Duplicar", exact: true }), `Duplicar ${resina.nombre}`);
    const nombreCopia = await copia.getByLabel("Nombre", { exact: true }).inputValue();
    const duracion = await copia.getByLabel("Duración en minutos", { exact: true }).inputValue();
    ok("TC5 duplicar abre el formulario con la copia", nombreCopia === `${resina.nombre} (copia)` && duracion === "60", `${nombreCopia} ${duracion}`);
    const nombreDup = `079 Dup ${CORRIDA}`;
    try {
      await copia.getByLabel("Nombre", { exact: true }).fill(nombreDup);
      await copia.getByRole("button", { name: "Agregar", exact: true }).click();
      ok(
        "TC5 la copia queda en la misma especialidad",
        await until(() => grupo(esp.sonrisa).getByRole("row", { name: nombreDup, exact: true }).isVisible())
      );
    } finally {
      const creado = ((await api("/api/agenda/servicios")).json?.servicios ?? []).find((s) => s.nombre === nombreDup);
      if (creado) await api(`/api/agenda/servicios/${creado.id}`, { method: "PATCH", body: { activo: false } });
    }

    // -- Nadie lo atiende (ES8) -------------------------------------------------
    await excluir(prof.ruiz, [idResina]);
    await excluir(prof.gomez, [idResina]);
    await visitar(page, "/settings/servicios");
    ok(
      "ES8 un tipo que nadie atiende lo avisa",
      await dice(fila(resina.nombre), (t) => t.includes("Nadie activo lo atiende: no se ofrecerá."), 60000)
    );
  } finally {
    await page.close().catch(() => {});
    // Si una comprobación cayó a medias, la especialidad creada no se queda.
    const sobras = ((await api("/api/agenda/especialidades")).json?.especialidades ?? []).filter((e) => e.nombre.startsWith(nueva));
    for (const e of sobras) await api(`/api/agenda/especialidades/${e.id}`, { method: "DELETE" });
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// ficha
// ---------------------------------------------------------------------------

async function seccionFicha() {
  console.log("== ficha ==");
  await limpiarEstado079();
  const { resina } = DATOS_079;
  const page = await sesionDelPropietario().newPage();
  const abrirFicha = async () => {
    await visitar(page, "/settings/profesionales");
    const fila = page.getByRole("row", { name: RUIZ, exact: true });
    await fila.waitFor({ timeout: 60000 });
    return abrir(page, fila.getByRole("button", { name: "Editar", exact: true }), `Editar ${RUIZ}`);
  };

  try {
    let dialogo = await abrirFicha();
    const casilla = (nombre) => dialogo.getByRole("checkbox", { name: nombre, exact: true });
    const deLaResina = `Diseño de sonrisa: ${resina.nombre}`;
    const seVe = await until(() => casilla(deLaResina).isVisible());
    ok("ES4 la ficha lista los tipos de cada especialidad marcada", seVe && (await casilla(deLaResina).isChecked()), `visible=${seVe}`);

    const deOrtodoncia = casilla("Ortodoncia: Ortodoncia");
    const antes = await deOrtodoncia.count();
    await casilla("Ortodoncia").check();
    const aparece = await until(() => deOrtodoncia.isVisible());
    await casilla("Ortodoncia").uncheck();
    const desaparece = await until(async () => (await deOrtodoncia.count()) === 0);
    ok("ES4 al marcar otra especialidad aparecen sus tipos", antes === 0 && aparece && desaparece, `antes=${antes} aparece=${aparece} desaparece=${desaparece}`);

    // -- Desmarcar un tipo (ES5) ------------------------------------------------
    await casilla(deLaResina).uncheck();
    const guardado = await conRespuesta(page, "PATCH", `/api/agenda/profesionales/${C.prof.ruiz}`, () =>
      dialogo.getByRole("button", { name: "Guardar", exact: true }).click());
    const excluidos = (await sql`SELECT servicio_id FROM profesional_servicio_excluido
      WHERE organization_id = ${C.organizationId} AND profesional_id = ${C.prof.ruiz}`).map((f) => f.servicio_id);
    ok(
      "ES5 desmarcar un tipo y guardar lo excluye",
      guardado === 200 && JSON.stringify(excluidos) === JSON.stringify([C79.srv.resina]),
      `PATCH=${guardado} ${JSON.stringify(excluidos)}`
    );
    dialogo = await abrirFicha();
    const sigue = await until(() => casilla(deLaResina).isVisible());
    ok("ES5 al volver a abrir sigue desmarcado", sigue && !(await casilla(deLaResina).isChecked()), `visible=${sigue}`);
    const sinEspecialidad = casilla(`Sin especialidad: ${DATOS_079.limpieza.nombre}`);
    const tambien = await until(() => sinEspecialidad.isVisible());
    ok("ES5 los tipos sin especialidad también tienen casilla", tambien && (await sinEspecialidad.isChecked()), `visible=${tambien}`);
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// horario
// ---------------------------------------------------------------------------

async function seccionHorario() {
  console.log("== horario ==");
  await limpiarEstado079();
  const { resina, limpieza } = DATOS_079;
  const page = await sesionDelPropietario().newPage();
  /** Abre el horario de Ruiz, pone «Solo algunos…» en la primera franja y lee los tipos que ofrece. */
  const tiposQueOfrece = async () => {
    await visitar(page, `/settings/profesionales/${C.prof.ruiz}`);
    const franja = page.getByRole("group", { name: "Lunes, franja 1", exact: true });
    await franja.waitFor({ timeout: 60000 });
    await franja.getByLabel("Lunes, franja 1: Atiende", { exact: true }).selectOption("algunos");
    const casillas = franja.getByRole("checkbox");
    await casillas.first().waitFor({ timeout: 20000 });
    return casillas.evaluateAll((lista) => lista.map((c) => c.closest("label")?.textContent?.trim() ?? ""));
  };

  try {
    const suyos = await tiposQueOfrece();
    ok(
      "ES6 Solo algunos lista solo lo que el doctor atiende",
      suyos.includes("Diseño de sonrisa") && suyos.includes(resina.nombre) && suyos.includes(limpieza.nombre) &&
        !suyos.includes("Ortodoncia") && !suyos.includes("Endodoncia"),
      suyos.join(" | ")
    );
    await excluir(C.prof.ruiz, [C79.srv.resina]);
    const sinResina = await tiposQueOfrece();
    ok(
      "ES6 un tipo excluido deja de salir en el horario",
      sinResina.includes("Diseño de sonrisa") && !sinResina.includes(resina.nombre),
      sinResina.join(" | ")
    );
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// agendar
// ---------------------------------------------------------------------------

/** Abre el hilo y el diálogo «Agendar cita» (el de e2e-profesionales-pantallas.mjs). */
async function abrirDialogoAgendar(page, contactId) {
  await visitar(page, `/inbox?contact=${contactId}`);
  const dialogo = page.getByRole("dialog", { name: "Agendar cita" });
  const abierto = await until(async () => {
    if (await dialogo.isVisible()) return true;
    await page.getByRole("button", { name: "Agendar cita", exact: true }).first().click({ timeout: 2000 });
    return dialogo.isVisible();
  }, 90000);
  if (!abierto) throw new Error("no se abrió el diálogo «Agendar cita»");
  await dialogo.getByRole("group", { name: "Horarios libres" }).waitFor({ timeout: 60000 });
  return dialogo;
}

async function seccionAgendar() {
  console.log("== agendar ==");
  await limpiarEstado079();
  const { prof, srv } = C;
  const { resina } = C79.srv;
  const { limpieza } = C79.srv;
  const page = await sesionDelPropietario().newPage();
  const { LUN } = FECHAS;
  const pacientes = [];
  for (let n = 0; n < 2; n++) {
    const p = await pacienteNuevo(n);
    const r = await asumir(p.conversationId);
    if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${r.status}`);
    pacientes.push(p);
  }

  try {
    let dialogo = await abrirDialogoAgendar(page, pacientes[0].contactId);
    const tipo = dialogo.locator("#agendar-servicio");
    const doctor = dialogo.locator("#agendar-profesional");
    await tipo.waitFor({ timeout: 60000 });
    const doctores = () => doctor.evaluate((el) => [...el.options].slice(1).map((o) => o.textContent?.trim()));

    // -- Solo quien hace ese tipo (ES7) -----------------------------------------
    await tipo.selectOption(srv.ortodoncia);
    const soloPerez = await until(async () => JSON.stringify(await doctores()) === JSON.stringify([PEREZ]));
    ok("ES7 el selector de doctor lista solo a quien hace ese tipo", soloPerez, JSON.stringify(await doctores()));
    await tipo.selectOption(resina);
    await until(async () => (await doctores()).includes(GOMEZ));
    await doctor.selectOption(prof.gomez);
    const elegido = await doctor.inputValue();
    await tipo.selectOption(srv.ortodoncia);
    const vuelve = await until(async () => (await doctor.inputValue()) === "");
    ok("ES7 al cambiar de tipo vuelve a El que toque si el doctor no lo hace", elegido === prof.gomez && vuelve, `antes=${elegido} después=${await doctor.inputValue()}`);

    // -- Precio y sesiones (TC1) ------------------------------------------------
    const detalle = dialogo.getByTestId("agendar-detalle");
    await tipo.selectOption(resina);
    const conPrecio = await until(async () => /Precio: .*1[.,]800[.,]000.* · 2 sesiones/.test(await textoDe(detalle)));
    ok("TC1 al agendar se ve el precio y las sesiones", conPrecio, (await detalle.count()) ? await textoDe(detalle) : "sin la línea");
    await tipo.selectOption(limpieza);
    ok("TC1 un tipo sin precio no muestra la línea", await until(async () => (await tipo.inputValue()) === limpieza && (await detalle.count()) === 0));

    // -- Por qué ese doctor (PF6, PF2) ------------------------------------------
    const motivo = () => dialogo.getByTestId("agendar-motivo");
    const elegirPrimera = async () => {
      await dialogo.locator(`[data-day="${LUN}"]`).click({ timeout: 60000 });
      await dialogo.locator("[data-start]").first().click({ timeout: 20000 });
    };
    await tipo.selectOption(resina);
    await elegirPrimera();
    const porOrden = await dice(motivo(), (t) => t === `Se ofrece a ${RUIZ} porque va primero en el orden.`);
    ok("PF6 al elegir una hora se dice por qué ese doctor", porOrden, (await motivo().count()) ? await textoDe(motivo()) : "sin la línea");
    await doctor.selectOption(prof.gomez);
    // Al cambiar de doctor las horas se vuelven a pedir: se espera a que todas sean suyas.
    await until(async () => (await dialogo.locator("[data-start]").count()) > 0 &&
      (await dialogo.locator("[data-start]").allInnerTexts()).every((t) => t.includes(GOMEZ)));
    await elegirPrimera();
    const porPedido = await dice(motivo(), (t) => t === `Se ofrece a ${GOMEZ} porque lo elegiste.`);
    ok("PF6 con un doctor elegido dice que lo elegiste", porPedido, (await motivo().count()) ? await textoDe(motivo()) : "sin la línea");

    const cita = await agendar(pacientes[1], utcDe(LUN, "10:00"), { servicioId: resina, profesionalId: prof.gomez });
    if (cita.status !== 201) throw new Error(`no se agendó la cita de B: ${cita.status} ${JSON.stringify(cita.json?.error)}`);
    dialogo = await abrirDialogoAgendar(page, pacientes[1].contactId);
    await dialogo.locator("#agendar-servicio").selectOption(resina);
    ok(
      "PF2 la línea nombra la última cita",
      await until(() => dialogo.getByText(`Se ofrece primero a ${GOMEZ}, con quien tuvo su última cita.`, { exact: false }).isVisible(), 30000)
    );
  } finally {
    await page.close().catch(() => {});
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------
// preferencia
// ---------------------------------------------------------------------------

async function seccionPreferencia() {
  console.log("== preferencia ==");
  await limpiarEstado079();
  const { esp, prof } = C;
  const page = await sesionDelPropietario().newPage();
  const bloque = (id) => page.locator(`[data-testid="orden-especialidad"][data-especialidad="${id}"]`);
  const nombres = async () => (await bloque(esp.sonrisa).locator("ol > li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  const enOrden = async (primero, segundo) => {
    const lista = await nombres();
    return lista.length === 2 && lista[0].startsWith(primero) && lista[1].startsWith(segundo);
  };
  const enLaBase = async (columna) => Object.fromEntries(
    (await sql`SELECT profesional_id, orden, peso FROM profesional_especialidad
      WHERE organization_id = ${C.organizationId} AND especialidad_id = ${esp.sonrisa}`).map((f) => [f.profesional_id, f[columna]])
  );
  const guardarOrden = () => conRespuesta(page, "PUT", `/api/agenda/especialidades/${esp.sonrisa}/orden`, () =>
    bloque(esp.sonrisa).getByRole("button", { name: "Guardar orden", exact: true }).click());

  try {
    await visitar(page, "/settings/profesionales");
    await bloque(esp.sonrisa).waitFor({ timeout: 60000 });
    ok("PF3 hay una lista por especialidad con sus doctores en orden", await enOrden(RUIZ, GOMEZ), JSON.stringify(await nombres()));
    ok("PF7 la sección dice la regla vigente", await page.getByText("Regla: Seguir el orden de la lista.", { exact: false }).first().isVisible());
    const deOrtodoncia = await textoDe(bloque(esp.ortodoncia));
    ok(
      "PF3 con un solo doctor no hay botones",
      deOrtodoncia.includes(`Solo ${PEREZ} la atiende.`) && (await bloque(esp.ortodoncia).getByRole("button", { name: /^Subir/ }).count()) === 0,
      deOrtodoncia
    );
    ok("PF5 los pesos no se ven con la regla del orden", (await page.getByLabel(/^Peso de /).count()) === 0);

    // -- Cambiar el orden (PF3) -------------------------------------------------
    await page.getByRole("button", { name: `Bajar a ${RUIZ} en Diseño de sonrisa`, exact: true }).click();
    const guardado = await guardarOrden();
    await visitar(page, "/settings/profesionales");
    const cambiado = await until(() => enOrden(GOMEZ, RUIZ), 60000);
    const orden = await enLaBase("orden");
    ok(
      "PF3 bajar al primero y guardar cambia el orden",
      guardado === 200 && cambiado && orden[prof.gomez] === 1 && orden[prof.ruiz] === 2,
      `PUT=${guardado} pantalla=${cambiado} base=${JSON.stringify(orden)}`
    );

    // -- La regla (PF7) ---------------------------------------------------------
    await visitar(page, "/settings/calendar");
    const regla = page.locator("#regla-profesional");
    await regla.waitFor({ timeout: 60000 });
    const opciones = await regla.evaluate((el) => [...el.options].map((o) => o.textContent?.trim()));
    ok(
      "PF7 el selector tiene las cuatro reglas",
      JSON.stringify(opciones) === JSON.stringify([
        "Seguir el orden de la lista", "Quien tenga menos citas ese día", "Repartir al azar", "Repartir por porcentaje",
      ]),
      JSON.stringify(opciones)
    );
    const elegida = await conRespuesta(page, "PUT", "/api/calendar/settings", () => regla.selectOption({ label: "Repartir por porcentaje" }));
    const [ajustes] = await sql`SELECT regla_profesional FROM calendar_settings WHERE organization_id = ${C.organizationId}`;
    ok("PF7 elegir el reparto se guarda", elegida === 200 && ajustes?.regla_profesional === "reparto", `PUT=${elegida} ${ajustes?.regla_profesional}`);

    // -- Los pesos (PF5) --------------------------------------------------------
    await visitar(page, "/settings/profesionales");
    const peso = (nombre) => page.getByLabel(`Peso de ${nombre} en Diseño de sonrisa`, { exact: true });
    await peso(GOMEZ).waitFor({ timeout: 60000 });
    await peso(GOMEZ).fill("70");
    await peso(RUIZ).fill("30");
    ok(
      "PF5 con el reparto aparecen los pesos y su porcentaje",
      await dice(bloque(esp.sonrisa), (t) => t.includes("≈ 70 %") && t.includes("≈ 30 %")),
      await textoDe(bloque(esp.sonrisa))
    );
    const conPesos = await guardarOrden();
    const pesos = await enLaBase("peso");
    ok("PF5 guardar los pesos los deja en la base", conPesos === 200 && pesos[prof.gomez] === 70 && pesos[prof.ruiz] === 30, `PUT=${conPesos} ${JSON.stringify(pesos)}`);

    await page.setViewportSize({ width: 390, height: 800 });
    const ancho = () => page.evaluate(() => document.documentElement.scrollWidth);
    ok("PF7 a 390 px la sección no se sale", await until(async () => (await ancho()) <= 390, 5000), `ancho=${await ancho()}`);
  } finally {
    await page.close().catch(() => {});
    await api("/api/calendar/settings", { method: "PUT", body: { reglaProfesional: "orden" } });
    await limpiarEstado079();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  tipos: seccionTipos,
  ficha: seccionFicha,
  horario: seccionHorario,
  agendar: seccionAgendar,
  preferencia: seccionPreferencia,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  await prepararHorarios();
  await encenderModo();
  await prepararCatalogo079();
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
