/**
 * Self-test E2E de comportamiento — 077: las correcciones del piloto, contra la
 * app real y la base real. Diseño: specs/077-correcciones-piloto-oral10/plan.md § 11
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   cerebro  — el tipo de cita: la especialidad de cada servicio, de qué servicio
 *              es la oferta vigente, y que reservar no acepte otro (A1–A5).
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
  C,
  DATOS,
  api,
  cerebro,
  encenderModo,
  guardias,
  limpiarEstado,
  navegador,
  ok,
  pacienteNuevo,
  prepararBase,
  prepararCatalogo,
  resumen,
  secciones,
  sql,
} from "./lib/profesionales-e2e.mjs";

const SECCIONES = ["cerebro"];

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

const SECCION = {
  cerebro: seccionCerebro,
};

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
    for (const nombre of corren) await SECCION[nombre]();
  } finally {
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => resumen())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
