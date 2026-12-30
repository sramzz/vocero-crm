/**
 * Self-test E2E de comportamiento — 078: la disponibilidad por fecha, contra la
 * app real y la base real (rutas, SQL, permisos y el motor).
 * Diseño: specs/078-disponibilidad-por-fecha/e2e.md § 3
 *
 * Secciones (en este orden; `SECCIONES=a,b` corre solo esas):
 *   festivos  — la lista de festivos del negocio.
 *   fechas    — cargar, cambiar y quitar un día suelto; lo que se omite.
 *   sala      — consultorio fijo: la reserva para el doctor y contra los demás.
 *   series    — repetición semanal, grupos, «solo este día» y «toda la serie».
 *   ausencias — «No atiende» por días, por horas y por semanas.
 *   pendientes — cambios que dejan citas fuera: solicitud, aprobar, rechazar,
 *               el horario semanal al lado y la baja del doctor.
 *   recursos  — lo que Citas y el interruptor saben de las fechas.
 *   cerebro   — las horas lejanas en `/api/bot/*`.
 *   permisos  — quién lee y quién carga.
 *
 * Las etiquetas son las del diseño: no se cambian sin cambiar la tabla. Se
 * puede repetir: cada sección parte de `empezar()` y devuelve el horizonte.
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-disponibilidad.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=on y los mocks,
 * sobre la base `vocero_075_e2e`.
 */
import {
  C, api, cerebro, cuentaDeEquipo, encenderModo, guardias, limpiarEstado, navegador, ok, pacienteNuevo, prepararBase,
  prepararCatalogo, prepararHorarios, resumen, secciones, sql,
} from "./lib/profesionales-e2e.mjs";
import { horaDe, hoyEnBogota, semana, sumarDias, utcDe } from "./lib/profesionales-fechas.mjs";
import {
  LEJ1, LEJ2, LEJ3, LEJ4, NO_ATIENDE, agendar, bloquearSala, cargar, citaEn, es, exigir, filaDeCita, filaDel, filasDe,
  franja, franjas, guardar, horas, horizonte, limpiezaDeDiez, prepararFechas, proponerFranjas, quitar, simular, visto,
} from "./lib/disponibilidad-e2e.mjs";

const { LUN, MAR, MIE, SAB } = semana(new Date());

/** Las cuentas que usan las secciones; las crea `main` una sola vez. */
const cuentas = {};

/** Cada sección parte limpia, con el modo encendido y la cuenta de «Dra. Fechas» vinculada. */
async function empezar(nombre) {
  console.log(`== ${nombre} ==`);
  await limpiarEstado();
  await prepararFechas();
  await encenderModo();
  exigir(await api(`/api/agenda/profesionales/${C.prof.fechas}`, { method: "PATCH", body: { memberId: cuentas.doctora.memberId } }),
    [200], "no se vinculó la cuenta de Dra. Fechas");
}

/** Corre `fn` con la agenda ofreciendo hasta 120 días y la devuelve a 14 pase lo que pase. */
async function aCientoVeinte(fn) {
  await horizonte(120);
  try {
    await fn();
  } finally {
    await horizonte(14);
  }
}

const json = (x) => JSON.stringify(x);
const dia = (r, fecha) => (r.json?.dias ?? []).find((d) => d.fecha === fecha) ?? null;
const omitidoPor = (r, fecha, motivo) => dia(r, fecha)?.estado === "omitido" && dia(r, fecha)?.motivo === motivo;

// ---------------------------------------------------------------------------

async function seccionFestivos() {
  await empezar("festivos");
  const poner = (festivos, sesion) => api("/api/agenda/festivos", { method: "PUT", body: { festivos } }, sesion);
  const dos = [{ fecha: LEJ2, nombre: "Segundo" }, { fecha: LEJ1, nombre: "Primero" }];
  const puesto = await poner(dos);
  const leidos = (await api("/api/agenda/festivos")).json?.festivos ?? [];
  ok("G1 la lista de festivos se guarda y se lee", puesto.status === 200 && json(leidos.map((f) => f.fecha)) === json([LEJ1, LEJ2]), `${visto(puesto)} ${json(leidos)}`);
  const repetida = await poner([dos[0], { ...dos[0], nombre: "Otra vez" }]);
  ok("G1 una fecha repetida se rechaza con 422 datos_invalidos", es(repetida, 422, "datos_invalidos"), visto(repetida));
  const delSupervisor = await poner(dos, cuentas.poblado.sesion);
  ok("RG5 un supervisor no edita los festivos (403)", es(delSupervisor, 403), visto(delSupervisor));
  exigir(await poner([{ fecha: MAR, nombre: "Festivo de prueba" }]), [200], "no se guardó el festivo");
  const enFestivo = await horas("valoracion", MAR);
  ok("G4 un festivo no quita horas del horario semanal", enFestivo.length > 0, `${enFestivo.length} horas`);
}

