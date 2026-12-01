/**
 * Hito A de 068. Requiere una app local con mock de WhatsApp y dos bases
 * desechables: DATABASE_URL (migrada) y DATABASE_URL_ANTERIOR (vacía).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  if (!salud.features.agenda) await api(propietario, "/api/bookings", 404);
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
    await observadora.goto("/settings/team");
    await observadora.evaluate(() => new Promise((resolve, reject) => {
      const stream = new EventSource("/api/events");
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
  await pagina.getByRole("button", { name: "Cambiar de sede" }).click();
  await pagina.getByLabel("Sede de destino", { exact: true }).selectOption(ids.Norte);
  await pagina.getByLabel("Nota para la sede de destino").fill("nota para Norte");
  await pagina.getByRole("button", { name: "Confirmar destino" }).click();
  const norte = await esperarHasta(async () => (await listarHilos(ines)).find((hilo) => hilo.id === centro.id),
    "Inés debe ver el nuevo tramo");
  assert.notEqual(norte.tramo.id, centro.tramo.id);
  assert.equal(norte.tramo.sedeId, ids.Norte);
  assert.equal(norte.trabajo.estado, "cola");
  if (salud.features.agenda) {
    await api(anna, `/api/bookings/${cita}`, 404);
    await api(ines, `/api/bookings/${cita}`, 200);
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

    await editarMiembro(cuenta("ines@roles.test").id, "member", [ids.Sur]);
    const horas = (abierto) => Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((dia) =>
      [dia, abierto ? [{ start: "00:00", end: "23:59" }] : []]));
    const politicaSur = (abierto) => ({
      tipo: "sede", sedeId: ids.Sur, modoReparto: "individual", cupo: 1,
      horario: { weeklyHours: horas(abierto), timezone: "America/Bogota", umbralMinutos: 25, fechasCerradas: [] },
    });
    await api(ines, "/api/settings/operacion", 403, { method: "PUT", data: politicaSur(true) });
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT", data: politicaSur(false) });
    await api(propietario, apiRuteo, 200, { method: "PUT", data: dedicacion(ids.Sur) });
    await api(ines, "/api/presencia", 200, { method: "PUT", data: { accion: "conectar", sessionId: randomUUID() } });
    await hablar({ from: "573000680003", name: "Cola Sur uno", waMessageId: "wamid.068.sur1", text: "Consulta uno" });
    await hablar({ from: "573000680004", name: "Cola Sur dos", waMessageId: "wamid.068.sur2", text: "Consulta dos" });
    const pendientes = await esperarHasta(async () => {
      const hilos = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return hilos.length === 2 ? hilos : null;
    }, "Dos hilos listos en la cola de Sur");
    assert(pendientes.every((hilo) => hilo.trabajo.estado === "cola"));
    await api(propietario, "/api/settings/operacion", 200, { method: "PUT", data: politicaSur(true) });
    const handoffs = pendientes.map(({ id }) => ({ action: "handoff", conversationId: id, operationId: randomUUID() }));
    const resultados = await Promise.all(handoffs.map((data) => bot("/api/bot/routing", 200, data)));
    assert.deepEqual(await bot("/api/bot/routing", 200, handoffs[0]), resultados[0]);
    const atendiendo = await esperarHasta(async () => {
      const lista = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return lista.some((hilo) => hilo.trabajo.propio) ? lista : null;
    }, "La apertura debe activar el reparto");
    assert.deepEqual(atendiendo.map((hilo) => hilo.trabajo.estado).sort(), ["atencion", "cola"]);
    const creditos = await sql`
      SELECT count(*)::int AS total FROM episodio_comercial
      WHERE organization_id = ${membresia.organization_id}
        AND sede_origen_id = ${ids.Sur} AND credito_member_id IS NOT NULL
    `;
    assert.equal(creditos[0].total, 1);
    const asignado = atendiendo.find((hilo) => hilo.trabajo.propio);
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
    assert.equal((await api(ines, "/api/analytics/equipo", 200)).atendidos, 1);
    await cambiarTrabajo(ines, asignado.id, 200, { accion: "espera", version: asignado.trabajo.version });
    await esperarHasta(async () => {
      const lista = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
      return lista.every((hilo) => hilo.trabajo.propio) ? lista : null;
    }, "Esperar al cliente libera el cupo para el segundo hilo");
    const paraCerrar = await api(ines, "/api/presencia/finalizar", 200);
    assert.equal(paraCerrar.total, 2);
    await api(ines, "/api/presencia/finalizar", 200, {
      method: "POST", data: { version: paraCerrar.version, nuevoResponsable: null },
    });
    assert.equal((await api(ines, "/api/presencia", 200)).estado, "offline");
    const despuesDelTurno = (await listarHilos(ines)).filter((hilo) => hilo.contact.name.startsWith("Cola Sur"));
    assert.deepEqual(despuesDelTurno.map((hilo) => hilo.trabajo.estado).sort(), ["cola", "espera"]);
    assert(despuesDelTurno.every((hilo) => !hilo.trabajo.propio));
    console.log("✓ Dos handoffs simultáneos con cupo uno, reintento, crédito único y cierre atómico del turno");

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
} finally {
  await navegador.close();
  await Promise.all([sql.end(), anterior.end()]);
}
