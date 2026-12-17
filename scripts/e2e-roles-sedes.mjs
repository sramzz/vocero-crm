/**
 * Hito A de 068. Requiere una app local con mock de WhatsApp y dos bases
 * desechables: DATABASE_URL (migrada) y DATABASE_URL_ANTERIOR (vacía).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as espera } from "node:timers/promises";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { chromium } from "playwright";
import postgres from "postgres";

const base = new URL(process.env.APP_BASE_URL);
const local = new Set(["127.0.0.1", "localhost"]);
assert(local.has(base.hostname), "El arnés necesita una app local");
assert.equal(process.env.WA_MOCK_ENABLED, "true");
assert.equal(new URL(process.env.META_GRAPH_BASE_URL).origin, base.origin);
assert.equal(new URL(process.env.META_GRAPH_BASE_URL).pathname, "/api/dev/wa-mock/graph");

function baseDePruebas(nombre) {
  const url = new URL(process.env[nombre]);
  assert(local.has(url.hostname) && url.pathname.endsWith("_pruebas"), `${nombre} debe ser local y terminar en _pruebas`);
  return url;
}
const urlApp = baseDePruebas("DATABASE_URL");
const urlAnterior = baseDePruebas("DATABASE_URL_ANTERIOR");
assert.notEqual(urlApp.pathname, urlAnterior.pathname);
const opciones = { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } };
const sql = postgres(urlApp.href, opciones);
const anterior = postgres(urlAnterior.href, opciones);
const carpetaMigraciones = path.resolve("drizzle");
const password = "Temporal-068-pruebas";
const numero = "PN-068-RECEPCION";
const ajeno = "PN-068-AJENO";
const correos = [];
let buzon;
if (process.env.CORREO_RECUPERACION === "on") {
  const relay = new URL(process.env.CORREO_RECUPERACION_URL);
  assert.equal(relay.hostname, "127.0.0.1");
  buzon = createServer(async (req, res) => {
    if (req.method !== "POST" || req.headers.authorization !== `Bearer ${process.env.CORREO_RECUPERACION_TOKEN}`) {
      res.writeHead(403).end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    correos.push(JSON.parse(body));
    res.writeHead(204).end();
  });
  await new Promise((resolve, reject) => {
    buzon.once("error", reject);
    buzon.listen(Number(relay.port), relay.hostname, resolve);
  });
}

async function comprobarMigracion() {
  const [tablas] = await anterior`
    SELECT count(*)::int AS total FROM information_schema.tables WHERE table_schema = 'public'
  `;
  assert.equal(tablas.total, 0, "La base anterior debe estar vacía");
  const carpeta = await mkdtemp(path.join(tmpdir(), "vocero-068-migraciones-"));
  try {
    await mkdir(path.join(carpeta, "meta"));
    const journal = JSON.parse(await readFile(path.join(carpetaMigraciones, "meta/_journal.json"), "utf8"));
    const entradasPrevias = journal.entries.filter(({ idx }) => idx < 28);
    await Promise.all(entradasPrevias.map(({ tag }) =>
      copyFile(path.join(carpetaMigraciones, `${tag}.sql`), path.join(carpeta, `${tag}.sql`))));
    await writeFile(path.join(carpeta, "meta/_journal.json"), JSON.stringify({ ...journal, entries: entradasPrevias }));
    await migrate(drizzle(anterior), { migrationsFolder: carpeta });
    await anterior`INSERT INTO organization (id, name, slug) VALUES ('org_a', 'A', 'a'), ('org_b', 'B', 'b')`;
    await anterior`
      INSERT INTO "user" (id, name, email) VALUES
        ('user_owner', 'Eva', 'eva@anterior.test'),
        ('user_admin', 'Admin Anterior', 'admin@anterior.test'),
        ('user_a', 'Nombres y apellidos previos', 'a@anterior.test'),
        ('user_b', 'Operador B', 'b@anterior.test')
    `;
    await anterior`
      INSERT INTO member (id, organization_id, user_id, role) VALUES
        ('owner_a', 'org_a', 'user_owner', 'owner'),
        ('admin_a', 'org_a', 'user_admin', 'admin'),
        ('operador_a', 'org_a', 'user_a', 'member'),
        ('operador_b', 'org_b', 'user_b', 'member')
    `;

    await anterior`
      INSERT INTO contact (id, organization_id, wa_identity, name, ficha, notes) VALUES
        ('ct_hist', 'org_a', '573000000000', 'Contacto previo', '{"dato":"previo"}', 'antes'),
        ('ct_importado', 'org_b', '573000000001', 'Importado sin hilo', NULL, NULL)
    `;
    await anterior`
      INSERT INTO conversation (id, organization_id, contact_id, ai_enabled, handoff_at, handoff_reason)
      VALUES ('cv_hist', 'org_a', 'ct_hist', false, '2026-01-02', 'cliente')
    `;
    await anterior`
      INSERT INTO media_asset (id, organization_id, kind, wa_media_id, fetch_status)
      VALUES ('ma_hist', 'org_a', 'image', 'media_hist', 'available')
    `;
    await anterior`
      INSERT INTO message (id, organization_id, conversation_id, direction, media_asset_id, created_at)
      VALUES ('msg_hist', 'org_a', 'cv_hist', 'in', 'ma_hist', '2026-01-01')
    `;
    await anterior`
      INSERT INTO conversation_note (id, organization_id, conversation_id, texto)
      VALUES ('nota_hist', 'org_a', 'cv_hist', 'nota histórica')
    `;

    const leerSedes = () => anterior`SELECT * FROM sede ORDER BY organization_id`;
    const leerVinculos = () => anterior`SELECT * FROM miembro_sede ORDER BY organization_id, member_id`;
    await migrate(drizzle(anterior), { migrationsFolder: carpetaMigraciones });
    const sedes = await leerSedes();
    const vinculos = await leerVinculos();
    assert.deepEqual(sedes.map((fila) => [fila.organization_id, fila.nombre, fila.predeterminada]),
      [["org_a", "Sede principal", true], ["org_b", "Sede principal", true]]);
    assert.deepEqual(vinculos.map((fila) => [fila.member_id, fila.sede_id]),
      [["operador_a", sedes[0].id], ["operador_b", sedes[1].id]]);
    const [operador] = await anterior`
      SELECT m.nombre, m.apellido, u.name FROM member m JOIN "user" u ON u.id = m.user_id
      WHERE m.id = 'operador_a'
    `;
    assert.deepEqual(operador, { nombre: null, apellido: null, name: "Nombres y apellidos previos" });
    const [admin] = await anterior`SELECT role FROM member WHERE id = 'admin_a'`;
    assert.equal(admin.role, "admin");
    const [previo] = await anterior`
      SELECT m.id, m.media_asset_id, n.id AS nota, t.ficha, t.notas_contacto, w.estado
      FROM message m JOIN tramo_conversacion t ON t.id = m.tramo_id
      JOIN conversation_note n ON n.tramo_id = t.id
      JOIN trabajo_conversacion w ON w.conversation_id = m.conversation_id
      WHERE m.id = 'msg_hist'
    `;
    assert.deepEqual(previo, {
      id: "msg_hist", media_asset_id: "ma_hist", nota: "nota_hist",
      ficha: { dato: "previo" }, notas_contacto: "antes", estado: "cola",
    });
    const [importado] = await anterior`SELECT sede_id FROM contact WHERE id = 'ct_importado'`;
    assert.equal(importado.sede_id, sedes[1].id);
    await migrate(drizzle(anterior), { migrationsFolder: carpetaMigraciones });
    await anterior.unsafe(await readFile(path.join(carpetaMigraciones, "0030_roles_sedes_datos.sql"), "utf8")).simple();
    for (const nombre of ["0033_tramos_historicos.sql", "0035_notas_contacto_historicas.sql", "0037_trabajo_humano_previo.sql"]) {
      await anterior.unsafe(await readFile(path.join(carpetaMigraciones, nombre), "utf8")).simple();
    }
    for (const tabla of ["tramo_conversacion", "trabajo_conversacion", "evento_trabajo"]) {
      const [fila] = await anterior`SELECT count(*)::int AS total FROM ${anterior(tabla)}`;
      assert.equal(fila.total, 1);
    }
    assert.deepEqual(await leerSedes(), sedes);
    assert.deepEqual(await leerVinculos(), vinculos);
    await assert.rejects(anterior`
      INSERT INTO miembro_sede (organization_id, member_id, sede_id)
      VALUES ('org_a', 'operador_a', ${sedes[1].id})
    `, { code: "23503", constraint_name: "miembro_sede_sede_fk" });
    console.log("✓ T03–T04: actualización de dos organizaciones, repetición y FK de sede");
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

async function api(ctx, ruta, status, { method = "GET", data } = {}) {
  const res = await ctx.request.fetch(ruta, { method, data, headers: { origin: base.origin } });
  assert.equal(res.status(), status, `${method} ${ruta}`);
  return res.headers()["content-type"]?.includes("application/json") ? res.json() : null;
}

async function entrar(ctx, email) {
  await api(ctx, "/api/auth/sign-in/email", 200, { method: "POST", data: { email, password } });
}

const navegador = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
try {
  const nuevaSesion = (opciones = {}) => navegador.newContext({ baseURL: base.origin, ...opciones });
  const propietario = await nuevaSesion();
  const salud = await api(propietario, "/api/health", 200);
  assert.equal(salud.ok, true);
  const outboxInicial = await api(propietario, "/api/dev/wa-mock/outbox", 200);
  const [estado] = await sql`SELECT count(*)::int AS total FROM organization`;
  assert.equal(estado.total, 0, "La aplicación debe usar una base migrada sin registrar");
  await comprobarMigracion();

  await api(propietario, "/api/settings/team", 401);
  const pagina = await propietario.newPage();
  await pagina.goto("/login");
  await pagina.getByRole("link", { name: "Crear la cuenta inicial" }).click();
  await pagina.getByLabel("Tu nombre").fill("Eva Propietaria");
  await pagina.getByLabel("Correo").fill("eva@roles.test");
  await pagina.getByLabel("Contraseña").fill(password);
  const altaInicial = pagina.waitForResponse((res) => res.url().endsWith("/api/auth/sign-up/email"));
  await pagina.getByRole("button", { name: "Crear cuenta" }).click();
  assert.equal((await altaInicial).status(), 200);
  await pagina.waitForURL((url) => url.pathname !== "/register");
  const visita = await nuevaSesion();
  const registroAnterior = await visita.newPage();
  await registroAnterior.goto("/register");
  if (process.env.ALLOW_SIGNUP === "true") {
    await registroAnterior.getByLabel("Tu nombre").waitFor();
    await registroAnterior.goto("/login");
    await registroAnterior.getByRole("link", { name: "Crear la cuenta inicial" }).waitFor();
  } else {
    await registroAnterior.waitForURL("**/login");
    await registroAnterior.getByRole("button", { name: "Entrar" }).waitFor();
    assert.equal(await registroAnterior.getByLabel("Tu nombre").count(), 0);
    assert.equal(await registroAnterior.getByRole("link", { name: "Crear la cuenta inicial" }).count(), 0);
    await api(visita, "/api/auth/sign-up/email", 403, {
      method: "POST", data: { name: "Otra cuenta de prueba", email: "registro@roles.test", password },
    });
  }
  await visita.close();
  console.log("✓ R1–R2: acceso al registro inicial y política de registro tras el alta");
  if (!salud.features.agenda) await api(propietario, "/api/bookings", 404);
  await pagina.goto("/settings/team");
  await pagina.getByRole("link", { name: "Sedes", exact: true }).click();
  await pagina.getByRole("listitem").filter({ hasText: "Predeterminada" }).getByText("Sede principal", { exact: true }).waitFor();
  await pagina.getByText("Predeterminada", { exact: true }).waitFor();
  const operacion = pagina.getByRole("region", { name: "Operación y horarios" });
  await operacion.getByRole("group", { name: "Jueves", exact: true }).getByLabel("Hasta").waitFor();
  assert.equal(await operacion.getByRole("group", { name: "Jueves", exact: true }).getByLabel("Hasta").inputValue(), "18:00");
  assert.equal(await operacion.getByRole("group", { name: "Sábado", exact: true }).getByLabel("Desde").count(), 0);
  for (const nombre of ["Centro", "Norte", "Sur"]) {
    await pagina.getByLabel("Nombre de la sede").fill(nombre);
    await pagina.getByRole("button", { name: "Crear sede" }).click();
    await pagina.getByRole("listitem").filter({ hasText: nombre }).waitFor();
  }
  const { sedes } = await api(propietario, "/api/settings/sedes", 200);
  const ids = Object.fromEntries(sedes.map((sede) => [sede.nombre, sede.id]));
  assert.equal(sedes.length, 4);
  await api(propietario, "/api/settings/sedes", 409, { method: "POST", data: { nombre: " norte " } });
  console.log("✓ T03 y T05: primer registro y creación/listado de sedes en el navegador");

  await pagina.getByRole("link", { name: "Equipo", exact: true }).click();
  const alta = pagina.locator("form").filter({ has: pagina.getByRole("button", { name: "Crear cuenta", exact: true }) });
  async function altaVisible(nombre, apellido, email, rol, nombresDeSede) {
    await alta.getByLabel("Nombre", { exact: true }).fill(nombre);
    await alta.getByLabel("Apellido", { exact: true }).fill(apellido);
    await alta.getByLabel("Correo", { exact: true }).fill(email);
    await alta.getByLabel("Contraseña temporal").fill(password);
    await alta.getByLabel("Rol").selectOption(rol);
    if (rol === "supervisor") await alta.getByRole("checkbox", { name: "Sede principal" }).uncheck();
    for (const sede of nombresDeSede) await alta.getByLabel(sede, { exact: true }).check();
    await alta.getByRole("button", { name: "Crear cuenta", exact: true }).click();
    await pagina.getByRole("status").filter({ hasText: "Cuenta creada" }).waitFor();
    await pagina.getByRole("article", { name: `${nombre} ${apellido}` }).waitFor();
  }
  await altaVisible("Ana", "Centro", "ana@roles.test", "member", ["Centro"]);
  await altaVisible("Sol", "Norte", "sol@roles.test", "supervisor", ["Centro", "Norte"]);

  const altaLegacy = (email) => ({ name: "Nombre Completo Anterior", email, password });
  await api(propietario, "/api/settings/team", 201, { method: "POST", data: altaLegacy("admin@roles.test") });
  await api(propietario, "/api/settings/team", 409, { method: "POST", data: altaLegacy("admin@roles.test") });
  await sql`UPDATE member SET role = 'admin' WHERE user_id = (SELECT id FROM "user" WHERE email = 'admin@roles.test')`;
  await pagina.reload();
  await pagina.getByRole("article", { name: "Nombre Completo Anterior" })
    .getByText("Administrador heredado", { exact: true }).waitFor();

  const altaInes = { nombre: "Inés", apellido: "Sur", email: "ines@roles.test", password, role: "member", sedeIds: [ids.Sur] };
  await api(propietario, "/api/settings/team", 201, { method: "POST", data: altaInes });
  const { members } = await api(propietario, "/api/settings/team", 200);
  const cuenta = (email) => members.find((m) => m.email === email);
  const anna = await nuevaSesion();
  const sol = await nuevaSesion();
  const ines = await nuevaSesion();
  const admin = await nuevaSesion();
  await Promise.all([
    entrar(anna, "ana@roles.test"), entrar(sol, "sol@roles.test"),
    entrar(ines, "ines@roles.test"), entrar(admin, "admin@roles.test"),
  ]);
  for (const ctx of [anna, sol, admin]) {
    await api(ctx, "/api/settings/team", 403, { method: "POST", data: altaLegacy("denegada@roles.test") });
    const lista = await api(ctx, "/api/settings/team", 200);
    assert(lista.members.every((m) => !("sedeIds" in m) && !("tieneRecepcion" in m)));
  }
  await api(admin, "/api/onboarding/status", 200);
  await api(anna, "/api/onboarding/status", 403);
  const adminPagina = await admin.newPage();
  await adminPagina.goto("/settings/team");
  await adminPagina.getByRole("link", { name: "Guía de inicio", exact: true }).waitFor();
  const anaPagina = await anna.newPage();
  await anaPagina.goto("/settings/team");
  assert.equal(await anaPagina.getByRole("link", { name: "Guía de inicio", exact: true }).count(), 0);
  assert.equal(await anaPagina.getByRole("button", { name: "Crear cuenta", exact: true }).count(), 0);
  assert.deepEqual((await api(anna, "/api/settings/sedes", 200)).sedes.map((sede) => sede.nombre), ["Centro"]);
  assert.deepEqual((await api(sol, "/api/settings/sedes", 200)).sedes.map((sede) => sede.nombre), ["Centro", "Norte"]);
  await api(sol, "/api/settings/sedes", 403, { method: "POST", data: { nombre: "Denegada" } });
  console.log("✓ T01–T02 y T06: altas, credenciales, compatibilidad de admin y rechazo directo");

  await sql`INSERT INTO organization (id, name, slug) VALUES ('org_ajena', 'Ajena', 'ajena')`;
  await sql`INSERT INTO sede (id, organization_id, nombre) VALUES ('sede_ajena', 'org_ajena', 'Sede ajena')`;
  assert(!(await api(propietario, "/api/settings/sedes", 200)).sedes.some((sede) => sede.id === "sede_ajena"));
  const solId = cuenta("sol@roles.test").id;
  await api(propietario, `/api/settings/team/${solId}`, 404,
    { method: "PATCH", data: { role: "supervisor", sedeIds: ["sede_ajena"] } });
  const editando = pagina.getByRole("article", { name: "Sol Norte" });
  await editando.getByRole("button", { name: "Editar rol y sedes" }).click();
  await editando.getByLabel("Norte", { exact: true }).uncheck();
  await editando.getByRole("button", { name: "Guardar cambios" }).click();
  await editando.getByRole("button", { name: "Editar rol y sedes" }).waitFor();
  assert.deepEqual((await api(sol, "/api/settings/sedes", 200)).sedes.map((sede) => sede.nombre), ["Centro"]);
  const ownerId = cuenta("eva@roles.test").id;
  await api(propietario, `/api/settings/team/${ownerId}`, 409,
    { method: "PATCH", data: { role: "member", sedeIds: [ids.Centro] } });
  for (const accion of ["update-member-role", "remove-member", "leave", "invite-member", "accept-invitation"]) {
    await api(propietario, `/api/auth/organization/${accion}`, 404, { method: "POST", data: {} });
  }
  console.log("✓ T07: cambio de alcance con sesión abierta y último propietario protegido");

  const guardarNumero = (phoneNumberId) => api(propietario, "/api/settings/whatsapp", 200, {
    method: "PUT", data: { wabaId: "WABA-068", phoneNumberId, token: "token-ficticio", messagingAccountId: "" },
  });
  await guardarNumero(numero);
  await pagina.reload();
  const tarjetaInes = pagina.getByRole("article", { name: "Inés Sur" });
  await tarjetaInes.getByRole("button", { name: "Conceder acceso" }).click();
  await tarjetaInes.getByRole("button", { name: "Revocar acceso" }).waitFor();
  await editando.getByRole("button", { name: "Conceder acceso" }).click();
  await editando.getByRole("button", { name: "Revocar acceso" }).waitFor();

  const numerosPara = async (ctx) => (await api(ctx, "/api/settings/team/recepcion", 200)).numeros.map((n) => n.phoneNumberId);
  assert.deepEqual(await numerosPara(anna), []);
  assert.deepEqual(await numerosPara(ines), [numero]);
  assert.deepEqual(await numerosPara(sol), [numero]);
  const editarPermiso = (ctx, status, phoneNumberId) => api(ctx, "/api/settings/team/recepcion", status, {
    method: "PATCH", data: { memberId: solId, phoneNumberId, permitir: true },
  });
  await guardarNumero(numero);
  assert.deepEqual(await numerosPara(sol), [numero]);
  await editarPermiso(ines, 403, numero);
  await sql`
    INSERT INTO meta_credentials (id, organization_id, waba_id, phone_number_id, token_cipher, token_iv, token_tag)
    VALUES ('cred_ajena', 'org_ajena', 'waba_ajena', ${ajeno}, 'sintetico', 'sintetico', 'sintetico')
  `;
  await editarPermiso(propietario, 404, ajeno);
  const [membresia] = await sql`SELECT organization_id FROM member WHERE id = ${solId}`;
  await assert.rejects(sql`
    INSERT INTO miembro_recepcion (organization_id, member_id, phone_number_id)
    VALUES (${membresia.organization_id}, ${solId}, ${ajeno})
  `, { code: "23503", constraint_name: "miembro_recepcion_numero_fk" });
  await editando.getByRole("button", { name: "Revocar acceso" }).click();
  await editando.getByRole("button", { name: "Conceder acceso" }).waitFor();
  assert.deepEqual(await numerosPara(sol), []);
  await guardarNumero("PN-068-NUEVO");
  assert.deepEqual(await numerosPara(ines), []);
  assert.deepEqual(await api(propietario, "/api/dev/wa-mock/outbox", 200), outboxInicial);
  console.log("✓ T08: concesión, revocación, rechazo de número ajeno y reemplazo sin trasladar permisos");

  await guardarNumero(numero);
  const apiRuteo = "/api/settings/whatsapp/routing";
  const dedicacion = (sedeId) => ({ phoneNumberId: numero, configuracion: { mode: "dedicated", sedeId } });
  await api(anna, apiRuteo, 403);
  await api(anna, apiRuteo, 403, { method: "PUT", data: dedicacion(ids.Centro) });
  await api(propietario, apiRuteo, 200, { method: "PUT", data: dedicacion(ids.Centro) });
  assert.deepEqual((await api(propietario, apiRuteo, 200)).config,
    { mode: "dedicated", sedeId: ids.Centro });

  const recepcionAjena = { mode: "dedicated", sedeId: "sede_ajena" };
  await api(propietario, apiRuteo, 404, {
    method: "PUT", data: { phoneNumberId: numero, configuracion: recepcionAjena },
  });
  await pagina.goto("/settings/whatsapp");
  await pagina.getByRole("heading", { name: "Recepción por sede" }).waitFor();
  await pagina.getByLabel("Sede del número").selectOption(ids.Norte);
  await pagina.getByRole("button", { name: "Guardar recepción" }).click();
  await pagina.getByRole("status").filter({ hasText: "Configuración guardada" }).waitFor();
  await pagina.reload();
  assert.equal(await pagina.getByLabel("Sede del número").inputValue(), ids.Norte);
  assert.deepEqual((await api(propietario, apiRuteo, 200)).config,
    { mode: "dedicated", sedeId: ids.Norte });
  console.log("✓ T10: regla dedicada visible tras recargar y sede ajena rechazada");

  await pagina.getByRole("radio", { name: "Este número se comparte entre varias sedes" }).check();
  const pregunta = pagina.getByLabel("Pregunta para identificar la sede");
  await pregunta.fill("¿En qué ciudad te encuentras?");
  await pagina.getByRole("button", { name: "Añadir respuesta" }).click();
  await pagina.getByRole("button", { name: "Añadir respuesta" }).click();
  await pagina.getByRole("button", { name: "Añadir respuesta" }).click();
  const respuestas = pagina.getByLabel("Ciudad o respuesta");
  const sedesRespuesta = pagina.getByLabel("Sede asignada");
  for (const [index, [ciudad, sedeId]] of [
    ["Cali", ids.Norte], ["Palmira", ids.Norte], ["Bogotá", ids.Centro],
  ].entries()) {
    await respuestas.nth(index).fill(ciudad);
    await sedesRespuesta.nth(index).selectOption(sedeId);
  }
  await pagina.getByRole("button", { name: "Guardar recepción" }).click();
  await pagina.getByRole("status").filter({ hasText: "Configuración guardada" }).waitFor();
  await pagina.reload();
  assert.equal(await pregunta.inputValue(), "¿En qué ciudad te encuentras?");
  assert.deepEqual(await Promise.all([0, 1, 2].map(async (index) => [
    await respuestas.nth(index).inputValue(),
    await sedesRespuesta.nth(index).inputValue(),
  ])).then((filas) => filas.sort()), [["Bogotá", ids.Centro], ["Cali", ids.Norte], ["Palmira", ids.Norte]]);

  const compartida = (reglas) => ({
    phoneNumberId: numero,
    configuracion: {
      mode: "shared",
      pregunta: "¿En qué ciudad te encuentras?",
      respuestas: reglas,
    },
  });
  const configuracionCompartida = await api(propietario, apiRuteo, 200);
  assert.equal(configuracionCompartida.config.mode, "shared");
  assert.deepEqual(configuracionCompartida.config.respuestas.map(({ respuesta, normalizada, sedeId }) =>
    [respuesta, normalizada, sedeId]).sort(), [
    ["Bogotá", "bogota", ids.Centro],
    ["Cali", "cali", ids.Norte],
    ["Palmira", "palmira", ids.Norte],
  ]);
  await api(propietario, apiRuteo, 422, {
    method: "PUT",
    data: compartida([
      { respuesta: "Bogotá", sedeId: ids.Centro },
      { respuesta: " BOGOTA! ", sedeId: ids.Norte },
    ]),
  });
  assert.deepEqual((await api(propietario, apiRuteo, 200)).config, configuracionCompartida.config);
  console.log("✓ T11: varias respuestas por sede, recarga y equivalencias normalizadas rechazadas");


  const listarHilos = async (ctx) => (await api(ctx, "/api/conversations", 200)).conversations;
  const hablar = (data) => api(propietario, "/api/dev/wa-mock/inbound", 200, {
    method: "POST", data: { phoneNumberId: numero, ...data },
  });
  const esperarHasta = async (leer, descripcion) => {
    for (let intento = 0; intento < 42; intento++) {
      const dato = await leer();
      if (dato) return dato;
      await espera(200);
    }
    assert.fail(descripcion);
  };
  const mensajes = async (ctx, id) => (await api(ctx, `/api/conversations/${id}/messages`, 200)).messages;
  const cambiarTrabajo = (ctx, id, estado, data) => api(ctx, `/api/conversations/${id}/trabajo`, estado, { method: "POST", data });
  const editarMiembro = (id, role, sedeIds) => api(propietario, `/api/settings/team/${id}`, 200,
    { method: "PATCH", data: { role, sedeIds } });
  await editarMiembro(solId, "supervisor", [ids.Centro, ids.Norte]);
  await editarMiembro(cuenta("ines@roles.test").id, "member", [ids.Norte]);
  const nueva = { from: "573000680001", name: "María Tramos", waMessageId: "wamid.068.centro", text: "solo Centro" };
  await api(propietario, apiRuteo, 200, { method: "PUT", data: dedicacion(ids.Centro) });
  await hablar(nueva);
  await hablar(nueva);
  const centro = await esperarHasta(async () => (await listarHilos(anna)).find((hilo) => hilo.contact.name === nueva.name),
    "Ana debe ver la entrada dedicada");
  assert.equal(centro.tramo.sedeId, ids.Centro);
  assert.equal(centro.trabajo.estado, "cola");
  assert.equal((await listarHilos(ines)).some((hilo) => hilo.id === centro.id), false);
  assert.equal((await mensajes(anna, centro.id)).length, 1);
  const bandejaAna = await anna.newPage();
  await bandejaAna.goto("/inbox");
  await bandejaAna.getByLabel("Sede de la bandeja", { exact: true }).filter({ hasText: "Centro" }).waitFor();
  const vistasAna = bandejaAna.getByRole("group", { name: "Bandeja de trabajo" });
  assert.equal(await vistasAna.getByRole("button", { name: "Toda la sede", exact: true }).getAttribute("aria-pressed"), "true");
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).waitFor({ timeout: 6000 });
  await bandejaAna.getByRole("button", { name: /^Sin asignar\s*1$/ }).click();
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).click();
  assert.equal(await bandejaAna.getByRole("button", { name: "Agendar cita", exact: true }).count(), 0);
  await bandejaAna.getByLabel("Sede de la conversación").filter({ hasText: "Centro" }).waitFor();

  // Un entrante que atiende la IA todavía carece de fila de trabajo humano.
  const atendidaPorIa = { from: "573000680009", name: "Cliente con IA", waMessageId: "wamid.068.con-ia", text: "¿Cuál es el horario?" };
  await hablar(atendidaPorIa);
  const hiloIa = await esperarHasta(async () => (await listarHilos(anna)).find((hilo) => hilo.contact.name === atendidaPorIa.name),
    "La sede debe recibir el hilo de prueba");
  await sql`DELETE FROM trabajo_conversacion WHERE organization_id = ${membresia.organization_id}
    AND conversation_id = ${hiloIa.id}`;
  const habilitadoIa = (await listarHilos(anna)).find((hilo) => hilo.id === hiloIa.id);
  assert(habilitadoIa.aiEnabled && !habilitadoIa.handoffAt && !habilitadoIa.trabajo);
  await bandejaAna.reload();
  await bandejaAna.getByRole("button", { name: /^Sin asignar\s*\d+$/ }).click();
  await bandejaAna.getByRole("button", { name: /Cliente con IA/ }).getByText("En atención con IA", { exact: true }).waitFor({ timeout: 6000 });
  await bandejaAna.getByRole("button", { name: /^Sin asignar\s*2$/ }).waitFor();
  const colaHumana = vistasAna.getByRole("button", { name: "Cola humana", exact: true });
  await colaHumana.focus();
  await bandejaAna.keyboard.press("Space");
  assert.equal(await colaHumana.getAttribute("aria-pressed"), "true");
  assert.equal(await vistasAna.locator('button[aria-pressed="true"]').count(), 1);
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).click();
  assert.equal(await bandejaAna.getByRole("button", { name: /Cliente con IA/ }).count(), 0);
  assert(!(await listarHilos(ines)).some((hilo) => hilo.id === hiloIa.id));
  console.log("✓ Sin asignar distingue IA de la cola humana y respeta la sede");
  const bandejaInes = await ines.newPage();
  await bandejaInes.goto(`/inbox?conversation=${centro.id}`);
  await bandejaInes.getByText("Elige una conversación para ver el hilo").waitFor();
  assert.equal(await bandejaInes.getByRole("button", { name: /María Tramos/ }).count(), 0);
  const cita = "bk_068_sede";
  if (salud.features.agenda) {
    await sql`
      INSERT INTO booking (id, organization_id, contact_id, conversation_id, scheduled_at, duration_minutes)
      VALUES (${cita}, ${membresia.organization_id}, ${centro.contact.id}, ${centro.id}, now() + interval '1 day', 30)
    `;
    await api(anna, `/api/bookings/${cita}`, 200);
    await api(ines, `/api/bookings/${cita}`, 404);
    await api(anna, `/api/bookings/${cita}`, 403, { method: "PATCH", data: { action: "cancel" } });
  }

  await cambiarTrabajo(anna, centro.id, 403, { accion: "asumir", version: centro.trabajo.version });

  const tomaApi = `/api/conversations/${centro.id}/trabajo`;
  const simultaneas = await Promise.all([propietario, sol].map((ctx) => ctx.request.post(tomaApi,
    { data: { accion: "asumir", version: centro.trabajo.version }, headers: { origin: base.origin } })));
  assert.deepEqual(simultaneas.map((res) => res.status()).sort(), [200, 409]);
  const titular = simultaneas[0].ok() ? propietario : sol;
  const trabajo = (await listarHilos(titular)).find((hilo) => hilo.id === centro.id).trabajo;
  await vistasAna.getByRole("button", { name: "Toda la sede", exact: true }).click();
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).waitFor({ timeout: 6000 });
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).getByText(`A cargo de ${trabajo.responsable}`, { exact: true }).waitFor();
  await bandejaAna.getByRole("button", { name: /^A mi cargo\s*0$/ }).waitFor();
  await bandejaAna.getByText("Solo lectura · Conversación asignada", { exact: true }).waitFor();
  await bandejaAna.getByLabel("Buscar conversación").fill(nueva.name);
  await bandejaAna.getByRole("tab", { name: /^Todas\s*1$/ }).waitFor();
  await bandejaAna.getByRole("tab", { name: /^No leídas\s*0$/ }).click();
  assert.equal(await bandejaAna.getByRole("button", { name: /María Tramos/ }).count(), 0);
  await bandejaAna.getByRole("tab", { name: /^Todas\s*1$/ }).click();
  await bandejaAna.getByRole("button", { name: /María Tramos/ }).waitFor();
  console.log("✓ El operador ve trabajo abierto ajeno sin buscar, identifica la lectura y conserva su contador");
  const bandejaSol = await sol.newPage();
  await bandejaSol.goto("/inbox");
  const sedesDeSol = bandejaSol.getByLabel("Sede de la bandeja", { exact: true });
  await sedesDeSol.selectOption(ids.Norte);
  assert.deepEqual(await sedesDeSol.locator("option").allTextContents(), ["Mis sedes", "Centro", "Norte"]);
  await bandejaSol.getByRole("button", { name: /^Sin asignar\s*\d+$/ }).click();
  await bandejaSol.getByLabel("Buscar conversación").fill(nueva.name);
  await bandejaSol.getByRole("tab", { name: /^Todas\s*0$/ }).waitFor();
  await bandejaSol.getByRole("tab", { name: /^No leídas\s*0$/ }).click();
  assert.equal(await bandejaSol.getByRole("button", { name: /María Tramos/ }).count(), 0);
  await bandejaSol.close();
  await api(titular, `/api/conversations/${centro.id}/notes`, 201,
    { method: "POST", data: { texto: "nota privada Centro" } });
  await api(titular, `/api/contacts/${centro.contact.id}`, 200,
    { method: "PATCH", data: { ficha: { privada: "dato Centro" } } });
  await hablar({
    ...nueva, type: "image", waMessageId: "wamid.068.adjunto", mediaId: "media_068",
    mimeType: "image/jpeg", caption: "adjunto Centro",
  });
  const adjunto = await esperarHasta(async () =>
    (await mensajes(anna, centro.id)).find((m) => m.media?.assetId)?.media,
  "El adjunto debe aparecer en Centro");
  await api(anna, `/api/media/${adjunto.assetId}`, 200);
  await api(ines, `/api/media/${adjunto.assetId}`, 404);
  const escuchar = async (ctx) => {
    const observadora = await ctx.newPage();
    await observadora.goto("/api/health");
    await observadora.evaluate(() => new Promise((resolve, reject) => {
      const stream = new EventSource("/api/events");
      window.stream068 = stream;
      window.eventos068 = [];
      for (const tipo of ["message.new", "conversation.scope", "access.changed"]) {
        stream.addEventListener(tipo, (evento) => window.eventos068.push({ tipo, datos: evento.data }));
      }
      stream.onopen = resolve;
      stream.onerror = reject;
    }));
    return observadora;
  };
  const [observadoraCentro, observadoraNorte] = await Promise.all([escuchar(anna), escuchar(ines)]);
  await pagina.goto(`/inbox?conversation=${centro.id}`);
  const sedeBandeja = pagina.getByLabel("Sede de la bandeja", { exact: true });
  assert.equal(await sedeBandeja.inputValue(), "");
  await sedeBandeja.selectOption(ids.Centro);
  await pagina.getByLabel("Sede de la conversación").filter({ hasText: "Centro" }).waitFor();
  await pagina.getByRole("button", { name: "Cambiar de sede" }).click();
  await pagina.getByLabel("Sede de destino", { exact: true }).selectOption(ids.Norte);
  await pagina.getByLabel("Nota para la sede de destino").fill("nota para Norte");
  await pagina.getByRole("button", { name: "Confirmar destino" }).click();
  await pagina.getByLabel("Sede de la conversación").filter({ hasText: "Norte" }).waitFor();
  assert.equal(await pagina.getByRole("button", { name: /María Tramos/ }).count(), 0);
  const norte = await esperarHasta(async () => (await listarHilos(ines)).find((hilo) => hilo.id === centro.id),
    "Inés debe ver el nuevo tramo");
  assert.notEqual(norte.tramo.id, centro.tramo.id);
  assert.equal(norte.tramo.sedeId, ids.Norte);
  assert.equal(norte.trabajo.estado, "cola");
  if (salud.features.agenda) {
    await api(anna, `/api/bookings/${cita}`, 404);
    await api(anna, `/api/bookings/${cita}`, 404, { method: "PATCH", data: { action: "cancel" } });
    await api(ines, `/api/bookings/${cita}`, 403, { method: "PATCH", data: { action: "cancel" } });
    const { booking } = await api(propietario, `/api/bookings/${cita}`, 200);
    const { settings } = await api(propietario, "/api/calendar/settings", 200);
    const fecha = new Intl.DateTimeFormat("sv-SE", {
      timeZone: settings.timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(booking.scheduledAtUtc));
    await pagina.goto(`/bookings?vista=dia&fecha=${fecha}`);
    await pagina.getByRole("button", { name: /María Tramos/ }).click();
    await pagina.getByRole("button", { name: "Cancelar cita", exact: true }).click();
    // 070: el botón del panel solo abre la confirmación.
    await pagina.getByRole("dialog", { name: /^¿Cancelar la cita de María Tramos / })
      .getByRole("button", { name: "Cancelar cita", exact: true }).click();
    await pagina.getByRole("dialog", { name: "Cita — María Tramos" })
      .getByText("Cancelada", { exact: true }).waitFor();
    assert.equal((await api(ines, `/api/bookings/${cita}`, 200)).booking.status, "cancelada");
    assert.equal((await listarHilos(propietario)).find((hilo) => hilo.id === centro.id).trabajo.estado, "cola");
    await api(propietario, `/api/bookings/${cita}`, 200, { method: "PATCH", data: { action: "cancel" } });
    console.log("✓ Propietario cancela desde Citas sin asumir el hilo; el acceso fuera de sede permanece cerrado");
    console.log("✓ Agenda activa aplica lectura por sede y operación por responsable");
  }

  assert.equal((await listarHilos(anna)).find((hilo) => hilo.id === centro.id).soloHistorial, true);
  const invalidado = await titular.request.post(`/api/conversations/${centro.id}/messages`, {
    data: { text: "Envio obsoleto" },
    headers: { "x-vocero-tramo": centro.tramo.id, "x-vocero-version-trabajo": String(trabajo.version) },
  });
  assert.equal(invalidado.status(), 409);
  assert.deepEqual((await api(ines, `/api/conversations/${centro.id}/notes`, 200)).notas.map((n) => n.texto), ["nota para Norte"]);
  assert.deepEqual((await api(ines, `/api/contacts/${centro.contact.id}`, 200)).contact.ficha, {});
  await api(ines, `/api/media/${adjunto.assetId}`, 404);
  await hablar({ ...nueva, text: "solo Norte", waMessageId: "wamid.068.norte", replyTo: nueva.waMessageId });
  const deNorte = await esperarHasta(async () =>
    (await mensajes(ines, centro.id)).find((m) => m.text === "solo Norte"), "Inés debe leer el segundo entrante");
  assert.equal(deNorte.replyTo?.text ?? null, null);
  assert.equal((await mensajes(anna, centro.id)).some((m) => m.text === "solo Norte"), false);
  await observadoraNorte.waitForFunction(() => window.eventos068.some(({ tipo, datos }) =>
    tipo === "message.new" && datos.includes("solo Norte")));
  const eventosCentro = await observadoraCentro.evaluate(() => window.eventos068);
  assert(eventosCentro.some(({ tipo }) => tipo === "conversation.scope"));
  assert(!eventosCentro.some(({ datos }) => datos.includes("solo Norte")));
  await Promise.all([observadoraCentro.close(), observadoraNorte.close()]);
  await api(sol, `/api/conversations/${centro.id}/sede`, 200, {
    method: "POST", data: { tramoId: norte.tramo.id, sedeId: ids.Centro, nota: "nota para Centro" },
  });
  await hablar({ ...nueva, text: "regresó a Centro", waMessageId: "wamid.068.regreso" });
  const deCentro = await esperarHasta(async () => {
    const lista = await mensajes(anna, centro.id);
    return lista.some((m) => m.text === "regresó a Centro") ? lista : null;
  }, "Ana debe ver el regreso");
  assert(deCentro.some((m) => m.text === "solo Centro"));
  assert(!deCentro.some((m) => m.text === "solo Norte"));
  assert.deepEqual((await mensajes(ines, centro.id)).map((m) => m.text), ["solo Norte"]);
  assert.deepEqual(await api(propietario, "/api/dev/wa-mock/outbox", 200), outboxInicial);
  console.log("✓ Entrada dedicada, asignación concurrente y traslado Centro→Norte→Centro con adjunto, nota, cita y ficha separados");

  // Sin tomar la conversación (María sigue en la cola de Centro): etapa, monto,
  // prioridad, notas y ficha son de propietario y supervisor; el operador espera a tenerla.
  const tablero = await api(propietario, "/api/pipeline/board", 200);
  const tratoDe = async (contactId) => (await api(propietario, "/api/pipeline/board", 200)).leads
    .find((lead) => lead.contact.id === contactId);
  const maria = await tratoDe(centro.contact.id);
  const etapa = (nombre) => tablero.stages.find((s) => s.name === nombre);
  const rutaTrato = `/api/pipeline/leads/${maria.id}`;
  const rutaMaria = `/api/contacts/${centro.contact.id}`;
  const sinTomar = { id: centro.id, trabajo: (await listarHilos(propietario)).find((hilo) => hilo.id === centro.id).trabajo };
  assert.deepEqual([sinTomar.trabajo.estado, sinTomar.trabajo.propio, sinTomar.trabajo.responsable], ["cola", false, null]);
  for (const [ctx, nombre, monto] of [[propietario, "Interesado", 150000], [sol, "En conversación", 90000]]) {
    const cambio = { stageId: etapa(nombre).id, position: 0, amountCents: monto, priority: "alta" };
    await api(ctx, rutaTrato, 200, { method: "PATCH", data: cambio });
    await api(ctx, rutaMaria, 200, { method: "PATCH", data: { notes: `nota de ${nombre}`, ficha: { interes: nombre } } });
    const trato = await tratoDe(centro.contact.id);
    assert.deepEqual([trato.stageId, trato.amountCents, trato.priority], [etapa(nombre).id, monto, "alta"]);
    const { contact } = await api(propietario, rutaMaria, 200);
    assert.deepEqual([contact.notes, contact.ficha.interes], [`nota de ${nombre}`, nombre]);
    // Pausar al agente sí es de quien lleva la conversación.
    await api(ctx, rutaMaria, 403, { method: "PATCH", data: { aiPaused: true } });
  }
  for (const [ctx, estado] of [[anna, 403], [ines, 404]]) {
    await api(ctx, rutaTrato, estado, { method: "PATCH", data: { stageId: etapa("Interesado").id } });
    await api(ctx, rutaMaria, estado, { method: "PATCH", data: { notes: "nota ajena" } });
  }
  assert.equal((await api(propietario, rutaMaria, 200)).contact.notes, "nota de En conversación");
  assert.deepEqual((await listarHilos(propietario)).find((hilo) => hilo.id === centro.id).trabajo, sinTomar.trabajo,
    "Editar no toma la conversación");

  const parche = (pag, ruta) => pag.waitForResponse((res) =>
    res.request().method() === "PATCH" && new URL(res.url()).pathname === ruta);
  await pagina.goto("/pipeline");
  const columna = (nombre) => pagina.getByText(nombre, { exact: true }).first();
  const tarjetaMaria = pagina.getByRole("button", { name: "Abrir el trato de María Tramos" });
  const origen = await tarjetaMaria.boundingBox();
  const meta = await columna("Interesado").boundingBox();
  const arrastre = parche(pagina, rutaTrato);
  await pagina.mouse.move(origen.x + 40, origen.y + 12);
  await pagina.mouse.down();
  await pagina.mouse.move(origen.x + 60, origen.y + 12, { steps: 4 });
  await pagina.mouse.move(meta.x + 60, meta.y + 60, { steps: 12 });
  await pagina.mouse.up();
  assert.equal((await arrastre).status(), 200);
  assert.equal((await tratoDe(centro.contact.id)).stageId, etapa("Interesado").id);
  await pagina.reload();
  await tarjetaMaria.click();
  const cajon = pagina.getByRole("dialog", { name: "Trato de María Tramos" });
  assert.equal(await cajon.getByRole("button", { name: "Mover a Interesado" }).getAttribute("aria-pressed"), "true");
  // Un rechazo del servidor deshace el cambio y se dice, también desde el cajón.
  await pagina.route(`**${rutaTrato}`, (ruta) => ruta.fulfill({ status: 403, contentType: "application/json",
    body: JSON.stringify({ error: { code: "forbidden", message: "Motivo de prueba" } }) }));
  await cajon.getByRole("button", { name: "Mover a Nuevo" }).click();
  await pagina.getByRole("alert").filter({ hasText: "Motivo de prueba" }).waitFor();
  await cajon.locator('button[aria-label="Mover a Interesado"][aria-pressed="true"]').waitFor();
  await pagina.unroute(`**${rutaTrato}`);
  await pagina.getByRole("button", { name: "Cerrar el aviso" }).click();
  assert.equal(await pagina.getByRole("alert").filter({ hasText: "Motivo de prueba" }).count(), 0);

  const abrirPanel = async (pag, conversacion) => {
    await pag.goto(`/inbox?conversation=${conversacion}`);
    const etapas = pag.getByText("Etapa del pipeline", { exact: true });
    await Promise.race([etapas.waitFor(), pag.getByRole("button", { name: "Mostrar detalles" }).waitFor()]);
    if (!await etapas.isVisible()) await pag.getByRole("button", { name: "Mostrar detalles" }).click();
    await etapas.waitFor();
  };
  await abrirPanel(bandejaAna, centro.id);
  const rechazo = parche(bandejaAna, rutaTrato);
  await bandejaAna.getByRole("button", { name: "Mover a Nuevo" }).first().click();
  assert.equal((await rechazo).status(), 403);
  await bandejaAna.getByRole("alert").filter({ hasText: "Solo quien lleva la conversación de este contacto puede cambiarlo" }).waitFor();
  const notasAna = parche(bandejaAna, rutaMaria);
  await bandejaAna.getByRole("button", { name: "Guardar notas del contacto" }).click();
  assert.equal((await notasAna).status(), 403);
  await bandejaAna.getByRole("alert").filter({ hasText: "Pídele el cambio a esa persona o a un supervisor" }).waitFor();
  await abrirPanel(pagina, centro.id);
  const desdePanel = parche(pagina, rutaTrato);
  await pagina.getByRole("button", { name: "Mover a En conversación" }).first().click();
  assert.equal((await desdePanel).status(), 200);
  assert.equal((await tratoDe(centro.contact.id)).stageId, etapa("En conversación").id);
  await api(propietario, rutaMaria, 200, { method: "PATCH", data: { notes: null, ficha: { interes: null } } });
  await api(propietario, rutaTrato, 200, { method: "PATCH", data: { stageId: maria.stageId, amountCents: null, priority: null } });
  console.log("✓ Propietario y supervisor editan el contacto y su etapa sin tomar la conversación; al operador se le dice por qué no");

  await api(propietario, apiRuteo, 200, {
    method: "PUT", data: compartida([{ respuesta: "Cali", sedeId: ids.Norte }, { respuesta: "Bogotá", sedeId: ids.Centro }]),
  });
  await editarPermiso(propietario, 200, numero);
  const otro = { from: "573000680002", name: "Cliente Recepción", waMessageId: "wamid.068.recepcion", text: "Buenos días" };
  await hablar(otro);
  const enRecepcion = await esperarHasta(async () => (await listarHilos(sol)).find((hilo) => hilo.contact.name === otro.name),
    "Sol debe ver el número autorizado");
  assert.equal(enRecepcion.tramo.phoneNumberId, numero);
  assert((await listarHilos(anna)).every((hilo) => hilo.id !== enRecepcion.id));
  await api(anna, `/api/conversations/${enRecepcion.id}/messages`, 404);
  await pagina.goto(`/inbox?conversation=${enRecepcion.id}`);
  await pagina.getByLabel("Sede de la conversación").filter({ hasText: "Recepción" }).waitFor();
  await pagina.getByRole("button", { name: /^Recepción\s*1$/ }).waitFor();
  await pagina.getByRole("button", { name: /^Sin asignar\s*\d+$/ }).click();
  await pagina.getByRole("button", { name: /Cliente Recepción/ }).waitFor();
  await vistasAna.getByRole("button", { name: /^Recepción\s*0$/ }).click();
  assert.equal(await bandejaAna.getByLabel("Sede de la bandeja", { exact: true }).count(), 0);
  await bandejaAna.getByText("Sin asignar en Recepción: 0", { exact: true }).waitFor();
  assert.equal(await bandejaAna.getByRole("button", { name: /Cliente Recepción/ }).count(), 0);
  if (process.env.BOT_API_KEY) {
    const bot = async (ruta, estado, data) => {
      const res = await propietario.request.fetch(ruta, {
        method: data ? "POST" : "GET", data,
        headers: { "x-api-key": process.env.BOT_API_KEY },
      });
      assert.equal(res.status(), estado, ruta);
      return res.json();
    };
    const ruteo = { action: "route", conversationId: enRecepcion.id, operationId: randomUUID(), response: " CÁLI! " };
    const contexto = await bot(`/api/bot/context?conversationId=${enRecepcion.id}`, 200);
    assert.equal(contexto.routing.question, "¿En qué ciudad te encuentras?");
    await bot("/api/bot/routing", 409, ruteo);
    await sql`UPDATE agent_profile SET tools = '["enrutar","repartir"]'::jsonb WHERE organization_id = ${membresia.organization_id}`;
    const sinSede = await bot("/api/bot/routing", 200, { ...ruteo, operationId: randomUUID(), response: "Otra ciudad" });
    assert.equal(sinSede.state, "reception");
    const decidido = await bot("/api/bot/routing", 200, ruteo);
    assert.equal(decidido.sedeId, ids.Norte);
    assert.deepEqual(await bot("/api/bot/routing", 200, ruteo), decidido);
    await bot("/api/bot/routing", 409, { ...ruteo, response: "Bogotá" });
    const viejo = { conversationId: enRecepcion.id, reason: "cliente" };
    assert.deepEqual(await bot("/api/bot/handoff", 200, viejo), { ok: true });
    assert.deepEqual(await bot("/api/bot/handoff", 200, viejo), { ok: true });
    console.log("✓ Recepción con permiso, herramienta apagada, enrutamiento idempotente y handoff compatible");

    const solicitudHumana = { from: "573000680005", name: "Atención Oral 10",
      waMessageId: "wamid.068.oral10", text: "Quiero hablar con una persona" };
    await api(propietario, apiRuteo, 200, { method: "PUT", data: dedicacion(ids.Centro) });
    await hablar(solicitudHumana);
    const humano = await esperarHasta(async () => (await listarHilos(anna)).find(
      (hilo) => hilo.contact.name === solicitudHumana.name), "El hilo de atención debe llegar a la sede");
    // Aísla la transición del cerebro del estado manual por defecto de la instancia local.
    await sql`UPDATE conversation SET ai_enabled = true, handoff_at = NULL, handoff_reason = NULL
      WHERE id = ${humano.id} AND organization_id = ${membresia.organization_id}`;
    const traspaso = { conversationId: humano.id, reason: "cliente" };
    await bot("/api/bot/handoff", 200, traspaso);
    await bot("/api/bot/handoff", 200, traspaso);
    await bandejaAna.goto(`/inbox?conversation=${humano.id}`);
    await bandejaAna.getByText("Mensajes del cliente antes del traspaso", { exact: true }).click();
    await bandejaAna.getByRole("region", { name: "Contexto del traspaso" }).getByText(solicitudHumana.text, { exact: true }).waitFor();
    const recogido = (await listarHilos(anna)).find((hilo) => hilo.id === humano.id);
    assert.equal(recogido.handoffReason, "cliente");
    assert.equal(recogido.trabajo.estado, "cola");
    assert.equal(recogido.trabajo.responsable, null);
    await api(ines, `/api/conversations/${humano.id}/messages`, 404);

    await pagina.goto(`/inbox?conversation=${humano.id}`);
    const atencion = pagina.getByRole("region", { name: "Atención", exact: true });
    await atencion.getByRole("button", { name: "Tomar conversación" }).click();
    await atencion.getByText("A tu cargo", { exact: true }).waitFor();
    const texto = "Ya te atiendo en Oral 10.";
    await pagina.getByPlaceholder("Escribe una respuesta…").fill(texto);
    await pagina.getByRole("button", { name: "Enviar", exact: true }).click();
    await esperarHasta(async () => (await mensajes(propietario, humano.id)).find((m) => m.text === texto),
      "La respuesta humana debe quedar visible");
    const { outbox } = await api(propietario, "/api/dev/wa-mock/outbox", 200);
    assert.equal(outbox.filter((m) => m.to === solicitudHumana.from && m.body.text?.body === texto).length, 1);
    await cambiarTrabajo(propietario, humano.id, 409, { accion: "asumir", version: recogido.trabajo.version });
    await atencion.getByRole("button", { name: "Asignar", exact: true }).click();
    await atencion.getByText(/Fuera de turno:/).waitFor();
    const turnoAna = bandejaAna.getByRole("group", { name: "Mi turno" });
    await turnoAna.getByText("Fuera de línea", { exact: true }).waitFor();
    await turnoAna.getByRole("button", { name: "Iniciar turno" }).click();
    await turnoAna.getByText("En línea", { exact: true }).waitFor();
    const selector = atencion.getByLabel("Persona responsable");
    const anaId = cuenta("ana@roles.test").id;
    await selector.locator(`option[value="${anaId}"]`).waitFor({ state: "attached" });
    await selector.selectOption(anaId);
    const finalizarTurno = turnoAna.getByRole("button", { name: "Finalizar turno" });
    await finalizarTurno.click();
    const cierre = bandejaAna.getByRole("dialog", { name: "Finalizar turno" });
    await cierre.waitFor();
    await bandejaAna.keyboard.press("Escape");
    await cierre.waitFor({ state: "hidden" });
    assert(await finalizarTurno.evaluate((elemento) => elemento === document.activeElement));
    await finalizarTurno.click();
    await cierre.getByRole("button", { name: "Finalizar turno" }).click();
    await turnoAna.getByText("Fuera de línea", { exact: true }).waitFor();
    const actual = (await listarHilos(propietario)).find((hilo) => hilo.id === humano.id);
    const fallo = await cambiarTrabajo(propietario, humano.id, 409,
      { accion: "asignar", version: actual.trabajo.version, memberId: anaId });
    assert.equal(fallo.error.code, "fuera_de_linea");
    await atencion.getByText(/La persona elegida ya no está disponible/).waitFor();
    await atencion.getByRole("button", { name: "Cancelar", exact: true }).click();
    const rutaCandidatos = `**/api/conversations/${humano.id}/trabajo`;
    await pagina.route(rutaCandidatos, (ruta) => ruta.fulfill({ status: 503, json: {} }));
    await atencion.getByRole("button", { name: "Asignar", exact: true }).click();
    await atencion.getByLabel("Persona responsable").locator("option").first()
      .filter({ hasText: "No se pudo cargar el equipo" }).waitFor({ state: "attached" });
    await atencion.getByRole("button", { name: "Cancelar", exact: true }).click();
    await pagina.unroute(rutaCandidatos);
    console.log("✓ O2: indicador de presencia, candidatos actualizados y revalidación del turno");
    await sql`UPDATE conversation SET last_inbound_at = now() - interval '2 days', updated_at = now()
      WHERE id = ${humano.id} AND organization_id = ${membresia.organization_id}`;
    await pagina.reload();
    await pagina.getByText("La ventana de 24 horas está cerrada.", { exact: true }).waitFor();
    console.log("✓ H1–H2 y S1–S2: traspaso, toma en el compositor, envío único, versión obsoleta, ventana cerrada y traslado");

    await editarMiembro(cuenta("ines@roles.test").id, "member", [ids.Sur]);
    const horas = (abierto) => Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((dia) =>
      [dia, abierto ? [{ start: "00:00", end: "23:59" }] : []]));
    const politicaSur = (abierto) => ({
      tipo: "sede", sedeId: ids.Sur, modoReparto: "individual", cupo: 1,
      horario: { weeklyHours: horas(abierto), timezone: "America/Bogota", umbralMinutos: 25, fechasCerradas: [] },
    });
    await api(ines, "/api/settings/operacion", 403, { method: "PUT", data: politicaSur(true) });
    const zona = "America/Bogota";
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: zona, dateStyle: "short" }).format(new Date());
    const reapertura = new Date(Date.parse(`${hoy}T14:00:00Z`) + 2 * 86_400_000);
    const manana = new Date(Date.parse(`${hoy}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const cerrado = politicaSur(true);
    cerrado.horario.fechasCerradas = [hoy, manana];
    for (const dia of Object.keys(cerrado.horario.weeklyHours)) {
      cerrado.horario.weeklyHours[dia] = [{ start: "09:00", end: "18:00" }];
    }
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT", data: cerrado });
    await api(propietario, apiRuteo, 200, { method: "PUT", data: dedicacion(ids.Sur) });
    await api(ines, "/api/presencia", 200, { method: "PUT", data: { accion: "conectar", sessionId: randomUUID() } });
    await hablar({ from: "573000680003", name: "Cola Sur uno", waMessageId: "wamid.068.sur1", text: "Consulta uno" });
    await hablar({ from: "573000680004", name: "Cola Sur dos", waMessageId: "wamid.068.sur2", text: "Consulta dos" });
    const pendientes = await esperarHasta(async () => {
      const hilos = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return hilos.length === 2 ? hilos : null;
    }, "Dos hilos listos en la cola de Sur");
    assert(pendientes.every((hilo) => hilo.trabajo.estado === "cola"));
    const primero = pendientes.find((hilo) => hilo.contact.name === "Cola Sur uno");
    const segundo = pendientes.find((hilo) => hilo.contact.name === "Cola Sur dos");
    for (const hilo of [primero, segundo]) {
      await sql`UPDATE conversation SET ai_enabled = true, handoff_at = NULL, handoff_reason = NULL
        WHERE id = ${hilo.id} AND organization_id = ${membresia.organization_id}`;
    }
    const traspasoFueraDeHorario = { conversationId: primero.id, reason: "cliente" };
    assert.equal((await api(ines, "/api/presencia", 200)).estado, "online");
    const reintentos = await Promise.all([1, 2].map(() => bot("/api/bot/handoff", 200, traspasoFueraDeHorario)));
    assert.deepEqual(reintentos, [{ ok: true }, { ok: true }]);
    assert.equal((await listarHilos(ines)).find((hilo) => hilo.id === traspasoFueraDeHorario.conversationId).trabajo.estado, "cola");
    const fechaLocal = new Intl.DateTimeFormat("es-CO", {
      timeZone: zona, weekday: "long", day: "numeric", month: "long",
    }).format(reapertura);
    const horaLocal = new Intl.DateTimeFormat("es-CO", {
      timeZone: zona, hour: "numeric", minute: "2-digit", hour12: true,
    }).format(reapertura);
    const desde = `el ${fechaLocal} a partir de las ${horaLocal}`;
    const salientes = async (hilo) => (await api(propietario, "/api/dev/wa-mock/outbox", 200)).outbox
      .filter((m) => m.to === hilo.contact.phone).map((m) => m.body.text?.body);
    assert.deepEqual(await salientes(primero), [
      `Gracias por la paciencia. El equipo ya tiene el mensaje y podrá retomar la conversación ${desde}`,
    ]);
    await hablar({ from: "573000680007", name: "Despedida de Nea", waMessageId: "wamid.068.sur.nea", text: "Necesito hablar con alguien" });
    const conDespedida = await esperarHasta(async () => (await listarHilos(ines)).find((hilo) => hilo.contact.name === "Despedida de Nea"),
      "El hilo con despedida de Nea debe llegar a Sur");
    await sql`UPDATE conversation SET ai_enabled = true, handoff_at = NULL, handoff_reason = NULL
      WHERE id = ${conDespedida.id} AND organization_id = ${membresia.organization_id}`;
    const contextoDespedida = await bot(`/api/bot/context?conversationId=${conDespedida.id}`, 200);
    assert.equal(contextoDespedida.routing.staffOpen, false);
    assert.equal(contextoDespedida.routing.nextOpening, reapertura.toISOString());
    assert.equal(contextoDespedida.routing.nextOpeningLabel, desde);
    // Sin la coma de Intl («el lunes 7 de diciembre…»), como la escribió Nea en
    // Oral 10: sigue siendo la misma hora y no merece un segundo aviso.
    const despedida = `Con gusto le dejo tu consulta al equipo. Podrán retomar tu conversación ${desde.replace(",", "")}`;
    assert.notEqual(despedida.includes(desde), true, "La despedida de prueba debe diferir de la etiqueta");
    await bot("/api/bot/messages", 200, { conversationId: conDespedida.id, text: despedida });
    await bot("/api/bot/handoff", 200, { conversationId: conDespedida.id, reason: "cliente" });
    assert.deepEqual(await salientes(conDespedida), [despedida]);
    await api(propietario, `/api/conversations/${conDespedida.id}`, 200, { method: "DELETE" });
    // Si abre al día siguiente, el aviso lo dice: «mañana, jueves 17 de diciembre, a partir de…».
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT",
      data: { ...cerrado, horario: { ...cerrado.horario, fechasCerradas: [hoy] } } });
    await hablar({ from: "573000680008", name: "Abre mañana Sur", waMessageId: "wamid.068.sur.manana", text: "Necesito hablar con alguien" });
    const abreManana = await esperarHasta(async () => (await listarHilos(ines)).find((hilo) => hilo.contact.name === "Abre mañana Sur"),
      "El hilo del cierre hasta mañana debe llegar a Sur");
    await sql`UPDATE conversation SET ai_enabled = true, handoff_at = NULL, handoff_reason = NULL
      WHERE id = ${abreManana.id} AND organization_id = ${membresia.organization_id}`;
    await bot("/api/bot/handoff", 200, { conversationId: abreManana.id, reason: "cliente" });
    const fechaManana = new Intl.DateTimeFormat("es-CO", {
      timeZone: zona, weekday: "long", day: "numeric", month: "long",
    }).format(new Date(`${manana}T14:00:00Z`)).replace(",", "");
    assert.deepEqual(await salientes(abreManana), [
      `Gracias por la paciencia. El equipo ya tiene el mensaje y podrá retomar la conversación mañana, ${fechaManana}, a partir de las ${horaLocal}`,
    ]);
    await api(propietario, `/api/conversations/${abreManana.id}`, 200, { method: "DELETE" });
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT", data: cerrado });
    await hablar({ from: "573000680006", name: "Ventana cerrada Sur", waMessageId: "wamid.068.sur.ventana", text: "Quiero hablar con el equipo" });
    const sinVentana = await esperarHasta(async () => (await listarHilos(ines)).find((hilo) => hilo.contact.name === "Ventana cerrada Sur"),
      "El hilo para probar la ventana debe llegar a Sur");
    await sql`UPDATE conversation SET ai_enabled = true, handoff_at = NULL, handoff_reason = NULL,
      last_inbound_at = now() - interval '2 days' WHERE id = ${sinVentana.id} AND organization_id = ${membresia.organization_id}`;
    const falloAviso = { action: "handoff", conversationId: sinVentana.id, operationId: randomUUID(), reason: "cliente" };
    assert.equal((await bot("/api/bot/routing", 200, falloAviso)).state, "queued");
    assert.equal((await bot(`/api/bot/context?conversationId=${sinVentana.id}`, 200)).conversation.aiEnabled, false);
    assert.equal((await salientes(sinVentana)).length, 0);
    await api(propietario, `/api/conversations/${sinVentana.id}`, 200, { method: "DELETE" });

    // «Devolver a la IA»: suelta la conversación y la deja contestando, en un clic.
    await hablar({ from: "573000680010", name: "Vuelve a la IA", waMessageId: "wamid.068.sur.devuelta", text: "Quiero una cita" });
    const leerDevuelta = async () => (await listarHilos(propietario)).find((hilo) => hilo.contact.name === "Vuelve a la IA");
    // El hilo se ve antes de entrar a la cola: tomarlo con esa versión daría 409.
    const devuelta = await esperarHasta(async () => {
      const hilo = await leerDevuelta();
      return hilo?.trabajo ? hilo : null;
    }, "El hilo que se devolverá a la IA debe llegar a la cola");
    await api(sol, `/api/contacts/${devuelta.contact.id}`, 404, { method: "PATCH", data: { notes: "supervisor de otra sede" } });
    await cambiarTrabajo(propietario, devuelta.id, 200, { accion: "asumir", version: devuelta.trabajo.version });
    const tomada = await leerDevuelta();
    assert(tomada.trabajo.propio && tomada.handoffAt && !tomada.aiEnabled);
    await cambiarTrabajo(ines, devuelta.id, 403, { accion: "devolver_ia", version: tomada.trabajo.version });
    await cambiarTrabajo(propietario, devuelta.id, 409, { accion: "devolver_ia", version: tomada.trabajo.version - 1 });
    await abrirPanel(pagina, devuelta.id);
    // Perder exige motivo también desde el panel del contacto.
    const rutaDevuelta = `/api/pipeline/leads/${(await tratoDe(devuelta.contact.id)).id}`;
    await pagina.getByRole("button", { name: "Mover a Perdido" }).first().click();
    const motivo = pagina.getByRole("dialog", { name: "Motivo de pérdida" });
    await motivo.locator("button[aria-pressed]").first().click();
    const perdida = parche(pagina, rutaDevuelta);
    await motivo.getByRole("button", { name: "Marcar como perdido" }).click();
    assert.equal((await perdida).status(), 200);
    assert.equal((await tratoDe(devuelta.contact.id)).stageId, etapa("Perdido").id);
    const barraDevuelta = pagina.getByRole("region", { name: "Atención", exact: true });
    await barraDevuelta.getByRole("button", { name: "Devolver a la IA", exact: true }).click();
    await barraDevuelta.getByText("En atención con IA", { exact: true }).waitFor();
    await pagina.getByRole("button", { name: /Vuelve a la IA/ }).getByText("En atención con IA", { exact: true }).waitFor();
    const conLaIa = await leerDevuelta();
    assert.deepEqual([conLaIa.aiEnabled, conLaIa.handoffAt, conLaIa.trabajo.estado, conLaIa.trabajo.propio, conLaIa.trabajo.responsable],
      [true, null, "finalizado", false, null]);
    assert.equal((await bot(`/api/bot/context?conversationId=${devuelta.id}`, 200)).conversation.aiEnabled, true);
    // Y cuando la IA vuelve a pedir una persona, entra a la cola como cualquiera.
    await bot("/api/bot/handoff", 200, { conversationId: devuelta.id, reason: "cliente" });
    assert.equal((await leerDevuelta()).trabajo.estado, "cola");
    // Con el contacto: tomarla dejó un crédito comercial en Sur, y abajo se cuentan.
    await api(propietario, `/api/conversations/${devuelta.id}?contacto=1`, 200, { method: "DELETE" });
    console.log("✓ «Devolver a la IA» suelta la conversación con la IA contestando y el siguiente traspaso vuelve a la cola");
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT", data: politicaSur(true) });
    const handoffs = pendientes.map(({ id }) => ({ action: "handoff", conversationId: id, operationId: randomUUID() }));
    const resultados = await Promise.all(handoffs.map((data) => bot("/api/bot/routing", 200, data)));
    assert.deepEqual(await bot("/api/bot/routing", 200, handoffs[0]), resultados[0]);
    assert.equal((await salientes(segundo)).length, 0);
    console.log("✓ Apertura local tras dos cierres y al día siguiente («mañana»), despedida de Nea sin duplicado, aviso de respaldo y cola con ventana cerrada");
    const atendiendo = await esperarHasta(async () => {
      const lista = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return lista.some((hilo) => hilo.trabajo.propio) ? lista : null;
    }, "La apertura debe activar el reparto");
    assert.deepEqual(atendiendo.map((hilo) => hilo.trabajo.estado).sort(), ["atencion", "cola"]);
    const enCola = atendiendo.find((hilo) => hilo.trabajo.estado === "cola");
    await pagina.goto(`/inbox?conversation=${enCola.id}`);
    const atencionSur = pagina.getByRole("region", { name: "Atención", exact: true });
    await atencionSur.getByRole("button", { name: "Asignar", exact: true }).click();
    await atencionSur.getByText(/Sin cupo: 1/).waitFor();
    const equipoSur = await api(propietario, `/api/conversations/${enCola.id}/trabajo`, 200);
    assert.deepEqual(equipoSur, { candidatos: [], omitidos: { sinTurno: 0, sinCupo: 1 } });
    const equipoCentro = await api(propietario, `/api/conversations/${humano.id}/trabajo`, 200);
    assert(!equipoCentro.candidatos.some(({ id }) => id === cuenta("ines@roles.test").id));
    const creditos = await sql`
      SELECT count(*)::int AS total FROM episodio_comercial
      WHERE organization_id = ${membresia.organization_id}
        AND sede_origen_id = ${ids.Sur} AND credito_member_id IS NOT NULL
    `;
    assert.equal(creditos[0].total, 1);
    const asignado = atendiendo.find((hilo) => hilo.trabajo.propio);
    await bandejaInes.goto("/inbox");
    await bandejaInes.getByRole("button", { name: "Toda la sede", exact: true }).click();
    await bandejaInes.getByRole("button", { name: new RegExp(enCola.contact.name) }).waitFor();
    await bandejaInes.getByRole("button", { name: /^Sin asignar\s*1$/ }).click();
    await bandejaInes.getByRole("button", { name: new RegExp(enCola.contact.name) }).waitFor();
    assert.equal(await bandejaInes.getByRole("button", { name: new RegExp(asignado.contact.name) }).count(), 0);
    await bandejaInes.getByRole("button", { name: /^A mi cargo\s*1$/ }).click();
    assert.equal(await bandejaInes.getByRole("button", { name: /^A mi cargo\s*1$/ }).getAttribute("aria-pressed"), "true");
    await bandejaInes.getByRole("button", { name: new RegExp(asignado.contact.name) }).waitFor();
    assert.equal(await bandejaInes.getByRole("button", { name: new RegExp(enCola.contact.name) }).count(), 0);
    console.log("✓ A mi cargo muestra una asignación y abre solo el trabajo propio");
    if (salud.features.agenda) {
      await api(propietario, "/api/calendar/settings", 200, { method: "PUT", data: {
        timezone: "America/Bogota", weeklyHours: horas(true), slotMinutes: 30, minNoticeHours: 0,
        maxDaysAhead: 3, connector: "enlace-fijo", meetingLink: "https://meet.ejemplo.test/operador",
      } });
      await bandejaInes.getByRole("button", { name: new RegExp(asignado.contact.name) }).click();
      const encabezado = bandejaInes.locator("header").filter({ has: bandejaInes.getByLabel("Sede de la conversación", { exact: true }) });
      const distintivo = encabezado.getByText("Cita agendada", { exact: true });
      const filaAsignada = bandejaInes.getByRole("button", { name: new RegExp(asignado.contact.name) });
      const iconoCita = filaAsignada.getByRole("img", { name: "Cita agendada" });
      const agendar = encabezado.getByRole("button", { name: "Agendar cita", exact: true });
      for (const control of ["Agendar cita", "Esperando al cliente", "Finalizar atención", "Ceder"]) {
        await encabezado.getByRole("button", { name: control, exact: true }).waitFor();
      }
      await encabezado.getByText("A tu cargo", { exact: true }).waitFor();
      assert.equal(await distintivo.count(), 0);
      assert.equal(await iconoCita.count(), 0);
      const escritorio = bandejaInes.viewportSize();
      await bandejaInes.setViewportSize({ width: 390, height: 844 });
      await agendar.waitFor();
      assert(await encabezado.evaluate((elemento) => elemento.scrollWidth <= elemento.clientWidth));
      await bandejaInes.setViewportSize(escritorio);
      await agendar.click();
      const agenda = bandejaInes.getByRole("dialog", { name: "Agendar cita" });
      const primerosHorarios = agenda.getByRole("group", { name: "Horarios libres" }).getByRole("button");
      await primerosHorarios.first().click();
      const diasConHuecos = agenda.getByRole("group", { name: "Días con huecos" }).getByRole("button");
      await diasConHuecos.nth(1).click();
      assert(await agenda.getByRole("button", { name: "Confirmar cita" }).isDisabled());
      await diasConHuecos.first().click();
      await primerosHorarios.first().click();
      const compite = await primerosHorarios.first().getAttribute("data-start");
      assert(compite);
      await api(ines, "/api/bookings", 404, { method: "POST", data: {
        kind: "session", contactId: enCola.contact.id, conversationId: enCola.id, startUtc: compite,
      } });
      assert(!(await api(ines, "/api/bookings", 200)).bookings.some((cita) => cita.contact?.id === asignado.contact.id));
      await api(propietario, "/api/bookings", 201, { method: "POST", data: {
        kind: "block", startUtc: compite, durationMinutes: 30,
      } });
      await agenda.getByRole("button", { name: "Confirmar cita" }).click();
      await agenda.getByRole("alert").waitFor();
      assert(await agenda.getByRole("button", { name: "Confirmar cita" }).isDisabled());
      await primerosHorarios.first().waitFor();
      assert.notEqual(await primerosHorarios.first().getAttribute("data-start"), compite);
      await primerosHorarios.first().click();
      await agenda.getByRole("button", { name: "Confirmar cita" }).click();
      await agenda.getByRole("status").getByText(/Cita agendada/).waitFor();
      await agenda.getByRole("link", { name: "Ver en Citas" }).waitFor();
      const citas = (await api(ines, "/api/bookings", 200)).bookings.filter((cita) => cita.contact?.id === asignado.contact.id);
      assert.equal(citas.length, 1);
      assert.equal(citas[0].contact.id, asignado.contact.id);
      assert.equal(citas[0].meetingLink, "https://meet.ejemplo.test/operador");
      await agenda.getByRole("button", { name: "Cerrar", exact: true }).click();
      await distintivo.waitFor();
      await iconoCita.waitFor();
      assert.equal(await filaAsignada.getByText("Cita agendada", { exact: true }).count(), 0);
      await api(ines, `/api/bookings/${citas[0].id}`, 200, { method: "PATCH", data: { action: "cancel" } });
      await distintivo.waitFor({ state: "hidden" });
      await iconoCita.waitFor({ state: "hidden" });
      console.log("✓ Controles de atención en el encabezado y distintivo de cita al agendar y cancelar sin recargar");
    }
    const respuesta = await ines.request.post(`/api/conversations/${asignado.id}/messages`, {
      data: { text: "Respuesta humana de prueba" },
      headers: {
        "x-vocero-tramo": asignado.tramo.id,
        "x-vocero-version-trabajo": String(asignado.trabajo.version),
      },
    });
    assert.equal(respuesta.status(), 200);
    const { messageId } = await respuesta.json();
    const [saliente] = await sql`
      SELECT m.tramo_id, u.email FROM message m JOIN "user" u ON u.id = m.author_user_id
      WHERE m.id = ${messageId}
    `;
    assert.deepEqual(saliente, { tramo_id: asignado.tramo.id, email: "ines@roles.test" });
    const entregas = (await api(propietario, "/api/dev/wa-mock/outbox", 200)).outbox;
    assert.equal(entregas.filter((m) => m.to === asignado.contact.phone &&
      m.body.text?.body === "Respuesta humana de prueba").length, 1);
    assert.equal((await api(ines, "/api/analytics/equipo", 200)).atendidos, 1);
    await cambiarTrabajo(ines, asignado.id, 200, { accion: "espera", version: asignado.trabajo.version });
    await esperarHasta(async () => {
      const lista = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return lista.every((hilo) => hilo.trabajo.propio) ? lista : null;
    }, "Esperar al cliente libera el cupo para el segundo hilo");
    const vistaAntesDelCierre = bandejaInes.viewportSize();
    await bandejaInes.setViewportSize({ width: 320, height: 740 });
    await bandejaInes.goto(`/inbox?conversation=${asignado.id}`);
    const turnoInes = bandejaInes.getByRole("group", { name: "Mi turno" });
    await turnoInes.getByText("En línea", { exact: true }).waitFor();
    const botonCierre = turnoInes.getByRole("button", { name: "Finalizar turno" });
    assert(await botonCierre.evaluate((elemento) => elemento.getBoundingClientRect().right <= innerWidth));
    await botonCierre.click();
    const cierreMovil = bandejaInes.getByRole("dialog", { name: "Finalizar turno" });
    await cierreMovil.getByText(/Conversaciones a tu cargo: 2/).waitFor();
    assert.equal(await cierreMovil.getByLabel("Destino de las conversaciones").inputValue(), "");
    await cierreMovil.getByRole("button", { name: "Finalizar turno" }).click();
    await turnoInes.getByText("Fuera de línea", { exact: true }).waitFor();
    await bandejaInes.setViewportSize(vistaAntesDelCierre);
    assert.equal((await api(ines, "/api/presencia", 200)).estado, "offline");
    const despuesDelTurno = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
    assert.deepEqual(despuesDelTurno.map((hilo) => hilo.trabajo.estado).sort(), ["cola", "espera"]);
    assert(despuesDelTurno.every((hilo) => !hilo.trabajo.propio));
    console.log("✓ Dos handoffs simultáneos con cupo uno, reintento, crédito único y cierre atómico del turno");

    await api(ines, "/api/presencia", 200, { method: "PUT", data: { accion: "conectar", sessionId: randomUUID() } });
    const listo = await esperarHasta(async () => (await listarHilos(ines))
      .find((h) => h.tramo?.sedeId === ids.Sur && h.trabajo?.propio && h.trabajo.estado === "atencion"),
    "La recuperación de turno debe cubrir un hilo");
    await cambiarTrabajo(ines, listo.id, 200, { accion: "espera", version: listo.trabajo.version });
    const esperaAnterior = despuesDelTurno.find((hilo) => hilo.trabajo.estado === "espera");
    await hablar({ from: esperaAnterior.contact.phone, name: esperaAnterior.contact.name,
      waMessageId: "wamid.068.regresa-tras-turno", text: "Retomo la conversación" });
    const estadoPrevio = await esperarHasta(async () => {
      const list = (await listarHilos(ines)).filter((h) => h.tramo?.sedeId === ids.Sur && h.trabajo?.propio);
      return list.length === 2 ? list : null;
    }, "La baja tiene un hilo en espera y otro en atención");
    const inactivar = `/api/settings/team/${cuenta("ines@roles.test").id}/estado`;
    const baja = { method: "PATCH", data: { activo: false } };
    const enAtencion = estadoPrevio.find((hilo) => hilo.trabajo.estado === "atencion");
    const candidatosAntes = await api(propietario, `/api/conversations/${enAtencion.id}/trabajo`, 200);
    assert(candidatosAntes.candidatos.some(({ id }) => id === cuenta("ines@roles.test").id));
    const leerCreditos = () => sql`
      SELECT id, credito_member_id FROM episodio_comercial
      WHERE organization_id = ${membresia.organization_id} AND sede_origen_id = ${ids.Sur}
      ORDER BY id
    `;
    const creditosAntes = await leerCreditos();
    await api(sol, inactivar, 403, baja);
    const miRuta = `/api/settings/team/${cuenta("eva@roles.test").id}/estado`;
    await Promise.all([api(propietario, miRuta, 409, baja), api(propietario, miRuta, 409, baja)]);
    const stream = await escuchar(ines);
    await pagina.goto("/settings/team");
    const tarjeta = pagina.getByRole("article").filter({ hasText: "ines@roles.test" });
    await tarjeta.getByRole("button", { name: "Desactivar", exact: true }).click();
    await tarjeta.getByRole("button", { name: "Confirmar baja" }).click();
    await tarjeta.getByText("Desactivado", { exact: true }).waitFor();
    await stream.waitForFunction(() => window.eventos068?.some((e) => e.tipo === "access.changed"));
    await stream.waitForFunction(() => window.stream068?.readyState === EventSource.CLOSED);
    await api(ines, "/api/conversations", 401);
    await api(propietario, inactivar, 200, baja);
    const loginInes = { method: "POST", data: { email: "ines@roles.test", password } };
    const reingreso = await nuevaSesion();
    await api(reingreso, "/api/auth/sign-in/email", 403, loginInes);
    const candidatosDespues = await api(propietario, `/api/conversations/${enAtencion.id}/trabajo`, 200);
    assert.deepEqual(candidatosDespues, { candidatos: [], omitidos: { sinTurno: 0, sinCupo: 0 } });
    assert.deepEqual(await leerCreditos(), creditosAntes);
    const [autorConservado] = await sql`
      SELECT m.tramo_id, u.email FROM message m JOIN "user" u ON u.id = m.author_user_id
      WHERE m.id = ${messageId} AND m.organization_id = ${membresia.organization_id}
    `;
    assert.deepEqual(autorConservado, saliente);
    const estadosBaja = new Map((await listarHilos(propietario)).map((h) => [h.id, h.trabajo]));
    for (const hilo of estadoPrevio) {
      assert.equal(estadosBaja.get(hilo.id).estado, hilo.trabajo.estado === "espera" ? "espera" : "cola");
      assert.equal(estadosBaja.get(hilo.id).responsable, null);
    }
    const devuelto = estadoPrevio.find((h) => h.trabajo.estado === "atencion");
    await cambiarTrabajo(propietario, devuelto.id, 200,
      { accion: "asumir", version: estadosBaja.get(devuelto.id).version });
    const esperando = estadoPrevio.find((h) => h.trabajo.estado === "espera");
    await hablar({ from: esperando.contact.phone, name: esperando.contact.name,
      waMessageId: "wamid.068.vuelve-tras-baja", text: "Vuelvo a escribir" });
    await esperarHasta(async () => (await listarHilos(propietario)).find(
      (h) => h.id === esperando.id && h.trabajo.estado === "cola"), "Un entrante recupera la espera sin titular");
    await tarjeta.getByRole("button", { name: "Reactivar", exact: true }).click();
    await tarjeta.getByRole("button", { name: "Confirmar reactivación" }).click();
    await tarjeta.getByRole("button", { name: "Desactivar", exact: true }).waitFor();
    await api(ines, "/api/conversations", 401);
    await api(reingreso, "/api/auth/sign-in/email", 200, loginInes);
    await api(reingreso, "/api/presencia", 200, { method: "PUT", data: { accion: "conectar", sessionId: randomUUID() } });
    await esperarHasta(async () => (await listarHilos(reingreso))
      .find((h) => h.tramo?.sedeId === ids.Sur && h.trabajo?.propio), "El equipo reactivado recibe cobertura");
    assert.equal((await listarHilos(propietario)).find((h) => h.id === devuelto.id).trabajo.propio, true);
    const recuperado = (await listarHilos(reingreso)).find((h) => h.tramo?.sedeId === ids.Sur && h.trabajo?.propio);
    await cambiarTrabajo(reingreso, recuperado.id, 200, { accion: "espera", version: recuperado.trabajo.version });
    await hablar({ from: "573000680007", name: "Nuevo tras reactivar",
      waMessageId: "wamid.068.nuevo-reactivado", text: "Hola desde un hilo nuevo" });
    await esperarHasta(async () => (await listarHilos(reingreso))
      .find((h) => h.contact.name === "Nuevo tras reactivar" && h.trabajo?.propio),
    "La cuenta reactivada recibe un hilo nuevo");
    console.log("✓ E1–E3: baja, último propietario, SSE, revocación, cola, espera y reactivación");
  }
  await api(anna, "/api/analytics/sales", 403);
  const visiblesAna = await api(anna, "/api/analytics/equipo", 200);
  assert.deepEqual(visiblesAna.sedes.map((s) => s.nombre), ["Centro"]);
  await api(anna, `/api/analytics/equipo?sede=${ids.Norte}`, 404);
  await sql`UPDATE member SET role = 'desconocido' WHERE id = ${solId}`;
  await api(sol, "/api/settings/sedes", 401);
  await api(sol, "/api/settings/team/recepcion", 401);
  await api(sol, "/api/settings/team", 401, { method: "POST", data: altaLegacy("denegada@roles.test") });
  console.log("✓ T09: una sesión abierta con rol desconocido pierde acceso");

  const segundaSesion = await nuevaSesion();
  await entrar(segundaSesion, "ana@roles.test");
  await bandejaAna.goto("/settings/account");
  await bandejaAna.getByLabel("Contraseña actual").fill("Contraseña incorrecta de prueba");
  const nuevaPassword = "Temporal-068-pruebas-nueva";
  await bandejaAna.getByLabel("Contraseña nueva", { exact: true }).fill(nuevaPassword);
  await bandejaAna.getByLabel("Confirma la contraseña nueva").fill(nuevaPassword);
  await bandejaAna.getByRole("button", { name: "Guardar contraseña" }).click();
  await bandejaAna.getByRole("alert").filter({ hasText: "La contraseña actual es incorrecta." }).waitFor();
  await bandejaAna.getByLabel("Contraseña actual").fill(password);
  await bandejaAna.getByRole("button", { name: "Guardar contraseña" }).click();
  await bandejaAna.getByRole("status").filter({ hasText: "Contraseña cambiada." }).waitFor();
  await api(segundaSesion, "/api/conversations", 401);
  await api(anna, "/api/conversations", 200);
  const nuevoLogin = await nuevaSesion();
  const datosLogin = (password) => ({ method: "POST", data: { email: "ana@roles.test", password } });
  await api(nuevoLogin, "/api/auth/sign-in/email", 401, datosLogin(password));
  await api(nuevoLogin, "/api/auth/sign-in/email", 200, datosLogin(nuevaPassword));
  console.log("✓ C1: contraseña actual incorrecta, cambio, revocación y nuevo login");
  const visitaRecuperacion = await nuevaSesion({ extraHTTPHeaders: { "x-forwarded-for": "192.0.2.68" } });
  const recuperar = await visitaRecuperacion.newPage();
  await recuperar.goto("/login");
  await recuperar.getByRole("link", { name: "Olvidé mi contraseña" }).click();
  if (!buzon) {
    await recuperar.getByText(/Pide al responsable/).waitFor();
    assert.equal(await recuperar.getByLabel("Correo").count(), 0);
    await api(visitaRecuperacion, "/api/auth/request-password-reset", 404,
      { method: "POST", data: { email: "ana@roles.test" } });
  } else {
    async function solicitar(email) {
      await recuperar.goto("/forgot-password");
      await recuperar.getByLabel("Correo").fill(email);
      await recuperar.getByRole("button", { name: "Solicitar enlace" }).click();
      const mensaje = recuperar.getByRole("status").filter({ hasText: /Si el correo corresponde/ });
      await mensaje.waitFor();
      return mensaje.textContent();
    }
    const desconocido = await solicitar("inexistente@roles.test");
    assert.equal(await solicitar("ana@roles.test"), desconocido);
    const primerCorreo = await esperarHasta(() => Promise.resolve(correos[0]), "El buzón sintético recibe un enlace");
    assert.equal(correos.length, 1);
    assert.equal(primerCorreo.to, "ana@roles.test");
    const enlace = primerCorreo.text.trim().split("\n").at(-1);
    const recuperada = "Temporal-068-recuperada";
    async function guardarPassword(enlace, password = recuperada) {
      await recuperar.goto(enlace);
      await recuperar.getByLabel("Contraseña nueva", { exact: true }).fill(password);
      await recuperar.getByLabel("Confirma la contraseña nueva").fill(password);
      await recuperar.getByRole("button", { name: "Guardar contraseña" }).click();
    }
    await guardarPassword(enlace);
    await recuperar.getByRole("status").filter({ hasText: "Contraseña restablecida." }).waitFor();
    await api(nuevoLogin, "/api/conversations", 401);
    await api(visitaRecuperacion, "/api/auth/sign-in/email", 200, datosLogin(recuperada));
    await recuperar.goto("/forgot-password");
    await guardarPassword(enlace);
    await recuperar.getByRole("alert").filter({ hasText: "El enlace venció o ya se usó." }).waitFor();
    await solicitar("ana@roles.test");
    const segundoCorreo = await esperarHasta(() => Promise.resolve(correos[1]), "Segundo enlace sintético");
    await sql`UPDATE verification SET expires_at = now() - interval '1 minute'
      WHERE value = (SELECT id FROM "user" WHERE email = 'ana@roles.test')`;
    await guardarPassword(segundoCorreo.text.trim().split("\n").at(-1));
    await recuperar.getByRole("alert").filter({ hasText: "El enlace venció o ya se usó." }).waitFor();
    await solicitar("ana@roles.test");
    const tercerCorreo = await esperarHasta(() => Promise.resolve(correos[2]), "Enlace antes de dar de baja");
    await api(propietario, `/api/settings/team/${cuenta("ana@roles.test").id}/estado`, 200,
      { method: "PATCH", data: { activo: false } });
    const recuperadaInactiva = "Temporal-068-cuenta-desactivada";
    await guardarPassword(tercerCorreo.text.trim().split("\n").at(-1), recuperadaInactiva);
    await recuperar.getByRole("status").filter({ hasText: "Contraseña restablecida." }).waitFor();
    await api(visitaRecuperacion, "/api/conversations", 401);
    await api(visitaRecuperacion, "/api/auth/sign-in/email", 403, datosLogin(recuperadaInactiva));
    console.log("✓ C2–C3: respuesta genérica, enlace usado y vencido, sesiones revocadas y cuenta desactivada");
  }
} finally {
  await navegador.close();
  await Promise.all([sql.end(), anterior.end()]);
  buzon?.close();
}
