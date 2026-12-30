// 075 — Arnés de los guiones E2E de la agenda por profesional (e2e.md § 2).
//
// Lo comparten todos los guiones `scripts/e2e-profesionales*.mjs` (menos el de
// la migración, que no necesita la app): comprobaciones, esperas, sesiones,
// llamadas a la API, el cerebro, el navegador y los ayudantes de pacientes y
// plantillas. Cada pieza se copia de un guion que ya existe y se nombra aquí
// de dónde. Los datos de la clínica de prueba (`prepararBase()` y compañía)
// viven más abajo en este mismo archivo.
//
// Uso (desde un guion):
//   node --env-file=.env.e2e-075 scripts/e2e-profesionales.mjs
// Requiere la app local viva con AGENDA=on, PROFESIONALES=on y los mocks
// (WA_MOCK_ENABLED=true), la base `vocero_075_e2e` migrada y Playwright
// (PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional).
//
// Nunca imprime `BOT_API_KEY`, una cookie ni el contenido del `.env`.
import { chromium } from "playwright";
import postgres from "postgres";

export const BASE = process.env.APP_BASE_URL ?? "http://localhost:3260";
/** Cuenta (WABA) y número que `prepararBase()` conecta contra el wa-mock. */
export const WABA = "WABA-075";
export const PN = "PN-075-1";
/** Contraseña de todas las cuentas de prueba. */
export const CLAVE = "password-075-123";

/** Sufijo de la corrida: siempre 6 cifras (e2e.md regla 3). */
export const CORRIDA = String(Date.now() % 1e6).padStart(6, "0");

// ---------------------------------------------------------------------------
// Comprobaciones (e2e.md regla 2) — de `ok`, `until` y `sleep` de e2e-panel-contacto.mjs
// ---------------------------------------------------------------------------

let failures = 0;
let checks = 0;

/** `ok("<ID> <frase>", cond, extra)`: imprime `  OK  …` o `  FAIL …` y cuenta. */
export function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

/** Una fila que espera una tarea posterior: se imprime y no cuenta. */
export function omitir(etiqueta) {
  console.log(`  SKIP  ${etiqueta}`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Repite `fn` hasta que devuelva algo verdadero o pase `ms`. Un error cuenta como «todavía no». */
export async function until(fn, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    try {
      if (await fn()) return true;
    } catch {
      /* reintenta */
    }
    if (Date.now() - t0 > ms) return false;
    await sleep(250);
  }
}

/** Última línea del guion y salida: distinto de cero si algo falló. */
export function resumen() {
  console.log(`\n(reinicios de next dev durante la corrida: ${reinicios})`);
  console.log(`${checks - failures}/${checks} comprobaciones OK`);
  process.exit(failures ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Reinicios de `next dev`
// ---------------------------------------------------------------------------
//
// `next dev` se reinicia solo al llegar al 80 % de su memoria y corta las
// peticiones en curso (`socket hang up`, `ECONNRESET`). Eso no es un fallo del
// producto: toda petición de esta biblioteca que se corte por la CONEXIÓN (no
// la que recibe una respuesta HTTP, sea cual sea su estado) espera a que
// `/api/health` vuelva a dar 200 (hasta 2 minutos), lo anota y se repite UNA
// sola vez. Riesgo aceptado: una mutación repetida pudo haberse aplicado antes
// del corte; si la segunda vez responde distinto (p. ej. `409`), saldrá como
// una fila en rojo, no como una caída del guion. Un tiempo de espera agotado
// no es un corte de conexión y no se repite.

let reinicios = 0;

/** Cuántas veces esta corrida esperó a que `next dev` volviera. */
export const reiniciosDeNextDev = () => reinicios;

const CORTE_DE_CONEXION = /socket hang up|ECONNRESET|ECONNREFUSED|EPIPE|fetch failed|other side closed|net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|EMPTY_RESPONSE)|Target (page, context or browser )?has been closed/i;

const esCorteDeConexion = (e) =>
  CORTE_DE_CONEXION.test(String(e?.message ?? e)) || CORTE_DE_CONEXION.test(String(e?.cause?.message ?? e?.cause?.code ?? ""));

/**
 * Ejecuta `llamada`; si se corta la conexión, espera a `/api/health` y la repite
 * una vez. `que` es lo que se anota («PUT /api/…»). Otros errores se propagan.
 */
export async function conReintento(llamada, que) {
  try {
    return await llamada();
  } catch (e) {
    if (!esCorteDeConexion(e)) throw e;
    reinicios++;
    console.log(`  (reinicio de next dev: se repite ${que})`);
    const volvio = await until(
      async () => (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(5000) })).status === 200,
      120000
    );
    if (!volvio) throw e;
    return llamada();
  }
}