// ---------------------------------------------------------------------------

async function seccionFechas() {
  await empezar("fechas");
  await aCientoVeinte(async () => {
    const uno = await guardar("fechas", [LEJ1], ["09:00", "12:00"]);
    const deLej1 = await horas("periodoncia", LEJ1);
    ok(
      "F1 una fecha suelta se guarda y sus horas se ofrecen",
      uno.status === 200 && uno.json?.estado === "aplicado" && deLej1.length > 0 && deLej1.every((s) => s.profesional?.id === C.prof.fechas),
      `${visto(uno)} ${deLej1.length} horas`
    );
    const siguiente = await horas("periodoncia", sumarDias(LEJ1, 1));
    ok("F2 un doctor sin horario semanal solo se ofrece en sus fechas", siguiente.length === 0, `${siguiente.length} horas`);
    await cargar("perez", [MIE], ["14:00", "16:00"]);
    const dePerez = new Set((await horas("ortodoncia", LUN, SAB)).map((s) => s.dayIso));
    ok("F2 la fecha se suma al horario semanal", dePerez.has(MIE) && dePerez.has(SAB), [...dePerez].join(" "));

    const semanal = await simular("ruiz", [LUN], ["09:00", "10:00"]);
    ok("F3 un cruce con el horario semanal se omite con cruza_semanal",
      semanal.json?.dias?.[0]?.motivo === "cruza_semanal" && semanal.json?.guardables === 0, json(semanal.json));
    const otra = await simular("fechas", [LEJ1], ["11:00", "13:00"]);
    ok("F3 un cruce con otra fecha se omite con cruza_fecha", omitidoPor(otra, LEJ1, "cruza_fecha"), json(otra.json));
    const tarde = await simular("fechas", [LEJ2], ["17:00", "19:00"]);
    ok("F4 fuera del horario del negocio se omite con fuera_de_horario", omitidoPor(tarde, LEJ2, "fuera_de_horario"), json(tarde.json));
    const domingo = sumarDias(LEJ1, 5);
    const cerrado = await simular("fechas", [domingo], ["09:00", "12:00"]);
    ok("F4 un día que el negocio no abre se omite con cerrado", omitidoPor(cerrado, domingo, "cerrado"), json(cerrado.json));
    const [hoy, ayer] = [hoyEnBogota(), sumarDias(hoyEnBogota(), -1)];
    const idos = await simular("fechas", [hoy, ayer], ["09:00", "12:00"]);
    ok("F5 hoy y ayer no se pueden cargar", omitidoPor(idos, hoy, "hoy") && omitidoPor(idos, ayer, "pasado"), json(idos.json));

    const varios = await guardar("fechas", [LEJ1, LEJ2, LEJ3], ["09:00", "12:00"]);
    ok(
      "F6 de varios días se guardan los que sirven y se listan los omitidos",
      varios.status === 200 && json((varios.json?.creadas ?? []).map((f) => f.fecha).sort()) === json([LEJ2, LEJ3]) && dia(varios, LEJ1)?.estado === "omitido",
      `${visto(varios)} ${json(varios.json?.dias)}`
    );
    ok("AO7 la respuesta trae todos los días con su estado",
      varios.json?.dias?.length === 3 && varios.json.dias.every((d) => d.estado === "ok" || d.estado === "omitido"), json(varios.json?.dias));
    const antes = (await filasDe("fechas")).length;
    const ninguno = await guardar("fechas", [LEJ1], ["09:00", "12:00"]);
    const despues = (await filasDe("fechas")).length;
    ok("F6 sin ningún día válido no se guarda nada (422 sin_dias_validos)", es(ninguno, 422, "sin_dias_validos") && antes === despues, `${visto(ninguno)} ${antes}→${despues}`);

    const vieja = await filaDel("fechas", LEJ2);
    const cambio = await guardar("fechas", [LEJ2], ["10:00", "11:00"], { reemplaza: { alcance: "dia", ids: [vieja.id] } });
    const deLej2 = (await filasDe("fechas")).filter((f) => f.fecha === LEJ2);
    ok("F7 cambiar las horas de un día reemplaza la fila",
      cambio.status === 200 && deLej2.length === 1 && deLej2[0].id !== vieja.id && deLej2[0].inicio === "10:00" && deLej2[0].fin === "11:00", `${visto(cambio)} ${json(deLej2)}`);
    const tercera = await filaDel("fechas", LEJ3);
    const fuera = await quitar("fechas", { alcance: "dia", ids: [tercera.id] });
    ok("F7 quitar un día lo borra", fuera.status === 200 && (await filaDel("fechas", LEJ3)) === null, visto(fuera));

    exigir(await api("/api/agenda/festivos", { method: "PUT", body: { festivos: [{ fecha: LEJ4, nombre: "Festivo de prueba" }] } }), [200], "no se guardó el festivo");
    const [{ propias, ajenas }] = await sql`SELECT count(*) FILTER (WHERE organization_id = ${C.organizationId})::int AS propias,
        count(*) FILTER (WHERE organization_id <> ${C.organizationId})::int AS ajenas
      FROM (SELECT organization_id FROM franja_fecha UNION ALL SELECT organization_id FROM serie_fecha UNION ALL SELECT organization_id FROM festivo) t`;
    ok("RG4 las filas nuevas llevan la organización del propietario", propias > 0 && ajenas === 0, `${propias} propias, ${ajenas} ajenas`);
  });
}

