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
import { existsSync, readFileSync, unlinkSync } from "node:fs";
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

  // 2 · El perfil y la herramienta (T25)

  // 3 · El envío (T25)

  // 4 · Las guardas (T26)

  // 5 · Cuando algo falla (T26)

  // 6 · Otra organización (T26)
} catch (err) {
  ok("el guion corre sin excepciones", false, err?.stack ?? String(err));
} finally {
  await colgar([]).catch(() => {});
  await sql`DELETE FROM organization WHERE id LIKE 'org_e2e076_%'`.catch(() => {});
  await sql.end().catch(() => {});
  await req.dispose().catch(() => {});
}

// Resumen.
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures === 0 ? 0 : 1);