/**
 * Regla 12: `SECCIONES=a,b` corre solo esas, en el orden del guion; sin la
 * variable corre todas. Una sección que no existe es un `FAIL`.
 */
export function secciones(nombres) {
  const pedidas = (process.env.SECCIONES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (pedidas.length === 0) return [...nombres];
  for (const nombre of pedidas) {
    if (!nombres.includes(nombre)) {
      ok(`la sección ${nombre} existe`, false, `las que hay: ${nombres.join(", ")}`);
    }
  }
  return nombres.filter((n) => pedidas.includes(n));
}

// ---------------------------------------------------------------------------
// Guardias (e2e.md regla 9) — de `local()` de e2e-panel-contacto.mjs
// ---------------------------------------------------------------------------

const local = (url) => {
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** Organizaciones que crean las comprobaciones como control (R6: `org_otra_<corrida>`). */
const PREFIJO_ORG_DE_CONTROL = "org_otra_";

/**
 * Escribe en la base y en los ajustes de WhatsApp: nunca contra una instancia
 * real. `profesionales` es lo que `/api/health` debe decir de la bandera
 * (`true` en casi todos los guiones; el de «sin bandera» exige `false`).
 * Sale con 1 si algo no se cumple, antes de tocar la base.
 */
export async function guardias({ profesionales }) {
  const falla = (mensaje) => {
    console.log(`  FAIL ${mensaje}`);
    process.exit(1);
  };
  if (!local(BASE) || process.env.WA_MOCK_ENABLED !== "true") {
    falla("este guion solo corre contra la app local con mocks");
  }
  const url = process.env.DATABASE_URL ?? "";
  // La URL lleva la clave: nunca se imprime.
  if (!local(url) || !/\/vocero_\d{3}_e2e(\?.*)?$/.test(url)) {
    falla("DATABASE_URL debe ser local y terminar en /vocero_<NNN>_e2e");
  }
  let salud = null;
  try {
    salud = await (await fetch(`${BASE}/api/health`)).json();
  } catch {
    /* se reporta abajo */
  }
  if (salud?.features?.profesionales !== profesionales) {
    falla(
      `/api/health debe decir features.profesionales === ${profesionales}` +
        ` (dice ${JSON.stringify(salud?.features?.profesionales)}); ¿la app está viva y con la bandera correcta?`
    );
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM organization WHERE id NOT LIKE ${PREFIJO_ORG_DE_CONTROL + "%"}`;
  if (n > 1) falla("base compartida: usa una base nueva");
}

// ---------------------------------------------------------------------------
// Base, navegador, sesiones y llamadas
// ---------------------------------------------------------------------------

/** Lo mismo que `sql` de e2e-recordatorios.mjs. La URL de respaldo solo evita que importar falle sin `DATABASE_URL`: `guardias()` la rechaza. */
export const sql = postgres(process.env.DATABASE_URL ?? "postgres://sin-base@127.0.0.1:1/sin_base", {
  max: 1,
  onnotice: () => {},
  connection: { TimeZone: "UTC" },
});

let _navegador = null;
/**
 * `chromium.launch` de e2e-panel-contacto.mjs. Un solo navegador por guion:
 * las llamadas siguientes devuelven el mismo (las sesiones son contextos suyos).
 */
export function navegador() {
  _navegador ??= chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  return _navegador;
}

/** La sesión del propietario; la deja `prepararBase()` y es la que usa `api` si no le dan otra. */
let propietario = null;
export const sesionDelPropietario = () => propietario;
export function usarPropietario(sesion) {
  propietario = sesion;
}

/**
 * Un contexto 1440×900 en `es-CO` con su propia IP de origen (el límite de
 * inicios de sesión es 10 cada 10 min por IP, en memoria). Si se dan
 * `{ email, password, nombre }`, entra con `/api/auth/sign-in/email` y, si
 * falla, se registra; si tampoco puede, lanza (el guion falla).
 */
export async function nuevaSesion(red, credenciales) {
  const contexto = await (await navegador()).newContext({
    viewport: { width: 1440, height: 900 },
    locale: "es-CO",
    extraHTTPHeaders: {
      "x-forwarded-for": `10.${red}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    },
  });
  if (!credenciales) return contexto;
  const { email, password, nombre } = credenciales;
  let r = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } }, contexto);
  if (r.status >= 400) {
    r = await api("/api/auth/sign-up/email", { method: "POST", body: { email, password, name: nombre ?? email } }, contexto);
  }
  if (r.status >= 400) throw new Error(`no se pudo entrar como ${email}: status=${r.status}`);
  return contexto;
}