// ---------------------------------------------------------------------------

async function seccionSala() {
  await empezar("sala");
  await limpiezaDeDiez();
  const { c1, c2 } = C.salas;
  await aCientoVeinte(async () => {
    const libre = await guardar("fechas", [LEJ2], ["09:00", "12:00"]);
    ok("K1 sin consultorio la fecha queda con cualquiera libre", libre.status === 200 && libre.json?.creadas?.[0]?.salaId === null, `${visto(libre)} ${json(libre.json?.creadas)}`);

    await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: c2 });
    const suya = await filaDeCita(await citaEn(utcDe(LEJ1, "09:00"), "fechas", "periodoncia"));
    ok("K2 con consultorio fijo la cita queda en ese consultorio", suya?.sala_id === c2, json(suya));
    await bloquearSala("c2", utcDe(LEJ1, "10:00"), 60);
    const quedan = (await horas("periodoncia", LEJ1)).map((s) => horaDe(s.startUtc));
    ok("K2 con el fijo ocupado esa hora no se ofrece", !["09:30", "10:00", "10:30"].some((h) => quedan.includes(h)) && quedan.includes("11:00"), quedan.join(" "));

    await cargar("fechas", [LEJ3], ["09:00", "12:00"], { salaId: c1 });
    const deRuiz = await citaEn(utcDe(LEJ3, "09:00"), "ruiz", "valoracion");
    ok("K3 otro doctor no recibe el consultorio reservado", (await filaDeCita(deRuiz))?.sala_id === c2, json(await filaDeCita(deRuiz)));
    const sinSala = await agendar(utcDe(LEJ3, "09:30"), "ruiz", "valoracion");
    ok("K3 con el otro ocupado, el reservado no se le da (409 slot_taken)", es(sinSala, 409, "slot_taken"), visto(sinSala));
    await cargar("fechas", [LEJ4], ["09:00", "12:00"], { salaId: c1 });
    const pegada = await filaDeCita(await citaEn(utcDe(LEJ4, "08:30"), "ruiz", "valoracion"));
    ok("K3 la limpieza de otro doctor no entra en la reserva", pegada?.sala_id === c2, json(pegada));
    const opciones = await api(`/api/bookings/${deRuiz}/opciones`);
    ok("K3 cambiar consultorio no ofrece el reservado",
      opciones.status === 200 && Array.isArray(opciones.json?.salas) && !opciones.json.salas.some((s) => s.id === c1), `${visto(opciones)} ${json(opciones.json?.salas)}`);

    // Una reserva y una cita que quieren `c1` a la vez, en cuatro martes sin nada más.
    const rondas = [];
    for (const mas of [21, 28, 35, 42]) {
      const martes = sumarDias(LEJ1, mas);
      await bloquearSala("c2", utcDe(martes, "14:00"), 120);
      const [reserva, cita] = await Promise.all([
        guardar("fechas", [martes], ["14:00", "16:00"], { salaId: c1 }),
        agendar(utcDe(martes, "14:00"), "ruiz", "valoracion"),
      ]);
      const reservada = (await filaDel("fechas", martes))?.sala_id === c1;
      const enC1 = cita.status === 201 && (await filaDeCita(cita.json.booking.id))?.sala_id === c1;
      rondas.push({ martes, reserva: reserva.status, cita: cita.status, reservada, enC1 });
    }
    ok("K3 una reserva y una cita a la vez no quedan cruzadas",
      rondas.every((r) => !(r.reservada && r.enC1) && (r.reservada || r.enC1) && r.reserva < 500 && r.cita < 500), json(rondas));

    // Un jueves con `c2` ocupado por una cita (y `c1` bloqueado esa hora), y un viernes libre.
    const [jueves, viernes] = [sumarDias(LEJ1, 16), sumarDias(LEJ1, 17)];
    await bloquearSala("c1", utcDe(jueves, "15:00"), 60);
    await citaEn(utcDe(jueves, "15:00"), "ruiz", "valoracion");
    const previo = await simular("fechas", [jueves, viernes], ["14:00", "16:00"], { salaId: c2 });
    const estado = (previo.json?.salas ?? []).find((s) => s.id === c2);
    ok("K4 simular dice Libre N de M y el motivo", estado?.libres === 1 && estado?.de === 2 && (estado?.motivos ?? []).length > 0, json(previo.json?.salas));
    const mixto = await guardar("fechas", [jueves, viernes], ["14:00", "16:00"], { salaId: c2 });
    const [filaJ, filaV] = [await filaDel("fechas", jueves), await filaDel("fechas", viernes)];
    ok(
      "K4 el día con el fijo ocupado se guarda como cualquiera libre",
      mixto.status === 200 && filaJ?.sala_id === null && filaV?.sala_id === c2 && dia(mixto, jueves)?.sala === "cualquiera" && dia(mixto, viernes)?.sala === "fija",
      `${visto(mixto)} ${json(mixto.json?.dias)}`
    );

    try {
      exigir(await api(`/api/agenda/salas/${c2}`, { method: "PATCH", body: { activa: false, confirmarConCitas: true } }), [200], "no se desactivó el consultorio");
      const conLaOtra = await horas("periodoncia", viernes);
      ok("K6 un consultorio fijo desactivado deja la fecha como cualquiera libre", conLaOtra.length > 0, `${conLaOtra.length} horas`);
    } finally {
      exigir(await api(`/api/agenda/salas/${c2}`, { method: "PATCH", body: { activa: true } }), [200], "no se reactivó el consultorio");
    }

    // Bogotá es UTC−5 fijo: la hora de pared es la guardada menos cinco horas.
    const cruzadas = await sql`SELECT b.id FROM booking b JOIN franja_fecha f
        ON f.organization_id = b.organization_id AND f.sala_id = b.sala_id AND f.profesional_id <> b.profesional_id
        AND b.scheduled_at - interval '5 hours' < f.fecha::timestamp + f.fin::interval
        AND b.scheduled_at - interval '5 hours' + make_interval(mins => b.duration_minutes + b.limpieza_minutos) > f.fecha::timestamp + f.inicio::interval
      WHERE b.organization_id = ${C.organizationId} AND b.kind = 'session' AND b.status IN ('agendada', 'realizada')`;
    ok("AO1 ninguna cita de otro doctor quedó en un consultorio reservado", cruzadas.length === 0, json(cruzadas));
  });
}

