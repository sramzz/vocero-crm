/**
 * Self-test E2E de comportamiento — 076: el banco de imágenes, por API (sin navegador).
 * Guion: tests/e2e/us-banco-imagenes.md · plan § 12.2
 *
 * Hace de cerebro (con la llave de `/api/bot/*`) y de propietario (con sesión) y comprueba que:
 *  - el banco (álbumes e imágenes: crear, subir, pie, orden, pausar, borrar) cumple sus reglas,
 *    sus límites y sus errores (B, R3, R6);
 *  - el perfil del cerebro trae el bloque `imagenes` solo cuando debe (E5, N1, R2.2);
 *  - `POST /api/bot/images` envía por WhatsApp en orden, con su pie, sin repetir y con el tope
 *    de 10 cada 24 h (E1–E4, N2.1, N2.2, B4.2, B5.2, B6.1);
 *  - las guardas (hilo tomado, ventana cerrada, canal sin adjuntos, conversación de prueba) y los
 *    fallos (archivo perdido, Meta colgado) responden como dice el contrato (E6, N2.3, N2.4);
 *  - una organización no ve ni toca lo de otra (R5).
 *
 * Uso: node --env-file=.env.e2e-076 scripts/e2e-banco-imagenes.mjs
 * Requiere: app local viva con WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL → wa-mock, BOT_API_KEY,
 * MEDIA_DIR y una BD local migrada. Se puede repetir sobre la misma base.
 */
import { existsSync, mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { request } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const PN = "PN-076-BANCO";
const RUN = Date.now().toString(36);
const D = String(Date.now() % 100000).padStart(5, "0");
/** Un teléfono por persona y por corrida (12 dígitos, Colombia): ninguna corrida hereda los envíos de otra. */
const tel = (n) => `57300${D}${String(n).padStart(2, "0")}`;
const MENSAJE = "Meta no respondió a tiempo. Pudo haber salido: revisa la conversación antes de reenviar.";
// El PNG de 1×1 (70 bytes) que ya usa el quickstart.
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG = Buffer.from(PNG_B64, "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(4)]);
const HTML = Buffer.from("<html><script>alert(1)</script></html>");
/** 5 MB + 1 byte que empieza como PNG: falla por tamaño, no por formato. */
const GRANDE = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(5 * 1024 * 1024 + 1 - 8)]);

// Guarda las credenciales del canal, vacía el mock y escribe en la base: nunca contra una instancia real.
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (!local(BASE) || process.env.WA_MOCK_ENABLED !== "true" || !local(process.env.DATABASE_URL ?? "http://sin-base")) {
  console.log("  FAIL este guion solo corre contra una app y una base locales con WA_MOCK_ENABLED=true");
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) {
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

const req = await request.newContext({
  extraHTTPHeaders: { "x-forwarded-for": `10.76.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
});

/** Como `api` de e2e-meta-lenta (60 s de espera; JSON). */
async function api(path, opts = {}) {
  const res = await req.fetch(`${BASE}${path}`, {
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

/** Sube bytes crudos a un álbum. */
async function subir(albumId, bytes, { tipo = "image/png", autorizo = true } = {}) {
  const res = await req.fetch(
    `${BASE}/api/agent/imagenes/albumes/${albumId}/imagenes${autorizo ? "?autorizo=1" : ""}`,
    {
      method: "POST",
      headers: { origin: BASE, "content-type": tipo },
      data: bytes,
      failOnStatusCode: false,
      timeout: 60000,
    },
  );
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

/** Lo que hace un cerebro: con la llave, sin sesión. */
async function bot(ruta, cuerpo, { llave = BOT_KEY } = {}) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}${ruta}`, {
    method: cuerpo === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(llave ? { "x-api-key": llave } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(60000),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, ms: Date.now() - t0 };
}
const enviarImagenes = (conversationId, albumId, cantidad) =>
  bot("/api/bot/images", { conversationId, albumId, ...(cantidad === undefined ? {} : { cantidad }) });
const albumes = async () => (await api("/api/agent/imagenes")).json?.albumes ?? [];
/** Las imágenes que salieron hacia un teléfono, en orden. */
const imagenesA = async (telefono) =>
  ((await api("/api/dev/wa-mock/outbox")).json?.outbox ?? []).filter((m) => m.type === "image" && m.to === telefono);
const subidas = async () => (await api("/api/dev/wa-mock/outbox")).json?.uploads ?? [];
/** Escribe por el wa-mock y devuelve la conversación (por el nombre del contacto). */
async function conversacionDe(nombre, telefono) {
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from: telefono, name: nombre, text: `hola ${RUN}` },
  });
  let conv = null;
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.name === nombre) ?? null;
    return conv;
  });
  return conv;
}
const mensajesDe = async (conversationId) =>
  (await api(`/api/conversations/${conversationId}/messages`)).json?.messages ?? [];
const sinEnlaces = (valor) => !/https?:|\/api\/|dev-media|data:/.test(JSON.stringify(valor ?? null));

/** Tomar el hilo choca con el reparto en segundo plano (`version_obsoleta`): se relee y se repite. */
async function asumir(conversationId) {
  let r;
  for (let intento = 0; intento < 8; intento++) {
    const hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
    r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "asumir", version: hilo?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  return r;
}

/** Si un hilo quedó tomado (IA en pausa), el envío del cerebro contestaría `ai_paused`: se devuelve a la IA. */
async function devolverALaIA(conversationId) {
  const hilo = async () =>
    ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.id === conversationId);
  for (let intento = 0; intento < 8; intento++) {
    const actual = await hilo();
    if (actual && actual.aiEnabled && !actual.handoffAt) return true;
    const r = await api(`/api/conversations/${conversationId}/trabajo`, {
      method: "POST",
      body: { accion: "devolver_ia", version: actual?.trabajo?.version ?? 0 },
    });
    if (r.status !== 409) break;
    await sleep(300);
  }
  const final = await hilo();
  return Boolean(final?.aiEnabled && !final?.handoffAt);
}

const colgar = (ids) => api("/api/dev/wa-mock/revisar", { method: "POST", body: { colgadas: ids } });

const A = {
  nombre: "Diseño de sonrisa",
  cuando: "Cuando pregunten por resultados o por el antes y después",
  pies: ["Caso 1", "Caso 2", "Caso 3", null],
};
const L = { nombre: "La clínica", cuando: null, pies: ["Recepción"] };
const O = { nombre: "Ortodoncia", cuando: null, pies: [] };
const M = { nombre: "Muchas", cuando: null, pies: ["M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8", "M9", "M10"] };
const P = { ana: 1, beto: 2, carla: 3, dora: 4, eva: 5, fede: 6, gabi: 7, hugo: 8 };
const nombreDe = (clave) => `${clave[0].toUpperCase()}${clave.slice(1)} 076 ${RUN}`;

