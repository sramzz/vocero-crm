/** QA01 y QA04 de 068. App local recién migrada, WhatsApp mock y cerebro local. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { chromium } from "playwright";

const base = new URL(process.env.APP_BASE_URL);
const despacho = new URL(process.env.BRAIN_DISPATCH_URL);
const graph = new URL(process.env.META_GRAPH_BASE_URL);
const db = new URL(process.env.DATABASE_URL);
for (const host of [base.hostname, despacho.hostname, graph.hostname, db.hostname]) {
  assert(["127.0.0.1", "localhost"].includes(host), "La prueba requiere destinos locales");
}
assert(db.pathname.endsWith("_pruebas"));
assert.equal(process.env.WA_MOCK_ENABLED, "true");
assert.equal(graph.origin, base.origin);
assert.equal(graph.pathname, "/api/dev/wa-mock/graph");
const llave = process.env.BOT_API_KEY;
assert(llave?.length >= 16, "Configura una llave de prueba para el cerebro");

let cookie = "";
let errorDelCerebro;
const mensajes = [];
const numero = "PN-068-UNICA";
const credenciales = { email: "eva-unica@roles.test", password: "Temporal-068-pruebas" };

async function api(ruta, { method = "GET", data, bot = false, status = 200 } = {}) {
  const res = await fetch(new URL(ruta, base), {
    method,
    headers: {
      origin: base.origin,
      "content-type": "application/json",
      ...(bot ? { "x-api-key": llave } : { cookie }),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.equal(res.status, status, ruta);
  if (!bot && res.headers.getSetCookie().length) {
    cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  }
  return res.json();
}

async function turno(req, res) {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, name: "Cerebro de prueba", status: "ok" }));
    return;
  }
  assert.equal(req.url, despacho.pathname);
  assert.equal(req.method, "POST");
  const partes = [];
  for await (const parte of req) partes.push(parte);
  const raw = Buffer.concat(partes);
  const firma = createHmac("sha256", llave).update(raw).digest("hex");
  assert.equal(req.headers["x-vocero-signature"], `sha256=${firma}`);
  const evento = JSON.parse(raw);
  mensajes.push(...evento.messages.map((m) => m.text));
  res.writeHead(204);
  res.end();
  const solicitaPersona = evento.messages.some((m) => m.text === "Quiero una persona");
  const conversationId = evento.conversation.id;
  const contexto = await api(`/api/bot/context?conversationId=${conversationId}`, { bot: true });
  assert.equal(contexto.routing.mode, "dedicated");
  await api("/api/bot/messages", {
    method: "POST", bot: true,
    data: { conversationId, text: solicitaPersona ? "Te paso con el equipo." : "Hola, ¿en qué te ayudo?" },
  });
  if (solicitaPersona) {
    await api("/api/bot/handoff", { method: "POST", bot: true, data: { conversationId, reason: "cliente" } });
  }
}

const servidor = createServer((req, res) => {
  void turno(req, res).catch((error) => {
    errorDelCerebro = error;
    if (!res.headersSent) res.writeHead(500);
    if (!res.writableEnded) res.end();
  });
});
servidor.listen(Number(despacho.port), despacho.hostname);
await once(servidor, "listening");

async function hasta(leer, mensaje) {
  for (let intento = 0; intento < 80; intento++) {
    if (errorDelCerebro) throw errorDelCerebro;
    const resultado = await leer();
    if (resultado) return resultado;
    await esperar(250);
  }
  assert.fail(mensaje);
}

try {
  await api("/api/dev/wa-mock/outbox");
  await api("/api/auth/sign-up/email", {
    method: "POST", data: { name: "Eva Una Sede", ...credenciales },
  });
  const { sedes } = await api("/api/settings/sedes");
  assert.deepEqual(sedes.map(({ nombre, predeterminada }) => [nombre, predeterminada]), [["Sede principal", true]]);
  await api("/api/settings/whatsapp", {
    method: "PUT", data: { wabaId: "WABA-068-UNICA", phoneNumberId: numero, token: "ficticio-unica", messagingAccountId: "" },
  });
  await api("/api/agent/profile", { method: "PUT", data: { enabled: true } });

  const hablar = (from, text, id) => api("/api/dev/wa-mock/inbound", {
    method: "POST", data: { phoneNumberId: numero, from, text, waMessageId: `wamid.unica.${id}` },
  });
  const buscar = async (telefono) => (await api("/api/conversations")).conversations
    .find((hilo) => hilo.contact.phone === telefono);
  const telefono = "573000681001";
  await hablar(telefono, "Hola", "hola");
  const agente = await hasta(async () => {
    const hilo = await buscar(telefono);
    return hilo?.preview === "Hola, ¿en qué te ayudo?" ? hilo : null;
  }, "El cerebro debe responder el primer entrante");
  assert.equal(agente.trabajo, null);
  assert.equal(agente.tramo.sedeId, sedes[0].id);
  await hablar(telefono, "Quiero una persona", "humano");
  const humano = await hasta(async () => {
    const hilo = await buscar(telefono);
    return hilo?.trabajo?.estado === "cola" ? hilo : null;
  }, "La entrega del cerebro debe dejar trabajo en cola");
  assert.equal(humano.id, agente.id);
  assert.deepEqual(mensajes, ["Hola", "Quiero una persona"]);

  await api("/api/agent/profile", { method: "PUT", data: { enabled: false } });
  const telefonoManual = "573000681002";
  await hablar(telefonoManual, "Consulta manual", "manual");
  const manual = await hasta(async () => {
    const hilo = await buscar(telefonoManual);
    return hilo?.trabajo?.estado === "cola" ? hilo : null;
  }, "Debe aparecer en la cola de la bandeja manual");
  assert.equal(manual.trabajo.estado, "cola");
  assert.equal(manual.tramo.sedeId, sedes[0].id);
  const navegador = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  try {
    const sesion = await navegador.newContext({ baseURL: base.origin });
    const autenticacion = await sesion.request.post("/api/auth/sign-in/email", {
      headers: { origin: base.origin }, data: credenciales,
    });
    assert.equal(autenticacion.status(), 200);
    const pagina = await sesion.newPage();
    await pagina.goto("/inbox");
    await pagina.getByRole("group", { name: "Bandeja de trabajo" }).getByRole("button", { name: /^Sin asignar\s*\d+$/ }).click();
    await pagina.getByText("Consulta manual", { exact: true }).click();
    const toma = pagina.waitForResponse((respuesta) => respuesta.request().method() === "POST" &&
      new URL(respuesta.url()).pathname === `/api/conversations/${manual.id}/trabajo`);
    await pagina.getByRole("button", { name: "Tomar conversación" }).click();
    const respuesta = await toma;
    assert.equal(respuesta.status(), 200);
    assert((await respuesta.json()).version > manual.trabajo.version);
    await pagina.getByText("A tu cargo", { exact: true }).waitFor();
  } finally {
    await navegador.close();
  }
  await api(`/api/conversations/${manual.id}/messages`, { method: "POST", data: { text: "Respuesta manual" } });
  const { outbox } = await api("/api/dev/wa-mock/outbox");
  assert.deepEqual(outbox.filter((envio) => envio.type === "text").map(({ to, body }) => [to, body.text.body]), [
    [telefono, "Hola, ¿en qué te ayudo?"],
    [telefono, "Te paso con el equipo."],
    [telefonoManual, "Respuesta manual"],
  ]);
  console.log("✓ Una sede, firma de despacho, agente sin cola humana hasta el handoff y atención manual con el agente apagado");
} finally {
  servidor.closeAllConnections();
  servidor.close();
}
