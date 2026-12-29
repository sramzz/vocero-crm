/**
 * Self-test E2E de comportamiento — 077: las correcciones del piloto, contra la
 * app real y la base real. Diseño: el plan de la spec 077, § 11
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   cerebro  — el tipo de cita: la especialidad de cada servicio, de qué servicio
 *              es la oferta vigente, y que reservar no acepte otro (A1–A5).
 *   bandeja  — el texto que explica «Sin asignar» (B1).
 *   borrador — lo escrito a medias sobrevive a recargar la página (X6).
 *   sesion   — 30 días, quién la renueva, y qué dice la pantalla de inicio (S1–S4, X5).
 *   conexion — el latido, la banda «sin conexión» y el vigilante de silencio (X2–X4).
 *
 * Cada etiqueta es la del diseño, letra por letra. Se puede repetir sobre la
 * misma base: lo que crea lleva el sufijo de la corrida, y lo que cambia lo
 * deshace en un `finally`. Nunca imprime una cookie ni `BOT_API_KEY`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-correcciones-piloto.mjs
 * Requiere el entorno de la 075: la app local en :3260 con AGENDA=on,
 * PROFESIONALES=on y los mocks, sobre la base `vocero_075_e2e`.
 */
import {
  BASE,
  C,
  CORRIDA,
  DATOS,
  PROPIETARIO,
  api,
  asumir,
  cerebro,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  nuevaSesion,
  ok,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sesionDelPropietario,
  sleep,
  sql,
  until,
} from "./lib/profesionales-e2e.mjs";

const SECCIONES = ["cerebro", "bandeja", "borrador", "sesion", "conexion"];

/** El código de error de una respuesta: `json.error.code`. */
const codigo = (r) => r.json?.error?.code ?? null;

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

// ---------------------------------------------------------------------------
// Llamadas del cerebro (como en e2e-profesionales-cerebro.mjs)
// ---------------------------------------------------------------------------

/** `GET /api/bot/context` → `booking` (y la respuesta entera). */
async function contexto(p) {
  const r = await cerebro(`/api/bot/context?conversationId=${p.conversationId}`);
  return { ...r, booking: r.json?.booking ?? {} };
}

/** `GET /api/bot/availability?conversationId=<hilo>&<q>`. */
const pedirHoras = (p, q = "") => cerebro(`/api/bot/availability?conversationId=${p.conversationId}${q ? `&${q}` : ""}`);

/** `POST /api/bot/bookings`; sin hora, `null` (la fila falla con «sin horas»). */
const reservar = async (p, hora, extra = {}) =>
  hora
    ? cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: p.conversationId, startUtc: hora.startUtc, ...extra } })
    : null;

const horasDe = (r) => r.json?.slots ?? [];

/** Lo que se enseña de una reserva cuando la fila falla. */
const detalle = (r) => (r ? `${visto(r)} ${JSON.stringify(r.json?.slots ?? null)}` : "sin horas");

/** El tipo de cita que la base guardó. */
async function servicioDeCita(id) {
  if (!id) return null;
  const [fila] = await sql`SELECT servicio_id FROM booking WHERE id = ${id}`;
  return fila?.servicio_id ?? null;
}

const citasDe = async (contactId) =>
  (await sql`SELECT count(*)::int AS n FROM booking
    WHERE organization_id = ${C.organizationId} AND contact_id = ${contactId}`)[0].n;

// ---------------------------------------------------------------------------
// cerebro
// ---------------------------------------------------------------------------

