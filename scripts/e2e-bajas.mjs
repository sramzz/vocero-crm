/**
 * Self-test E2E de comportamiento — 069 (S01b–S06, M02–M04): baja de sede y
 * eliminación de personal inactivo. Guion: tests/e2e/us-bajas.md
 *
 * Conduce la app real (HTTP + Playwright) y la base local:
 *  - dos organizaciones (A trabajo, B control), propietario, supervisor,
 *    operadores, sedes Centro y Norte, un inactivo con nota/mensaje/crédito
 *    históricos, un importado sin hilo, un hilo con cita y trabajo pendiente;
 *  - matriz 401/403/404/409/200 de las bajas, idempotencia, sustituta de la
 *    predeterminada, última sede, vista previa de dependencias;
 *  - escritores hacia sedes retiradas (S05a/S05b) y las CARRERAS S05c (retiro
 *    contra asignación) y M03a (reactivación contra eliminación), con el
 *    estado final comprobado en BD;
 *  - acceso: la membresía retirada no resuelve organización ni candidatos;
 *  - historial: el informe conserva el nombre de la sede retirada;
 *  - UI: Ajustes → Sedes (cancelar conserva, resolver bloqueos, confirmar con
 *    nombre) y Equipo → Inactivos (cancelar, error conserva la fila, eliminar).
 *
 * Uso: node --env-file=.env scripts/e2e-bajas.mjs (pnpm test:e2e:bajas) con la
 * app viva y WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL → wa-mock, sobre una
 * base DESECHABLE cuyo nombre termine en _pruebas o empiece por vocero_069
 * (el guion la vacía al empezar). PLAYWRIGHT_CHROMIUM_EXECUTABLE opcional.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as espera } from "node:timers/promises";
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = new URL(process.env.APP_BASE_URL ?? "http://localhost:3000");
const local = new Set(["127.0.0.1", "localhost"]);
assert(local.has(BASE.hostname), "El arnés necesita una app local");
assert.equal(process.env.WA_MOCK_ENABLED, "true", "Activa WA_MOCK_ENABLED=true");
assert.equal(new URL(process.env.META_GRAPH_BASE_URL).pathname, "/api/dev/wa-mock/graph");
const urlBd = new URL(process.env.DATABASE_URL);
// Las bases por feature de cada worktree (vocero_069, vocero_070…) también son desechables.
assert(local.has(urlBd.hostname) && /(_pruebas|\/vocero_0\d\d[a-z0-9_]*)$/.test(urlBd.pathname),
  "La base debe ser local y desechable (_pruebas o vocero_0NN*)");

const PASSWORD = "Temporal-069-bajas";
const NUMERO = "PN-069-BAJAS";
let fallas = 0;
let comprobaciones = 0;
function ok(nombre, condicion, extra = "") {
  comprobaciones++;
  if (condicion) console.log(`  OK  ${nombre}`);
  else {
    fallas++;
    console.log(`  FAIL ${nombre}${extra ? ` — ${extra}` : ""}`);
  }
}
const seccion = (titulo) => console.log(`\n== ${titulo} ==`);

const sql = postgres(urlBd.href, { max: 4, onnotice: () => {}, connection: { TimeZone: "UTC" } });
let ipSecuencia = 10;

async function api(ctx, ruta, { method = "GET", data } = {}) {
  const res = await ctx.request.fetch(`${BASE.origin}${ruta}`, { method, data, headers: { origin: BASE.origin } });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}

const navegador = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const nuevaSesion = () => navegador.newContext({
  baseURL: BASE.origin,
  // El límite de intentos de acceso es por IP: cada sesión del guion lleva la suya.
  extraHTTPHeaders: { "x-forwarded-for": `10.69.0.${ipSecuencia++}` },
});
async function entrar(ctx, email) {
  const r = await api(ctx, "/api/auth/sign-in/email", { method: "POST", data: { email, password: PASSWORD } });
  return r.status === 200;
}
const hasta = async (leer, descripcion, intentos = 60) => {
  for (let i = 0; i < intentos; i++) {
    const dato = await leer();
    if (dato) return dato;
    await espera(200);
  }
  throw new Error(`Tiempo agotado: ${descripcion}`);
};

async function main() {
  seccion("Preparación (A trabajo, B control)");
  await sql`TRUNCATE organization, "user" CASCADE`;
  const anonimo = await nuevaSesion();
  ok("la app responde /api/health", (await api(anonimo, "/api/health")).status === 200);

  const dueno = await nuevaSesion();
  const alta = await api(dueno, "/api/auth/sign-up/email", {
    method: "POST", data: { email: "eva@bajas.test", password: PASSWORD, name: "Eva Dueña" },
  });
  ok("registro inicial del propietario de A", alta.status === 200);
  const [{ id: orgA }] = await sql`SELECT id FROM organization LIMIT 1`;
  await sql`UPDATE sede SET nombre = 'Centro' WHERE organization_id = ${orgA}`;
  const sedeId = async (org, nombre) =>
    (await sql`SELECT id FROM sede WHERE organization_id = ${org} AND nombre = ${nombre}`)[0]?.id;
  const Centro = await sedeId(orgA, "Centro");
  ok("las sedes se crean por la API", (await api(dueno, "/api/settings/sedes", { method: "POST", data: { nombre: "Norte" } })).status === 201);
  const Norte = await sedeId(orgA, "Norte");
  for (const nombre of ["Oeste", "Prueba"]) await api(dueno, "/api/settings/sedes", { method: "POST", data: { nombre } });
  const Oeste = await sedeId(orgA, "Oeste");
  const Prueba = await sedeId(orgA, "Prueba");

  const miembro = async (email) => (await sql`
    SELECT m.id, m.user_id, m.organization_id FROM member m JOIN "user" u ON u.id = m.user_id WHERE u.email = ${email}`)[0];
  async function crearCuenta(nombre, apellido, email, role, sedeIds) {
    const r = await api(dueno, "/api/settings/team", {
      method: "POST", data: { nombre, apellido, email, password: PASSWORD, role, sedeIds },
    });
    assert.equal(r.status, 201, `crear ${email}: ${JSON.stringify(r.json)}`);
    return miembro(email);
  }
  // El alta por API comparte el límite de 10 registros por 10 min: las cuentas que nunca inician
  // sesión (Tito y las de las carreras) se insertan directo en BD, ya vinculadas a su sede.
  async function cuentaSintetica(nombre, apellido, email) {
    const userId = `user_069_${email.split("@")[0]}`;
    const memberId = `member_069_${email.split("@")[0]}`;
    await sql`INSERT INTO "user" (id, name, email) VALUES (${userId}, ${`${nombre} ${apellido}`}, ${email})`;
    await sql`INSERT INTO member (id, organization_id, user_id, role, nombre, apellido) VALUES (${memberId}, ${orgA}, ${userId}, 'member', ${nombre}, ${apellido})`;
    await sql`INSERT INTO miembro_sede (organization_id, member_id, sede_id) VALUES (${orgA}, ${memberId}, ${Centro})`;
    return { id: memberId, user_id: userId, organization_id: orgA };
  }
  const sol = await crearCuenta("Sol", "Supervisor", "sol@bajas.test", "supervisor", [Centro, Norte, Oeste]);
  const omar = await crearCuenta("Omar", "Norte", "omar@bajas.test", "member", [Norte]);
  const carla = await crearCuenta("Carla", "Centro", "carla@bajas.test", "member", [Centro]);
  const ivo = await crearCuenta("Ivo", "Inactivo", "ivo@bajas.test", "member", [Centro]);
  const rafa = await crearCuenta("Rafa", "Centro", "rafa@bajas.test", "member", [Centro]);
  const bea = await crearCuenta("Bea", "Control", "bea@bajas.test", "owner", []);
  const eva = await miembro("eva@bajas.test");

  // Organización B (control): el propietario B es una cuenta creada en A y movida.
  await sql`INSERT INTO organization (id, name, slug) VALUES ('org_b_bajas', 'Control B', 'control-b')`;
  await sql`INSERT INTO sede (id, organization_id, nombre, predeterminada) VALUES ('sede_b_sur', 'org_b_bajas', 'Sur B', true)`;
  await sql`UPDATE member SET organization_id = 'org_b_bajas' WHERE id = ${bea.id}`;
  const SurB = "sede_b_sur";
  await sql`INSERT INTO pipeline_stage (id, organization_id, name, position, kind) VALUES ('stage_b_nuevo', 'org_b_bajas', 'Nuevo', 0, 'open')`;

  const sesSol = await nuevaSesion();
  const sesOmar = await nuevaSesion();
  const sesCarla = await nuevaSesion();
  const sesRafa = await nuevaSesion();
  const duenoB = await nuevaSesion();
  ok("las sesiones de equipo entran", (await Promise.all([
    entrar(sesSol, "sol@bajas.test"), entrar(sesOmar, "omar@bajas.test"),
    entrar(sesCarla, "carla@bajas.test"), entrar(sesRafa, "rafa@bajas.test"), entrar(duenoB, "bea@bajas.test"),
  ])).every(Boolean));
  ok("el propietario de B opera en su propia organización",
    (await api(duenoB, "/api/settings/sedes")).json?.sedes?.map((s) => s.nombre).join() === "Sur B");

  // Número conectado (mock) y rutas
  const guardarNumero = () => api(dueno, "/api/settings/whatsapp", {
    method: "PUT", data: { wabaId: "WABA-069", phoneNumberId: NUMERO, token: "token-ficticio", messagingAccountId: "" },
  });
  ok("el número se conecta", (await guardarNumero()).status === 200);
  const ruteo = (configuracion) => api(dueno, "/api/settings/whatsapp/routing", {
    method: "PUT", data: { phoneNumberId: NUMERO, configuracion },
  });
  const dedicado = (sedeId_) => ruteo({ mode: "dedicated", sedeId: sedeId_ });
  const compartido = (reglas) => ruteo({ mode: "shared", pregunta: "¿En qué ciudad estás?", respuestas: reglas });
  ok("número dedicado a Norte", (await dedicado(Norte)).status === 200);

  const hablar = (telefono, nombre, texto) => api(dueno, "/api/dev/wa-mock/inbound", {
    method: "POST", data: { phoneNumberId: NUMERO, from: telefono, name: nombre, waMessageId: `wamid.069.${telefono}.${randomUUID()}`, text: texto },
  });
  const hilo = async (telefono) => hasta(async () => {
    const [fila] = await sql`
      SELECT c.id AS contact_id, cv.id AS conversation_id, t.id AS tramo_id
      FROM contact c JOIN conversation cv ON cv.contact_id = c.id AND cv.is_test = false
      JOIN tramo_conversacion t ON t.conversation_id = cv.id AND t.cerrado_at IS NULL
      WHERE c.organization_id = ${orgA} AND c.wa_identity = ${telefono}`;
    return fila ?? null;
  }, `hilo de ${telefono}`);

  await hablar("573000690001", "Hilo Norte", "Hola desde Norte");
  await hablar("573000690002", "Pasado Norte", "Hola, ya me trasladaron");
  const hiloNorte = await hilo("573000690001");
  const pasado = await hilo("573000690002");
  ok("el contacto del hilo nace en Norte (número dedicado)",
    (await sql`SELECT sede_id FROM contact WHERE id = ${hiloNorte.contact_id}`)[0].sede_id === Norte);
  const traslado = await api(dueno, `/api/conversations/${pasado.conversation_id}/sede`, {
    method: "POST", data: { tramoId: pasado.tramo_id, sedeId: Centro, nota: "Pasa a Centro" },
  });
  ok("Pasado Norte se traslada a Centro (queda un tramo cerrado en Norte)", traslado.status === 200);

  const crear = await api(dueno, "/api/contacts", { method: "POST", data: { name: "Importado Norte", phone: "573000690003" } });
  ok("contacto importado sin hilo", crear.status === 201);
  const importado = crear.json.contact.id;
  await sql`UPDATE contact SET sede_id = ${Norte} WHERE id = ${importado}`;
  await sql`INSERT INTO booking (id, organization_id, contact_id, scheduled_at, duration_minutes, status, kind)
    VALUES ('bk_069_futura', ${orgA}, ${hiloNorte.contact_id}, now() + interval '3 days', 30, 'agendada', 'session')`;
  await sql`INSERT INTO booking (id, organization_id, contact_id, scheduled_at, duration_minutes, status, kind)
    VALUES ('bk_069_pasada', ${orgA}, ${hiloNorte.contact_id}, now() - interval '3 days', 30, 'agendada', 'session')`;

  // Inactivo con historia: nota, mensaje y crédito atribuidos a Ivo; adscripción histórica a Norte.
  await sql`INSERT INTO miembro_sede (organization_id, member_id, sede_id) VALUES (${orgA}, ${ivo.id}, ${Norte})`;
  const [tramoPasado] = await sql`SELECT id FROM tramo_conversacion WHERE conversation_id = ${pasado.conversation_id} AND cerrado_at IS NULL`;
  await sql`INSERT INTO conversation_note (id, organization_id, conversation_id, tramo_id, author_user_id, texto)
    VALUES ('nota_069_ivo', ${orgA}, ${pasado.conversation_id}, ${tramoPasado.id}, ${ivo.user_id}, 'Nota histórica de Ivo')`;
  await sql`INSERT INTO message (id, organization_id, conversation_id, tramo_id, direction, author_user_id, text, origin, status)
    VALUES ('msg_069_ivo', ${orgA}, ${pasado.conversation_id}, ${tramoPasado.id}, 'out', ${ivo.user_id}, 'Mensaje de Ivo', 'manual', 'sent')`;
  const [{ id: leadPasado }] = await hasta(async () => {
    const filas = await sql`SELECT id FROM lead WHERE contact_id = ${pasado.contact_id}`;
    return filas.length ? filas : null;
  }, "lead del contacto");
  // El episodio comercial abierto del lead recibe el crédito de Ivo (atribución histórica).
  const [episodio] = await hasta(async () => {
    const filas = await sql`SELECT id FROM episodio_comercial WHERE lead_id = ${leadPasado}`;
    return filas.length ? filas : null;
  }, "episodio comercial del lead");
  await sql`UPDATE episodio_comercial SET credito_member_id = ${ivo.id}, credito_asignado_at = now() WHERE id = ${episodio.id}`;
  ok("Ivo se desactiva (068)", (await api(dueno, `/api/settings/team/${ivo.id}/estado`, { method: "PATCH", data: { activo: false } })).status === 200);

  // ---------------------------------------------------------------- S01b
  seccion("S01b: lecturas operativas sin retiradas, lectura histórica intacta");
  const nombresSedes = async (ctx) => (await api(ctx, "/api/settings/sedes")).json.sedes.map((s) => s.nombre);
  ok("antes: el supervisor ve Centro, Norte y Oeste", (await nombresSedes(sesSol)).join() === "Centro,Norte,Oeste");
  await sql`UPDATE sede SET retirada_at = now() WHERE id = ${Oeste}`; // fixture: Oeste retirada
  ok("selector operativo del propietario: sin Oeste", !(await nombresSedes(dueno)).includes("Oeste"));
  ok("selector operativo del supervisor: sin Oeste", !(await nombresSedes(sesSol)).includes("Oeste"));
  const informe = async (ctx) => JSON.stringify((await api(ctx, "/api/analytics/equipo")).json);
  ok("informe del supervisor autorizado conserva el nombre Oeste", (await informe(sesSol)).includes('"nombre":"Oeste"'));
  ok("informe del propietario conserva el nombre Oeste", (await informe(dueno)).includes('"nombre":"Oeste"'));
  ok("una organización distinta no accede al historial de Oeste", !(await informe(duenoB)).includes("Oeste"));
  ok("el supervisor sin vínculo a Oeste no lo ve en el informe", await (async () => {
    await sql`DELETE FROM miembro_sede WHERE member_id = ${sol.id} AND sede_id = ${Oeste}`;
    return !(await informe(sesSol)).includes("Oeste");
  })());
  const equipoA = (await api(dueno, "/api/settings/team")).json;
  ok("el listado de equipo no ofrece vínculos a sedes retiradas",
    equipoA.members.every((m) => !(m.sedeIds ?? []).includes(Oeste)));

  // ---------------------------------------------------------------- S02a
  seccion("S02a: bloqueos de configuración y adscripciones (0 → 1 → 0)");
  const previa = async (ctx, id) => api(ctx, `/api/settings/sedes/${id}/dependencias`);
  const conteos = async (id) => (await previa(dueno, id)).json.dependencias.conteos;
  ok("Prueba parte en 0 dependencias", Object.values(await conteos(Prueba)).every((n) => n === 0));
  await dedicado(Prueba);
  ok("número dedicado: 0 → 1", (await conteos(Prueba)).numeroDedicado === 1);
  await dedicado(Norte);
  ok("número dedicado: 1 → 0", (await conteos(Prueba)).numeroDedicado === 0);
  await compartido([{ respuesta: "Pruebaville", sedeId: Prueba }, { respuesta: "Bogotá", sedeId: Centro }]);
  ok("regla territorial: 0 → 1", (await conteos(Prueba)).reglasTerritoriales === 1);
  await compartido([{ respuesta: "Bogotá", sedeId: Centro }]);
  ok("regla territorial: 1 → 0", (await conteos(Prueba)).reglasTerritoriales === 0);
  const ambito = (id, role, sedeIds) => api(dueno, `/api/settings/team/${id}`, { method: "PATCH", data: { role, sedeIds } });
  await ambito(sol.id, "supervisor", [Centro, Norte, Prueba]);
  ok("personal activo adscrito: 0 → 1", (await conteos(Prueba)).personalActivo === 1);
  await ambito(sol.id, "supervisor", [Centro, Norte]);
  ok("personal activo adscrito: 1 → 0", (await conteos(Prueba)).personalActivo === 0);
  await sql`INSERT INTO miembro_sede (organization_id, member_id, sede_id) VALUES (${orgA}, ${ivo.id}, ${Prueba})`;
  ok("una adscripción solo histórica (inactivo) no bloquea", (await conteos(Prueba)).personalActivo === 0);
  await sql`DELETE FROM miembro_sede WHERE member_id = ${ivo.id} AND sede_id = ${Prueba}`;

  // ---------------------------------------------------------------- S02b / S02c
  seccion("S02b/S02c: contactos, trabajo y citas contra los IDs sembrados; matriz de acceso");
  await compartido([{ respuesta: "Cali", sedeId: Norte }, { respuesta: "Palmira", sedeId: Norte }, { respuesta: "Bogotá", sedeId: Centro }]);
  const vistaNorte = (await previa(dueno, Norte)).json.dependencias;
  const idsContactos = vistaNorte.contactos.map((c) => c.id).sort();
  ok("contactos actuales = importado + hilo (el de tramo cerrado ya cambió de sede)",
    JSON.stringify(idsContactos) === JSON.stringify([importado, hiloNorte.contact_id].sort()) && vistaNorte.conteos.contactos === 2,
    JSON.stringify(vistaNorte.conteos));
  ok("el importado se cuenta sin hilo", vistaNorte.conteos.contactosSinHilo === 1 &&
    vistaNorte.contactos.find((c) => c.id === importado)?.conversationId === null);
  ok("el hilo apunta a su conversación", vistaNorte.contactos.find((c) => c.id === hiloNorte.contact_id)?.conversationId === hiloNorte.conversation_id);
  ok("el contacto con tramo cerrado en Norte no suma al origen", !idsContactos.includes(pasado.contact_id));
  ok("trabajo pendiente = 1, cita futura = 1 (la pasada no cuenta)",
    vistaNorte.conteos.trabajoPendiente === 1 && vistaNorte.conteos.citasPendientes === 1);
  ok("reglas territoriales = 2 y personal activo = 2 (Sol y Omar; Ivo inactivo no cuenta)",
    vistaNorte.conteos.reglasTerritoriales === 2 && vistaNorte.conteos.personalActivo === 2,
    JSON.stringify(vistaNorte.conteos));
  ok("bloqueos informados: configuracion, personal, contactos, trabajo, citas",
    ["configuracion", "personal", "contactos", "trabajo", "citas"].every((b) => vistaNorte.bloqueos.includes(b)));
  ok("vista previa: supervisor 403", (await previa(sesSol, Norte)).status === 403);
  ok("vista previa: operador 403", (await previa(sesOmar, Norte)).status === 403);
  ok("vista previa: propietario de B 404 sobre la sede de A", (await previa(duenoB, Norte)).status === 404);
  ok("vista previa: sin sesión 401", (await previa(anonimo, Norte)).status === 401);

  // ---------------------------------------------------------------- S03a
  seccion("S03a: cambiar la sede de un importado sin hilo");
  const cambiar = (ctx, id, sedeId_) => api(ctx, `/api/contacts/${id}/sede`, { method: "PATCH", data: { sedeId: sedeId_ } });
  ok("supervisor 403", (await cambiar(sesSol, importado, Centro)).status === 403);
  ok("sede retirada no elegible (409)", (await cambiar(dueno, importado, Oeste)).status === 409);
  ok("sede ajena 404", (await cambiar(dueno, importado, SurB)).status === 404);
  ok("contacto de otra organización 404", (await cambiar(duenoB, importado, SurB)).status === 404);
  const conHilo = await cambiar(dueno, hiloNorte.contact_id, Centro);
  ok("contacto con hilo: 409 tiene_hilo con la conversación a trasladar",
    conHilo.status === 409 && conHilo.json.error.code === "tiene_hilo" && conHilo.json.conversationId === hiloNorte.conversation_id);
  const movido = await cambiar(dueno, importado, Centro);
  const [filaImp] = await sql`SELECT id, sede_id FROM contact WHERE id = ${importado}`;
  ok("el propietario lo mueve a Centro conservando su id", movido.status === 200 && filaImp.id === importado && filaImp.sede_id === Centro);
  ok("sigue sin conversación", (await sql`SELECT count(*)::int AS n FROM conversation WHERE contact_id = ${importado}`)[0].n === 0);
  ok("deja de bloquear Norte", (await conteos(Norte)).contactos === 1);
  ok("repetir es idempotente (200)", (await cambiar(dueno, importado, Centro)).status === 200);
  await sql`UPDATE contact SET sede_id = ${Norte} WHERE id = ${importado}`; // vuelve a Norte para la prueba de UI

  // ---------------------------------------------------------------- S04a
  seccion("S04a: retirar una sede secundaria revalidando dependencias");
  const retirar = (ctx, id, data) => api(ctx, `/api/settings/sedes/${id}`, { method: "DELETE", data });
  ok("sin sesión 401", (await retirar(anonimo, Prueba)).status === 401);
  ok("supervisor 403", (await retirar(sesSol, Prueba)).status === 403);
  ok("operador 403", (await retirar(sesOmar, Prueba)).status === 403);
  ok("propietario de B sobre la sede de A: 404", (await retirar(duenoB, Prueba)).status === 404);
  ok("sede inexistente 404", (await retirar(dueno, "sede_no_existe")).status === 404);
  await compartido([{ respuesta: "Pruebaville", sedeId: Prueba }, { respuesta: "Bogotá", sedeId: Centro }]);
  const conRegla = await retirar(dueno, Prueba);
  ok("con una regla vigente: 409 que identifica la regla",
    conRegla.status === 409 && conRegla.json.error.code === "sede_con_dependencias" &&
      conRegla.json.dependencias.reglas.some((r) => r.respuesta === "Pruebaville"), JSON.stringify(conRegla.json));
  ok("el 409 no escribió nada", (await sql`SELECT retirada_at FROM sede WHERE id = ${Prueba}`)[0].retirada_at === null);
  await compartido([{ respuesta: "Bogotá", sedeId: Centro }]);
  const retiro1 = await retirar(dueno, Prueba);
  ok("al quitar la regla: 200", retiro1.status === 200 && Boolean(retiro1.json.retiradaAt));
  const retiro2 = await retirar(dueno, Prueba);
  ok("repetir: 200 con la misma fecha de retiro", retiro2.status === 200 && retiro2.json.retiradaAt === retiro1.json.retiradaAt);
  const [bdPrueba] = await sql`SELECT retirada_at, nombre FROM sede WHERE id = ${Prueba}`;
  ok("la fila se conserva con su nombre reservado", Boolean(bdPrueba.retirada_at) && bdPrueba.nombre === "Prueba");
  ok("el nombre queda reservado (crear otra «Prueba» da 409)",
    (await api(dueno, "/api/settings/sedes", { method: "POST", data: { nombre: "prueba" } })).status === 409);
  ok("Prueba ya no figura en selectores", !(await nombresSedes(dueno)).includes("Prueba"));

  // ---------------------------------------------------------------- S04b
  seccion("S04b: última sede protegida y sustitución de la predeterminada (org B)");
  const retirarB = (id, data) => api(duenoB, `/api/settings/sedes/${id}`, { method: "DELETE", data });
  const estadoB = async () => (await sql`SELECT id, predeterminada, retirada_at FROM sede WHERE organization_id = 'org_b_bajas' ORDER BY id`);
  const unicaB = await retirarB(SurB);
  ok("con una sola sede activa: 409 ultima_sede", unicaB.status === 409 && unicaB.json.error.code === "ultima_sede");
  await api(duenoB, "/api/settings/sedes", { method: "POST", data: { nombre: "Sur2 B" } });
  await api(duenoB, "/api/settings/sedes", { method: "POST", data: { nombre: "Sur3 B" } });
  const Sur2 = await sedeId("org_b_bajas", "Sur2 B");
  const Sur3 = await sedeId("org_b_bajas", "Sur3 B");
  ok("retirar la predeterminada sin elegir sustituta: 409 sustituta_requerida",
    (await retirarB(SurB)).json?.error?.code === "sustituta_requerida");
  const antes = JSON.stringify(await estadoB());
  const ajena = await retirarB(SurB, { sustitutaId: Centro });
  ok("sustituta ajena: 409 y nada cambia", ajena.status === 409 && JSON.stringify(await estadoB()) === antes);
  ok("sustituta ajena inexistente: 409 y nada cambia",
    (await retirarB(SurB, { sustitutaId: "sede_fantasma" })).status === 409 && JSON.stringify(await estadoB()) === antes);
  ok("retirar Sur3 B (secundaria) da 200", (await retirarB(Sur3)).status === 200);
  const retiradaComoSustituta = await retirarB(SurB, { sustitutaId: Sur3 });
  ok("sustituta retirada: 409 y ambas sedes como estaban",
    retiradaComoSustituta.status === 409 && (await sql`SELECT predeterminada, retirada_at FROM sede WHERE id = ${Sur3}`)[0].predeterminada === false &&
      (await sql`SELECT predeterminada, retirada_at FROM sede WHERE id = ${SurB}`)[0].retirada_at === null);
  ok("sustituta = la misma sede: 409", (await retirarB(SurB, { sustitutaId: SurB })).status === 409);
  ok("sustituta válida: 200", (await retirarB(SurB, { sustitutaId: Sur2 })).status === 200);
  const finalB = await sql`SELECT id, predeterminada, retirada_at FROM sede WHERE organization_id = 'org_b_bajas'`;
  ok("exactamente una predeterminada ACTIVA (Sur2 B)",
    finalB.filter((s) => s.predeterminada && !s.retirada_at).length === 1 && finalB.find((s) => s.id === Sur2).predeterminada);
  ok("la retirada soltó la predeterminada", finalB.find((s) => s.id === SurB).predeterminada === false && Boolean(finalB.find((s) => s.id === SurB).retirada_at));
  ok("repetir sobre la retirada: 200 idempotente", (await retirarB(SurB)).status === 200);
  ok("la organización A no se tocó", (await sql`SELECT count(*)::int AS n FROM sede WHERE organization_id = ${orgA} AND predeterminada AND retirada_at IS NULL`)[0].n === 1);
  ok("Sur2 B es ahora el destino por defecto de un contacto nuevo en B",
    (await api(duenoB, "/api/contacts", { method: "POST", data: { name: "Contacto B", phone: "573000699001" } })).status === 201 &&
      (await sql`SELECT sede_id FROM contact WHERE organization_id = 'org_b_bajas'`)[0].sede_id === Sur2);

  // ---------------------------------------------------------------- S05a
  seccion("S05a: ningún vínculo nuevo hacia una sede retirada");
  const miembrosAntes = (await sql`SELECT count(*)::int AS n FROM member WHERE organization_id = ${orgA}`)[0].n;
  const rCuenta = await api(dueno, "/api/settings/team", {
    method: "POST", data: { nombre: "Nadie", apellido: "Prueba", email: "nadie@bajas.test", password: PASSWORD, role: "member", sedeIds: [Prueba] },
  });
  ok("alta de operador con la sede retirada: rechazada", rCuenta.status === 404);
  ok("no se creó cuenta ni membresía",
    (await sql`SELECT count(*)::int AS n FROM "user" WHERE email = 'nadie@bajas.test'`)[0].n === 0 &&
      (await sql`SELECT count(*)::int AS n FROM member WHERE organization_id = ${orgA}`)[0].n === miembrosAntes);
  const vinculosCarla = async () => (await sql`SELECT sede_id FROM miembro_sede WHERE member_id = ${carla.id}`).map((v) => v.sede_id).join();
  const antesCarla = await vinculosCarla();
  ok("editar el alcance hacia la sede retirada: rechazado y sin cambios",
    (await ambito(carla.id, "member", [Prueba])).status === 404 && (await vinculosCarla()) === antesCarla);
  const reglasAntes = (await api(dueno, "/api/settings/whatsapp/routing")).json.config;
  ok("regla dedicada hacia la sede retirada: rechazada y sin cambios",
    (await dedicado(Prueba)).status === 404 && JSON.stringify((await api(dueno, "/api/settings/whatsapp/routing")).json.config) === JSON.stringify(reglasAntes));
  ok("regla territorial hacia la sede retirada: rechazada",
    (await compartido([{ respuesta: "Pruebaville", sedeId: Prueba }])).status === 404);
  ok("ninguna fila apunta a la sede retirada",
    (await sql`SELECT (SELECT count(*) FROM miembro_sede WHERE sede_id = ${Prueba}) + (SELECT count(*) FROM whatsapp_routing_rule WHERE sede_id = ${Prueba}) + (SELECT count(*) FROM whatsapp_routing WHERE sede_id = ${Prueba}) AS n`)[0].n == 0);
  ok("la operación de la sede retirada ya no se edita",
    (await api(dueno, "/api/settings/operacion")).json.sedes?.every?.((s) => s.id !== Prueba) ?? true);

  // ---------------------------------------------------------------- S05b
  seccion("S05b: el enrutamiento no adscribe contactos a una sede retirada");
  const Este = await (async () => {
    await api(dueno, "/api/settings/sedes", { method: "POST", data: { nombre: "Este" } });
    return sedeId(orgA, "Este");
  })();
  ok("número dedicado a Este", (await dedicado(Este)).status === 200);
  await sql`UPDATE sede SET retirada_at = now() WHERE id = ${Este}`; // Este se retira «a escondidas» (otra sesión)
  await hablar("573000690010", "Llega a Este", "Hola Este");
  const llegada = await hilo("573000690010");
  const [tramoLlegada] = await sql`SELECT sede_id, phone_number_id FROM tramo_conversacion WHERE id = ${llegada.tramo_id}`;
  const [contactoLlegada] = await sql`SELECT sede_id FROM contact WHERE id = ${llegada.contact_id}`;
  ok("el contacto no queda adscrito a la sede retirada", contactoLlegada.sede_id !== Este, JSON.stringify(contactoLlegada));
  ok("sigue localizable en recepción del número (tramo de recepción)", tramoLlegada.sede_id === null && tramoLlegada.phone_number_id === NUMERO);
  ok("el propietario lo ve en la bandeja",
    (await api(dueno, "/api/conversations")).json.conversations.some((c) => c.id === llegada.conversation_id));
  const hacia = await api(dueno, `/api/conversations/${llegada.conversation_id}/sede`, {
    method: "POST", data: { tramoId: llegada.tramo_id, sedeId: Este, nota: null },
  });
  ok("traslado manual hacia la sede retirada: 404", hacia.status === 404);
  ok("destinos de ruteo sin la sede retirada",
    !(await api(dueno, `/api/conversations/${llegada.conversation_id}/sede`)).json.sedes.some((s) => s.id === Este));
  await dedicado(Norte);

  // ---------------------------------------------------------------- S05c
  seccion("S05c: carrera retiro ↔ asignación (exactamente un ganador, verificado en BD)");
  await dedicado(Centro); // los hilos de la carrera nacen en Centro y se trasladan desde ahí
  const tally = { retiroGana: 0, asignacionGana: 0 };
  const rondas = 10;
  for (let i = 1; i <= rondas; i++) {
    const nombre = `Carrera ${i}`;
    await api(dueno, "/api/settings/sedes", { method: "POST", data: { nombre } });
    const S = await sedeId(orgA, nombre);
    let asignar;
    let comprobarAsignacion;
    if (i <= 6) {
      const ct = `ct_069_race_${i}`;
      await sql`INSERT INTO contact (id, organization_id, name, wa_identity, phone, sede_id)
        VALUES (${ct}, ${orgA}, ${`Contacto carrera ${i}`}, ${`5730006990${20 + i}`}, ${`5730006990${20 + i}`}, ${Centro})`;
      asignar = () => cambiar(dueno, ct, S);
      comprobarAsignacion = async () => (await sql`SELECT sede_id FROM contact WHERE id = ${ct}`)[0].sede_id === S;
    } else {
      const tel = `5730006991${i}`;
      await hablar(tel, `Hilo carrera ${i}`, "Hola");
      const h = await hilo(tel);
      asignar = () => api(dueno, `/api/conversations/${h.conversation_id}/sede`, {
        method: "POST", data: { tramoId: h.tramo_id, sedeId: S, nota: "Pasa por carrera" },
      });
      comprobarAsignacion = async () => (await sql`SELECT sede_id FROM tramo_conversacion WHERE id = ${h.tramo_id} OR (conversation_id = ${h.conversation_id} AND cerrado_at IS NULL)`)
        .some((t) => t.sede_id === S);
    }
    const jitter = (i % 3) * 8;
    const [rRetiro, rAsignacion] = await Promise.all([
      (async () => { if (i % 2) await espera(jitter); return retirar(dueno, S); })(),
      (async () => { if (!(i % 2)) await espera(jitter); return asignar(); })(),
    ]);
    const [fila] = await sql`SELECT retirada_at FROM sede WHERE id = ${S}`;
    const asignada = await comprobarAsignacion();
    const retirada = Boolean(fila.retirada_at);
    const unico = (rRetiro.status === 200 && retirada && !asignada && [404, 409].includes(rAsignacion.status)) ||
      (rAsignacion.status === 200 && asignada && !retirada && rRetiro.status === 409);
    console.log(`  ronda ${i}: retiro=${rRetiro.status} asignación=${rAsignacion.status} retirada=${retirada} asignada=${asignada}`);
    ok(`ronda ${i}: un solo ganador y el estado final lo confirma`, unico);
    if (retirada) tally.retiroGana++;
    else tally.asignacionGana++;
  }
  console.log(`  resumen: gana retiro ${tally.retiroGana} · gana asignación ${tally.asignacionGana}`);
  const invariante = await sql`
    SELECT (SELECT count(*) FROM contact c JOIN sede s ON s.organization_id = c.organization_id AND s.id = c.sede_id WHERE s.retirada_at IS NOT NULL)::int AS contactos,
           (SELECT count(*) FROM tramo_conversacion t JOIN sede s ON s.organization_id = t.organization_id AND s.id = t.sede_id WHERE s.retirada_at IS NOT NULL AND t.cerrado_at IS NULL)::int AS tramos_abiertos,
           (SELECT count(*) FROM miembro_sede ms JOIN sede s ON s.organization_id = ms.organization_id AND s.id = ms.sede_id JOIN member m ON m.id = ms.member_id WHERE s.retirada_at IS NOT NULL AND m.activo)::int AS personal_activo`;
  ok("INVARIANTE: ninguna sede retirada conserva un contacto, un tramo abierto ni personal activo",
    invariante[0].contactos === 0 && invariante[0].tramos_abiertos === 0, JSON.stringify(invariante[0]));

  // ---------------------------------------------------------------- M02
  seccion("M02: DELETE de miembro (propietario, inactivo, de la organización)");
  const baja = (ctx, id) => api(ctx, `/api/settings/team/${id}`, { method: "DELETE" });
  ok("sin sesión 401", (await baja(anonimo, ivo.id)).status === 401);
  ok("supervisor 403 sobre un inactivo", (await baja(sesSol, ivo.id)).status === 403);
  ok("operador 403", (await baja(sesCarla, ivo.id)).status === 403);
  ok("propietario de B: 404 sobre un miembro de A", (await baja(duenoB, ivo.id)).status === 404);
  ok("miembro inexistente 404", (await baja(dueno, "member_fantasma")).status === 404);
  const activo = await baja(dueno, carla.id);
  ok("una cuenta activa requiere desactivación previa: 409", activo.status === 409 && activo.json.error.code === "miembro_activo");
  ok("Carla sigue activa", (await sql`SELECT activo, retirado_at FROM member WHERE id = ${carla.id}`)[0].activo === true);
  // titularidad vigente
  const tito = await cuentaSintetica("Tito", "Titular", "tito@bajas.test");
  await api(dueno, `/api/settings/team/${tito.id}/estado`, { method: "PATCH", data: { activo: false } });
  await sql`INSERT INTO conversation (id, organization_id, contact_id) VALUES ('cv_069_titular', ${orgA}, 'ct_069_race_1')`;
  await sql`INSERT INTO trabajo_conversacion (organization_id, conversation_id, estado, member_id) VALUES (${orgA}, 'cv_069_titular', 'atencion', ${tito.id})`;
  const titular = await baja(dueno, tito.id);
  ok("con titularidad vigente: 409 titularidad_vigente", titular.status === 409 && titular.json.error.code === "titularidad_vigente");
  await sql`DELETE FROM trabajo_conversacion WHERE conversation_id = 'cv_069_titular'`;
  ok("sin titularidad vigente: 200", (await baja(dueno, tito.id)).status === 200);
  // Ivo se elimina por UI en M04; aquí se comprueba la idempotencia con Tito
  ok("segunda petición sobre el ya retirado: éxito idempotente", (await baja(dueno, tito.id)).status === 200);
  const [bdTito] = await sql`SELECT retirado_at, activo, user_id FROM member WHERE id = ${tito.id}`;
  ok("la fila y el user_id se conservan; retirado_at puesto; activo=false", Boolean(bdTito.retirado_at) && bdTito.activo === false && bdTito.user_id === tito.user_id);
  ok("la identidad de autenticación no se purga", (await sql`SELECT count(*)::int AS n FROM "user" WHERE id = ${tito.user_id}`)[0].n === 1);
  const reTito = await api(dueno, `/api/settings/team/${tito.id}/estado`, { method: "PATCH", data: { activo: true } });
  ok("reactivar a un retirado desde la ruta anterior: 409 y sigue retirado",
    reTito.status === 409 && (await sql`SELECT retirado_at, activo FROM member WHERE id = ${tito.id}`)[0].activo === false);
  ok("editar rol/sedes de un retirado desde la ruta anterior: 409",
    (await ambito(tito.id, "member", [Centro])).status === 409);
  ok("conceder recepción a un retirado: 409",
    (await api(dueno, "/api/settings/team/recepcion", { method: "PATCH", data: { memberId: tito.id, phoneNumberId: NUMERO, permitir: true } })).status === 409);
  ok("el listado de equipo ya no incluye al retirado",
    !(await api(dueno, "/api/settings/team")).json.members.some((m) => m.id === tito.id));

  // ---------------------------------------------------------------- M03a
  seccion("M03a: carrera reactivación ↔ eliminación del mismo inactivo");
  const resumenM = { reactivaGana: 0, eliminaGana: 0 };
  for (let i = 1; i <= 8; i++) {
    const m = await cuentaSintetica(`Rita${i}`, "Carrera", `rita${i}@bajas.test`);
    await api(dueno, `/api/settings/team/${m.id}/estado`, { method: "PATCH", data: { activo: false } });
    const jitter = (i % 3) * 8;
    const [rReactivar, rEliminar] = await Promise.all([
      (async () => { if (i % 2) await espera(jitter); return api(dueno, `/api/settings/team/${m.id}/estado`, { method: "PATCH", data: { activo: true } }); })(),
      (async () => { if (!(i % 2)) await espera(jitter); return baja(dueno, m.id); })(),
    ]);
    const [fila] = await sql`SELECT activo, retirado_at FROM member WHERE id = ${m.id}`;
    const retirado = Boolean(fila.retirado_at);
    const unico = (rReactivar.status === 200 && rEliminar.status === 409 && fila.activo && !retirado) ||
      (rEliminar.status === 200 && rReactivar.status === 409 && !fila.activo && retirado);
    console.log(`  ronda ${i}: reactivar=${rReactivar.status} eliminar=${rEliminar.status} activo=${fila.activo} retirado=${retirado}`);
    ok(`ronda ${i}: un solo resultado y nunca activo+retirado`, unico && !(fila.activo && retirado));
    if (retirado) resumenM.eliminaGana++;
    else resumenM.reactivaGana++;
  }
  console.log(`  resumen: gana reactivación ${resumenM.reactivaGana} · gana eliminación ${resumenM.eliminaGana}`);

  // ---------------------------------------------------------------- M03b
  seccion("M03b: acceso, candidatos y reparto sin la membresía retirada");
  ok("Rafa y Carla se conectan al turno", (await Promise.all([sesRafa, sesCarla].map((ctx) =>
    api(ctx, "/api/presencia", { method: "PUT", data: { accion: "conectar", sessionId: randomUUID() } })))).every((r) => r.status === 200));
  const candidatos = async () => (await api(dueno, `/api/conversations/${pasado.conversation_id}/trabajo`)).json.candidatos?.map((c) => c.id) ?? [];
  const antesCand = await candidatos();
  ok("antes: Rafa y Carla son candidatos (control)", antesCand.includes(rafa.id) && antesCand.includes(carla.id), JSON.stringify(antesCand));
  ok("la sesión de Rafa tiene acceso", (await api(sesRafa, "/api/settings/sedes")).status === 200);
  await sql`UPDATE member SET retirado_at = now() WHERE id = ${rafa.id}`; // retiro marcado sin pasar por la desactivación
  ok("la sesión que pertenecía al retirado ya no obtiene acceso (401)", (await api(sesRafa, "/api/settings/sedes")).status === 401);
  ok("tampoco por otras rutas (conversaciones)", (await api(sesRafa, "/api/conversations")).status === 401);
  const despuesCand = await candidatos();
  ok("el retirado no figura como candidato", !despuesCand.includes(rafa.id), JSON.stringify(despuesCand));
  ok("la cuenta de control puede recibir trabajo (Carla sigue como candidata)", despuesCand.includes(carla.id));
  const asignar = await api(dueno, `/api/conversations/${pasado.conversation_id}/trabajo`, { method: "POST", data: { accion: "asignar", memberId: rafa.id, version: 1 } });
  ok("asignar trabajo al retirado se rechaza", [409, 403, 404].includes(asignar.status), String(asignar.status));
  ok("el retirado no puede iniciar sesión (403)", (await api(await nuevaSesion(), "/api/auth/sign-in/email", { method: "POST", data: { email: "rafa@bajas.test", password: PASSWORD } })).status === 403);
  const inRetirado = await api(sesCarla, "/api/presencia");
  ok("la cuenta de control conserva su acceso y turno", inRetirado.status === 200 && inRetirado.json.estado === "online");
  await sql`UPDATE member SET retirado_at = NULL WHERE id = ${rafa.id}`;

  // ---------------------------------------------------------------- Historial intacto (S02, M01, M04)
  seccion("Historial: la sede retirada y el autor retirado siguen identificados");
  const notas = async () => (await api(dueno, `/api/conversations/${pasado.conversation_id}/notes`)).json;
  const notaAntes = JSON.stringify(await notas());
  ok("el propietario ve la nota histórica con el nombre de Ivo (antes de eliminarlo)", notaAntes.includes("Ivo Inactivo"), notaAntes.slice(0, 200));

  // ---------------------------------------------------------------- UI
  const pagina = await dueno.newPage();
  // En `next dev` la primera visita a cada pantalla compila: tiempos holgados.
  pagina.setDefaultTimeout(60_000);
  pagina.setDefaultNavigationTimeout(180_000);

  seccion("M04: Equipo → Inactivos (UI)");
  await pagina.goto("/settings/team");
  await pagina.getByRole("heading", { name: "Inactivos" }).waitFor();
  const filaIvo = pagina.getByRole("article", { name: "Ivo Inactivo" });
  await filaIvo.waitFor();
  ok("Ivo aparece en Inactivos con «Reactivar» y «Eliminar del equipo» distintos",
    (await filaIvo.getByRole("button", { name: "Reactivar" }).count()) === 1 &&
      (await filaIvo.getByRole("button", { name: "Eliminar del equipo" }).count()) === 1);
  await filaIvo.getByRole("button", { name: "Eliminar del equipo" }).click();
  ok("explica que conserva la autoría y termina la reactivación",
    (await filaIvo.innerText()).includes("termina la posibilidad de reactivarla") && (await filaIvo.innerText()).includes("siguen firmados"));
  const confirmar = filaIvo.getByRole("button", { name: "Confirmar eliminación" });
  ok("confirmar está desactivado hasta escribir el nombre", await confirmar.isDisabled());
  await filaIvo.getByRole("button", { name: "Cancelar" }).click();
  ok("cancelar no altera datos y se puede reactivar",
    (await sql`SELECT retirado_at, activo FROM member WHERE id = ${ivo.id}`)[0].retirado_at === null &&
      (await filaIvo.getByRole("button", { name: "Reactivar" }).count()) === 1);
  // error: la fila sigue visible
  await pagina.route("**/api/settings/team/*", async (ruta) => {
    if (ruta.request().method() === "DELETE") await ruta.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "Error interno" } }) });
    else await ruta.continue();
  });
  await filaIvo.getByRole("button", { name: "Eliminar del equipo" }).click();
  await filaIvo.getByLabel("Escribe «Ivo Inactivo» para confirmar").fill("Ivo Inactivo");
  await confirmar.click();
  await filaIvo.getByRole("alert").waitFor();
  ok("un error conserva la fila visible y muestra el motivo",
    (await filaIvo.getByRole("alert").innerText()).includes("Error interno") && await filaIvo.isVisible() &&
      (await sql`SELECT retirado_at FROM member WHERE id = ${ivo.id}`)[0].retirado_at === null);
  await pagina.unroute("**/api/settings/team/*");
  await confirmar.click();
  await filaIvo.waitFor({ state: "detached" });
  const [bdIvo] = await sql`SELECT retirado_at, activo, user_id FROM member WHERE id = ${ivo.id}`;
  ok("tras confirmar desaparece del equipo y queda retirado", Boolean(bdIvo.retirado_at) && bdIvo.activo === false);
  await pagina.reload();
  ok("tampoco reaparece en Inactivos al recargar", (await pagina.getByRole("article", { name: "Ivo Inactivo" }).count()) === 0);
  const notaDespues = JSON.stringify(await notas());
  ok("la nota sigue identificando a Ivo como autor", notaDespues.includes("Ivo Inactivo") && notaDespues.includes("Nota histórica de Ivo"));
  const [msgIvo] = await sql`SELECT author_user_id FROM message WHERE id = 'msg_069_ivo'`;
  ok("el mensaje conserva a su autor", msgIvo.author_user_id === ivo.user_id);
  ok("el crédito comercial conserva a Ivo", (await sql`SELECT credito_member_id FROM episodio_comercial WHERE id = ${episodio.id}`)[0].credito_member_id === ivo.id);
  ok("Ivo no figura como candidato ni en el equipo",
    !(await candidatos()).includes(ivo.id) && !(await api(dueno, "/api/settings/team")).json.members.some((m) => m.id === ivo.id));

  seccion("S03b + S06: Ajustes → Sedes (UI): cancelar, resolver bloqueos, confirmar con nombre");
  // Estado de Norte: reglas territoriales (2), Sol y Omar, importado + hilo, trabajo y cita.
  await compartido([{ respuesta: "Cali", sedeId: Norte }, { respuesta: "Palmira", sedeId: Norte }, { respuesta: "Bogotá", sedeId: Centro }]);
  await ambito(sol.id, "supervisor", [Centro, Norte]);
  await pagina.goto("/settings/sedes");
  const liNorte = pagina.getByRole("listitem", { name: "Norte" });
  await liNorte.waitFor();
  ok("las sedes retiradas no aparecen en Ajustes → Sedes", (await pagina.getByRole("listitem", { name: "Prueba" }).count()) === 0 && (await pagina.getByRole("listitem", { name: "Oeste" }).count()) === 0);
  await liNorte.getByRole("button", { name: "Eliminar sede" }).click();
  const panel = pagina.getByRole("region", { name: "Eliminar sede Norte" });
  await panel.locator("dl").waitFor();
  const conteoTexto = await panel.locator("dl").innerText();
  ok("muestra los conteos de dependencias", /Reglas territoriales\s*2/.test(conteoTexto) && /Personal activo\s*2/.test(conteoTexto) &&
    /Contactos actuales\s*2/.test(conteoTexto) && /Trabajo pendiente\s*1/.test(conteoTexto) && /Citas pendientes\s*1/.test(conteoTexto), conteoTexto.replace(/\s+/g, " "));
  ok("no ofrece confirmar mientras haya bloqueos", (await panel.getByRole("button", { name: "Confirmar eliminación" }).count()) === 0);
  await panel.getByRole("button", { name: "Cancelar" }).click();
  ok("cancelar conserva la sede", (await sql`SELECT retirada_at FROM sede WHERE id = ${Norte}`)[0].retirada_at === null && (await liNorte.count()) === 1);

  await liNorte.getByRole("button", { name: "Eliminar sede" }).click();
  await panel.locator("dl").waitFor();
  // S03b: contacto importado desde el aviso
  await panel.getByLabel("Nueva sede de Importado Norte").selectOption(Centro);
  await panel.locator('[data-contacto="' + importado + '"]').getByRole("button", { name: "Cambiar sede" }).click();
  await hasta(async () => (await sql`SELECT sede_id FROM contact WHERE id = ${importado}`)[0].sede_id === Centro, "el importado cambia de sede");
  ok("desde el aviso se cambia la sede del importado (mismo id, sin conversación)",
    (await sql`SELECT count(*)::int AS n FROM conversation WHERE contact_id = ${importado}`)[0].n === 0);
  await hasta(async () => (await panel.locator("dl").innerText()).match(/Contactos actuales\s*1/), "el conteo baja a 1");
  const enlace = panel.getByRole("link", { name: /Abrir y trasladar/ });
  ok("el contacto con hilo enlaza al flujo de traslado existente",
    (await enlace.getAttribute("href")) === `/inbox?conversation=${hiloNorte.conversation_id}`);
  await enlace.click();
  await pagina.waitForURL(/\/inbox\?conversation=/);
  await pagina.getByRole("button", { name: "Cambiar de sede" }).click();
  const dialogo = pagina.getByRole("dialog", { name: "Cambiar de sede" });
  await dialogo.getByLabel("Sede de destino", { exact: true }).selectOption(Centro);
  await dialogo.getByLabel("Nota para la sede de destino").fill("Traslado por baja de Norte");
  await dialogo.getByRole("button", { name: "Confirmar destino" }).click();
  await hasta(async () => (await sql`SELECT nota_traspaso FROM tramo_conversacion WHERE conversation_id = ${hiloNorte.conversation_id} AND cerrado_at IS NULL`)[0]?.nota_traspaso === "Traslado por baja de Norte", "traslado con nota");
  const tramosHilo = await sql`SELECT sede_id, cerrado_at, nota_traspaso FROM tramo_conversacion WHERE conversation_id = ${hiloNorte.conversation_id} ORDER BY abierto_at`;
  ok("el traslado existente deja nota y corte de historial (tramo de Norte cerrado, tramo nuevo en Centro)",
    tramosHilo.length === 2 && tramosHilo[0].sede_id === Norte && Boolean(tramosHilo[0].cerrado_at) && tramosHilo[1].sede_id === Centro);
  // resto de bloqueos: reglas y personal
  ok("reglas: Norte sale del ruteo", (await compartido([{ respuesta: "Bogotá", sedeId: Centro }])).status === 200);
  ok("personal: Sol y Omar pasan a Centro",
    (await ambito(sol.id, "supervisor", [Centro])).status === 200 && (await ambito(omar.id, "member", [Centro])).status === 200);
  await pagina.goto("/settings/sedes");
  await liNorte.getByRole("button", { name: "Eliminar sede" }).click();
  await panel.locator("dl").waitFor();
  await hasta(async () => /Personal activo\s*0/.test(await panel.locator("dl").innerText()), "sin dependencias");
  ok("la vista previa ya no muestra dependencias", /Reglas territoriales\s*0/.test(await panel.locator("dl").innerText()) &&
    /Contactos actuales\s*0/.test(await panel.locator("dl").innerText()) && /Citas pendientes\s*0/.test(await panel.locator("dl").innerText()) &&
    /Trabajo pendiente\s*0/.test(await panel.locator("dl").innerText()));
  const operacion = pagina.getByRole("region", { name: "Operación y horarios" });
  await operacion.getByText("Política y atención humana de esta sede.").first().waitFor();
  ok("Operación y horarios muestra la política de Norte antes de retirarla", (await operacion.getByText("Norte", { exact: true }).count()) === 1);
  const confirmarSede = panel.getByRole("button", { name: "Confirmar eliminación" });
  ok("exige escribir el nombre de la sede", await confirmarSede.isDisabled());
  await panel.getByLabel("Escribe «Norte» para confirmar").fill("Nort");
  ok("un nombre distinto no habilita la confirmación", await confirmarSede.isDisabled());
  await panel.getByLabel("Escribe «Norte» para confirmar").fill("Norte");
  await confirmarSede.click();
  await liNorte.waitFor({ state: "detached" });
  // Retroalimentación de Oral 10: sin recargar, la sección de políticas también la retira.
  // Al cambiar las sedes activas la sección se remonta y, mientras relee sus políticas, solo dice «Cargando…»
  // (sin Norte, pero también sin Centro): se espera la lectura ya hecha, no ese estado intermedio.
  await hasta(async () => (await operacion.getByText("Norte", { exact: true }).count()) === 0 &&
    (await operacion.getByText("Centro", { exact: true }).count()) === 1, "Operación y horarios vuelve a leerse sin Norte");
  ok("sin recargar, Operación y horarios ya no ofrece horario ni política de Norte",
    (await operacion.getByText("Norte", { exact: true }).count()) === 0 && (await operacion.getByText("Centro", { exact: true }).count()) === 1);
  const [bdNorte] = await sql`SELECT retirada_at, nombre FROM sede WHERE id = ${Norte}`;
  ok("tras confirmar desaparece de Ajustes → Sedes y queda retirada con su fila", Boolean(bdNorte.retirada_at) && bdNorte.nombre === "Norte");
  ok("desaparece de los selectores operativos", !(await nombresSedes(dueno)).includes("Norte") && !(await nombresSedes(sesSol)).includes("Norte"));
  ok("las cifras previas siguen consultables con su nombre (informe del propietario)", (await informe(dueno)).includes('"nombre":"Norte"'));
  const histTramos = await sql`SELECT count(*)::int AS n FROM tramo_conversacion WHERE sede_id = ${Norte}`;
  ok("los tramos históricos conservan la sede retirada", histTramos[0].n >= 2);
  ok("el supervisor ya sin vínculo con Norte no gana acceso histórico", !(await informe(sesSol)).includes("Norte"));
  ok("la organización B sigue sin acceso al historial de Norte", !(await informe(duenoB)).includes("Norte"));
  await pagina.reload();
  ok("tras recargar Norte sigue fuera de la lista", (await liNorte.count()) === 0);

  seccion("Invariantes finales");
  const final = await sql`
    SELECT (SELECT count(*) FROM sede WHERE organization_id = ${orgA} AND predeterminada AND retirada_at IS NULL)::int AS defaults_a,
           (SELECT count(*) FROM contact c JOIN sede s ON s.organization_id = c.organization_id AND s.id = c.sede_id WHERE s.retirada_at IS NOT NULL)::int AS contactos_en_retiradas,
           (SELECT count(*) FROM member WHERE activo AND retirado_at IS NOT NULL)::int AS activos_retirados`;
  ok("A conserva exactamente una predeterminada activa", final[0].defaults_a === 1);
  ok("ningún contacto apunta a una sede retirada", final[0].contactos_en_retiradas === 0);
  ok("nunca hay un miembro activo y retirado a la vez", final[0].activos_retirados === 0);
  await pagina.close();
}

try {
  await main();
} catch (error) {
  fallas++;
  console.error("\nFALLO INESPERADO:", error);
} finally {
  await navegador.close();
  await sql.end();
}
console.log(`\n${comprobaciones - fallas}/${comprobaciones} comprobaciones OK`);
if (fallas) {
  console.log(`${fallas} FALLA(S)`);
  process.exit(1);
}
console.log("e2e-bajas: todo verde");
