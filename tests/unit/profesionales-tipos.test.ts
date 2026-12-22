import { describe, expect, it } from "vitest";
import {
  DIAS,
  armarConsulta,
  claveEquipamiento,
  consultaAQuery,
  etiquetaDeHora,
  etiquetasDelPaso,
  hayVariasSedes,
  mensajeDeAgendar,
  rangoDeAusencia,
  recursosDelPost,
  textoCitasEnAusencia,
  textoCitasFuera,
  textoDeAusencia,
  textoHabitual,
  textoServicioDeLista,
  textoSinHoras,
  textoDelInterruptor,
} from "@/lib/agenda-profesionales";
import { VOCABULARIOS } from "@/lib/vocabulario";
import { newId } from "@/lib/db/ids";

/**
 * 075 — Tipos compartidos y prefijos de id de la agenda por profesional.
 */

describe("claveEquipamiento", () => {
  it("recorta, junta los espacios y pasa a minúsculas", () => {
    expect(claveEquipamiento("  Rayos  X Panorámico ")).toBe("rayos x panorámico");
  });

  it("deja igual dos etiquetas que solo difieren en mayúsculas y espacios", () => {
    expect(claveEquipamiento("RAYOS X")).toBe(claveEquipamiento(" rayos   x "));
  });
});

describe("DIAS", () => {
  it("tiene siete días y empieza en lunes", () => {
    expect(DIAS).toHaveLength(7);
    expect(DIAS[0]).toBe("mon");
    expect(DIAS[6]).toBe("sun");
  });
});

describe("prefijos de id", () => {
  it("newId(\"profesional\") empieza por prof_", () => {
    expect(newId("profesional").startsWith("prof_")).toBe(true);
  });

  it("los siete prefijos nuevos", () => {
    expect(newId("especialidad").startsWith("esp_")).toBe(true);
    expect(newId("sala").startsWith("sala_")).toBe(true);
    expect(newId("servicio").startsWith("srv_")).toBe(true);
    expect(newId("franjaProfesional").startsWith("fr_")).toBe(true);
    expect(newId("solicitudCambio").startsWith("sol_")).toBe(true);
    expect(newId("pendienteAgenda").startsWith("pend_")).toBe(true);
  });
});

describe("textoCitasFuera", () => {
  it("075 S2 el aviso dice 1 cita o n citas", () => {
    expect(textoCitasFuera(1)).toBe("1 cita queda fuera del nuevo horario");
    expect(textoCitasFuera(2)).toBe("2 citas quedan fuera del nuevo horario");
    expect(textoCitasFuera(14)).toBe("14 citas quedan fuera del nuevo horario");
  });
});

describe("Ajustes → Agenda con el modo por profesional (T34)", () => {
  it("075 M4 con el modo encendido el paso y la limpieza cambian de nombre", () => {
    const e = etiquetasDelPaso(true, VOCABULARIOS.clinica);
    expect(e.paso).toBe("Cada cuánto empieza una cita");
    expect(e.pasoAyuda).toBe("La duración sale de cada tipo de cita.");
    expect(e.limpieza).toBe("Limpieza tras cada cita");
    expect(e.limpiezaAyuda).toBe("Cada consultorio puede tener la suya.");
  });

  it("con el modo apagado las etiquetas son las de hoy y no hay ayuda", () => {
    const e = etiquetasDelPaso(false, VOCABULARIOS.clinica);
    expect(e.paso).toBe("Duración de la cita (min)");
    expect(e.limpieza).toBe("Respiro entre citas (min)");
    expect(e.pasoAyuda).toBeNull();
    expect(e.limpiezaAyuda).toBeNull();
  });

  it("las palabras del negocio salen del vocabulario, en minúscula", () => {
    const t = textoDelInterruptor(VOCABULARIOS.clinica);
    expect(t.titulo).toBe("Agendar por doctor");
    expect(t.ayuda).toBe("Cada cita lleva doctor, consultorio y tipo de cita.");
    expect(textoDelInterruptor(VOCABULARIOS.general).titulo).toBe("Agendar por profesional");
    expect(etiquetasDelPaso(true, VOCABULARIOS.general).pasoAyuda).toBe("La duración sale de cada servicio.");
  });
});