/**
 * `api` de e2e-recordatorios.mjs, con 60 s de espera (como e2e-panel-contacto.mjs).
 * Sin sesión, la del propietario. Devuelve `{ status, json }`.
 */
export async function api(path, opts = {}, sesion = propietario) {
  if (!sesion) throw new Error("api(): no hay sesión; llama primero a prepararBase() o pasa una");
  return conReintento(() => apiUnaVez(path, opts, sesion), `${opts.method ?? "GET"} ${path}`);
}

async function apiUnaVez(path, opts, sesion) {
  let res;
  try {
    res = await sesion.request.fetch(`${BASE}${path}`, {
      method: opts.method ?? "GET",
      headers: { origin: BASE, "content-type": "application/json", ...opts.headers },
      data: opts.body,
      failOnStatusCode: false,
      timeout: opts.timeout ?? 60000,
    });
  } catch (e) {
    // El error de Playwright trae el registro de la petición, cookie incluida (regla 10): solo su primera línea.
    throw new Error(`${opts.method ?? "GET"} ${path}: ${String(e?.message ?? e).split("\n")[0]}`);
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

/**
 * `cerebro` de e2e-recordatorios.mjs: como `api`, pero sin sesión y con
 * `x-api-key: BOT_API_KEY` (la llave nunca se imprime).
 */
export async function cerebro(path, opts = {}) {
  return conReintento(() => cerebroUnaVez(path, opts), `${opts.method ?? "GET"} ${path}`);
}

async function cerebroUnaVez(path, opts) {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json", "x-api-key": process.env.BOT_API_KEY ?? "", ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: AbortSignal.timeout(60000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status, json };
}

/** El elemento con ese `nombre` (o `name`) o falla con «no está <nombre>». */
export function elegir(lista, nombre) {
  const elemento = (lista ?? []).find((x) => (x.nombre ?? x.name) === nombre);
  if (!elemento) throw new Error(`no está ${nombre}`);
  return elemento;
}

// ---------------------------------------------------------------------------
// Pacientes, chats y plantillas
// ---------------------------------------------------------------------------

/**
 * `pacienteNuevo` de e2e-recordatorios.mjs: un contacto nuevo escribe por el
 * wa-mock desde `57300${CORRIDA}${n}` (12 dígitos, `n` de 0 a 9) y se espera
 * su conversación. No toma el hilo: para eso, `asumir`.
 */
export async function pacienteNuevo(n) {
  if (!Number.isInteger(n) || n < 0 || n > 9) throw new Error(`pacienteNuevo(${n}): n va de 0 a 9`);
  const telefono = `57300${CORRIDA}${n}`;
  const texto = `Hola, una cita por favor (${CORRIDA}.${n})`;
  // `next dev` suelta las rutas que lleva más de ~25 s sin usar y las compila otra vez al pedirlas: este mensaje
  // compila el mock y, dentro, el webhook (medido: 41 s + 31 s con la máquina cargada). 60 s no alcanzan.
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    timeout: 180000,
    body: {
      phoneNumberId: PN,
      from: telefono,
      name: `Paciente ${CORRIDA}-${n}`,
      text: texto,
      waMessageId: `wamid.e2e.075.${telefono}`,
    },
  });
  let hilo = null;
  const llego = await until(async () => {
    hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.phone === telefono) ?? null;
    if (!hilo) return false;
    return ((await api(`/api/conversations/${hilo.id}/messages`)).json?.messages ?? []).some((m) => m.text === texto);
  });
  if (!llego) throw new Error(`no entró el mensaje de ${telefono}`);
  return { contactId: hilo.contact.id, conversationId: hilo.id, telefono };
}

