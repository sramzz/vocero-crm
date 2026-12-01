/**
 * Hito A de 068. Requiere una app local con mock de WhatsApp y dos bases
 * desechables: DATABASE_URL (migrada) y DATABASE_URL_ANTERIOR (vacía).
 */
import assert from "node:assert/strict";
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
    await migrate(drizzle(anterior), { migrationsFolder: carpetaMigraciones });
    await anterior.unsafe(await readFile(path.join(carpetaMigraciones, "0030_roles_sedes_datos.sql"), "utf8")).simple();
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
  const nuevaSesion = () => navegador.newContext({ baseURL: base.origin });
  const propietario = await nuevaSesion();
  const salud = await api(propietario, "/api/health", 200);
  assert.equal(salud.ok, true);
  const outboxInicial = await api(propietario, "/api/dev/wa-mock/outbox", 200);
  const [estado] = await sql`SELECT count(*)::int AS total FROM organization`;
  assert.equal(estado.total, 0, "La aplicación debe usar una base migrada sin registrar");
  await comprobarMigracion();

  await api(propietario, "/api/settings/team", 401);
  await api(propietario, "/api/auth/sign-up/email", 200, {
    method: "POST", data: { name: "Eva Propietaria", email: "eva@roles.test", password },
  });
  const pagina = await propietario.newPage();
  await pagina.goto("/settings/team");
  await pagina.getByRole("link", { name: "Sedes", exact: true }).click();
  await pagina.getByText("Sede principal", { exact: true }).waitFor();
  await pagina.getByText("Predeterminada", { exact: true }).waitFor();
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
  ])), [["Cali", ids.Norte], ["Palmira", ids.Norte], ["Bogotá", ids.Centro]]);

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
    [respuesta, normalizada, sedeId]), [
    ["Cali", "cali", ids.Norte],
    ["Palmira", "palmira", ids.Norte],
    ["Bogotá", "bogota", ids.Centro],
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

  await sql`UPDATE member SET role = 'desconocido' WHERE id = ${solId}`;
  await api(sol, "/api/settings/sedes", 401);
  await api(sol, "/api/settings/team/recepcion", 401);
  await api(sol, "/api/settings/team", 401, { method: "POST", data: altaLegacy("denegada@roles.test") });
  console.log("✓ T09: una sesión abierta con rol desconocido pierde acceso");
} finally {
  await navegador.close();
  await Promise.all([sql.end(), anterior.end()]);
}