describe("Cada hora dice con quién es (T35a)", () => {
  const ruiz = { id: "prof_1", nombre: "Dra. Ruiz" };
  const poblado = { id: "sede_1", nombre: "Poblado" };
  const laureles = { id: "sede_2", nombre: "Laureles" };

  it("075 A1 la hora dice con quién es y, con varias sedes, dónde", () => {
    expect(etiquetaDeHora({ profesional: ruiz, sede: poblado }, false)).toBe("con Dra. Ruiz");
    expect(etiquetaDeHora({ profesional: ruiz, sede: poblado }, true)).toBe("con Dra. Ruiz · Poblado");
  });

  it("una hora sin profesional (el modo de hoy) no lleva etiqueta", () => {
    expect(etiquetaDeHora({}, false)).toBeNull();
    expect(etiquetaDeHora({ sede: poblado }, true)).toBeNull();
  });

  it("una hora con profesional y sin sede no inventa el punto medio", () => {
    expect(etiquetaDeHora({ profesional: ruiz }, true)).toBe("con Dra. Ruiz");
  });

  it("hayVariasSedes: solo cuando las horas no son todas de la misma sede", () => {
    expect(hayVariasSedes([])).toBe(false);
    expect(hayVariasSedes([{}, {}])).toBe(false);
    expect(hayVariasSedes([{ sede: poblado }, { sede: poblado }])).toBe(false);
    expect(hayVariasSedes([{ sede: poblado }, { sede: laureles }])).toBe(true);
  });

  it("consultaAQuery: sin consulta no añade nada; con ella, parámetros codificados y sin vacíos", () => {
    expect(consultaAQuery(undefined)).toBe("");
    expect(consultaAQuery({})).toBe("");
    expect(consultaAQuery({ servicioId: "srv_1", profesionalId: "", contactId: "ct 1" })).toBe(
      "?servicioId=srv_1&contactId=ct+1"
    );
  });
});

describe("Agendar desde el chat con tipo de cita y profesional (T35b)", () => {
  it("075 A1 la consulta lleva el tipo de cita, el paciente y el hilo", () => {
    expect(armarConsulta({ servicioId: "srv_1", profesionalId: "", contactId: "ct_1", conversationId: "cv_1", sedeId: "" })).toEqual({
      servicioId: "srv_1",
      contactId: "ct_1",
      conversationId: "cv_1",
    });
  });

  it("la consulta lleva el profesional y la sede solo si se eligieron", () => {
    expect(
      armarConsulta({ servicioId: "srv_2", profesionalId: "prof_1", contactId: "ct_1", conversationId: "cv_1", sedeId: "sede_2" })
    ).toEqual({ servicioId: "srv_2", profesionalId: "prof_1", contactId: "ct_1", conversationId: "cv_1", sedeId: "sede_2" });
  });

  it("075 M1 sin horas porque el doctor no atiende el tipo, lo dice con las palabras del negocio", () => {
    expect(textoSinHoras("profesional_no_apto", "Dra. Ruiz", VOCABULARIOS.clinica)).toBe(
      "Dra. Ruiz no atiende este tipo de cita."
    );
    expect(textoSinHoras("profesional_no_apto", "Ana", VOCABULARIOS.general)).toBe("Ana no atiende este servicio.");
  });

  it("sin horas y sin un motivo que explicar, el texto es genérico", () => {
    expect(textoSinHoras(null, "", VOCABULARIOS.clinica)).toBe("No hay horas con esos criterios.");
    expect(textoSinHoras("servicio_invalido", "Dra. Ruiz", VOCABULARIOS.clinica)).toBe("No hay horas con esos criterios.");
    // «no atiende» sin saber quién sería una frase rota: cae al genérico.
    expect(textoSinHoras("profesional_no_apto", "", VOCABULARIOS.clinica)).toBe("No hay horas con esos criterios.");
  });

  it("cada tipo de cita de la lista dice su duración", () => {
    expect(textoServicioDeLista({ nombre: "Valoración", duracionMinutos: 30 })).toBe("Valoración · 30 min");
    expect(textoServicioDeLista({ nombre: "Endodoncia", duracionMinutos: 90 })).toBe("Endodoncia · 90 min");
  });
});