/**
 * `asumir` de e2e-calendario.mjs: tomar el hilo choca con el reparto en
 * segundo plano (`version_obsoleta`), así que se relee y se repite (8 veces).
 * Devuelve la última respuesta.
 */
export async function asumir(conversationId, sesion = propietario) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations", {}, sesion)).json?.conversations ?? []).find((c) => c.id === conversationId);
    r = await api(
      `/api/conversations/${conversationId}/trabajo`,
      { method: "POST", body: { accion: "asumir", version: hilo?.trabajo?.version ?? 0 } },
      sesion
    );
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}

let resoluciones = 0;

/**
 * `crearPlantilla` de e2e-recordatorios.mjs: crea `${nombre}_${CORRIDA}`
 * (queda pendiente de Meta). Devuelve `{ id, name }` con el nombre completo.
 */
export async function crearPlantilla(nombre, cuerpo) {
  const name = `${nombre}_${CORRIDA}`;
  const r = await api("/api/templates", {
    method: "POST",
    body: { name, language: "es", category: "UTILITY", body: cuerpo },
  });
  if (r.status !== 201) throw new Error(`no se creó la plantilla ${name}: ${r.status} ${JSON.stringify(r.json?.error)}`);
  return { id: r.json.template.id, name };
}

/**
 * `resolverPlantilla` de e2e-recordatorios.mjs, con `APPROVED`: Meta (el
 * wa-mock) la resuelve por su webhook; devuelve si ya quedó aprobada. Acepta
 * el nombre completo o el que se le dio a `crearPlantilla`.
 */
export async function aprobar(nombre) {
  const name = nombre.endsWith(`_${CORRIDA}`) ? nombre : `${nombre}_${CORRIDA}`;
  // El CRM descarta un cuerpo de webhook repetido, y aprobar dos veces la misma
  // plantilla lo repite: el motivo hace que cada resolución sea un evento distinto.
  const reason = `075 ${CORRIDA}.${++resoluciones}`;
  await api("/api/dev/wa-mock/template-status", {
    method: "POST",
    body: { wabaId: WABA, name, language: "es", event: "APPROVED", reason },
  });
  return until(async () =>
    ((await api("/api/templates")).json?.templates ?? []).some((t) => t.name === name && t.status === "approved")
  );
}

/** Lo que el CRM le ha mandado a WhatsApp: `GET /api/dev/wa-mock/outbox`. */
export async function outbox() {
  return (await api("/api/dev/wa-mock/outbox")).json?.outbox ?? [];
}

// ---------------------------------------------------------------------------
// Cuentas del equipo
// ---------------------------------------------------------------------------

/** Alias legibles de los roles del equipo. */
const ROL_DEL_EQUIPO = { operador: "member" };

/**
 * `crearOperador` de e2e-recordatorios.mjs: `POST /api/settings/team` como
 * propietario; si la cuenta ya existe (se mira antes en `GET /api/settings/team`
 * o responde `409`), solo inicia sesión. El `POST`
 * responde `{ ok: true }`: el `memberId` sale de `GET /api/settings/team`
 * (`members`, por `email`). `rol` es el del equipo (`supervisor`, `member`,
 * `profesional`…; «operador» vale por `member`). Devuelve `{ sesion, memberId }`.
 */
