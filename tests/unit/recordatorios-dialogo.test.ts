import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Booking } from "@/components/bookings/booking-look";
import {
  avisoMarcadoDeEntrada,
  ConfirmarCambioCita,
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
