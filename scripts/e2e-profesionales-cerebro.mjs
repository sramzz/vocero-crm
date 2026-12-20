/**
 * Self-test E2E de comportamiento — 075: la superficie del cerebro
 * (`/api/bot/*`) con la agenda por profesional, contra la app real y la base
 * real. Diseño: specs/075-agenda-por-profesional/e2e.md § 4.3
 * Contrato que se comprueba: specs/075-agenda-por-profesional/contracts/agenda-profesionales.md § 1
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   cerebro — lo que el cerebro lee y reserva: el contexto con agendas,
 *             servicios y habitual; las horas por servicio y profesional con
 *             su lugar; reservar y mover con el doctor de la oferta; las
 *             entradas hostiles; y el interruptor apagado (todo como antes).
 *   carrera-cerebro — varias conversaciones reservan la misma hora a la vez
 *             por `/api/bot/bookings`: gana quien cabe, el resto recibe
 *             `slot_taken` con alternativas, nunca un 500 y nunca una cita
 *             cruzada en la base.
 *
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla. Se puede repetir: lo que crea lleva nombres
 * fijos o el sufijo de la corrida, y lo que cambia lo deshace en un `finally`.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-profesionales-cerebro.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on, los mocks y
 * `BOT_API_KEY` (la llave nunca se imprime), sobre la base `vocero_075_e2e`
 * (ver scratch/app-075.sh).
 */