async function seccionCerebro() {
  console.log("== cerebro ==");
  await limpiarEstado();
  await encenderModo();
  const [uno, dos, tres, cuatro] = [await pacienteNuevo(0), await pacienteNuevo(1), await pacienteNuevo(2), await pacienteNuevo(3)];
  const sonrisa = DATOS.servicios.sonrisa;

  try {
    // -- La especialidad de cada servicio (A1) y la oferta vigente (A2) ---------
    const c0 = await contexto(uno);
    const servicios = c0.booking.servicios ?? [];
    const especialidadDe = (id) => servicios.find((s) => s.id === id)?.especialidad;
    ok(
      "A1 cada servicio del contexto trae especialidad",
      servicios.length > 0 && servicios.every((s) => "especialidad" in s) && especialidadDe(C.srv.valoracion) === null &&
        JSON.stringify(especialidadDe(C.srv.sonrisa)) === JSON.stringify({ id: C.esp.sonrisa, name: DATOS.especialidades.sonrisa }),
      `${c0.status} ${JSON.stringify(servicios.map((s) => [s.name, s.especialidad]))}`
    );
    ok(
      "A2 sin horas ofrecidas ofertaVigente es null",
      "ofertaVigente" in c0.booking && c0.booking.ofertaVigente === null,
      JSON.stringify(c0.booking.ofertaVigente)
    );
    const [hora] = horasDe(await pedirHoras(uno, `servicioId=${C.srv.sonrisa}`));
    const c1 = await contexto(uno);
    ok(
      "A2 tras ofrecer Diseño de sonrisa el contexto lo dice",
      Boolean(hora) &&
        JSON.stringify(c1.booking.ofertaVigente) ===
          JSON.stringify({ servicio: { id: C.srv.sonrisa, name: sonrisa.nombre, durationMinutes: sonrisa.duracionMinutos } }),
      hora ? JSON.stringify(c1.booking.ofertaVigente) : "sin horas"
    );

    // -- Reservar con otro servicio (A3) ----------------------------------------
    const antes = await citasDe(uno.contactId);
    const otro = await reservar(uno, hora, { servicioId: C.srv.valoracion });
    const slots = otro?.json?.slots ?? [];
    ok(
      "A3 reservar con otro servicio responde 409 servicio_distinto",
      otro?.status === 409 && codigo(otro) === "servicio_distinto" && slots.length > 0 &&
        slots.every((s) => s.startUtc && s.label && !("servicioId" in s) && !("profesionalId" in s)),
      detalle(otro)
    );
    const c2 = await contexto(uno);
    ok(
      "A3 el 409 no crea cita ni cambia la oferta",
      otro?.status === 409 && (await citasDe(uno.contactId)) === antes && c2.booking.ofertaVigente?.servicio?.id === C.srv.sonrisa,
      `citas ${antes} → ${await citasDe(uno.contactId)} oferta=${JSON.stringify(c2.booking.ofertaVigente)}`
    );
    const inventado = await reservar(uno, hora, { servicioId: "srv_no_existe" });
    ok(
      "A3 un servicioId inventado también es 409 servicio_distinto",
      inventado?.status === 409 && codigo(inventado) === "servicio_distinto",
      detalle(inventado)
    );

    // -- Reservar con el mismo, sin decirlo o vacío (A4) ------------------------
    const mismo = await reservar(uno, hora, { servicioId: C.srv.sonrisa });
    ok(
      "A4 con el mismo servicio reserva y la cita queda con ese tipo",
      mismo?.status === 201 && (await servicioDeCita(mismo.json?.bookingId)) === C.srv.sonrisa,
      detalle(mismo)
    );
    const c3 = await contexto(uno);
    ok(
      "A2 después de reservar ofertaVigente vuelve a null",
      mismo?.status === 201 && "ofertaVigente" in c3.booking && c3.booking.ofertaVigente === null,
      JSON.stringify(c3.booking.ofertaVigente)
    );
    const callado = await reservar(dos, horasDe(await pedirHoras(dos))[0]);
    ok(
      "A4 sin servicioId reserva como hoy", // [ya pasa]
      callado?.status === 201 && (await servicioDeCita(callado.json?.bookingId)) === C.srv.valoracion,
      detalle(callado)
    );
    const vacio = await reservar(tres, horasDe(await pedirHoras(tres))[0], { servicioId: "  " });
    ok("A4 un servicioId vacío cuenta como ausente", vacio?.status === 201, detalle(vacio));

    // -- El interruptor apagado: nada nuevo (A5) --------------------------------
    const apagar = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
    if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${visto(apagar)}`);
    const [deHoy] = horasDe(await pedirHoras(cuatro));
    const cOff = await contexto(cuatro);
    ok(
      "A5 con el interruptor apagado el contexto no trae ofertaVigente ni especialidad",
      Boolean(cOff.json?.booking) && !("ofertaVigente" in cOff.booking) && !("servicios" in cOff.booking) &&
        !JSON.stringify(cOff.booking).includes("especialidad"),
      `${cOff.status} llaves=${JSON.stringify(Object.keys(cOff.booking))}`
    );
    const ignorado = await reservar(cuatro, deHoy, { servicioId: "srv_cualquiera" });
    ok("A5 con el interruptor apagado servicioId se ignora", ignorado?.status === 201, detalle(ignorado));
  } finally {
    await encenderModo();
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------
// bandeja
// ---------------------------------------------------------------------------

/** Abre una ruta y espera la carga. Nunca `networkidle`: `/api/events` no termina. */
async function visitar(page, ruta) {
  await page.goto(`${BASE}${ruta}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForLoadState("load");
}

async function seccionBandeja() {
  console.log("== bandeja ==");
  await limpiarEstado();
  const page = await sesionDelPropietario().newPage();
  try {
    await visitar(page, "/inbox");
    const boton = page.getByRole("button", { name: /^Sin asignar/ });
    await boton.waitFor({ timeout: 60000 });
    const texto = page.getByText(
      "Conversaciones abiertas sin una persona asignada. Incluye las que atiende la IA; no las finalizadas.",
      { exact: true }
    );
    // El clic se repite: la lista pintada por el servidor puede no responder antes de hidratar.
    const seVe = await until(async () => {
      if (await texto.isVisible()) return true;
      await boton.click({ timeout: 2000 });
      return texto.isVisible();
    }, 20000);
    ok("B1 bajo «Sin asignar» se lee qué muestra", seVe);
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// borrador
// ---------------------------------------------------------------------------

async function seccionBorrador() {
  console.log("== borrador ==");
  await limpiarEstado();
  const cinco = await pacienteNuevo(4);
  // La caja solo existe en una conversación tuya.
  const tomada = await asumir(cinco.conversationId);
  if (tomada.status >= 400) throw new Error(`no se tomó el hilo de ${cinco.telefono}: ${visto(tomada)}`);
  const page = await sesionDelPropietario().newPage();
  try {
    await visitar(page, `/inbox?conversation=${cinco.conversationId}`);
    const caja = page.getByPlaceholder("Escribe una respuesta");
    await caja.waitFor({ timeout: 60000 });
    const texto = `Borrador 077 ${CORRIDA}`;
    // Hasta que React toma el campo, lo escrito no llega al borrador: se repite.
    const guardado = await until(async () => {
      await caja.fill("");
      await caja.fill(texto);
      return page.evaluate(
        ([id, t]) => (localStorage.getItem(`vocero.borrador.responder.${id}`) ?? "").includes(t),
        [cinco.conversationId, texto]
      );
    }, 20000);

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForLoadState("load");
    // Volver a abrirla sola está fuera de alcance: si no quedó abierta, se abre por su nombre.
    if (!(await until(() => caja.isVisible(), 15000))) {
      await page.getByText(`Paciente ${CORRIDA}-4`).first().click();
      await caja.waitFor({ timeout: 30000 });
    }
    const sigue = await until(async () => (await caja.inputValue()) === texto, 10000);
    ok("X6 lo escrito a medias sigue ahí después de recargar", guardado && sigue, `guardado=${guardado} caja=${JSON.stringify(await caja.inputValue())}`);
    await caja.fill("");
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------------------
// sesion
// ---------------------------------------------------------------------------

const TREINTA_DIAS_MS = 30 * 86_400_000;
const UNA_HORA_MS = 3_600_000;

/** Entra por el formulario, como una persona. */
async function entrar(page) {
  if (!page.url().includes("/login")) await visitar(page, "/login");
  await page.getByLabel("Correo").waitFor({ timeout: 60000 });
  // Antes de hidratar, «Entrar» recargaría la página con el formulario vacío: se repite hasta salir de /login.
  const entro = await until(async () => {
    if (!page.url().includes("/login")) return true;
    await page.getByLabel("Correo").fill(PROPIETARIO.email, { timeout: 2000 });
    await page.getByLabel("Contraseña").fill(PROPIETARIO.password, { timeout: 2000 });
    await page.getByRole("button", { name: "Entrar", exact: true }).click({ timeout: 2000 });
    return until(() => !page.url().includes("/login"), 30000);
  }, 60000);
  if (!entro) throw new Error("no se pudo entrar por el formulario");
  await page.waitForLoadState("load");
}

/** La cookie de la sesión de ese navegador. Su valor nunca se imprime. */
async function cookieDe(ctx) {
  const cookie = (await ctx.cookies(BASE)).find((c) => c.name.endsWith("session_token"));
  if (!cookie) throw new Error("el navegador no tiene cookie de sesión");
  return cookie;
}
const tokenDe = async (ctx) => decodeURIComponent((await cookieDe(ctx)).value).split(".")[0];

/** Cuándo vence en la base, en milisegundos; `null` si ya no existe. */
async function venceEnLaBase(token) {
  const [fila] = await sql`SELECT (extract(epoch FROM expires_at) * 1000)::float8 AS ms FROM session WHERE token = ${token}`;
  return fila ? Number(fila.ms) : null;
}
const aDias = (ms, dias) => ms !== null && Math.abs(ms - (Date.now() + dias * 86_400_000)) < UNA_HORA_MS;
const enDias = (ms) => (ms === null ? "sin sesión" : `${((ms - Date.now()) / 86_400_000).toFixed(2)} días`);

async function seccionSesion() {
  console.log("== sesion ==");
  const ctx = await nuevaSesion(77);
  try {
    const page = await ctx.newPage();
    const aviso = page.getByText("Tu sesión expiró, vuelve a iniciar sesión.", { exact: true });
    const algunAviso = page.getByText("Tu sesión expiró");

    await visitar(page, "/login");
    await page.getByLabel("Correo").waitFor({ timeout: 60000 });
    await sleep(1500); // el aviso se decide al hidratar: se le da tiempo de (no) salir
    ok("S4 un navegador que nunca entró no ve el aviso", (await algunAviso.count()) === 0);

    // -- 30 días (S1) -----------------------------------------------------------
    await entrar(page);
    const token = await tokenDe(ctx);
    const deLaCookie = (await cookieDe(ctx)).expires * 1000;
    const deLaBase = await venceEnLaBase(token);
    ok(
      "S1 la cookie y la sesión duran 30 días",
      aDias(deLaCookie, 30) && aDias(deLaBase, 30),
      `cookie=${enDias(deLaCookie)} base=${enDias(deLaBase)}`
    );

    // -- Quién la renueva (S2) --------------------------------------------------
    // Se va a una página sin app: que ninguna petición del navegador la renueve entre medias.
    await page.goto("about:blank");
    await sql`UPDATE session SET expires_at = now() + interval '20 days' WHERE token = ${token}`;
    const lectura = await api("/api/conversations", {}, ctx);
    const trasLeer = await venceEnLaBase(token);
    ok(
      "S2 una lectura del servidor no alarga la sesión",
      lectura.status === 200 && aDias(trasLeer, 20),
      `${lectura.status} base=${enDias(trasLeer)}`
    );
    const esRenovacion = (r) => r.url().endsWith("/api/auth/get-session") && r.request().method() === "GET";
    const renovacion = page.waitForResponse(esRenovacion, { timeout: 60000 }).catch(() => null);
    await visitar(page, "/pipeline");
    const r = await renovacion;
    const galleta = r ? ((await r.allHeaders())["set-cookie"] ?? "") : "";
    const trasCargar = await venceEnLaBase(token);
    const enElNavegador = (await cookieDe(ctx)).expires * 1000;
    ok(
      "S2 al cargar la app el navegador renueva la sesión y recibe la cookie",
      r?.status() === 200 && /session_token=/.test(galleta) && /Max-Age=2592000/i.test(galleta) &&
        aDias(trasCargar, 30) && aDias(enElNavegador, 30),
      `${r ? r.status() : "sin petición"} ${galleta ? "con set-cookie" : "sin set-cookie"} base=${enDias(trasCargar)} cookie=${enDias(enElNavegador)}`
    );

    // -- La sesión ya no vale (S3, X5) ------------------------------------------
    await sql`DELETE FROM session WHERE token = ${token}`;
    await page.reload({ waitUntil: "domcontentloaded" });
    const fuera = await until(() => page.url().includes("/login"), 30000);
    ok(
      "S3 si la sesión ya no vale, la pantalla de inicio lo dice",
      fuera && (await until(() => aviso.isVisible(), 10000)),
      new URL(page.url()).pathname
    );

    await entrar(page);
    await visitar(page, "/pipeline");
    // La app tiene que haber abierto el tiempo real: es quien se entera.
    await sql`DELETE FROM session WHERE token = ${await tokenDe(ctx)}`;
    const t0 = Date.now();
    const sola = await until(() => page.url().includes("/login"), 90000);
    ok(
      "X5 con la sesión vencida la página lleva sola a iniciar sesión (90 s)",
      sola && (await until(() => aviso.isVisible(), 10000)),
      `${new URL(page.url()).pathname} a los ${Math.round((Date.now() - t0) / 1000)} s`
    );

    // -- Cerrar sesión no es que venza (S4) -------------------------------------
    await entrar(page);
    const cuenta = page.getByRole("button", { name: "Tu cuenta" });
    const cerrar = page.getByRole("button", { name: "Cerrar sesión" });
    await cuenta.waitFor({ timeout: 60000 });
    await until(async () => {
      if (await cerrar.isVisible()) return true;
      await cuenta.click({ timeout: 2000 });
      return until(() => cerrar.isVisible(), 1000);
    }, 20000);
    await cerrar.click();
    const salio = await until(() => page.url().includes("/login"), 30000);
    await page.getByLabel("Correo").waitFor({ timeout: 30000 });
    await sleep(1500);
    ok(
      "S4 después de «Cerrar sesión» no hay aviso",
      salio && (await algunAviso.count()) === 0,
      new URL(page.url()).pathname
    );
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------
// conexion
// ---------------------------------------------------------------------------

/** Se inyecta antes que la app: cada conexión del tiempo real queda a mano y sus latidos, contados. */
function vigilarTiempoReal() {
  window.__sse = [];
  window.__pings = 0;
  const Original = window.EventSource;
  window.EventSource = class extends Original {
    constructor(...a) {
      super(...a);
      window.__sse.push(this);
      this.addEventListener("ping", () => window.__pings++);
    }
  };
}

/** El navegador dice que no hay red, sin cortarla: el tiempo real sigue vivo. */
function decirSinRed() {
  Object.defineProperty(navigator, "onLine", { get: () => false, configurable: true });
  window.dispatchEvent(new Event("offline"));
}

async function seccionConexion() {
  console.log("== conexion ==");
  const ctx = await nuevaSesion(78, PROPIETARIO);
  try {
    await ctx.addInitScript(vigilarTiempoReal);
    const page = await ctx.newPage();
    await page.clock.install();
    await visitar(page, "/inbox");
    const banda = page.getByRole("status").filter({ hasText: /Sin internet|Sin conexión en tiempo real/ });
    const reintentar = banda.getByRole("button", { name: "Reintentar ahora" });
    const sinBanda = async () => (await banda.count()) === 0;

    ok(
      "X4 el latido llega a la página como evento ping (35 s)",
      await until(() => page.evaluate(() => window.__pings >= 1), 35000),
      `conexiones=${await page.evaluate(() => window.__sse.length)}`
    );

    // -- La banda con el navegador diciendo «sin red» (X2, X3) ------------------
    await page.evaluate(decirSinRed);
    const salio = await until(async () => (await banda.innerText()).startsWith("Sin internet"), 5000);
    ok("X2 con «Sin internet» la banda trae «Reintentar ahora»", salio && (await reintentar.isVisible()));
    await reintentar.click({ timeout: 5000 }).catch(() => {});
    ok("X2 el botón quita la banda si el tiempo real funciona", salio && (await until(sinBanda, 5000)));

    await page.evaluate(decirSinRed);
    const otraVez = await until(async () => (await banda.count()) === 1, 5000);
    const seFue = await until(sinBanda, 30000);
    const sigueSinRed = await page.evaluate(() => navigator.onLine === false);
    ok(
      "X3 la banda se va sola aunque el navegador siga diciendo que no hay red (30 s)",
      otraVez && seFue && sigueSinRed,
      `apareció=${otraVez} se fue=${seFue} onLine=${!sigueSinRed}`
    );

    // -- El silencio (X4) -------------------------------------------------------
    const antes = await page.evaluate(() => window.__sse.length);
    const relectura = page
      .waitForRequest((r) => r.method() === "GET" && new URL(r.url()).pathname === "/api/conversations", { timeout: 20000 })
      .then(() => true, () => false);
    await page.clock.fastForward(80_000);
    const [otraConexion, releyo] = await Promise.all([
      until(() => page.evaluate((n) => window.__sse.length > n, antes), 20000),
      relectura,
    ]);
    ok(
      "X4 tras 80 s sin señales la página abre otra conexión y relee la lista",
      otraConexion && releyo,
      `conexiones ${antes} → ${await page.evaluate(() => window.__sse.length)} releyó=${releyo}`
    );
    const viva = await until(() => page.evaluate(() => window.__sse.at(-1)?.readyState === 1), 20000);
    ok("X4 la conexión nueva queda abierta y sin banda", viva && (await until(sinBanda, 10000)), `abierta=${viva}`);
  } finally {
    await ctx.close();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  cerebro: seccionCerebro,
  bandeja: seccionBandeja,
  borrador: seccionBorrador,
  sesion: seccionSesion,
  conexion: seccionConexion,
};

/** Las que esperan al servidor sin tocar datos compartidos: corren a la vez, al final. */
const A_LA_VEZ = ["sesion", "conexion"];

async function main() {
  await guardias({ profesionales: true });
  if (!process.env.BOT_API_KEY) {
    console.log("  FAIL falta BOT_API_KEY en el entorno: el cerebro no puede llamar a /api/bot/*");
    process.exit(1);
  }
  const corren = secciones(SECCIONES);
  await prepararBase();
  await prepararCatalogo();
  try {
    for (const nombre of corren.filter((n) => !A_LA_VEZ.includes(n))) await SECCION[nombre]();
    // Casi todo su tiempo es esperar latidos de 25 s, y cada una usa su navegador y su sesión: van juntas.
    const juntas = await Promise.allSettled(corren.filter((n) => A_LA_VEZ.includes(n)).map((n) => SECCION[n]()));
    const caida = juntas.find((j) => j.status === "rejected");
    if (caida) throw caida.reason;
  } finally {
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => resumen())
  .catch((e) => {
    // El registro de llamadas de Playwright trae las cabeceras, cookie incluida: solo el mensaje y dónde fue.
    const donde = String(e?.stack ?? "").split("\n").filter((l) => l.startsWith("    at "));
    console.error([String(e?.message ?? e).split("Call log:")[0].trim(), ...donde].join("\n"));
    process.exit(1);
  });