// ---------------------------------------------------------------------------

async function seccionSeries() {
  await empezar("series");
  const repetir = { dias: ["tue", "thu"], desde: LEJ1, hasta: sumarDias(LEJ1, 20), omitirFestivos: true };
  const deSerie = async (id) => (await filasDe("fechas")).filter((f) => f.serie_id === id);
  const serie = async (id) => (await sql`SELECT repite, dias FROM serie_fecha WHERE id = ${id}`)[0] ?? null;
  await aCientoVeinte(async () => {
    const uno = await guardar("fechas", null, ["09:00", "12:00"], { repetir });
    const serieId = uno.json?.serieId;
    const suyas = serieId ? await deSerie(serieId) : [];
    ok("E1 cada martes y jueves hasta una fecha crea una fila por día",
      uno.status === 200 && suyas.length === 6 && (await serie(serieId))?.repite === true, `${visto(uno)} ${suyas.map((f) => f.fecha).join(" ")}`);

    exigir(await api("/api/agenda/festivos", { method: "PUT", body: { festivos: [{ fecha: LEJ3, nombre: "Festivo de prueba" }] } }), [200], "no se guardó el festivo");
    const dos = await guardar("fechas", null, ["16:00", "17:00"], { repetir });
    const nuevas = dos.json?.serieId ? await deSerie(dos.json.serieId) : [];
    ok("E2 la serie omite los festivos y los lista",
      dos.status === 200 && omitidoPor(dos, LEJ3, "festivo") && nuevas.length === 5 && !nuevas.some((f) => f.fecha === LEJ3), `${visto(dos)} ${json(dos.json?.dias)}`);

    const delJueves = suyas.find((f) => f.fecha === LEJ2);
    const soloUno = await guardar("fechas", [LEJ2], ["10:00", "11:00"], { reemplaza: { alcance: "dia", ids: [delJueves?.id] } });
    const suelta = (await filasDe("fechas")).find((f) => f.fecha === LEJ2 && f.inicio === "10:00");
    const intactas = await deSerie(serieId);
    ok("E3 solo este día saca el día de la serie",
      soloUno.status === 200 && suelta?.serie_id === null && intactas.length === 5 && intactas.every((f) => f.inicio === "09:00"), `${visto(soloUno)} ${json(intactas)}`);
    const toda = await guardar("fechas", null, ["14:00", "16:00"], { repetir, reemplaza: { alcance: "serie", serieId } });
    const cambiadas = await deSerie(serieId);
    ok("E3 toda la serie cambia los días por venir",
      toda.status === 200 && toda.json?.serieId === serieId && cambiadas.length > 0 && cambiadas.every((f) => f.inicio === "14:00" && f.fin === "16:00"), `${visto(toda)} ${json(cambiadas)}`);
    const fuera = await quitar("fechas", { alcance: "serie", serieId });
    ok("E3 quitar toda la serie borra sus días por venir", fuera.status === 200 && (await deSerie(serieId)).length === 0, visto(fuera));

    const [libre1, libre2] = [LEJ1, LEJ2];
    const grupo = await guardar("fechas", [libre1, libre2], ["08:00", "09:00"]);
    const delGrupo = grupo.json?.serieId ? await deSerie(grupo.json.serieId) : [];
    ok("E4 varios días guardados juntos comparten grupo",
      grupo.status === 200 && json(delGrupo.map((f) => f.fecha)) === json([libre1, libre2]) && (await serie(grupo.json?.serieId))?.repite === false, `${visto(grupo)} ${json(delGrupo)}`);
  });
}

