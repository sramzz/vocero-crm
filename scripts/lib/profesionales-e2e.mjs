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
  console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
  process.exit(failures ? 1 : 0);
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
  if (!local(url) || !/\/vocero_075_e2e(\?.*)?$/.test(url)) {
    falla("DATABASE_URL debe ser local y terminar en /vocero_075_e2e");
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
  const res = await sesion.request.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { origin: BASE, "content-type": "application/json", ...opts.headers },
    data: opts.body,
    failOnStatusCode: false,
    timeout: 60000,
  });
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
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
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
 * propietario; si la cuenta ya existe (`409`), solo inicia sesión. El `POST`
 * responde `{ ok: true }`: el `memberId` sale de `GET /api/settings/team`
 * (`members`, por `email`). `rol` es el del equipo (`supervisor`, `member`,
 * `profesional`…; «operador» vale por `member`). Devuelve `{ sesion, memberId }`.
 */
export async function cuentaDeEquipo(email, rol, sedeIds) {
  const nombre = email.split("@")[0] ?? email;
  const alta = await api("/api/settings/team", {
    method: "POST",
    body: { email, password: CLAVE, nombre, apellido: "Prueba", role: ROL_DEL_EQUIPO[rol] ?? rol, sedeIds },
  });
  if (alta.status >= 400 && alta.status !== 409) {
    throw new Error(`no se creó la cuenta ${email}: ${alta.status} ${JSON.stringify(alta.json?.error)}`);
  }
  const memberId = ((await api("/api/settings/team")).json?.members ?? []).find((m) => m.email === email)?.id ?? null;
  if (!memberId) throw new Error(`la cuenta ${email} no aparece en el equipo`);
  const sesion = await nuevaSesion(75, { email, password: CLAVE, nombre });
  return { sesion, memberId };
}
