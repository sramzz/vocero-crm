import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Booking } from "@/components/bookings/booking-look";
import {
  avisoDeEntrada,
  avisoInicial,
  avisoMarcadoDeEntrada,
  ConfirmarCambioCita,
  cuerpoDeCambio,
  textoDeCambio,
  textoSinAviso,
  type CambioDeCita,
} from "@/components/bookings/confirmar-cambio-cita";
import type { ResultadoEnvio } from "@/server/recordatorios/tipos";

/**
 * 070 A03 — El diálogo que confirma cancelar o mover una cita, y lo que se le
 * cuenta al personal cuando pidió avisar y el aviso no salió.
 */
const CITA = {
  id: "bk_1",
  scheduledAtUtc: "2026-12-11T15:00:00.000Z", // viernes, 10:00 a. m. en Bogotá
  contact: { id: "ct_1", name: "Ana Pérez" },
} as Booking;

const dibujar = (cambio: CambioDeCita) =>
  renderToStaticMarkup(
    createElement(ConfirmarCambioCita, {
      booking: CITA,
      cambio,
      timezone: "America/Bogota",
      busy: false,
      onVolver: () => {},
      onConfirmar: () => {},
    })
  );

describe("070 A03 el diálogo", () => {
  it("al cancelar pregunta por esa cita, en la hora del negocio", () => {
    expect(dibujar({ tipo: "cancelacion" })).toContain(
      "¿Cancelar la cita de Ana Pérez el viernes, 11 de diciembre a las 10:00 a. m.?"
    );
  });

  it("al mover pregunta por la fecha y la hora nuevas", () => {
    expect(dibujar({ tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z" })).toContain(
      "¿Mover la cita de Ana Pérez al lunes, 14 de diciembre a las 3:30 p. m.?"
    );
  });

  it("mientras no se sabe si se puede avisar, no deja confirmar ni marcar la casilla", () => {
    const html = dibujar({ tipo: "cancelacion" });
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Cancelar cita<\/button>/);
    expect(html).toContain("Notificar al paciente por WhatsApp");
    expect(html).toContain(">Volver</button>");
  });
});

describe("070 A03 cómo empieza la casilla de aviso", () => {
  const CANCELACION: CambioDeCita = { tipo: "cancelacion" };
  const MOVIDA: CambioDeCita = { tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z" };
  const ANTES = new Date("2026-12-11T14:59:00.000Z");
  const DESPUES = new Date("2026-12-11T15:01:00.000Z");

  it("cancelar una cita por venir: marcada", () => {
    expect(avisoMarcadoDeEntrada(CANCELACION, CITA.scheduledAtUtc, ANTES)).toBe(true);
  });

  it("cancelar una cita cuya hora ya pasó: sin marcar", () => {
    expect(avisoMarcadoDeEntrada(CANCELACION, CITA.scheduledAtUtc, DESPUES)).toBe(false);
  });

  it("mover una cita, haya pasado o no: marcada", () => {
    expect(avisoMarcadoDeEntrada(MOVIDA, CITA.scheduledAtUtc, ANTES)).toBe(true);
    expect(avisoMarcadoDeEntrada(MOVIDA, CITA.scheduledAtUtc, DESPUES)).toBe(true);
  });
});

describe("070 A03 textoSinAviso", () => {
  const aviso = (estado: ResultadoEnvio["estado"], motivo?: string): ResultadoEnvio => ({
    estado,
    envioId: "env_1",
    motivo,
  });

  it("si salió, no hay nada que contar", () => {
    expect(textoSinAviso("cancelacion", aviso("enviado"))).toBeNull();
  });

  it("cancelada sin aviso: lo dice con el motivo", () => {
    expect(textoSinAviso("cancelacion", aviso("fallido", "not_connected"))).toBe(
      "La cita quedó cancelada, pero no pudimos avisarle: WhatsApp estaba desconectado"
    );
  });

  it("movida sin aviso: lo dice con el motivo", () => {
    expect(textoSinAviso("reprogramacion", aviso("omitido", "sin_identidad"))).toBe(
      "La cita quedó movida, pero no pudimos avisarle: el contacto no tiene WhatsApp utilizable"
    );
  });

  it.each(["meta_unavailable", "error_desconocido"])(
    "incierto (%s): no afirma que no se le avisó, porque no se sabe",
    (motivo) => {
      expect(textoSinAviso("cancelacion", aviso("incierto", motivo))).toBe(
        "La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación."
      );
      expect(textoSinAviso("reprogramacion", aviso("incierto", motivo))).toBe(
        "La cita quedó movida. No sabemos si le llegó el aviso: revisa la conversación."
      );
    }
  );

  it("ya se le había avisado de ese horario: no dice que falló, pero advierte que su último mensaje puede decir otra hora", () => {
    expect(textoSinAviso("reprogramacion", aviso("ya_reclamado", "ya_avisado"))).toBe(
      "La cita quedó movida. No le enviamos otro aviso: ya se le había avisado de este horario. Si hace falta, escríbele desde la conversación. Puede que su último mensaje diga otra hora: confírmasela desde la conversación."
    );
  });

  it("075 R09 el segundo cambio de profesional a la misma hora: dice que ya se le avisó de OTRO cambio y que este no sale solo", () => {
    expect(textoSinAviso("cambio_profesional", aviso("ya_reclamado", "ya_avisado"))).toBe(
      "El cambio quedó guardado. A este paciente ya se le avisó de otro cambio de profesional para esta misma cita. Este cambio no sale solo: avísale por el chat."
    );
  });

  it("075 R09 un intento anterior que falló sigue diciendo lo de siempre", () => {
    expect(textoSinAviso("cambio_profesional", aviso("ya_reclamado", "aviso_ya_intentado"))).toBe(
      "El cambio quedó guardado. No le enviamos otro aviso: ya se había intentado uno para este horario. Si hace falta, escríbele desde la conversación."
    );
  });

  it("al repetir una cancelación ya avisada no hay otra hora que confirmar", () => {
    expect(textoSinAviso("cancelacion", aviso("ya_reclamado", "ya_avisado"))).toBe(
      "La cita quedó cancelada. No le enviamos otro aviso: ya se le había avisado de este horario. Si hace falta, escríbele desde la conversación."
    );
  });

  it("ya se había intentado sin constar que saliera: no afirma que se le avisó", () => {
    expect(textoSinAviso("reprogramacion", aviso("ya_reclamado", "aviso_ya_intentado"))).toBe(
      "La cita quedó movida. No le enviamos otro aviso: ya se había intentado uno para este horario. Si hace falta, escríbele desde la conversación."
    );
  });

  it("un motivo que no se conoce no deja la frase coja", () => {
    expect(textoSinAviso("cancelacion", aviso("fallido", "algo_nuevo"))).toBe(
      "La cita quedó cancelada, pero no pudimos avisarle: hubo un error al enviarlo"
    );
  });
});

/**
 * 075 T46b — Con el modo por profesional encendido, la casilla de aviso se
 * sustituye por tres opciones (CRM, recepción, nadie) y el cuerpo del PATCH
 * lleva `aviso` en vez de `notificar`. Lo que decide cada cosa es puro.
 */
describe("075 S7 cómo empieza la elección de aviso", () => {
  it("075 S7 con avisos automáticos se preelige el CRM", () => {
    expect(avisoDeEntrada({ disponible: true, automaticos: true })).toBe("crm");
  });

  it("075 S7 sin avisos automáticos se preelige Recepción", () => {
    expect(avisoDeEntrada({ disponible: true, automaticos: false })).toBe("recepcion");
  });

  it("075 S7 si el CRM no puede avisar, Recepción, aunque los avisos sean automáticos", () => {
    expect(avisoDeEntrada({ disponible: false, automaticos: true })).toBe("recepcion");
    expect(avisoDeEntrada({ disponible: false, automaticos: false })).toBe("recepcion");
  });

  const ANTES = new Date("2026-12-11T14:59:00.000Z");
  const DESPUES = new Date("2026-12-11T15:01:00.000Z");
  const CANCELACION: CambioDeCita = { tipo: "cancelacion" };
  const MOVIDA: CambioDeCita = { tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z" };

  it("cancelar una cita que ya pasó no se preelige avisar (es ordenar la agenda): No avisar, también con avisos automáticos", () => {
    expect(
      avisoInicial({ cambio: CANCELACION, citaUtc: CITA.scheduledAtUtc, disponible: true, automaticos: true, ahora: DESPUES })
    ).toBe("ninguno");
    expect(
      avisoInicial({ cambio: CANCELACION, citaUtc: CITA.scheduledAtUtc, disponible: true, automaticos: true, ahora: ANTES })
    ).toBe("crm");
  });

  it("mover una cita, haya pasado o no, sigue la regla de siempre", () => {
    expect(
      avisoInicial({ cambio: MOVIDA, citaUtc: CITA.scheduledAtUtc, disponible: true, automaticos: false, ahora: DESPUES })
    ).toBe("recepcion");
  });
});

describe("075 A4 el cuerpo del PATCH de cancelar y mover", () => {
  const CANCELACION: CambioDeCita = { tipo: "cancelacion" };
  const MOVIDA: CambioDeCita = { tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z" };

  it("sin el modo es el de 070: la casilla manda `notificar` y no hay `aviso` ni `profesionalId`", () => {
    expect(cuerpoDeCambio(CANCELACION, { notificar: true })).toEqual({ action: "cancel", notificar: true });
    expect(cuerpoDeCambio(MOVIDA, { notificar: false })).toEqual({
      action: "reschedule",
      startUtc: "2026-12-14T20:30:00.000Z",
      notificar: false,
    });
    expect(Object.keys(cuerpoDeCambio(MOVIDA, { notificar: true })).sort()).toEqual(["action", "notificar", "startUtc"]);
  });

  it("con el modo, `aviso` sustituye a `notificar`", () => {
    const cuerpo = cuerpoDeCambio(CANCELACION, { notificar: false, aviso: "recepcion" });
    expect(cuerpo).toEqual({ action: "cancel", aviso: "recepcion" });
    expect(Object.keys(cuerpo)).not.toContain("notificar");
  });

  it("075 A3 mover a la hora de otro profesional lleva su `profesionalId`", () => {
    expect(
      cuerpoDeCambio({ ...MOVIDA, profesionalId: "pr_gomez", profesionalNombre: "Dr. Gómez" }, { notificar: true, aviso: "crm" })
    ).toEqual({ action: "reschedule", startUtc: "2026-12-14T20:30:00.000Z", profesionalId: "pr_gomez", aviso: "crm" });
  });

  it("un bloqueo (sin a quién avisar) no manda ni notificar ni aviso", () => {
    expect(cuerpoDeCambio(CANCELACION, undefined)).toEqual({ action: "cancel" });
    expect(JSON.parse(JSON.stringify(cuerpoDeCambio(MOVIDA, undefined)))).toEqual({
      action: "reschedule",
      startUtc: "2026-12-14T20:30:00.000Z",
    });
  });
});

describe("075 S7 lo que se cuenta tras el cambio (textoDeCambio)", () => {
  const aviso = (estado: ResultadoEnvio["estado"], motivo?: string): ResultadoEnvio => ({ estado, envioId: "env_1", motivo });

  it("sin aviso que contar y sin pendiente, no hay nada que decir", () => {
    expect(textoDeCambio("cancelacion", {})).toBeNull();
    expect(textoDeCambio("reprogramacion", { aviso: aviso("enviado"), pendienteId: null })).toBeNull();
  });

  it("075 S7 con recepción, dice que quedó en Pendientes", () => {
    expect(textoDeCambio("reprogramacion", { pendienteId: "pd_1" })).toBe("Quedó en Pendientes para avisarle.");
  });

  it("un aviso del CRM que no salió suma su motivo y dice que quedó en Pendientes, sin dejar una frase pegada a otra", () => {
    expect(textoDeCambio("cancelacion", { aviso: aviso("omitido", "sin_identidad"), pendienteId: "pd_1" })).toBe(
      "La cita quedó cancelada, pero no pudimos avisarle: el contacto no tiene WhatsApp utilizable. Quedó en Pendientes para avisarle."
    );
    // Un texto que ya termina en punto no lleva dos.
    expect(textoDeCambio("cancelacion", { aviso: aviso("incierto", "x"), pendienteId: "pd_1" })).toBe(
      "La cita quedó cancelada. No sabemos si le llegó el aviso: revisa la conversación. Quedó en Pendientes para avisarle."
    );
  });

  it("el cambio de profesional también tiene su frase", () => {
    expect(textoSinAviso("cambio_profesional", aviso("fallido", "not_connected"))).toBe(
      "El cambio quedó guardado, pero no pudimos avisarle: WhatsApp estaba desconectado"
    );
  });
});

describe("075 S7 el diálogo con el modo encendido", () => {
  const dibujarConModo = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(ConfirmarCambioCita, {
        booking: CITA,
        cambio: { tipo: "cancelacion" },
        timezone: "America/Bogota",
        busy: false,
        onVolver: () => {},
        onConfirmar: () => {},
        modoProfesional: true,
        ...extra,
      })
    );

  it("en vez de la casilla hay tres opciones, con sus textos", () => {
    const html = dibujarConModo();
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("WhatsApp, lo envía el CRM");
    expect(html).toContain("Recepción habla con el cliente");
    expect(html).toContain("No avisar");
    expect((html.match(/type="radio"/g) ?? []).length).toBe(3);
  });

  it("mientras se comprueba, el CRM está deshabilitado y Recepción marcada", () => {
    const html = dibujarConModo({ cambio: { tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z" } });
    // El orden de los atributos lo decide React: se busca cada <input> y se mira el suyo.
    const radio = (valor: string) => (html.match(/<input[^>]*type="radio"[^>]*>/g) ?? []).find((i) => i.includes(`value="${valor}"`));
    expect(radio("crm")).toContain('disabled=""');
    expect(radio("recepcion")).toContain('checked=""');
    expect(radio("recepcion")).not.toContain('disabled=""');
    expect(radio("ninguno")).not.toContain('checked=""');
  });

  it("cancelar una cita que ya pasó empieza en «No avisar» (ordenar la agenda no es avisar)", () => {
    const html = dibujarConModo();
    const radio = (valor: string) => (html.match(/<input[^>]*type="radio"[^>]*>/g) ?? []).find((i) => i.includes(`value="${valor}"`));
    expect(radio("ninguno")).toContain('checked=""');
    expect(radio("recepcion")).not.toContain('checked=""');
  });

  it("sin el modo (o sin la propiedad) el diálogo es el de siempre: la casilla y nada de opciones", () => {
    const html = dibujarConModo({ modoProfesional: false });
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain("Recepción habla con el cliente");
  });

  it("mover a la hora de otro profesional lo dice en la pregunta", () => {
    const html = dibujarConModo({
      cambio: { tipo: "reprogramacion", startUtc: "2026-12-14T20:30:00.000Z", profesionalId: "pr_g", profesionalNombre: "Dr. Gómez" },
    });
    expect(html).toContain("al lunes, 14 de diciembre a las 3:30 p. m., con Dr. Gómez?");
  });
});