/** Lo que el guion cambia fuera de lo suyo (el canal de Fede, `is_test` de Eva): el `finally` lo deshace si algo lanza. */
let fedeCambiada = null;
let evaCambiada = null;
/** Los archivos que el guion escribió a mano en `MEDIA_DIR` (sección 6): el `finally` los quita. */
const archivosAjenos = [];

try {
  console.log("== 076: el banco de imágenes por API ==");

  // Preparación (plan § 12.1).
  // 1. Entrar.
  const credenciales = { email: "e2e@vocero.test", password: "password-e2e-123" };
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { ...credenciales, name: "Operador E2E" },
  });
  if (su.status >= 400) su = await api("/api/auth/sign-in/email", { method: "POST", body: credenciales });
  ok("registro o login del propietario", su.status < 400, `status=${su.status}`);

  // 2. El wa-mock sin números colgados.
  ok("el wa-mock no tiene números colgados al empezar", (await colgar([])).status === 200);

  // 3. WhatsApp contra el wa-mock.
  const wa = await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-076-BANCO", phoneNumberId: PN, token: "tok-076-banco" },
  });
  ok("WhatsApp conectado contra el wa-mock", wa.status === 200, `status=${wa.status}`);

  // 4. El perfil del agente existe y el interruptor queda apagado (el guion hace de cerebro).
  const preset0 = await api("/api/agent/profile/preset", { method: "POST", body: { role: "calificador" } });
  const apagado = await api("/api/agent/profile", { method: "PUT", body: { enabled: false } });
  ok(
    "el perfil del agente existe y el interruptor queda apagado",
    preset0.status === 200 && apagado.status === 200,
    `preset=${preset0.status} put=${apagado.status}`,
  );

  // 5. Sin restos de corridas anteriores.
  for (const a of await albumes()) await api(`/api/agent/imagenes/albumes/${a.id}`, { method: "DELETE" });
  await sql`DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`;
  ok("no quedan álbumes de una corrida anterior", (await albumes()).length === 0);

  // ------------------------------------------------------------------------------------------
  // 1 · El banco por API [B1–B6, R2.1, R3, R6]
  console.log("\n-- 1 · El banco por API --");
  const crear = (cuerpo) => api("/api/agent/imagenes/albumes", { method: "POST", body: cuerpo });
  const borrarAlbum = (id) => api(`/api/agent/imagenes/albumes/${id}`, { method: "DELETE" });
  const albumDe = async (id) => (await albumes()).find((a) => a.id === id);

  // 1. Crear.
  const rA = await crear({ nombre: A.nombre, cuando: A.cuando });
  const albA = rA.json?.album;
  ok(
    "B1.1 crear un álbum con nombre y «Cuándo enviarlas» → 201",
    rA.status === 201 &&
      albA?.nombre === A.nombre &&
      albA?.cuando === A.cuando &&
      albA?.activo === true &&
      albA?.imagenes?.length === 0,
    `status=${rA.status} ${JSON.stringify(rA.json)}`,
  );
  const rL = await crear({ nombre: L.nombre });
  const rO = await crear({ nombre: O.nombre });
  const rM = await crear({ nombre: M.nombre });
  const albL = rL.json?.album;
  const albO = rO.json?.album;
  const albM = rM.json?.album;
  ok(
    "B1.1 se crean los demás álbumes de prueba",
    rL.status === 201 && rO.status === 201 && rM.status === 201,
    `L=${rL.status} O=${rO.status} M=${rM.status}`,
  );

  // 2. Validaciones y recorte.
  const r61 = await crear({ nombre: "x".repeat(61) });
  const r301 = await crear({ nombre: "Largo", cuando: "x".repeat(301) });
  ok(
    "B1.1 un nombre de 61 caracteres o un «Cuándo» de 301 → 422",
    r61.status === 422 && r61.json?.error?.code === "invalid_body" && r301.status === 422 && r301.json?.error?.code === "invalid_body",
    `61=${r61.status} 301=${r301.status}`,
  );
  const rEsp = await crear({ nombre: "  Espacios  ", cuando: "   " });
  ok(
    "B1.1 los textos se recortan y un «Cuándo» vacío se guarda como null",
    rEsp.status === 201 && rEsp.json?.album?.nombre === "Espacios" && rEsp.json?.album?.cuando === null,
    JSON.stringify(rEsp.json),
  );
  if (rEsp.json?.album?.id) await borrarAlbum(rEsp.json.album.id);

  // 3. Nombres repetidos (sin acentos: en un Postgres de locale `C`, `lower('DISEÑO')` deja la Ñ).
  const rDup = await crear({ nombre: "diseño DE sonrisa" });
  ok(
    "B1.2 el mismo nombre con otra capitalización → 409 duplicado",
    rDup.status === 409 && rDup.json?.error?.code === "duplicado",
    `status=${rDup.status} ${JSON.stringify(rDup.json)}`,
  );
  const rRen = await api(`/api/agent/imagenes/albumes/${albL?.id}`, {
    method: "PATCH",
    body: { nombre: "diseño de SONRISA" },
  });
  ok(
    "B1.2 renombrar a un nombre ya usado → 409 duplicado",
    rRen.status === 409 && rRen.json?.error?.code === "duplicado",
    `status=${rRen.status} ${JSON.stringify(rRen.json)}`,
  );

  // 4. El tope de 20 álbumes.
  const rellenos = [];
  for (let n = 1; n <= 16; n++) rellenos.push(await crear({ nombre: `Relleno ${n}` }));
  const rUltimo = await crear({ nombre: "Relleno 17" });
  ok(
    "B1.3 con 20 álbumes, el siguiente → 409 limite",
    rellenos.every((r) => r.status === 201) && rUltimo.status === 409 && rUltimo.json?.error?.code === "limite",
    `rellenos=${rellenos.map((r) => r.status).join(",")} ultimo=${rUltimo.status} ${JSON.stringify(rUltimo.json)}`,
  );
  for (const r of rellenos) if (r.json?.album?.id) await borrarAlbum(r.json.album.id);

  // 5. Subir: 4 a A, 1 a L y 10 a M.
  const idsA = [];
  const idsL = [];
  const idsM = [];
  let primeraA = null;
  for (let n = 0; n < 4; n++) {
    const r = await subir(albA?.id, PNG);
    if (n === 0) primeraA = r;
    idsA.push(r.json?.imagen?.id);
  }
  const r1L = await subir(albL?.id, PNG);
  idsL.push(r1L.json?.imagen?.id);
  for (let n = 0; n < 10; n++) idsM.push((await subir(albM?.id, PNG)).json?.imagen?.id);
  ok(
    "B2.3 un PNG → 201 con mimeType image/png y su tamaño",
    primeraA?.status === 201 &&
      primeraA.json?.imagen?.mimeType === "image/png" &&
      primeraA.json?.imagen?.fileSize === PNG.length &&
      primeraA.json?.imagen?.pie === null,
    `status=${primeraA?.status} ${JSON.stringify(primeraA?.json)}`,
  );
  const idPrimera = idsA[0];

  // 6. Formatos, tamaños y la casilla de permiso.
  const rF = await crear({ nombre: "Formatos" });
  const albF = rF.json?.album;
  const rJpeg = await subir(albF?.id, JPEG, { tipo: "image/jpeg" });
  const rWebp = await subir(albF?.id, WEBP, { tipo: "image/webp" });
  ok(
    "B2.3 un JPEG y un WebP → 201 con su tipo",
    rJpeg.status === 201 &&
      rJpeg.json?.imagen?.mimeType === "image/jpeg" &&
      rWebp.status === 201 &&
      rWebp.json?.imagen?.mimeType === "image/webp",
    `jpeg=${rJpeg.status} ${JSON.stringify(rJpeg.json)} webp=${rWebp.status} ${JSON.stringify(rWebp.json)}`,
  );
  const rHtml = await subir(albF?.id, HTML, { tipo: "image/png" });
  ok(
    "R3.1 un HTML declarado image/png → 422 formato",
    rHtml.status === 422 && rHtml.json?.error?.code === "formato",
    `status=${rHtml.status} ${JSON.stringify(rHtml.json)}`,
  );
  const rTxt = await subir(albF?.id, PNG, { tipo: "text/plain" });
  ok(
    "R3.2 un PNG declarado text/plain → 201 image/png",
    rTxt.status === 201 && rTxt.json?.imagen?.mimeType === "image/png",
    `status=${rTxt.status} ${JSON.stringify(rTxt.json)}`,
  );
  const rGrande = await subir(albF?.id, GRANDE);
  ok(
    "B2.4 más de 5 MB → 413 tamano",
    rGrande.status === 413 && rGrande.json?.error?.code === "tamano",
    `status=${rGrande.status} ${JSON.stringify(rGrande.json)}`,
  );
  const rVacio = await subir(albF?.id, Buffer.alloc(0));
  ok(
    "B2.4 un cuerpo vacío → 422 vacio",
    rVacio.status === 422 && rVacio.json?.error?.code === "vacio",
    `status=${rVacio.status} ${JSON.stringify(rVacio.json)}`,
  );
  const rSin = await subir(albF?.id, PNG, { autorizo: false });
  const formatos = await albumDe(albF?.id);
  ok(
    "B3.1 sin ?autorizo=1 → 422 sin_autorizacion y no se guarda nada",
    rSin.status === 422 && rSin.json?.error?.code === "sin_autorizacion" && formatos?.imagenes?.length === 3,
    `status=${rSin.status} ${JSON.stringify(rSin.json)} imagenes=${formatos?.imagenes?.length}`,
  );

  // 7. Quién la subió, cuándo, y dónde vive el archivo.
  const [fila] = await sql`
    SELECT autorizada_por_user_id,
           extract(epoch from (now() at time zone 'utc') - created_at)::float8 AS segundos
    FROM imagen_banco WHERE id = ${idPrimera}`;
  const [usuario] = await sql`SELECT id FROM "user" WHERE email = ${credenciales.email}`;
  ok(
    "B3.2 queda quién la subió y cuándo",
    Boolean(fila) && fila.autorizada_por_user_id === usuario?.id && fila.segundos < 600,
    JSON.stringify(fila),
  );
  const [{ organization_id: org }] = await sql`SELECT organization_id FROM album_imagenes WHERE id = ${albA?.id}`;
  const rutaArchivo = (id) => path.resolve(process.env.MEDIA_DIR ?? "./.dev-media", org, id);
  let archivo = null;
  try {
    archivo = readFileSync(rutaArchivo(idPrimera));
  } catch {
    /* se dice abajo */
  }
  ok(
    "R6.1 el archivo vive en MEDIA_DIR/<organización>/<id>, con sus bytes",
    archivo !== null && Buffer.compare(archivo, PNG) === 0,
    rutaArchivo(idPrimera),
  );

  // 8. El binario.
  const bin = await req.fetch(`${BASE}/api/agent/imagenes/${idPrimera}/archivo`, { failOnStatusCode: false, timeout: 60000 });
  const cab = bin.headers();
  ok(
    "R2.1 el binario se sirve con sesión, con su tipo, nosniff y sandbox",
    bin.status() === 200 &&
      cab["content-type"] === "image/png" &&
      cab["x-content-type-options"] === "nosniff" &&
      (cab["content-security-policy"] ?? "").includes("sandbox") &&
      cab["cache-control"] === "private, max-age=3600" &&
      Buffer.compare(await bin.body(), PNG) === 0,
    `status=${bin.status()} ${JSON.stringify(cab)}`,
  );
  const anonimo = await request.newContext();
  const binSin = await anonimo.fetch(`${BASE}/api/agent/imagenes/${idPrimera}/archivo`, { failOnStatusCode: false, timeout: 60000 });
  ok("R2.1 sin sesión, el binario → 401", binSin.status() === 401, `status=${binSin.status()}`);
  await anonimo.dispose();

  // 9. Los pies.
  const patchImagen = (id, cuerpo) => api(`/api/agent/imagenes/${id}`, { method: "PATCH", body: cuerpo });
  for (let n = 0; n < A.pies.length; n++) if (A.pies[n] !== null) await patchImagen(idsA[n], { pie: A.pies[n] });
  for (let n = 0; n < L.pies.length; n++) await patchImagen(idsL[n], { pie: L.pies[n] });
  for (let n = 0; n < M.pies.length; n++) await patchImagen(idsM[n], { pie: M.pies[n] });
  const piesA = async () => (await albumDe(albA?.id))?.imagenes?.map((i) => i.pie);
  const piesLeidos = await piesA();
  ok(
    "B4.1 los pies se guardan y se leen igual",
    JSON.stringify(piesLeidos) === JSON.stringify(A.pies),
    JSON.stringify(piesLeidos),
  );
  const rPieVacio = await patchImagen(idsA[3], { pie: "" });
  const rPieLargo = await patchImagen(idsA[3], { pie: "x".repeat(301) });
  ok(
    "B4.1 un pie vacío se guarda como null y uno de 301 → 422",
    rPieVacio.status === 200 && rPieVacio.json?.imagen?.pie === null && rPieLargo.status === 422,
    `vacio=${rPieVacio.status} ${JSON.stringify(rPieVacio.json)} largo=${rPieLargo.status}`,
  );

  // 10. El orden.
  const ordenA = async () => (await albumDe(albA?.id))?.imagenes?.map((i) => i.id);
  const antes = await ordenA();
  const rArriba = await patchImagen(idsA[0], { mover: "arriba" });
  const trasArriba = await ordenA();
  ok(
    "B5.1 subir la primera no cambia el orden",
    rArriba.status === 200 && JSON.stringify(trasArriba) === JSON.stringify(antes),
    `status=${rArriba.status}`,
  );
  const rAbajo = await patchImagen(idsA[0], { mover: "abajo" });
  const trasAbajo = await ordenA();
  const rVuelve = await patchImagen(idsA[0], { mover: "arriba" });
  const trasVuelve = await ordenA();
  ok(
    "B5.1 bajar la primera la deja segunda, y subirla la devuelve",
    rAbajo.status === 200 &&
      trasAbajo?.[1] === idsA[0] &&
      trasAbajo?.[0] === idsA[1] &&
      rVuelve.status === 200 &&
      JSON.stringify(trasVuelve) === JSON.stringify(antes),
    `abajo=${JSON.stringify(trasAbajo)} vuelve=${JSON.stringify(trasVuelve)}`,
  );

  // 11. Pausar y reanudar.
  const rPausa = await api(`/api/agent/imagenes/albumes/${albL?.id}`, { method: "PATCH", body: { activo: false } });
  const pausada = (await albumDe(albL?.id))?.activo;
  const rReanuda = await api(`/api/agent/imagenes/albumes/${albL?.id}`, { method: "PATCH", body: { activo: true } });
  const reanudada = (await albumDe(albL?.id))?.activo;
  ok(
    "B6.1 pausar un álbum lo deja en activo:false y reanudarlo, en true",
    rPausa.status === 200 &&
      rPausa.json?.album?.activo === false &&
      pausada === false &&
      rReanuda.status === 200 &&
      rReanuda.json?.album?.activo === true &&
      reanudada === true,
    `pausa=${rPausa.status} reanuda=${rReanuda.status}`,
  );

  // 12. Borrar una imagen.
  const idJpeg = rJpeg.json?.imagen?.id;
  const rBorraImg = await api(`/api/agent/imagenes/${idJpeg}`, { method: "DELETE" });
  const trasBorrar = await albumDe(albF?.id);
  const archivoBorrado = existsSync(rutaArchivo(idJpeg));
  const rBorraOtra = await api(`/api/agent/imagenes/${idJpeg}`, { method: "DELETE" });
  ok(
    "B6.2 borrar una imagen quita su fila y su archivo; otra vez → 404",
    rBorraImg.status === 200 &&
      !trasBorrar?.imagenes?.some((i) => i.id === idJpeg) &&
      archivoBorrado === false &&
      rBorraOtra.status === 404,
    `delete=${rBorraImg.status} existe=${archivoBorrado} otra=${rBorraOtra.status}`,
  );

  // 13. El tope de 30 por álbum y borrar el álbum entero.
  const rT = await crear({ nombre: "Treinta" });
  const albT = rT.json?.album;
  const idsT = [];
  for (let n = 0; n < 30; n++) idsT.push((await subir(albT?.id, PNG)).json?.imagen?.id);
  const r31 = await subir(albT?.id, PNG);
  ok(
    "B2.6 la imagen 31 de un álbum → 409 limite",
    idsT.every(Boolean) && r31.status === 409 && r31.json?.error?.code === "limite",
    `status=${r31.status} ${JSON.stringify(r31.json)} subidas=${idsT.filter(Boolean).length}`,
  );
  const rBorraT = await borrarAlbum(albT?.id);
  const [{ n: quedan }] = await sql`SELECT count(*)::int AS n FROM imagen_banco WHERE album_id = ${albT?.id}`;
  ok(
    "B6.3 borrar un álbum borra sus imágenes y sus archivos",
    rBorraT.status === 200 && quedan === 0 && idsT.every((id) => !existsSync(rutaArchivo(id))),
    `delete=${rBorraT.status} filas=${quedan}`,
  );
  const rBorraT2 = await borrarAlbum(albT?.id);
  ok("B6.3 borrar un álbum que no existe → 404", rBorraT2.status === 404, `status=${rBorraT2.status}`);
  await borrarAlbum(albF?.id);

  // ------------------------------------------------------------------------------------------
  // 2 · El perfil y la herramienta [E5, N1, R2.2]
  console.log("\n-- 2 · El perfil y la herramienta --");
  /** Un hilo nuevo, con la IA activa (un cerebro solo puede enviar a un hilo que nadie tomó). */
  const nueva = async (clave) => {
    const c = await conversacionDe(nombreDe(clave), tel(P[clave]));
    if (c) await devolverALaIA(c.id);
    return c;
  };
  const ana = await conversacionDe(nombreDe("ana"), tel(P.ana));
  ok("la conversación de Ana entra con la IA activa", Boolean(ana) && (await devolverALaIA(ana.id)));

  await sql`UPDATE agent_profile SET tools = NULL WHERE organization_id = ${org}`;
  const perfilSesion0 = (await api("/api/agent/profile")).json;
  const perfilBot0 = (await bot("/api/bot/profile")).json;
  ok(
    "E5.1 un perfil que nunca la activó no la trae: ni en Agente ni en el perfil del cerebro",
    Array.isArray(perfilSesion0?.profile?.tools) &&
      !perfilSesion0.profile.tools.includes("imagenes") &&
      Array.isArray(perfilBot0?.profile?.tools) &&
      !perfilBot0.profile.tools.includes("imagenes") &&
      !("imagenes" in (perfilBot0 ?? {})),
    `${JSON.stringify(perfilSesion0?.profile?.tools)} ${JSON.stringify(perfilBot0?.profile?.tools)}`,
  );

  const presetCal = await api("/api/agent/profile/preset", { method: "POST", body: { role: "calificador" } });
  const perfilSesion1 = (await api("/api/agent/profile")).json;
  ok(
    "E5.2 «Cargar el rol» la enciende",
    presetCal.status === 200 && perfilSesion1?.profile?.tools?.includes("imagenes") === true,
    `preset=${presetCal.status} ${JSON.stringify(perfilSesion1?.profile?.tools)}`,
  );

  let perfil = (await bot("/api/bot/profile")).json;
  const resumen = (p) => (p?.imagenes?.albumes ?? []).map((a) => [a.id, a.nombre, a.cuando, a.cantidad]);
  ok(
    "N1.1 el perfil trae los álbumes activos con imágenes, en orden de creación",
    perfil?.imagenes?.maxPorEnvio === 3 &&
      JSON.stringify(resumen(perfil)) ===
        JSON.stringify([
          [albA.id, A.nombre, A.cuando, 4],
          [albL.id, L.nombre, null, 1],
          [albM.id, M.nombre, null, 10],
        ]),
    JSON.stringify(perfil?.imagenes),
  );
  ok(
    "N1.1 un álbum vacío no aparece",
    (perfil?.imagenes?.albumes ?? []).length > 0 && !(perfil?.imagenes?.albumes ?? []).some((a) => a.id === albO.id),
  );
  ok("R2.2 el perfil no lleva enlaces ni rutas de archivos", sinEnlaces(perfil?.imagenes));

  const pausar = (id, activo) => api(`/api/agent/imagenes/albumes/${id}`, { method: "PATCH", body: { activo } });
  await pausar(albL.id, false);
  perfil = (await bot("/api/bot/profile")).json;
  ok(
    "N1.2 un álbum en pausa no aparece",
    (perfil?.imagenes?.albumes ?? []).length === 2 && !(perfil?.imagenes?.albumes ?? []).some((a) => a.id === albL.id),
    JSON.stringify(resumen(perfil)),
  );
  await pausar(albA.id, false);
  await pausar(albM.id, false);
  perfil = (await bot("/api/bot/profile")).json;
  ok(
    "N1.2 sin ningún álbum activo con imágenes, el bloque falta",
    perfil?.profile && !("imagenes" in perfil),
    JSON.stringify(perfil?.imagenes),
  );
  for (const a of [albA, albL, albM]) await pausar(a.id, true);

  const apagarHerramienta = await api("/api/agent/profile", { method: "PUT", body: { tools: ["ficha", "etapa", "salida"] } });
  perfil = (await bot("/api/bot/profile")).json;
  ok(
    "E5.3 apagada, el perfil no trae ni la clave ni el bloque",
    apagarHerramienta.status === 200 && perfil?.profile && !perfil.profile.tools.includes("imagenes") && !("imagenes" in perfil),
    `put=${apagarHerramienta.status} ${JSON.stringify(perfil?.profile?.tools)}`,
  );
  const rApagada = await enviarImagenes(ana.id, albA.id, 1);
  ok(
    "E5.3 apagada, el envío → 409 herramienta_apagada y no sale nada",
    rApagada.status === 409 && rApagada.json?.error?.code === "herramienta_apagada" && (await imagenesA(tel(P.ana))).length === 0,
    `status=${rApagada.status} ${JSON.stringify(rApagada.json)}`,
  );
  const encender = await api("/api/agent/profile", {
    method: "PUT",
    body: { tools: ["ficha", "etapa", "salida", "imagenes"] },
  });
  ok("la herramienta vuelve a quedar encendida", encender.status === 200, `status=${encender.status}`);

  // ------------------------------------------------------------------------------------------
  // 3 · El envío [E1–E4, N2.1, N2.2, B4.2, B5.2, B6.1]
  console.log("\n-- 3 · El envío --");
  const imgIds = (r) => (r.json?.enviadas ?? []).map((e) => e.imagenId);
  const pies = (r) => (r.json?.enviadas ?? []).map((e) => e.pie);

  // 1. Pedir 2.
  const r1 = await enviarImagenes(ana.id, albA.id, 2);
  ok(
    "E1.1 pedir 2 → salen las 2 primeras, con su pie",
    r1.status === 200 &&
      JSON.stringify(pies(r1)) === JSON.stringify(["Caso 1", "Caso 2"]) &&
      r1.json.restantes === 2 &&
      r1.json.fallidas === 0 &&
      r1.json.motivo === null,
    `status=${r1.status} ${JSON.stringify(r1.json)}`,
  );
  ok(
    "N2.1 la respuesta trae solo lo del contrato",
    JSON.stringify(Object.keys(r1.json ?? {}).sort()) === JSON.stringify(["enviadas", "fallidas", "motivo", "restantes"]) &&
      (r1.json?.enviadas ?? []).length === 2 &&
      r1.json.enviadas.every((e) => JSON.stringify(Object.keys(e).sort()) === JSON.stringify(["imagenId", "messageId", "pie"])) &&
      JSON.stringify(imgIds(r1)) === JSON.stringify([idsA[0], idsA[1]]),
    JSON.stringify(r1.json),
  );
  ok("R2.2 la respuesta del envío no lleva enlaces ni rutas", sinEnlaces(r1.json));

  // 2. Lo que salió a WhatsApp.
  let salidas = await imagenesA(tel(P.ana));
  ok("E1.2 llegan a WhatsApp como imágenes, en orden", salidas.length === 2, `salidas=${salidas.length}`);
  ok(
    "B4.2 el pie sale tal cual como texto de la imagen",
    JSON.stringify(salidas.map((m) => m.body?.image?.caption)) === JSON.stringify(["Caso 1", "Caso 2"]),
    JSON.stringify(salidas.map((m) => m.body?.image)),
  );
  const ultimasSubidas = (await subidas()).slice(-2);
  ok(
    "E1.2 lo que se subió a WhatsApp son los bytes PNG del banco",
    ultimasSubidas.length === 2 && ultimasSubidas.every((u) => u.type === "image/png" && u.head === "89504e47"),
    JSON.stringify(ultimasSubidas),
  );

  // 3. Pedir 3 más: solo faltan 2.
  const r3 = await enviarImagenes(ana.id, albA.id, 3);
  ok(
    "E2.1 pedir 3 más → salen las 2 que faltan",
    r3.status === 200 && JSON.stringify(pies(r3)) === JSON.stringify(["Caso 3", null]) && r3.json.restantes === 0,
    `status=${r3.status} ${JSON.stringify(r3.json)}`,
  );
  salidas = await imagenesA(tel(P.ana));
  ok(
    "B4.2 una imagen sin pie sale sin texto",
    salidas.length === 4 && !salidas[3]?.body?.image?.caption,
    JSON.stringify(salidas[3]?.body),
  );

  // 4. Ya recibió todas.
  const r4 = await enviarImagenes(ana.id, albA.id, 1);
  ok(
    "E2.2 ya las recibió todas → 200, enviadas [] y motivo sin_nuevas",
    r4.status === 200 && (r4.json?.enviadas ?? null)?.length === 0 && r4.json?.motivo === "sin_nuevas",
    `status=${r4.status} ${JSON.stringify(r4.json)}`,
  );
  ok("E2.2 y no sale nada más", (await imagenesA(tel(P.ana))).length === 4);

  // 5. En el hilo.
  const salientes = (await mensajesDe(ana.id)).filter((m) => m.direction === "out" && m.type === "image");
  ok(
    "E4.1 quedan en el hilo como imágenes de la IA, con su pie",
    salientes.length === 4 &&
      salientes.every((m) => m.aiGenerated === true && m.origin === "ai" && m.media?.kind === "image") &&
      JSON.stringify(salientes.map((m) => m.media?.caption ?? null)) === JSON.stringify(["Caso 1", "Caso 2", "Caso 3", null]),
    JSON.stringify(salientes.map((m) => [m.aiGenerated, m.origin, m.media])),
  );
  const idsMensaje = [r1, r3].flatMap((r) => (r.json?.enviadas ?? []).map((e) => e.messageId));
  ok(
    "N2.1 cada messageId es un mensaje del hilo",
    idsMensaje.length === 4 && idsMensaje.every((id) => salientes.some((m) => m.id === id)),
    JSON.stringify(idsMensaje),
  );

  // 6. Pasados 30 días se puede repetir.
  await sql`UPDATE imagen_envio SET created_at = created_at - interval '31 days' WHERE conversation_id = ${ana.id}`;
  const r6 = await enviarImagenes(ana.id, albA.id, 1);
  ok(
    "E2.3 pasados 30 días, se puede volver a enviar",
    r6.status === 200 && JSON.stringify(pies(r6)) === JSON.stringify(["Caso 1"]),
    `status=${r6.status} ${JSON.stringify(r6.json)}`,
  );

  // 7. El orden del banco manda.
  const beto = await nueva("beto");
  const mover = (id, sentido) => patchImagen(id, { mover: sentido });
  await mover(idsA[2], "arriba");
  await mover(idsA[2], "arriba");
  const r7 = await enviarImagenes(beto.id, albA.id, 1);
  ok(
    "B5.2 el agente manda primero la de arriba",
    r7.status === 200 && JSON.stringify(pies(r7)) === JSON.stringify(["Caso 3"]),
    `status=${r7.status} ${JSON.stringify(r7.json)}`,
  );
  await mover(idsA[2], "abajo");
  await mover(idsA[2], "abajo");

  // 8. Un álbum en pausa no se envía.
  await pausar(albL.id, false);
  const r8 = await enviarImagenes(ana.id, albL.id, 1);
  ok(
    "B6.1 un álbum en pausa no se envía → 404 album_no_encontrado",
    r8.status === 404 && r8.json?.error?.code === "album_no_encontrado",
    `status=${r8.status} ${JSON.stringify(r8.json)}`,
  );
  await pausar(albL.id, true);

  // 9. La cantidad.
  const r9a = await enviarImagenes(ana.id, albA.id, 4);
  const r9b = await enviarImagenes(ana.id, albA.id, 0);
  ok(
    "E3.1 cantidad 4 o 0 → 422 invalid_body",
    r9a.status === 422 && r9a.json?.error?.code === "invalid_body" && r9b.status === 422 && r9b.json?.error?.code === "invalid_body",
    `4=${r9a.status} 0=${r9b.status}`,
  );

  // 10. El tope de 10 cada 24 h (Beto ya tiene 1).
  await enviarImagenes(beto.id, albM.id, 3);
  await enviarImagenes(beto.id, albM.id, 3);
  await enviarImagenes(beto.id, albA.id, 2);
  const r10a = await enviarImagenes(beto.id, albM.id, 3);
  ok(
    "E3.2 con 9 en 24 h, pedir 3 → sale 1",
    r10a.status === 200 && (r10a.json?.enviadas ?? []).length === 1,
    `status=${r10a.status} ${JSON.stringify(r10a.json)}`,
  );
  const r10b = await enviarImagenes(beto.id, albL.id, 1);
  ok(
    "E3.2 con 10 en 24 h → 409 limite_imagenes",
    r10b.status === 409 && r10b.json?.error?.code === "limite_imagenes",
    `status=${r10b.status} ${JSON.stringify(r10b.json)}`,
  );
  const aBeto = await imagenesA(tel(P.beto));
  ok("E3.2 a Beto le llegaron 10 imágenes, ni una más", aBeto.length === 10, `llegaron=${aBeto.length}`);

  // 11. Errores.
  const e1 = await enviarImagenes(ana.id, "alb_no_existe", 1);
  ok(
    "N2.2 un albumId inventado → 404 album_no_encontrado",
    e1.status === 404 && e1.json?.error?.code === "album_no_encontrado",
    `status=${e1.status} ${JSON.stringify(e1.json)}`,
  );
  const e2 = await enviarImagenes(ana.id, albO.id, 1);
  ok(
    "N2.2 un álbum vacío → 409 album_vacio",
    e2.status === 409 && e2.json?.error?.code === "album_vacio",
    `status=${e2.status} ${JSON.stringify(e2.json)}`,
  );
  const e3 = await enviarImagenes("cv_no_existe", albA.id, 1);
  ok(
    "N2.2 una conversación que no existe → 404 not_found",
    e3.status === 404 && e3.json?.error?.code === "not_found",
    `status=${e3.status} ${JSON.stringify(e3.json)}`,
  );
  const cuerpo = { conversationId: ana.id, albumId: albA.id, cantidad: 1 };
  const e4a = await bot("/api/bot/images", cuerpo, { llave: "" });
  const e4b = await bot("/api/bot/images", cuerpo, { llave: "llave-equivocada-123456" });
  ok("N2.2 sin llave o con otra → 401", e4a.status === 401 && e4b.status === 401, `sin=${e4a.status} otra=${e4b.status}`);
  const e5 = await bot("/api/bot/images", { conversationId: ana.id });
  ok(
    "N2.2 sin albumId → 422 invalid_body",
    e5.status === 422 && e5.json?.error?.code === "invalid_body",
    `status=${e5.status} ${JSON.stringify(e5.json)}`,
  );

  // ------------------------------------------------------------------------------------------
  // 4 · Las guardas [E6, E4.2]
  console.log("\n-- 4 · Las guardas --");

  // 1. Una persona tomó el chat.
  const carla = await nueva("carla");
  const tomada = await asumir(carla.id);
  const rCarla = await enviarImagenes(carla.id, albA.id, 1);
  ok(
    "E6.1 una persona tomó el chat → 409 ai_paused y no sale nada",
    tomada.status === 200 &&
      rCarla.status === 409 &&
      rCarla.json?.error?.code === "ai_paused" &&
      (await imagenesA(tel(P.carla))).length === 0,
    `asumir=${tomada.status} status=${rCarla.status} ${JSON.stringify(rCarla.json)}`,
  );
  // La guarda va antes de buscar el álbum: con el hilo tomado, un álbum que no existe también es `ai_paused`.
  // (Sin la guarda en el envío, `escribirEnHilo` pondría el mismo código, pero más tarde: antes saldría el 404.)
  const rCarlaSinAlbum = await enviarImagenes(carla.id, `alb_e2e076_no_existe_${RUN}`, 1);
  ok(
    "E6.1 con el chat tomado, un álbum que no existe → 409 ai_paused (la guarda va antes de buscar el álbum)",
    rCarlaSinAlbum.status === 409 && rCarlaSinAlbum.json?.error?.code === "ai_paused",
    `status=${rCarlaSinAlbum.status} ${JSON.stringify(rCarlaSinAlbum.json)}`,
  );
  // Con el hilo tomado, el operador adjunta a mano. Es multipart: `api` fija `content-type: application/json`.
  const resMano = await req.fetch(`${BASE}/api/conversations/${carla.id}/messages/media`, {
    method: "POST",
    headers: { origin: BASE },
    multipart: { file: { name: "a-mano.png", mimeType: "image/png", buffer: PNG } },
    failOnStatusCode: false,
    timeout: 60000,
  });
  const mensajesCarla = await mensajesDe(carla.id);
  const ultimoCarla = mensajesCarla.filter((m) => m.direction === "out").at(-1);
  ok(
    "E4.2 un adjunto mandado a mano sigue siendo del operador",
    resMano.status() === 201 &&
      ultimoCarla?.type === "image" &&
      ultimoCarla?.origin === "operator" &&
      ultimoCarla?.aiGenerated === false,
    `status=${resMano.status()} ${JSON.stringify(ultimoCarla)}`,
  );
  await devolverALaIA(carla.id);

  // 2. La ventana de 24 h.
  const dora = await nueva("dora");
  await sql`UPDATE conversation SET last_inbound_at = last_inbound_at - interval '25 hours' WHERE id = ${dora.id}`;
  const rDora = await enviarImagenes(dora.id, albA.id, 1);
  ok(
    "E6.2 ventana de 24 h cerrada → 409 window_closed y no sale nada",
    rDora.status === 409 && rDora.json?.error?.code === "window_closed" && (await imagenesA(tel(P.dora))).length === 0,
    `status=${rDora.status} ${JSON.stringify(rDora.json)}`,
  );

  // 3. Un canal que no admite adjuntos (se devuelve a WhatsApp enseguida, pase lo que pase).
  const fede = await nueva("fede");
  let rFede;
  fedeCambiada = fede.id;
  try {
    await sql`UPDATE conversation SET channel = 'instagram' WHERE id = ${fede.id}`;
    rFede = await enviarImagenes(fede.id, albA.id, 1);
  } finally {
    await sql`UPDATE conversation SET channel = 'whatsapp' WHERE id = ${fede.id}`;
    fedeCambiada = null;
  }
  ok(
    "E6.3 un canal que no admite adjuntos → 409 canal_sin_imagenes",
    rFede?.status === 409 && rFede.json?.error?.code === "canal_sin_imagenes",
    `status=${rFede?.status} ${JSON.stringify(rFede?.json)}`,
  );

  // 4. Una conversación de prueba responde como siempre, sin tocar WhatsApp.
  const eva = await nueva("eva");
  const subidasAntes = (await subidas()).length;
  let rEva;
  evaCambiada = eva.id;
  try {
    await sql`UPDATE conversation SET is_test = true WHERE id = ${eva.id}`;
    rEva = await enviarImagenes(eva.id, albA.id, 2);
  } finally {
    await sql`UPDATE conversation SET is_test = false WHERE id = ${eva.id}`;
    evaCambiada = null;
  }
  ok(
    "E6.4 en una conversación de prueba responde como siempre",
    rEva?.status === 200 && JSON.stringify(pies(rEva)) === JSON.stringify(["Caso 1", "Caso 2"]),
    `status=${rEva?.status} ${JSON.stringify(rEva?.json)}`,
  );
  const lineasEva = await sql`
    SELECT text, origin FROM message WHERE conversation_id = ${eva.id} AND direction = 'out' ORDER BY created_at`;
  ok(
    "E6.4 en el hilo queda la línea de texto de cada imagen",
    JSON.stringify(lineasEva.map((l) => l.text)) ===
      JSON.stringify([
        "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 1",
        "🖼 Imagen del álbum «Diseño de sonrisa»: Caso 2",
      ]) && lineasEva.every((l) => l.origin === "ai"),
    JSON.stringify(lineasEva),
  );
  ok(
    "E6.4 nada sale a WhatsApp",
    (await imagenesA(tel(P.eva))).length === 0 && (await subidas()).length === subidasAntes,
  );

  // Una conversación de prueba con la IA en pausa tampoco recibe nada. El Laboratorio no pasa por
  // `escribirEnHilo`, así que solo la guarda del envío lo impide (si no, saldrían las líneas de texto, 200).
  // «Tomar» (`asumir`) no existe para una conversación de prueba (404): la pausa se pone como la pone el
  // Laboratorio, con el traspaso del cerebro (`/api/bot/handoff`, aiEnabled=false y handoff_at).
  const cuentaEva = async () =>
    (await sql`SELECT count(*)::int AS n FROM message WHERE conversation_id = ${eva.id} AND direction = 'out'`)[0].n;
  const lineasAntesEva = await cuentaEva();
  let pausaEva;
  let rEvaPausada;
  evaCambiada = eva.id;
  try {
    await sql`UPDATE conversation SET is_test = true WHERE id = ${eva.id}`;
    pausaEva = await bot("/api/bot/handoff", { conversationId: eva.id, reason: "cliente" });
    rEvaPausada = await enviarImagenes(eva.id, albA.id, 1);
  } finally {
    await sql`UPDATE conversation SET is_test = false, ai_enabled = true, handoff_at = NULL, handoff_reason = NULL WHERE id = ${eva.id}`;
    evaCambiada = null;
  }
  const lineasDespuesEva = await cuentaEva();
  ok(
    "E6.1 una conversación de prueba con la IA en pausa → 409 ai_paused y no queda ninguna línea",
    pausaEva?.status === 200 &&
      rEvaPausada?.status === 409 &&
      rEvaPausada.json?.error?.code === "ai_paused" &&
      lineasDespuesEva === lineasAntesEva,
    `handoff=${pausaEva?.status} status=${rEvaPausada?.status} ${JSON.stringify(rEvaPausada?.json)} líneas ${lineasAntesEva}→${lineasDespuesEva}`,
  );

  // ------------------------------------------------------------------------------------------
  // 5 · Cuando algo falla [N2.3, N2.4]
  console.log("\n-- 5 · Cuando algo falla --");

  // 1. Falta el archivo en el disco.
  const hugo = await nueva("hugo");
  const rP = await crear({ nombre: "Perdida" });
  const albP = rP.json?.album;
  const imgP = (await subir(albP?.id, PNG)).json?.imagen;
  await patchImagen(imgP?.id, { pie: "Sin archivo" });
  unlinkSync(rutaArchivo(imgP?.id));
  const rHugo = await enviarImagenes(hugo.id, albP?.id, 1);
  ok(
    "N2.4 si falta el archivo → 200 con fallidas 1, sin 500 y sin enviar",
    rHugo.status === 200 &&
      (rHugo.json?.enviadas ?? null)?.length === 0 &&
      rHugo.json?.fallidas === 1 &&
      rHugo.json?.motivo === null &&
      (await imagenesA(tel(P.hugo))).length === 0,
    `status=${rHugo.status} ${JSON.stringify(rHugo.json)}`,
  );
  await borrarAlbum(albP?.id);

  // 2. Meta no contesta al enviar. La ruta ya se llamó muchas veces en este proceso: no hay compilación en la medición.
  const gabi = await nueva("gabi");
  await colgar([PN]);
  const rGabi = await enviarImagenes(gabi.id, albA.id, 2);
  ok(
    "N2.3 Meta no contesta al enviar la primera → 502 meta_unavailable con el aviso, en menos de 20 s",
    rGabi.status === 502 &&
      rGabi.json?.error?.code === "meta_unavailable" &&
      rGabi.json?.error?.message === MENSAJE &&
      rGabi.ms < 20000,
    `status=${rGabi.status} ${JSON.stringify(rGabi.json)} ${rGabi.ms} ms`,
  );
  ok(
    "N2.3 la imagen pudo haber salido: el wa-mock la tiene, y no se intentó la segunda",
    (await imagenesA(tel(P.gabi))).length === 1,
    `en el wa-mock: ${(await imagenesA(tel(P.gabi))).length}`,
  );
  const burbuja = (await mensajesDe(gabi.id)).filter((m) => m.direction === "out").at(-1);
  ok(
    "N2.3 en el hilo queda la burbuja fallida con el aviso",
    burbuja?.type === "image" && burbuja?.status === "failed" && String(burbuja?.error ?? "").includes("Meta no respondió a tiempo"),
    JSON.stringify(burbuja),
  );
  const filasGabi = await sql`SELECT imagen_id, message_id FROM imagen_envio WHERE conversation_id = ${gabi.id}`;
  ok(
    "N2.3 la imagen en duda queda anotada con su burbuja",
    filasGabi.length === 1 && filasGabi[0].imagen_id === idsA[0] && filasGabi[0].message_id === burbuja?.id,
    JSON.stringify(filasGabi),
  );
  await colgar([]);
  const rVuelta = await enviarImagenes(gabi.id, albA.id, 1);
  ok(
    "N2.3 con Meta de vuelta, sale la siguiente y no repite la que pudo haber salido",
    rVuelta.status === 200 && (rVuelta.json?.enviadas ?? []).length === 1 && rVuelta.json.enviadas[0].pie === "Caso 2",
    `status=${rVuelta.status} ${JSON.stringify(rVuelta.json)}`,
  );

  // ------------------------------------------------------------------------------------------
  // 6 · Otra organización [R5]
  // La organización de la instancia ya quedó fijada en el proceso de la app: por eso esta sección va al final.
  console.log("\n-- 6 · Otra organización --");
  const orgAjena = `org_e2e076_${RUN}`;
  const albAjeno = `alb_e2e076_${RUN}`;
  const imgAjena = `img_e2e076_${RUN}`;
  await sql`INSERT INTO organization (id, name) VALUES (${orgAjena}, 'Otra 076')`;
  await sql`INSERT INTO album_imagenes (id, organization_id, nombre, orden) VALUES (${albAjeno}, ${orgAjena}, 'Ajeno', 0)`;
  await sql`INSERT INTO imagen_banco (id, organization_id, album_id, mime_type, file_size, orden)
            VALUES (${imgAjena}, ${orgAjena}, ${albAjeno}, 'image/png', 70, 0)`;

  // La imagen ajena tiene archivo de verdad. Sin él, leerla daría 404 con o sin el alcance de la organización.
  // Está en la carpeta de la ajena y también en la de la organización de la sesión: allí es donde
  // `readMediaFile(<organización de la sesión>, id)` lo buscaría si la lectura de la fila no filtrara
  // por organización; con el alcance, ni se llega a buscarlo.
  for (const carpeta of [path.resolve(process.env.MEDIA_DIR ?? "./.dev-media", orgAjena), path.dirname(rutaArchivo(imgAjena))]) {
    mkdirSync(carpeta, { recursive: true });
    const archivoAjeno = path.join(carpeta, imgAjena);
    writeFileSync(archivoAjeno, PNG);
    archivosAjenos.push(archivoAjeno);
  }
  ok(
    "R5.1 la imagen ajena tiene su archivo en el disco: su 404 es por la organización, no por faltar el archivo",
    archivosAjenos.length === 2 && archivosAjenos.every((f) => existsSync(f)),
    archivosAjenos.join(", "),
  );

  ok("R5.1 la lista no trae lo de otra organización", !(await albumes()).some((a) => a.id === albAjeno));
  const aPatch = await api(`/api/agent/imagenes/albumes/${albAjeno}`, { method: "PATCH", body: { nombre: "Mío" } });
  const aDelete = await borrarAlbum(albAjeno);
  ok(
    "R5.1 editar o borrar el álbum ajeno → 404",
    aPatch.status === 404 && aDelete.status === 404,
    `patch=${aPatch.status} delete=${aDelete.status}`,
  );
  const aSubir = await subir(albAjeno, PNG);
  ok("R5.1 subir al álbum ajeno → 404", aSubir.status === 404, `status=${aSubir.status}`);
  const iPatch = await patchImagen(imgAjena, { pie: "mío" });
  const iDelete = await api(`/api/agent/imagenes/${imgAjena}`, { method: "DELETE" });
  const iGet = await req.fetch(`${BASE}/api/agent/imagenes/${imgAjena}/archivo`, { failOnStatusCode: false, timeout: 60000 });
  ok(
    "R5.1 editar, borrar o leer la imagen ajena → 404",
    iPatch.status === 404 && iDelete.status === 404 && iGet.status() === 404,
    `patch=${iPatch.status} delete=${iDelete.status} get=${iGet.status()}`,
  );
  const rAjeno = await enviarImagenes(ana.id, albAjeno, 1);
  ok(
    "R5.1 el cerebro no puede enviar un álbum ajeno → 404 album_no_encontrado",
    rAjeno.status === 404 && rAjeno.json?.error?.code === "album_no_encontrado",
    `status=${rAjeno.status} ${JSON.stringify(rAjeno.json)}`,
  );
  const [{ a: filasAlbum }] = await sql`SELECT count(*)::int AS a FROM album_imagenes WHERE id = ${albAjeno}`;
  const [{ i: filasImagen }] = await sql`SELECT count(*)::int AS i FROM imagen_banco WHERE id = ${imgAjena}`;
  ok("R5.1 lo ajeno sigue intacto", filasAlbum === 1 && filasImagen === 1, `álbum=${filasAlbum} imagen=${filasImagen}`);
  await sql`DELETE FROM organization WHERE id = ${orgAjena}`;
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await colgar([]).catch(() => {});
  if (fedeCambiada) await sql`UPDATE conversation SET channel = 'whatsapp' WHERE id = ${fedeCambiada}`.catch(() => {});
  if (evaCambiada) await sql`UPDATE conversation SET is_test = false, ai_enabled = true, handoff_at = NULL, handoff_reason = NULL WHERE id = ${evaCambiada}`.catch(() => {});
  for (const archivo of archivosAjenos) {
    try {
      unlinkSync(archivo);
    } catch {
      /* ya no estaba */
    }
  }
  try {
    rmdirSync(path.resolve(process.env.MEDIA_DIR ?? "./.dev-media", `org_e2e076_${RUN}`));
  } catch {
    /* no existe o no está vacía */
  }
  await sql`DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`.catch(() => {});
  await sql.end().catch(() => {});
  await req.dispose().catch(() => {});
}

// Resumen.
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures === 0 ? 0 : 1);