import {
  C,
  CORRIDA,
  DATOS,
  api,
  asumir,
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
import { diaDeSemana, horaDe, semana, utcDe } from "./lib/profesionales-fechas.mjs";

const SECCIONES = ["cerebro", "carrera-cerebro"];
const FECHAS = semana(new Date());

/** El código de error de una respuesta: `json.error.code`. */
const codigo = (r) => r.json?.error?.code ?? null;

const visto = (r) => `status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`;

// ---------------------------------------------------------------------------
// Llamadas del cerebro
// ---------------------------------------------------------------------------

/** `GET /api/bot/context` → la respuesta; `.json.booking` trae agendas, servicios y citas. */
const contexto = (hilo) => cerebro(`/api/bot/context?conversationId=${hilo}`);

/** `GET /api/bot/availability?conversationId=<hilo>&<q>` (el cerebro, sin sesión). */
const pedirHoras = (hilo, q = "") => cerebro(`/api/bot/availability?conversationId=${hilo}${q ? `&${q}` : ""}`);

/** `POST /api/bot/bookings`: el cerebro reserva una hora que ya ofreció. */
const reservar = (hilo, startUtc, extra = {}) =>
  cerebro("/api/bot/bookings", { method: "POST", body: { conversationId: hilo, startUtc, ...extra } });

/** `PATCH /api/bot/bookings`: el cerebro mueve la próxima cita de la conversación. */
const mover = (hilo, startUtc) => cerebro("/api/bot/bookings", { method: "PATCH", body: { conversationId: hilo, startUtc } });

/** Las horas de una respuesta de disponibilidad. */
const horasDe = (r) => r.json?.slots ?? [];

/** Lo que la base guardó de una cita: doctor, tipo, sede y hora. */
async function filaDeCita(id) {
  const [fila] = await sql`SELECT profesional_id, servicio_id, sede_id, sala_id, status, contact_id,
      to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS inicio
    FROM booking WHERE id = ${id}`;
  return fila ?? null;
}

const citasDe = async (contactId) =>
  (await sql`SELECT count(*)::int AS n FROM booking
    WHERE organization_id = ${C.organizationId} AND contact_id = ${contactId} AND status = 'agendada'`)[0].n;

// Los que ocupan una hora desde el panel: contactos sueltos (sin hilo) de esta corrida.
const sueltos = [];

/** Crea un contacto suelto y el propietario le agenda (`POST /api/bookings`) esa hora con ese doctor. */
async function ocupar(startUtc, profesionalId, servicioId = C.srv.valoracion) {
  const n = sueltos.length;
  const id = `ct_075_cer_${CORRIDA}_${n}`;
  await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
    VALUES (${id}, ${C.organizationId}, ${`57361${CORRIDA}${n}`}, ${`Ocupante ${CORRIDA}-${n}`})
    ON CONFLICT (id) DO NOTHING`;
  sueltos.push(id);
  return api("/api/bookings", { method: "POST", body: { kind: "session", contactId: id, startUtc, servicioId, profesionalId } });
}

/** Lo que `.sedes` de `DATOS` dice de un lugar de la respuesta (por nombre). */
const sedeDeDatos = (nombre) => Object.values(DATOS.sedes).find((s) => s.nombre === nombre) ?? null;

// ---------------------------------------------------------------------------
// cerebro
// ---------------------------------------------------------------------------

async function seccionCerebro() {
  console.log("== cerebro ==");
  await limpiarEstado();
  await encenderModo();
  const { LUN, MAR, MIE } = FECHAS;
  const { srv, prof } = C;
  const [uno, dos, tres, cuatro] = [await pacienteNuevo(0), await pacienteNuevo(1), await pacienteNuevo(2), await pacienteNuevo(3)];
  // El dueño lleva los hilos: es quien puede marcar una cita como realizada.
  for (const p of [uno, dos]) {
    const r = await asumir(p.conversationId);
    if (r.status >= 400) throw new Error(`no se tomó el hilo de ${p.telefono}: ${visto(r)}`);
  }
  let cerrada = null; // la cita que el guion marca «realizada» (se cancela en el `finally`)
  const nombreDe = { [prof.ruiz]: "Dra. Ruiz", [prof.gomez]: "Dr. Gómez", [prof.perez]: "Dra. Pérez" };

  try {
    // -- El contexto (N1, N2) ---------------------------------------------------
    const c0 = await contexto(uno.conversationId);
    const b0 = c0.json?.booking ?? {};
    const agendas = b0.agendas ?? [];
    ok(
      "N1 el contexto trae los tres doctores en orden",
      c0.status === 200 &&
        JSON.stringify(agendas.map((a) => a.name)) ===
          JSON.stringify([DATOS.profesionales.ruiz.nombre, DATOS.profesionales.gomez.nombre, DATOS.profesionales.perez.nombre]) &&
        JSON.stringify(agendas.map((a) => a.id)) === JSON.stringify([prof.ruiz, prof.gomez, prof.perez]) &&
        agendas.every((a) => typeof a.description === "string" && a.description.includes("Poblado")) &&
        agendas[1]?.description.includes("Laureles"),
      `${c0.status} ${JSON.stringify(agendas)}`
    );
    const servicios = b0.servicios ?? [];
    const valoracion = servicios.find((s) => s.name === DATOS.servicios.valoracion.nombre);
    const endodoncia = servicios.find((s) => s.name === DATOS.servicios.endodoncia.nombre);
    ok(
      "N2 el contexto trae los cinco servicios",
      servicios.length === 5 &&
        valoracion?.id === srv.valoracion && valoracion.default === true && valoracion.bookable === true &&
        servicios.filter((s) => s.default).length === 1 &&
        endodoncia?.bookable === false && endodoncia.id === srv.endodoncia &&
        servicios.every((s) => Number.isInteger(s.durationMinutes) && s.durationMinutes > 0),
      JSON.stringify(servicios.map((s) => `${s.name}:${s.default}/${s.bookable}`))
    );
    ok("N1 sin cita previa no hay habitual", "agendaHabitual" in b0 && b0.agendaHabitual === null, JSON.stringify(b0.agendaHabitual));

    // -- Las horas (A2, N1, O1) -------------------------------------------------
    const h0 = await pedirHoras(uno.conversationId);
    const horas0 = horasDe(h0);
    ok(
      "A2 sin servicioId se ofrece la Valoración",
      h0.status === 200 && h0.json?.query?.servicio?.name === DATOS.servicios.valoracion.nombre &&
        h0.json.query.servicio.id === srv.valoracion && h0.json.query.servicio.durationMinutes === 30 && horas0.length > 0,
      `${h0.status} ${JSON.stringify(h0.json?.query?.servicio)} ${horas0.length} horas`
    );
    ok(
      "N1 cada hora trae su doctor",
      horas0.length > 0 && horas0.every((h) => h.agenda && Object.keys(nombreDe).includes(h.agenda.id) && h.agenda.name === nombreDe[h.agenda.id]),
      JSON.stringify(horas0.map((h) => h.agenda))
    );
    const lugarCorrecto = (h) => {
      const sede = sedeDeDatos(h.lugar?.name);
      return Boolean(sede) && h.lugar.address === sede.direccion && h.lugar.mapsUrl === sede.mapsUrl;
    };
    ok(
      "O1 cada hora trae el lugar con dirección y Maps",
      horas0.length > 0 && horas0.every(lugarCorrecto) && horas0.some((h) => h.lugar?.name === DATOS.sedes.poblado.nombre),
      JSON.stringify([...new Set(horas0.map((h) => JSON.stringify(h.lugar)))])
    );

    // -- Servicios que el agente no ofrece (A2, N2) -----------------------------
    const hEndo = await pedirHoras(uno.conversationId, `servicioId=${srv.endodoncia}`);
    ok(
      "A2 un servicio de recepción no se ofrece al agente",
      hEndo.status === 200 && horasDe(hEndo).length === 0 && hEndo.json?.query?.motivoVacio === "servicio_solo_personal",
      `${hEndo.status} ${horasDe(hEndo).length} horas ${JSON.stringify(hEndo.json?.query?.motivoVacio)}`
    );
    const hFalso = await pedirHoras(uno.conversationId, "servicioId=srv_no_existe");
    ok(
      "N2 un servicioId inventado responde servicio_invalido",
      hFalso.status === 200 && horasDe(hFalso).length === 0 && hFalso.json?.query?.motivoVacio === "servicio_invalido",
      `${hFalso.status} ${horasDe(hFalso).length} horas ${JSON.stringify(hFalso.json?.query?.motivoVacio)}`
    );

    // -- Reservar con lo ofrecido (A2, N3) --------------------------------------
    // Las dos consultas vacías de arriba no borraron la oferta de `h0`: se reserva su primera hora
    // de la Dra. Ruiz (la que luego queda como habitual; la primera de todas puede ser de otro).
    const primera = horas0.find((h) => h.agenda?.id === prof.ruiz);
    const r0 = primera ? await reservar(uno.conversationId, primera.startUtc) : null;
    ok("A2 esa respuesta no borra la oferta anterior", r0?.status === 201, r0 ? `${visto(r0)} ${JSON.stringify(r0.json)}` : "sin horas");
    const cita0 = r0?.json?.bookingId ? await filaDeCita(r0.json.bookingId) : null;
    ok(
      "N3 reservar devuelve agenda, servicio y lugar",
      r0?.status === 201 &&
        r0.json?.agenda?.id === primera.agenda.id && r0.json.agenda.name === primera.agenda.name &&
        r0.json.servicio?.id === srv.valoracion && r0.json.servicio.name === DATOS.servicios.valoracion.nombre &&
        r0.json.lugar?.name === primera.lugar.name && Boolean(r0.json.lugar.address) &&
        cita0?.profesional_id === primera.agenda.id && cita0.servicio_id === srv.valoracion,
      `${r0 ? JSON.stringify(r0.json) : "sin reserva"} fila=${JSON.stringify(cita0)}`
    );
    const idCita0 = r0?.json?.bookingId ?? null;

    // -- La próxima cita en el contexto (N3) ------------------------------------
    const c1 = await contexto(uno.conversationId);
    const next1 = c1.json?.booking?.next ?? null;
    ok(
      "N3 la próxima cita del contexto trae doctor y lugar",
      next1?.id === idCita0 &&
        next1?.agenda?.id === primera?.agenda?.id && next1.agenda.name === primera.agenda.name &&
        next1.servicio?.id === srv.valoracion && next1.servicio.name === DATOS.servicios.valoracion.nombre &&
        next1.lugar?.name === primera.lugar.name && next1.lugar.address === primera.lugar.address &&
        next1.lugar.mapsUrl === primera.lugar.mapsUrl,
      JSON.stringify(next1)
    );

    // -- Un doctor pedido (M2) y uno que no hace el tratamiento (AO3) -----------
    const hPerez = await pedirHoras(dos.conversationId, `agendaId=${prof.perez}&days=14`);
    const horasPerez = horasDe(hPerez);
    ok(
      "M2 con agendaId todas las horas son de ese doctor",
      hPerez.status === 200 && horasPerez.length > 0 &&
        horasPerez.every((h) => h.agenda?.id === prof.perez && diaDeSemana(h.dayIso) === "sat") &&
        hPerez.json?.query?.agendaPreferida?.id === prof.perez && hPerez.json.query.agendaPreferida.motivo === "pedido",
      `${hPerez.status} ${horasPerez.length} horas ${JSON.stringify(hPerez.json?.query?.agendaPreferida)} ${JSON.stringify([...new Set(horasPerez.map((h) => h.dayIso))])}`
    );
    const hNoApta = await pedirHoras(dos.conversationId, `agendaId=${prof.ruiz}&servicioId=${srv.ortodoncia}`);
    ok(
      "AO3 un doctor que no hace el tratamiento no se ofrece",
      hNoApta.status === 200 && horasDe(hNoApta).length === 0 && hNoApta.json?.query?.motivoVacio === "profesional_no_apto",
      `${hNoApta.status} ${horasDe(hNoApta).length} horas ${JSON.stringify(hNoApta.json?.query?.motivoVacio)}`
    );

    // -- Lo que no se ofreció no se reserva (R1) --------------------------------
    // La oferta de `dos` sigue siendo la de Pérez (sábados): un lunes a las 08:00 no está en ella.
    const fuera = await reservar(dos.conversationId, utcDe(LUN, "08:00"));
    ok(
      "R1 una hora no ofrecida se rechaza",
      fuera.status === 409 && codigo(fuera) === "slot_not_offered" && (await citasDe(dos.contactId)) === 0,
      visto(fuera)
    );

    // -- Un agendaId en el cuerpo se ignora (R1) --------------------------------
    const hRuiz = await pedirHoras(dos.conversationId, `agendaId=${prof.ruiz}`);
    const deRuiz = horasDe(hRuiz)[0];
    const conOtro = deRuiz
      ? await reservar(dos.conversationId, deRuiz.startUtc, { agendaId: prof.gomez, servicioId: srv.ortodoncia, profesionalId: prof.gomez })
      : null;
    const citaDos = conOtro?.json?.bookingId ? await filaDeCita(conOtro.json.bookingId) : null;
    ok(
      "R1 un agendaId en el cuerpo se ignora",
      conOtro?.status === 201 && citaDos?.profesional_id === prof.ruiz && citaDos.servicio_id === srv.valoracion &&
        conOtro.json?.agenda?.id === prof.ruiz,
      `${conOtro ? JSON.stringify(conOtro.json) : "sin horas de Ruiz"} fila=${JSON.stringify(citaDos)}`
    );

    // -- Si el doctor de la oferta ya no puede, no se cambia de doctor (R1) -----
    const hTres = await pedirHoras(tres.conversationId);
    const deTres = horasDe(hTres)[0];
    const ocupadaTres = deTres ? await ocupar(deTres.startUtc, deTres.agenda.id) : null;
    const choque = deTres ? await reservar(tres.conversationId, deTres.startUtc) : null;
    const alternativas = choque?.json?.slots ?? [];
    const serviciosOfrecidos = deTres
      ? (await sql`SELECT DISTINCT servicio_id FROM offered_slot WHERE conversation_id = ${tres.conversationId}`).map((f) => f.servicio_id)
      : [];
    ok(
      "R1 si el doctor de la oferta ya no puede, slot_taken sin cambiar de doctor",
      ocupadaTres?.status === 201 && choque?.status === 409 && codigo(choque) === "slot_taken" &&
        alternativas.length > 0 && alternativas.every((s) => s.agenda?.id && s.lugar?.name && !("profesionalId" in s)) &&
        JSON.stringify(serviciosOfrecidos) === JSON.stringify([srv.valoracion]) &&
        (await citasDe(tres.contactId)) === 0,
      `ocupar=${ocupadaTres ? ocupadaTres.status : "—"} ${choque ? visto(choque) : "sin horas"} alternativas=${alternativas.length} servicios=${JSON.stringify(serviciosOfrecidos)}`
    );

    // -- Mover (A3) -------------------------------------------------------------
    const cDos = await contexto(dos.conversationId);
    const doctorDeDos = cDos.json?.booking?.next?.agenda?.id ?? null;
    const hMover = doctorDeDos ? await pedirHoras(dos.conversationId, `agendaId=${doctorDeDos}`) : null;
    const destino = hMover ? horasDe(hMover)[0] : null;
    const movida = destino ? await mover(dos.conversationId, destino.startUtc) : null;
    const trasMover = conOtro?.json?.bookingId ? await filaDeCita(conOtro.json.bookingId) : null;
    ok(
      "A3 el cerebro mueve con el mismo doctor",
      movida?.status === 200 && trasMover?.profesional_id === doctorDeDos && doctorDeDos === prof.ruiz &&
        trasMover.inicio === destino.startUtc && trasMover.status === "agendada",
      `${movida ? JSON.stringify(movida.json) : "sin destino"} doctor=${doctorDeDos} después=${JSON.stringify(trasMover)}`
    );

    const hOtra = await pedirHoras(dos.conversationId, `agendaId=${doctorDeDos}`);
    const ocupable = horasDe(hOtra)[0];
    const quitada = ocupable ? await ocupar(ocupable.startUtc, doctorDeDos) : null;
    const tarde = ocupable ? await mover(dos.conversationId, ocupable.startUtc) : null;
    const trasTarde = conOtro?.json?.bookingId ? await filaDeCita(conOtro.json.bookingId) : null;
    ok(
      "A3 mover a una hora ocupada entre tanto da slot_taken con alternativas",
      quitada?.status === 201 && tarde?.status === 409 && codigo(tarde) === "slot_taken" && (tarde.json?.slots?.length ?? 0) > 0 &&
        trasTarde?.inicio === destino?.startUtc,
      `ocupar=${quitada ? quitada.status : "—"} ${tarde ? visto(tarde) : "sin horas"} alternativas=${tarde?.json?.slots?.length} sigue=${trasTarde?.inicio}`
    );

    // -- El doctor habitual (N1, M2) --------------------------------------------
    cerrada = idCita0;
    const asistio = idCita0
      ? await api(`/api/bookings/${idCita0}`, { method: "PATCH", body: { action: "status", status: "realizada" } })
      : null;
    const cHabitual = await contexto(uno.conversationId);
    const habitual = cHabitual.json?.booking?.agendaHabitual ?? null;
    ok(
      "N1 el contexto trae al habitual",
      asistio?.status === 200 && primera?.agenda?.id === prof.ruiz && habitual?.id === prof.ruiz && habitual.name === "Dra. Ruiz",
      `asistio=${asistio?.status} primera=${primera?.agenda?.name} habitual=${JSON.stringify(habitual)}`
    );
    const hHabitual = await pedirHoras(uno.conversationId);
    const deHabitual = horasDe(hHabitual);
    ok(
      "M2 por el cerebro el habitual va primero",
      deHabitual.length > 0 && deHabitual.every((h) => h.agenda?.id === prof.ruiz) &&
        hHabitual.json?.query?.agendaPreferida?.id === prof.ruiz && hHabitual.json.query.agendaPreferida.motivo === "habitual",
      `${deHabitual.length} horas ${JSON.stringify(hHabitual.json?.query?.agendaPreferida)} ${JSON.stringify([...new Set(deHabitual.map((h) => h.agenda?.name))])}`
    );
    const hCualquiera = await pedirHoras(uno.conversationId, "cualquierProfesional=true&days=14&limit=48");
    const deCualquiera = horasDe(hCualquiera);
    ok(
      "M2 cualquierProfesional abre a los demás",
      hCualquiera.status === 200 && deCualquiera.some((h) => h.agenda?.id !== prof.ruiz),
      `${deCualquiera.length} horas ${JSON.stringify([...new Set(deCualquiera.map((h) => h.agenda?.name))])}`
    );

    // -- Todo lo que se ofrece se puede reservar, también con `date` y en otra sede (O1) ---
    // `cuatro` reserva primero un día de Poblado; después pide UN día en Laureles (Gómez los
    // martes) y reserva la primera hora ofrecida: antes, la sede de la cita anterior la descartaba.
    const hMie = await pedirHoras(cuatro.conversationId, `date=${MIE}&perDay=8`);
    const deMie = horasDe(hMie)[0];
    const rMie = deMie ? await reservar(cuatro.conversationId, deMie.startUtc) : null;
    const hMar = await pedirHoras(cuatro.conversationId, `date=${MAR}&agendaId=${prof.gomez}&perDay=8`);
    const deMar = horasDe(hMar)[0];
    const rMar = deMar ? await reservar(cuatro.conversationId, deMar.startUtc) : null;
    const citaMar = rMar?.json?.bookingId ? await filaDeCita(rMar.json.bookingId) : null;
    ok(
      "O1 con date la primera hora ofrecida se reserva, también la de otra sede",
      rMie?.status === 201 && rMie.json?.lugar?.name === deMie.lugar.name &&
        deMar?.lugar?.name === DATOS.sedes.laureles.nombre && rMar?.status === 201 &&
        rMar.json?.lugar?.name === DATOS.sedes.laureles.nombre && citaMar?.sede_id === C.sedes.laureles &&
        citaMar.profesional_id === prof.gomez,
      `miércoles=${rMie ? visto(rMie) : "sin horas"} martes=${rMar ? `${visto(rMar)} ${JSON.stringify(rMar.json?.lugar)}` : `sin horas ${hMar.status}`} fila=${JSON.stringify(citaMar)}`
    );

    // -- Entradas hostiles: nunca un 500 (A2) -----------------------------------
    const hilo = tres.conversationId;
    const largo = "x".repeat(5000);
    await api(`/api/agenda/profesionales/${prof.perez}`, { method: "PATCH", body: { activo: false } });
    await api(`/api/agenda/servicios/${srv.radiografia}`, { method: "PATCH", body: { activo: false } });
    const hostiles = [
      ["fecha imposible", () => pedirHoras(hilo, "date=2026-02-31"), (r) => r.status === 422],
      ["fecha con letras", () => pedirHoras(hilo, "date=mañana"), (r) => r.status === 422],
      ["fecha pasada", () => pedirHoras(hilo, "date=2020-01-01"), (r) => r.status === 200 && horasDe(r).length === 0],
      ["fecha lejana", () => pedirHoras(hilo, "date=2099-12-31"), (r) => r.status === 200 && horasDe(r).length === 0],
      ["servicioId vacío", () => pedirHoras(hilo, "servicioId="), (r) => r.status === 200 && r.json?.query?.servicio?.id === srv.valoracion],
      ["servicioId larguísimo", () => pedirHoras(hilo, `servicioId=${largo}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "servicio_invalido"],
      ["servicioId con comilla", () => pedirHoras(hilo, "servicioId=%27%3B%20DROP%20TABLE%20booking%3B--"), (r) => r.status === 200 && r.json?.query?.motivoVacio === "servicio_invalido"],
      ["servicio inactivo", () => pedirHoras(hilo, `servicioId=${srv.radiografia}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "servicio_invalido"],
      ["servicio de recepción", () => pedirHoras(hilo, `servicioId=${srv.endodoncia}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "servicio_solo_personal"],
      ["agendaId vacío", () => pedirHoras(hilo, "agendaId="), (r) => r.status === 200 && horasDe(r).length > 0],
      ["agendaId larguísimo", () => pedirHoras(hilo, `agendaId=${largo}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "profesional_no_apto"],
      ["agendaId de otra organización", () => pedirHoras(hilo, `agendaId=prof_org_otra_${CORRIDA}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "profesional_no_apto"],
      ["agendaId inactivo", () => pedirHoras(hilo, `agendaId=${prof.perez}`), (r) => r.status === 200 && r.json?.query?.motivoVacio === "profesional_no_apto"],
      ["cualquierProfesional basura", () => pedirHoras(hilo, "cualquierProfesional=quizas"), (r) => r.status === 200],
      ["límites basura", () => pedirHoras(hilo, "limit=-5&perDay=99999&days=abc"), (r) => r.status === 200],
      ["conversationId vacío", () => cerebro("/api/bot/availability?conversationId="), (r) => r.status === 422],
      ["conversationId larguísimo", () => pedirHoras(largo), (r) => r.status === 404],
      ["contexto con conversationId larguísimo", () => contexto(largo), (r) => r.status === 404],
      ["contexto sin conversationId", () => cerebro("/api/bot/context"), (r) => r.status < 500],
      ["reservar con fecha basura", () => reservar(hilo, "no-es-una-fecha"), (r) => r.status === 409 || r.status === 422],
      ["reservar con fecha imposible", () => reservar(hilo, "2026-02-31T10:00:00.000Z"), (r) => r.status === 409 || r.status === 422],
      ["reservar sin hora", () => reservar(hilo, ""), (r) => r.status === 422],
      ["reservar con conversación larguísima", () => reservar(largo, utcDe(LUN, "08:00")), (r) => r.status === 404],
      ["reservar con ids largos en el cuerpo", () => reservar(hilo, utcDe(LUN, "08:00"), { agendaId: largo, servicioId: largo }), (r) => r.status === 409],
      ["mover con fecha basura", () => mover(hilo, "no-es-una-fecha"), (r) => r.status < 500 && r.status >= 400],
      ["mover sin cita", () => mover(hilo, utcDe(LUN, "08:00")), (r) => r.status >= 400 && r.status < 500],
      ["mover con conversación larguísima", () => mover(largo, utcDe(LUN, "08:00")), (r) => r.status === 404],
    ];
    const resultados = [];
    for (const [nombre, llamada, esperado] of hostiles) {
      let r;
      try {
        r = await llamada();
      } catch (e) {
        r = { status: 0, json: { error: { code: `sin_respuesta: ${String(e?.message ?? e).split("\n")[0]}` } } };
      }
      resultados.push({ nombre, status: r.status, bien: esperado(r), codigo: codigo(r) });
    }
    ok(
      "A2 entradas hostiles al cerebro nunca dan 500 y responden el código del contrato",
      resultados.every((r) => r.status > 0 && r.status < 500 && r.bien),
      resultados.filter((r) => !(r.status > 0 && r.status < 500 && r.bien)).map((r) => `${r.nombre}: ${r.status} ${r.codigo}`).join(" | ")
    );

    // -- El interruptor apagado: todo como antes (R3) ---------------------------
    const apagar = await api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional: false } });
    if (apagar.status !== 200) throw new Error(`no se apagó Agendar por doctor: ${visto(apagar)}`);
    const cOff = await contexto(dos.conversationId);
    const bOff = cOff.json?.booking ?? null;
    ok(
      "R3 con el interruptor apagado el contexto no trae las llaves nuevas",
      cOff.status === 200 && Boolean(bOff) && !("agendas" in bOff) && !("servicios" in bOff) && !("agendaHabitual" in bOff) &&
        Boolean(bOff.next) && !("agenda" in bOff.next) && !("servicio" in bOff.next) && !("lugar" in bOff.next),
      `${cOff.status} llaves=${JSON.stringify(Object.keys(bOff ?? {}))} next=${JSON.stringify(Object.keys(bOff?.next ?? {}))}`
    );
    const hOff = await pedirHoras(tres.conversationId, `servicioId=${srv.sonrisa}&agendaId=${prof.ruiz}`);
    const horasOff = horasDe(hOff);
    const noOfrecida = await reservar(tres.conversationId, utcDe(LUN, "07:00"));
    ok(
      "R3 con el interruptor apagado las horas son las de la 015",
      hOff.status === 200 && horasOff.length > 0 &&
        horasOff.every((h) => !("agenda" in h) && !("lugar" in h)) &&
        !("servicio" in (hOff.json?.query ?? {})) && !("agendaPreferida" in (hOff.json?.query ?? {})) && !("motivoVacio" in (hOff.json?.query ?? {})) &&
        noOfrecida.status === 409 && codigo(noOfrecida) === "slot_not_offered" &&
        (noOfrecida.json?.slots ?? []).every((s) => JSON.stringify(Object.keys(s).sort()) === JSON.stringify(["label", "startUtc"])),
      `${hOff.status} ${horasOff.length} horas llaves=${JSON.stringify(Object.keys(horasOff[0] ?? {}))} query=${JSON.stringify(Object.keys(hOff.json?.query ?? {}))} 409=${JSON.stringify((noOfrecida.json?.slots ?? []).map((s) => Object.keys(s)))}`
    );
  } finally {
    await encenderModo();
    // Una cita «realizada» sigue ocupando doctor y consultorio y `limpiarEstado` no la toca:
    // la de «N1 el contexto trae al habitual» se cancela aquí para no quitar horas a la sección siguiente.
    if (cerrada) await sql`UPDATE booking SET status = 'cancelada' WHERE id = ${cerrada}`;
    await limpiarEstado();
    if (sueltos.length > 0) {
      await sql`DELETE FROM booking WHERE organization_id = ${C.organizationId} AND contact_id LIKE ${`ct_075_cer_${CORRIDA}_%`}`;
      await sql`DELETE FROM contact WHERE organization_id = ${C.organizationId} AND id LIKE ${`ct_075_cer_${CORRIDA}_%`}`;
    }
  }
}

