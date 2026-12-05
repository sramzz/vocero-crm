import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Booking } from "@/components/bookings/booking-look";
import { ConfirmarCambioCita, textoSinAviso, type CambioDeCita } from "@/components/bookings/confirmar-cambio-cita";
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

  it("incierto: dice que Meta no confirmó, falle lo que haya fallado", () => {
    expect(textoSinAviso("cancelacion", aviso("incierto", "error_desconocido"))).toBe(
      "La cita quedó cancelada, pero no pudimos avisarle: Meta no confirmó si llegó"
    );
  });

  it("ya se le había avisado de ese horario: no dice que falló", () => {
    expect(textoSinAviso("reprogramacion", aviso("ya_reclamado", "ya_avisado"))).toBe(
      "La cita quedó movida. No le enviamos otro aviso: ya se le había avisado de este horario. Si hace falta, escríbele desde la conversación."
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