describe("Habitual primero y hora ocupada al confirmar (T35c)", () => {
  const ruiz = { id: "prof_1", nombre: "Dra. Ruiz" };
  const gomez = { id: "prof_2", nombre: "Dr. Gómez" };

  it("075 M2 con habitual y sin doctor elegido, la línea dice a quién se ofrece primero", () => {
    expect(textoHabitual({ id: "prof_1", nombre: "Dra. Ruiz", motivo: "habitual" }, false)).toBe(
      "Se ofrece primero a Dra. Ruiz, que le atendió la última vez."
    );
  });

  it("la línea del habitual no sale si se pidió ver con cualquiera, si no es habitual o si no hay preferido", () => {
    expect(textoHabitual({ id: "p", nombre: "Dra. Ruiz", motivo: "habitual" }, true)).toBeNull();
    expect(textoHabitual({ id: "p", nombre: "Dra. Ruiz", motivo: "orden" }, false)).toBeNull();
    expect(textoHabitual(null, false)).toBeNull();
  });

  it("armarConsulta con cualquiera añade cualquiera=1 y sin él no", () => {
    const base = { servicioId: "srv_1", contactId: "ct_1", conversationId: "cv_1" };
    expect(armarConsulta({ ...base, cualquiera: true })).toEqual({ ...base, cualquiera: "1" });
    expect(armarConsulta({ ...base, cualquiera: false })).toEqual(base);
  });

  it("075 M5 la reserva lleva el tipo de cita y el profesional de la hora elegida, no el del selector", () => {
    // El selector pedía a Gómez, pero la hora que se eligió es de Ruiz.
    expect(recursosDelPost(true, "srv_1", { profesional: ruiz })).toEqual({ servicioId: "srv_1", profesionalId: "prof_1" });
    expect(recursosDelPost(true, "srv_1", { profesional: gomez })).toEqual({ servicioId: "srv_1", profesionalId: "prof_2" });
  });

  it("con el modo apagado, o sin tipo de cita, el cuerpo no gana nada", () => {
    expect(recursosDelPost(false, "srv_1", { profesional: ruiz })).toEqual({});
    expect(recursosDelPost(true, undefined, { profesional: ruiz })).toEqual({});
    // Una hora sin profesional manda el tipo de cita y deja que el servidor decida.
    expect(recursosDelPost(true, "srv_1", {})).toEqual({ servicioId: "srv_1" });
  });

  it("075 M5 un 409 slot_taken con el modo encendido dice que el horario se ocupó", () => {
    expect(mensajeDeAgendar({ status: 409, codigo: "slot_taken", mensaje: "Otro texto", modoProfesional: true })).toBe(
      "Ese horario acaba de ocuparse."
    );
  });

  it("los demás errores se dicen como hoy, con el modo apagado y encendido", () => {
    for (const modoProfesional of [false, true]) {
      expect(mensajeDeAgendar({ status: 404, codigo: "not_found", mensaje: "x", modoProfesional })).toBe(
        "La conversación ya no está a tu cargo."
      );
      expect(mensajeDeAgendar({ status: 422, codigo: "invalid_body", mensaje: "Ese profesional no hace ese servicio.", modoProfesional })).toBe(
        "Ese profesional no hace ese servicio."
      );
      expect(mensajeDeAgendar({ status: 500, modoProfesional })).toBe("No se pudo agendar la cita.");
    }
    // Con el modo apagado un 409 conserva el mensaje del servidor.
    expect(mensajeDeAgendar({ status: 409, codigo: "slot_taken", mensaje: "Ese horario ya no está libre", modoProfesional: false })).toBe(
      "Ese horario ya no está libre"
    );
  });
});