// ---------------------------------------------------------------------------
// carrera-cerebro
// ---------------------------------------------------------------------------

/** Pares de citas agendadas reales que se cruzan: mismo doctor, o misma sala contando la limpieza. Debe haber 0. */
async function crucesDeAgenda() {
  const filas = await sql`SELECT a.id AS a, b.id AS b FROM booking a JOIN booking b
    ON b.organization_id = a.organization_id AND a.id < b.id
    WHERE a.organization_id = ${C.organizationId} AND a.status = 'agendada' AND b.status = 'agendada'
      AND a.is_test = false AND b.is_test = false
      AND ((b.profesional_id = a.profesional_id
            AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes)
            AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes))
        OR (b.sala_id = a.sala_id
            AND a.scheduled_at < b.scheduled_at + make_interval(mins => b.duration_minutes + b.limpieza_minutos)
            AND b.scheduled_at < a.scheduled_at + make_interval(mins => a.duration_minutes + a.limpieza_minutos)))`;
  return filas.map((f) => `${f.a}/${f.b}`);
}

/** Cancela una cita (propietario) para dejar libre la hora de la siguiente ronda. */
async function cancelarCita(id) {
  if (id) await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } });
}

const RONDAS = 5;

async function seccionCarreraCerebro() {
  console.log("== carrera-cerebro ==");
  await limpiarEstado();
  await encenderModo();
  const { MIE, LUN } = FECHAS;
  const { prof } = C;
  const pacientes = [];
  for (let i = 0; i < 10; i++) pacientes.push(await pacienteNuevo(i));
  const cruces = [];

  try {
    // Con un solo consultorio en Poblado, dos citas a la misma hora no caben.
    const baja = await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: false } });
    if (baja.status !== 200) throw new Error(`no se desactivó el Consultorio 2: ${visto(baja)}`);

    // -- Dos conversaciones, una sala: siempre un 201 y un 409 -----------------
    const [a, b] = pacientes;
    const libres = horasDe(await pedirHoras(a.conversationId, `date=${MIE}&perDay=8&limit=48`));
    if (libres.length < RONDAS) throw new Error(`faltan horas libres el miércoles: ${libres.length}`);
    const rondas = [];
    for (let i = 0; i < RONDAS; i++) {
      const inicio = libres[i].startUtc;
      // Las dos piden las horas del día (la oferta de cada una trae su hora) y reservan a la vez.
      const ofertas = [await pedirHoras(a.conversationId, `date=${MIE}&perDay=8&limit=48`), await pedirHoras(b.conversationId, `date=${MIE}&perDay=8&limit=48`)];
      const ofrecida = ofertas.every((o) => horasDe(o).some((h) => h.startUtc === inicio));
      const respuestas = await Promise.all([a, b].map((p) => reservar(p.conversationId, inicio)));
      const ganadoras = respuestas.filter((r) => r.status === 201);
      const perdedora = respuestas.find((r) => r.status === 409);
      const quienPierde = respuestas.findIndex((r) => r.status === 409);
      const [{ n: enSala }] = await sql`SELECT count(*)::int AS n FROM booking
        WHERE organization_id = ${C.organizationId} AND sala_id IS NOT NULL AND scheduled_at = ${inicio}::timestamp
          AND status = 'agendada' AND is_test = false`;
      cruces.push(...(await crucesDeAgenda()));
      rondas.push({
        ofrecida,
        estados: respuestas.map((r) => r.status).sort(),
        enSala,
        codigo: perdedora ? codigo(perdedora) : null,
        alternativas: perdedora?.json?.slots?.length ?? 0,
        delPerdedor: quienPierde < 0 ? -1 : await citasDe([a, b][quienPierde].contactId),
      });
      for (const g of ganadoras) await cancelarCita(g.json?.bookingId);
    }
    ok(
      "M5 cinco carreras por el cerebro: siempre un 201 y un 409",
      rondas.length === RONDAS &&
        rondas.every(
          (r) => r.ofrecida && JSON.stringify(r.estados) === JSON.stringify([201, 409]) && r.enSala === 1 &&
            r.codigo === "slot_taken" && r.alternativas > 0 && r.delPerdedor === 0
        ),
      rondas.map((r) => `${r.estados.join("+")} sala=${r.enSala} ${r.codigo}/${r.alternativas}/${r.delPerdedor}${r.ofrecida ? "" : " NO-OFRECIDA"}`).join(" | ")
    );

    // -- Diez conversaciones, hora con lugar para dos ---------------------------
    // Los lunes de 08:00 a 12:00 atienden la Dra. Ruiz y el Dr. Gómez y hay dos consultorios en
    // Poblado: cinco pacientes piden a cada doctor, el cerebro reserva LO OFRECIDO (no cambia de
    // doctor), así que entran exactamente dos —uno por doctor— y ocho reciben 409 con alternativas.
    const reactivar = await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: true } });
    if (reactivar.status !== 200) throw new Error(`no se activó el Consultorio 2: ${visto(reactivar)}`);
    const doctorDe = (i) => (i < 5 ? prof.ruiz : prof.gomez);
    const consulta = (i) => `date=${LUN}&agendaId=${doctorDe(i)}&perDay=8&limit=48`;
    const deRuiz = horasDe(await pedirHoras(pacientes[0].conversationId, consulta(0)));
    const deGomez = horasDe(await pedirHoras(pacientes[5].conversationId, consulta(5)));
    const comun = deRuiz.map((h) => h.startUtc).find((u) => deGomez.some((h) => h.startUtc === u) && ["09:00", "09:30", "10:00", "10:30"].includes(horaDe(u)));
    if (!comun) throw new Error("el lunes no hay una hora de la mañana ofrecida a la vez por Ruiz y Gómez");
    const diezRondas = [];
    for (let ronda = 0; ronda < RONDAS; ronda++) {
      const ofrecidas = [];
      for (let i = 0; i < 10; i++) {
        ofrecidas.push(horasDe(await pedirHoras(pacientes[i].conversationId, consulta(i))).some((h) => h.startUtc === comun));
      }
      const respuestas = await Promise.all(pacientes.map((p) => reservar(p.conversationId, comun)));
      const estados = respuestas.map((r) => r.status);
      const perdedoras = respuestas.filter((r) => r.status === 409);
      const [{ n: citas }] = await sql`SELECT count(*)::int AS n FROM booking
        WHERE organization_id = ${C.organizationId} AND contact_id = ANY(${pacientes.map((p) => p.contactId)})
          AND status = 'agendada' AND scheduled_at = ${comun}::timestamp`;
      const cruzadas = await crucesDeAgenda();
      cruces.push(...cruzadas);
      diezRondas.push({
        ofrecidas: ofrecidas.every(Boolean),
        creadas: estados.filter((e) => e === 201).length,
        rechazadas: perdedoras.length,
        otros: estados.filter((e) => e !== 201 && e !== 409),
        conAlternativas: perdedoras.every((r) => codigo(r) === "slot_taken" && (r.json?.slots?.length ?? 0) > 0),
        citas,
        cruzadas: cruzadas.length,
      });
      for (const r of respuestas) if (r.status === 201) await cancelarCita(r.json?.bookingId);
    }
    ok(
      "M5 diez simultáneas por el cerebro: entran dos, ocho reciben slot_taken con alternativas y nunca hay un 500",
      diezRondas.length === RONDAS &&
        diezRondas.every((r) => r.ofrecidas && r.creadas === 2 && r.rechazadas === 8 && r.otros.length === 0 && r.conAlternativas && r.citas === 2 && r.cruzadas === 0),
      diezRondas.map((r) => `${r.creadas}x201 ${r.rechazadas}x409 otros=[${r.otros}] alt=${r.conAlternativas} citas=${r.citas} cruces=${r.cruzadas}${r.ofrecidas ? "" : " NO-OFRECIDA"}`).join(" | ")
    );

    ok("AO2 tras las carreras del cerebro no hay citas cruzadas", cruces.length === 0 && (await crucesDeAgenda()).length === 0, cruces.join(" "));
  } finally {
    await api(`/api/agenda/salas/${C.salas.c2}`, { method: "PATCH", body: { activa: true } });
    await limpiarEstado();
  }
}

// ---------------------------------------------------------------------------

const SECCION = {
  cerebro: seccionCerebro,
  "carrera-cerebro": seccionCarreraCerebro,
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