export async function cuentaDeEquipo(email, rol, sedeIds) {
  const nombre = email.split("@")[0] ?? email;
  const buscar = async () => ((await api("/api/settings/team")).json?.members ?? []).find((m) => m.email === email)?.id ?? null;
  // Si la cuenta ya existe no se vuelve a pedir el alta: el servidor da de alta
  // con el registro interno, que cuenta cada intento (también el que choca por
  // duplicado) en el límite de 10 cada 10 minutos de una sola IP («local»).
  // Pedirla cada corrida agotaba el límite a la sexta corrida seguida.
  let memberId = await buscar();
  if (!memberId) {
    const alta = await api("/api/settings/team", {
      method: "POST",
      body: { email, password: CLAVE, nombre, apellido: "Prueba", role: ROL_DEL_EQUIPO[rol] ?? rol, sedeIds },
    });
    if (alta.status >= 400 && alta.status !== 409) {
      throw new Error(`no se creó la cuenta ${email}: ${alta.status} ${JSON.stringify(alta.json?.error)}`);
    }
    memberId = await buscar();
  }
  if (!memberId) throw new Error(`la cuenta ${email} no aparece en el equipo`);
  const sesion = await nuevaSesion(75, { email, password: CLAVE, nombre });
  return { sesion, memberId };
}

// ---------------------------------------------------------------------------
// La clínica de prueba (e2e.md § 3; los mismos datos de quickstart § 2)
// ---------------------------------------------------------------------------
//
// Cada `preparar*` es idempotente: busca por nombre, crea lo que falta y, con
// `PATCH`, deja lo que existe con los valores de esta tabla. Así la segunda
// corrida parte del mismo sitio que la primera.

export const PROPIETARIO = { email: "propietario075@prueba.test", password: CLAVE, nombre: "Propietario 075" };