describe("Ausencias de varios días (T22d)", () => {
  it("075 D3 el aviso de una ausencia dice 1 cita o n citas", () => {
    expect(textoCitasEnAusencia(1)).toBe("1 cita cae en esa ausencia");
    expect(textoCitasEnAusencia(2)).toBe("2 citas caen en esa ausencia");
    expect(textoCitasEnAusencia(31)).toBe("31 citas caen en esa ausencia");
  });

  it("sin «Hasta el día» la ausencia es de un solo día", () => {
    expect(rangoDeAusencia({ fecha: "2026-12-21", hastaDia: "", todoElDia: false, desde: "10:00", hasta: "12:00" })).toEqual({
      ok: true,
      desde: { dia: "2026-12-21", hora: "10:00" },
      hasta: { dia: "2026-12-21", hora: "12:00" },
    });
    expect(rangoDeAusencia({ fecha: "2026-12-21", hastaDia: "", todoElDia: true, desde: "", hasta: "" })).toEqual({
      ok: true,
      desde: { dia: "2026-12-21", hora: "00:00" },
      hasta: { dia: "2026-12-22", hora: "00:00" },
    });
  });

  it("con «Todo el día» va de las 00:00 del primer día a las 24:00 del último", () => {
    expect(rangoDeAusencia({ fecha: "2026-12-28", hastaDia: "2026-12-30", todoElDia: true, desde: "", hasta: "" })).toEqual({
      ok: true,
      desde: { dia: "2026-12-28", hora: "00:00" },
      hasta: { dia: "2026-12-31", hora: "00:00" },
    });
    // El último día cruza el fin de año.
    expect(rangoDeAusencia({ fecha: "2026-12-30", hastaDia: "2026-12-31", todoElDia: true, desde: "", hasta: "" })).toMatchObject({
      hasta: { dia: "2027-01-01", hora: "00:00" },
    });
  });

  it("con horas va de «Desde» del primer día a «Hasta» del último", () => {
    expect(rangoDeAusencia({ fecha: "2026-12-28", hastaDia: "2026-12-30", todoElDia: false, desde: "14:00", hasta: "10:00" })).toEqual({
      ok: true,
      desde: { dia: "2026-12-28", hora: "14:00" },
      hasta: { dia: "2026-12-30", hora: "10:00" },
    });
  });

  it("un último día anterior al primero se rechaza sin pedir nada al servidor", () => {
    expect(rangoDeAusencia({ fecha: "2026-12-30", hastaDia: "2026-12-28", todoElDia: true, desde: "", hasta: "" })).toEqual({
      ok: false,
      error: "El último día no puede ser anterior al primero.",
    });
  });

  it("el mismo día de principio y fin vale, y faltan la fecha o las horas se dice como siempre", () => {
    expect(rangoDeAusencia({ fecha: "2026-12-28", hastaDia: "2026-12-28", todoElDia: true, desde: "", hasta: "" })).toMatchObject({ ok: true });
    expect(rangoDeAusencia({ fecha: "", hastaDia: "", todoElDia: true, desde: "", hasta: "" })).toEqual({ ok: false, error: "Elige la fecha." });
    expect(rangoDeAusencia({ fecha: "2026-12-28", hastaDia: "", todoElDia: false, desde: "10:00", hasta: "" })).toEqual({
      ok: false,
      error: "Elige desde qué hora y hasta cuál, o marca «Todo el día».",
    });
  });

  it("la lista escribe «del lun 21 dic al vie 1 ene» para varios días enteros", () => {
    // Bogotá no tiene horario de verano: 00:00 local = 05:00 UTC.
    expect(textoDeAusencia("2026-12-21T05:00:00.000Z", "2027-01-02T05:00:00.000Z", "America/Bogota")).toBe("del lun 21 dic al vie 1 ene");
  });

  it("una ausencia de un solo día se escribe como siempre", () => {
    expect(textoDeAusencia("2026-12-21T15:00:00.000Z", "2026-12-21T17:00:00.000Z", "America/Bogota")).toBe("lun 21 dic, 10:00 a 12:00");
  });

  it("varios días con horas conserva las horas de los dos extremos", () => {
    expect(textoDeAusencia("2026-12-28T19:00:00.000Z", "2026-12-30T15:00:00.000Z", "America/Bogota")).toBe(
      "del lun 28 dic, 14:00 al mié 30 dic, 10:00"
    );
  });
});