// ---------------------------------------------------------------------------

async function seccionAusencias() {
  await empezar("ausencias");
  const bloqueos = (serieId) => sql`SELECT id, profesional_id, duration_minutes, status FROM booking
    WHERE organization_id = ${C.organizationId} AND kind = 'block' AND serie_fecha_id = ${serieId ?? ""} ORDER BY scheduled_at`;
  await aCientoVeinte(async () => {
    const enteros = await guardar("fechas", [LEJ1, LEJ2], null, { ...NO_ATIENDE, todoElDia: true });
    const suyos = await bloqueos(enteros.json?.serieId);
    ok("U1 no atiende todo el día crea una ausencia por día",
      enteros.status === 200 && suyos.length === 2 && suyos.every((b) => b.profesional_id === C.prof.fechas && b.duration_minutes === 1440), `${visto(enteros)} ${json(suyos)}`);
    await cargar("ruiz", [MAR], ["08:00", "12:00"], NO_ATIENDE);
    const deRuiz = (await horas("sonrisa", MAR, MAR, `&profesionalId=${C.prof.ruiz}`)).map((s) => horaDe(s.startUtc));
    ok("U1 nadie agenda encima de la ausencia", deRuiz.length > 0 && deRuiz.every((h) => h >= "12:00"), deRuiz.join(" "));
    const semanal = await guardar("fechas", null, ["09:00", "10:00"], {
      ...NO_ATIENDE, repetir: { dias: ["tue"], desde: LEJ3, hasta: sumarDias(LEJ3, 14), omitirFestivos: false },
    });
    const semanales = await bloqueos(semanal.json?.serieId);
    ok("U1 no atiende por horas con repetición crea una ausencia por semana",
      semanal.status === 200 && semanales.length === 3 && semanales.every((b) => b.duration_minutes === 60), `${visto(semanal)} ${json(semanales)}`);
    const otraVez = await simular("fechas", [LEJ1], null, { ...NO_ATIENDE, todoElDia: true });
    ok("U2 un día que ya tiene ausencia se omite con ya_no_atiende", omitidoPor(otraVez, LEJ1, "ya_no_atiende"), json(otraVez.json));
    const fuera = await quitar("fechas", { alcance: "serie", serieId: enteros.json?.serieId });
    const quedaron = await bloqueos(enteros.json?.serieId);
    ok("U3 quitar toda la serie cancela sus ausencias", fuera.status === 200 && quedaron.length === 2 && quedaron.every((b) => b.status === "cancelada"), `${visto(fuera)} ${json(quedaron)}`);
  });
}