/** Los valores de quickstart § 2, con la clave corta con que `C` guarda cada id. */
export const DATOS = {
  sedes: {
    poblado: { nombre: "Poblado", direccion: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/prueba-poblado" },
    laureles: { nombre: "Laureles", direccion: "Cq 73 # 39-20, Medellín", mapsUrl: "https://maps.app.goo.gl/prueba-laureles" },
  },
  especialidades: {
    general: "Odontología general",
    endodoncia: "Endodoncia",
    sonrisa: "Diseño de sonrisa",
    ortodoncia: "Ortodoncia",
  },
  profesionales: {
    ruiz: { nombre: "Dra. Ruiz", orden: 1, especialidades: ["general", "sonrisa"] },
    gomez: { nombre: "Dr. Gómez", orden: 2, especialidades: ["endodoncia", "sonrisa"] },
    perez: { nombre: "Dra. Pérez", orden: 3, especialidades: ["ortodoncia"] },
  },
  salas: {
    c1: { nombre: "Consultorio 1", sede: "poblado", orden: 1, equipamiento: [], limpiezaMinutos: null },
    c2: { nombre: "Consultorio 2", sede: "poblado", orden: 2, equipamiento: [], limpiezaMinutos: null },
    l1: { nombre: "Consultorio L1", sede: "laureles", orden: 3, equipamiento: ["Rayos X panorámico"], limpiezaMinutos: 5 },
  },
  // La Valoración va primero: es la que queda por defecto.
  servicios: {
    valoracion: {
      nombre: "Valoración", duracionMinutos: 30, especialidad: null, equipamientoRequerido: null,
      agendablePorAgente: true, predeterminado: true, orden: 1,
      descripcion: "Primera visita o cuando no está claro qué necesita.",
    },
    sonrisa: {
      nombre: "Diseño de sonrisa", duracionMinutos: 60, especialidad: "sonrisa", equipamientoRequerido: null,
      agendablePorAgente: true, predeterminado: false, orden: 2, descripcion: null,
    },
    ortodoncia: {
      nombre: "Ortodoncia", duracionMinutos: 60, especialidad: "ortodoncia", equipamientoRequerido: null,
      agendablePorAgente: true, predeterminado: false, orden: 3, descripcion: null,
    },
    endodoncia: {
      nombre: "Endodoncia", duracionMinutos: 90, especialidad: "endodoncia", equipamientoRequerido: null,
      agendablePorAgente: false, predeterminado: false, orden: 4, descripcion: null,
    },
    radiografia: {
      nombre: "Radiografía", duracionMinutos: 15, especialidad: null, equipamientoRequerido: "Rayos X panorámico",
      agendablePorAgente: true, predeterminado: false, orden: 5, descripcion: null,
    },
  },
};

/** Las palabras «Clínica» (plan § 11). */
const VOCABULARIO_CLINICA = {
  profesional: { uno: "Doctor", varios: "Doctores" },
  sala: { uno: "Consultorio", varios: "Consultorios" },
  servicio: { uno: "Tipo de cita", varios: "Tipos de cita" },
};

/**
 * Los ids que dejan los `preparar*`: `C.sedes.poblado`, `C.esp.sonrisa`,
 * `C.prof.ruiz`, `C.salas.c1`, `C.srv.valoracion`… (las claves son las de
 * `DATOS`). `C.organizationId` es la organización del propietario.
 */
export const C = { organizationId: null, sedes: {}, esp: {}, prof: {}, salas: {}, srv: {} };

/** Lanza si la respuesta no es una de las esperadas: una base mal preparada invalida todo el guion. */
function exigir(r, estados, que) {
  if (!estados.includes(r.status)) {
    throw new Error(`${que}: status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
  }
  return r;
}

/**
 * Propietario (registro o entrada), mock de WhatsApp conectado, agenda del
 * negocio y las dos sedes. Va primero: deja la sesión que `api` usa por defecto.
 */
export async function prepararBase() {
  usarPropietario(await nuevaSesion(75, PROPIETARIO));
  const [fila] = await sql`SELECT m.organization_id AS id FROM member m JOIN "user" u ON u.id = m.user_id
    WHERE u.email = ${PROPIETARIO.email} ORDER BY m.created_at LIMIT 1`;
  if (!fila) throw new Error("el propietario no tiene organización");
  C.organizationId = fila.id;

  // Vaciar el mock va ANTES de conectar: reinicia todo su estado, no solo el outbox.
  exigir(await api("/api/dev/wa-mock/outbox", { method: "DELETE" }), [200], "no se vació el wa-mock");
  exigir(
    await api("/api/settings/whatsapp", { method: "PUT", body: { wabaId: WABA, phoneNumberId: PN, token: "tok-075" } }),
    [200], "no se conectó WhatsApp"
  );
  exigir(
    await api("/api/calendar/settings", {
      method: "PUT",
      body: {
        timezone: "America/Bogota",
        weeklyHours: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat"].map((d) => [d, [{ start: "08:00", end: "18:00" }]])),
        slotMinutes: 30,
        bufferMinutes: 10,
        minNoticeHours: 0,
        maxDaysAhead: 14,
        connector: "enlace-fijo",
        meetingLink: "https://meet.ejemplo.test/075",
      },
    }),
    [200], "no se guardó la agenda del negocio"
  );

  const listarSedes = async () => exigir(await api("/api/settings/sedes"), [200], "no se listaron las sedes").json?.sedes ?? [];
  let sedes = await listarSedes();
  // La predeterminada se llama Poblado (si ya hay una con ese nombre, esa).
  const poblado = sedes.find((s) => s.nombre === DATOS.sedes.poblado.nombre) ?? sedes.find((s) => s.predeterminada);
  if (!poblado) throw new Error("no hay sede predeterminada");
  exigir(await api(`/api/settings/sedes/${poblado.id}`, { method: "PATCH", body: DATOS.sedes.poblado }), [200], "no se editó Poblado");
  if (!sedes.some((s) => s.nombre === DATOS.sedes.laureles.nombre)) {
    exigir(await api("/api/settings/sedes", { method: "POST", body: { nombre: DATOS.sedes.laureles.nombre } }), [200, 201], "no se creó Laureles");
    sedes = await listarSedes();
  }
  const laureles = sedes.find((s) => s.nombre === DATOS.sedes.laureles.nombre);
  if (!laureles) throw new Error("Laureles no aparece tras crearla");
  exigir(await api(`/api/settings/sedes/${laureles.id}`, { method: "PATCH", body: DATOS.sedes.laureles }), [200], "no se editó Laureles");
  C.sedes = { poblado: poblado.id, laureles: laureles.id };
}

/** Vocabulario «Clínica», especialidades, doctores, consultorios y tipos de cita. */
export async function prepararCatalogo() {
  if (!C.sedes.poblado) throw new Error("prepararCatalogo(): llama primero a prepararBase()");
  exigir(
    await api("/api/settings/vocabulario", { method: "PUT", body: { vocabulario: VOCABULARIO_CLINICA } }),
    [200], "no se guardó el vocabulario"
  );

  // Especialidades
  const listarEsp = async () =>
    exigir(await api("/api/agenda/especialidades"), [200], "no se listaron las especialidades").json?.especialidades ?? [];
  let especialidades = await listarEsp();
  for (const [clave, nombre] of Object.entries(DATOS.especialidades)) {
    if (!especialidades.some((e) => e.nombre === nombre)) {
      exigir(await api("/api/agenda/especialidades", { method: "POST", body: { nombre } }), [201, 409], `no se creó ${nombre}`);
      especialidades = await listarEsp();
    }
    C.esp[clave] = elegir(especialidades, nombre).id;
  }

  // Doctores (con los inactivos: se vuelven a activar)
  const profesionales = exigir(await api("/api/agenda/profesionales?todos=1"), [200], "no se listaron los doctores").json?.profesionales ?? [];
  for (const [clave, d] of Object.entries(DATOS.profesionales)) {
    const cuerpo = { especialidadIds: d.especialidades.map((e) => C.esp[e]), orden: d.orden };
    const existente = profesionales.find((p) => p.nombre === d.nombre);
    if (existente) {
      exigir(
        await api(`/api/agenda/profesionales/${existente.id}`, { method: "PATCH", body: { ...cuerpo, activo: true } }),
        [200], `no se dejó a ${d.nombre} como en la tabla`
      );
      C.prof[clave] = existente.id;
    } else {
      const r = exigir(await api("/api/agenda/profesionales", { method: "POST", body: { nombre: d.nombre, ...cuerpo } }), [201], `no se creó a ${d.nombre}`);
      C.prof[clave] = r.json.profesional.id;
    }
  }

  // Consultorios
  const salas = exigir(await api("/api/agenda/salas?todas=1"), [200], "no se listaron los consultorios").json?.salas ?? [];
  for (const [clave, s] of Object.entries(DATOS.salas)) {
    const sedeId = C.sedes[s.sede];
    const cuerpo = { orden: s.orden, equipamiento: s.equipamiento, limpiezaMinutos: s.limpiezaMinutos };
    const existente = salas.find((x) => x.nombre === s.nombre && x.sedeId === sedeId);
    if (existente) {
      exigir(await api(`/api/agenda/salas/${existente.id}`, { method: "PATCH", body: { ...cuerpo, activa: true } }), [200], `no se dejó ${s.nombre} como en la tabla`);
      C.salas[clave] = existente.id;
    } else {
      const r = exigir(await api("/api/agenda/salas", { method: "POST", body: { sedeId, nombre: s.nombre, ...cuerpo } }), [201], `no se creó ${s.nombre}`);
      C.salas[clave] = r.json.sala.id;
    }
  }

  // Tipos de cita
  const servicios = exigir(await api("/api/agenda/servicios?todos=1"), [200], "no se listaron los tipos de cita").json?.servicios ?? [];
  for (const [clave, s] of Object.entries(DATOS.servicios)) {
    const cuerpo = {
      descripcion: s.descripcion,
      duracionMinutos: s.duracionMinutos,
      especialidadId: s.especialidad ? C.esp[s.especialidad] : null,
      equipamientoRequerido: s.equipamientoRequerido,
      agendablePorAgente: s.agendablePorAgente,
      orden: s.orden,
      // Solo la Valoración se marca: marcarla desmarca a la que lo tuviera.
      ...(s.predeterminado ? { predeterminado: true } : {}),
    };
    const existente = servicios.find((x) => x.nombre === s.nombre);
    if (existente) {
      exigir(await api(`/api/agenda/servicios/${existente.id}`, { method: "PATCH", body: { ...cuerpo, activo: true } }), [200], `no se dejó ${s.nombre} como en la tabla`);
      C.srv[clave] = existente.id;
    } else {
      const r = exigir(await api("/api/agenda/servicios", { method: "POST", body: { nombre: s.nombre, ...cuerpo } }), [201], `no se creó ${s.nombre}`);
      C.srv[clave] = r.json.servicio.id;
    }
  }
}

/** El horario de los tres doctores (quickstart § 2): `PUT …/franjas` de cada uno. */
export async function prepararHorarios() {
  if (!C.prof.ruiz) throw new Error("prepararHorarios(): llama primero a prepararCatalogo()");
  const franja = (dia, inicio, fin, sede, servicioIds = null) => ({ dia, inicio, fin, sedeId: C.sedes[sede], servicioIds });
  const horarios = {
    // Lun–Vie 08:00–12:00 y 14:00–18:00, Poblado.
    ruiz: ["mon", "tue", "wed", "thu", "fri"].flatMap((d) => [
      franja(d, "08:00", "12:00", "poblado"),
      franja(d, "14:00", "18:00", "poblado"),
    ]),
    gomez: [
      // Lun, Mié, Vie 08:00–13:00 Poblado.
      ...["mon", "wed", "fri"].map((d) => franja(d, "08:00", "13:00", "poblado")),
      // Mar 09:00–17:00 Laureles; Jue lo mismo, pero solo Endodoncia.
      franja("tue", "09:00", "17:00", "laureles"),
      franja("thu", "09:00", "17:00", "laureles", [C.srv.endodoncia]),
    ],
    // Sáb 08:00–12:00, Poblado.
    perez: [franja("sat", "08:00", "12:00", "poblado")],
  };
  for (const [clave, franjas] of Object.entries(horarios)) {
    exigir(
      await api(`/api/agenda/profesionales/${C.prof[clave]}/franjas`, { method: "PUT", body: { franjas } }),
      [200], `no se dejó el horario de ${DATOS.profesionales[clave].nombre}`
    );
  }
}

/** Enciende «Agendar por doctor», con la regla del orden y los avisos automáticos apagados. */
export async function encenderModo() {
  return exigir(
    await api("/api/calendar/settings", {
      method: "PUT",
      body: { agendarPorProfesional: true, reglaProfesional: "orden", avisosAutomaticos: false },
    }),
    [200], "no se encendió Agendar por doctor"
  );
}

/**
 * Deja el estado de cada sección como al empezar, por SQL y **solo** en la
 * organización del propietario: solicitudes `pendiente` → `retirada`,
 * pendientes abiertos → `resuelto`, citas y bloqueos que aún no terminan
 * `agendada` → `cancelada`, `contact.profesional_habitual_id` → `null`; borra
 * las fechas sueltas, sus series y los festivos (078); después
 * `prepararCatalogo()` (vuelve a activar lo desactivado) y, si existe la ruta,
 * `prepararHorarios()`.
 */
export async function limpiarEstado() {
  const org = C.organizationId;
  if (!org) throw new Error("limpiarEstado(): llama primero a prepararBase()");
  await sql`UPDATE solicitud_cambio SET estado = 'retirada', resuelta_at = now()
    WHERE organization_id = ${org} AND estado = 'pendiente'`;
  await sql`UPDATE pendiente_agenda SET estado = 'resuelto', resuelto_at = now()
    WHERE organization_id = ${org} AND estado = 'abierto'`;
  // Una ausencia puede haber empezado ya y durar días: se mira cuándo TERMINA.
  await sql`UPDATE booking SET status = 'cancelada'
    WHERE organization_id = ${org} AND status = 'agendada'
      AND scheduled_at + make_interval(mins => duration_minutes) > now()`;
  await sql`UPDATE contact SET profesional_habitual_id = NULL
    WHERE organization_id = ${org} AND profesional_habitual_id IS NOT NULL`;
  // 078 — Antes que los horarios: uno semanal que se cruza con una fecha suelta se rechaza.
  await sql`DELETE FROM franja_fecha WHERE organization_id = ${org}`;
  await sql`UPDATE booking SET serie_fecha_id = NULL WHERE organization_id = ${org} AND serie_fecha_id IS NOT NULL`;
  await sql`DELETE FROM serie_fecha WHERE organization_id = ${org}`;
  await sql`DELETE FROM festivo WHERE organization_id = ${org}`;
  await prepararCatalogo();
  if ((await api(`/api/agenda/profesionales/${C.prof.ruiz}/franjas`)).status === 200) await prepararHorarios();
}