// ---------------------------------------------------------------------------

async function seccionPendientes() {
  await empezar("pendientes");
  const resolver = (id, accion) => api(`/api/agenda/solicitudes/${id}`, { method: "PATCH", body: { accion } });
  const soltar = async (dia) => quitar("fechas", { alcance: "dia", ids: [(await filaDel("fechas", dia))?.id ?? "no_esta"] });
  const cancelar = async (id) => exigir(await api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } }), [200], "no se canceló la cita");
  await aCientoVeinte(async () => {
    await cargar("fechas", [LEJ3], ["09:00", "12:00"]);
    const sinCitas = await soltar(LEJ3);
    ok("Y1 quitar una fecha sin citas aplica al instante (200)", sinCitas.status === 200 && sinCitas.json?.estado === "aplicado" && (await filaDel("fechas", LEJ3)) === null, visto(sinCitas));
    const avisos = async () => (await sql`SELECT count(*)::int AS n FROM pendiente_agenda WHERE organization_id = ${C.organizationId}
      AND profesional_id = ${C.prof.fechas} AND tipo = 'cambio_aplicado' AND estado = 'abierto'`)[0].n;
    const antes = await avisos();
    const propio = await guardar("fechas", [LEJ1], ["09:00", "12:00"], {}, cuentas.doctora.sesion);
    const despues = await avisos();
    ok("Y1 el cambio del propio doctor deja aviso en Pendientes", propio.status === 200 && despues === antes + 1, `${visto(propio)} ${antes}→${despues}`);

    const cita = await citaEn(utcDe(LEJ1, "09:00"), "fechas", "periodoncia");
    const conCita = await soltar(LEJ1);
    ok("Y2 quitar una fecha con una cita queda en Pendientes (202) y nada cambia",
      conCita.status === 202 && conCita.json?.afectadas === 1 && (await filaDel("fechas", LEJ1)) !== null, `${visto(conCita)} ${json(conCita.json)}`);
    const sueltas = await horas("periodoncia", LEJ1);
    ok("Y2 las horas que se sueltan dejan de ofrecerse", sueltas.length === 0, `${sueltas.length} horas`);
    const otra = await guardar("fechas", [LEJ2], ["09:00", "12:00"]);
    ok("Y4 otra fecha del mismo doctor se puede cambiar con una solicitud abierta", otra.status === 200, visto(otra));
    const bloqueado = await simular("fechas", [LEJ1], ["14:00", "15:00"]);
    ok("Y4 el día en Pendientes no admite otro cambio (en_pendientes)", omitidoPor(bloqueado, LEJ1, "en_pendientes"), json(bloqueado.json));
    const temprano = await resolver(conCita.json?.solicitudId, "aprobar");
    ok("Y3 aprobar con la cita sin resolver responde que faltan citas", es(temprano, 409, "citas_sin_resolver"), visto(temprano));
    const rechazada = await resolver(conCita.json?.solicitudId, "rechazar");
    const vuelven = await horas("periodoncia", LEJ1);
    ok("Y3 rechazar deja la fecha como estaba", rechazada.status === 200 && (await filaDel("fechas", LEJ1)) !== null && vuelven.length > 0, `${visto(rechazada)} ${vuelven.length} horas`);
    const deNuevo = await soltar(LEJ1);
    await cancelar(cita);
    const aprobada = await resolver(deNuevo.json?.solicitudId, "aprobar");
    ok("Y3 con la cita cancelada, aprobar aplica el cambio",
      deNuevo.status === 202 && aprobada.status === 200 && (await filaDel("fechas", LEJ1)) === null, `${visto(deNuevo)} ${visto(aprobada)}`);

    await citaEn(utcDe(LUN, "15:00"), "ruiz", "valoracion");
    const mananas = ["mon", "tue", "wed", "thu", "fri"].map((d) => franja(d, "08:00", "12:00"));
    const primera = await proponerFranjas("ruiz", mananas);
    const segunda = await proponerFranjas("ruiz", mananas);
    ok("Y4 la regla de una solicitud de horario semanal no cambia (409 ya_hay_solicitud)", // [ya pasa]
      primera.status === 202 && es(segunda, 409, "ya_hay_solicitud"), `${visto(primera)} ${visto(segunda)}`);

    await cargar("perez", [MIE], ["14:00", "16:00"]);
    const deLaFecha = await citaEn(utcDe(MIE, "14:00"), "perez", "ortodoncia");
    const sabado = [franja("sat", "08:00", "11:00")];
    const previo = await proponerFranjas("perez", sabado, true);
    ok("Y5 un cambio del horario semanal no cuenta la cita de una fecha suelta",
      previo.status === 200 && Array.isArray(previo.json?.afectadas) && !previo.json.afectadas.some((a) => a.bookingId === deLaFecha), `${visto(previo)} ${json(previo.json?.afectadas)}`);
    const puesto = await proponerFranjas("perez", sabado);
    ok("AO2 el horario semanal se guarda sin tocar la cita de la fecha suelta",
      puesto.status === 200 && puesto.json?.estado === "aplicado" && (await filaDeCita(deLaFecha))?.status === "agendada", visto(puesto));
    const cruza = await proponerFranjas("perez", [...sabado, franja("wed", "13:00", "17:00")]);
    ok("Y6 un horario semanal que se cruza con una fecha suelta se rechaza (422 franjas_invalidas)",
      es(cruza, 422, "franjas_invalidas") && /Se cruza con fechas sueltas/.test(cruza.json?.error?.message ?? ""), visto(cruza));

    const solicitudes = [];
    for (const dia of [LEJ3, LEJ4]) {
      await cargar("fechas", [dia], ["09:00", "12:00"]);
      await citaEn(utcDe(dia, "09:00"), "fechas", "periodoncia");
      solicitudes.push((await soltar(dia)).json?.solicitudId ?? "sin_solicitud");
    }
    try {
      const baja = await api(`/api/agenda/profesionales/${C.prof.fechas}`, { method: "PATCH", body: { activo: false, confirmarConCitas: true } });
      const estados = await sql`SELECT estado FROM solicitud_cambio WHERE id IN ${sql(solicitudes)}`;
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM pendiente_agenda WHERE solicitud_id IN ${sql(solicitudes)} AND estado = 'abierto'`;
      ok("Y7 desactivar al doctor retira todas sus solicitudes y sus pendientes",
        baja.status === 200 && estados.length === 2 && estados.every((s) => s.estado === "retirada") && n === 0, `${visto(baja)} ${json(estados)} ${n} abiertos`);
    } finally {
      exigir(await api(`/api/agenda/profesionales/${C.prof.fechas}`, { method: "PATCH", body: { activo: true } }), [200], "no se reactivó a Dra. Fechas");
    }
  });
}

// ---------------------------------------------------------------------------

async function seccionRecursos() {
  await empezar("recursos");
  await aCientoVeinte(async () => {
    await cargar("fechas", [LEJ1], ["09:00", "12:00"], { salaId: C.salas.c1 });
    const citas = await api(`/api/bookings?from=${LEJ1}&to=${LEJ1}`, {}, cuentas.poblado.sesion);
    const { profesionales = [], fechas = [] } = citas.json?.recursos ?? {};
    ok("AO3 el doctor con solo fechas aparece en los recursos de Citas", profesionales.some((p) => p.id === C.prof.fechas), `${visto(citas)} ${json(profesionales)}`);
    ok("K5 los recursos traen la fecha con su consultorio",
      fechas.some((f) => f.profesionalId === C.prof.fechas && f.fecha === LEJ1 && f.inicio === "09:00" && f.salaId === C.salas.c1), json(fechas));
    try {
      for (const clave of ["ruiz", "gomez", "perez"]) await franjas(clave, []);
      const interruptor = (agendarPorProfesional) => api("/api/calendar/settings", { method: "PUT", body: { agendarPorProfesional } });
      await interruptor(false);
      const encendido = await interruptor(true);
      const { requisitos } = (await api("/api/calendar/settings")).json?.profesionales ?? {};
      ok("AO3 con solo fechas sueltas el interruptor enciende", encendido.status === 200 && json(requisitos) === "[]", `${visto(encendido)} ${json(requisitos)}`);
    } finally {
      await prepararHorarios();
    }
  });
}

// ---------------------------------------------------------------------------

async function seccionCerebro() {
  await empezar("cerebro");
  const { conversationId } = await pacienteNuevo(0);
  const pedir = (q) => cerebro(`/api/bot/availability?conversationId=${conversationId}&limit=12&perDay=3&days=5${q}`);
  const deFechas = `&servicioId=${C.srv.periodoncia}`;
  await aCientoVeinte(async () => {
    await cargar("fechas", [LEJ1], ["09:00", "12:00"]);
    const lejos = await pedir(deFechas);
    const { slots = [], query = {} } = lejos.json ?? {};
    ok("H2 sin horas cerca el reparto salta al primer día con agenda",
      slots[0]?.dayIso === LEJ1 && query.windowStart === LEJ1 && query.emptyUntil === sumarDias(LEJ1, -1), `${visto(lejos)} ${json(query)}`);
    ok("AO4 con fechas dentro del horizonte la lista no llega vacía", slots.length > 0 && query.motivoVacio == null, `${slots.length} ${json(query.motivoVacio)}`);
    const cerca = await pedir("");
    ok("H2 con horas cerca el reparto no salta", (cerca.json?.slots ?? []).length > 0 && cerca.json?.query?.emptyUntil === null, `${visto(cerca)} ${json(cerca.json?.query)}`);
    ok("RG8 la respuesta conserva las llaves de siempre",
      ["date", "status", "coveredUntil", "horizonEnd", "perDay"].every((llave) => llave in query), Object.keys(query).join(" "));
    const eseDia = await pedir(`${deFechas}&date=${LEJ1}`);
    ok("H3 un día a 75 días responde available", eseDia.json?.query?.status === "available" && (eseDia.json?.slots ?? []).length > 0, `${visto(eseDia)} ${json(eseDia.json?.query)}`);
    const masAlla = await pedir(`${deFechas}&date=${sumarDias(hoyEnBogota(), 130)}`);
    ok("H3 más allá del horizonte responde beyond_horizon", masAlla.json?.query?.status === "beyond_horizon", json(masAlla.json?.query)); // [ya pasa]
    const reserva = await cerebro("/api/bot/bookings", { method: "POST", body: { conversationId, startUtc: eseDia.json?.slots?.[0]?.startUtc } });
    const [cita] = await sql`SELECT profesional_id, servicio_id FROM booking WHERE organization_id = ${C.organizationId}
      AND conversation_id = ${conversationId} AND status = 'agendada'`;
    ok("H4 el agente reserva la hora lejana",
      reserva.status < 300 && cita?.profesional_id === C.prof.fechas && cita?.servicio_id === C.srv.periodoncia, `${visto(reserva)} ${json(cita)}`);
  });
}

// ---------------------------------------------------------------------------

async function seccionPermisos() {
  await empezar("permisos");
  const { operador, laureles, doctora } = cuentas;
  const PANEL = "/api/agenda/disponibilidad/profesionales";
  await aCientoVeinte(async () => {
    const leidas = [
      await api(`/api/agenda/disponibilidad?profesionalId=${C.prof.fechas}&from=${LEJ1}&to=${LEJ3}`, {}, operador.sesion),
      await api(PANEL, {}, operador.sesion),
    ];
    ok("RG5 un operador no lee la disponibilidad (403)", leidas.every((r) => r.status === 403), leidas.map(visto).join(" "));
    const ajena = await guardar("fechas", [LEJ1], ["09:00", "12:00"], {}, laureles.sesion);
    ok("RG5 un supervisor no carga fechas en una sede ajena (403)", es(ajena, 403), visto(ajena));
    const suya = await guardar("fechas", [LEJ1], ["09:00", "12:00"], {}, doctora.sesion);
    const deOtra = await guardar("ruiz", [sumarDias(LEJ1, 4)], ["09:00", "12:00"], {}, doctora.sesion);
    ok("RG5 el doctor carga sus fechas y no las de otro", suya.status === 200 && es(deOtra, 403), `${visto(suya)} ${visto(deOtra)}`);
    const panel = await api(PANEL, {}, doctora.sesion);
    ok("L1 la cuenta del doctor solo recibe su perfil en el panel",
      panel.json?.profesionales?.length === 1 && panel.json.profesionales[0].id === C.prof.fechas, `${visto(panel)} ${json(panel.json?.profesionales)}`);
  });
}

// ---------------------------------------------------------------------------

const SECCION = {
  festivos: seccionFestivos,
  fechas: seccionFechas,
  sala: seccionSala,
  series: seccionSeries,
  ausencias: seccionAusencias,
  pendientes: seccionPendientes,
  recursos: seccionRecursos,
  cerebro: seccionCerebro,
  permisos: seccionPermisos,
};

async function main() {
  await guardias({ profesionales: true });
  const corren = secciones(Object.keys(SECCION));
  await prepararBase();
  await prepararCatalogo();
  cuentas.poblado = await cuentaDeEquipo("supervisor075@prueba.test", "supervisor", [C.sedes.poblado]);
  cuentas.laureles = await cuentaDeEquipo("supervisor-laureles@prueba.test", "supervisor", [C.sedes.laureles]);
  cuentas.operador = await cuentaDeEquipo("operador075@prueba.test", "operador", [C.sedes.poblado]);
  cuentas.doctora = await cuentaDeEquipo("doctora078@prueba.test", "profesional", []);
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
