import { describe, expect, it } from "vitest";
import {
  bookingErrorResponse,
  bookingErrorStatus,
  bookingPayload,
} from "@/server/agenda/http";
import { BookingError } from "@/server/agenda/service";
import { agendaDisabledResponse } from "@/server/agenda/flag";

/**
 * 015 — El CONTRATO observable de la agenda, fijado en un test.
 *
 * No es purismo REST: los dos fallos que esto previene ocurrieron en
 * producción y ninguno lo detectaron los mocks, porque los mocks respondían
 * otra cosa que el servidor real. Aquí el cliente y el servidor miran la misma
 * definición.
 */

const result = {
  booking: { id: "bk_123" },
  meetingLink: "https://meet.ejemplo.com/sala",
  linkPending: false,
  label: "mié 5 ago, 09:00",
} as never;

describe("cuerpo de una reserva creada", () => {
  it("lleva el id, el enlace, si el enlace está pendiente y la etiqueta", () => {
    expect(bookingPayload(result)).toEqual({
      bookingId: "bk_123",
      meetingLink: "https://meet.ejemplo.com/sala",
      linkPending: false,
      label: "mié 5 ago, 09:00",
    });
  });

  it("`linkPending` viaja SIEMPRE: es lo que decide si se promete el enlace", () => {
    const pendiente = bookingPayload({
      ...(result as object),
      meetingLink: null,
      linkPending: true,
    } as never);
    expect(pendiente.meetingLink).toBeNull();
    expect(pendiente.linkPending).toBe(true);
  });
});

describe("075 — recursos en el cuerpo de una reserva", () => {
  const DE_HOY = ["bookingId", "calendarSyncPending", "includeGoogleMeet", "label", "linkPending", "meetingLink"];
  const conBooking = {
    booking: { id: "bk_123", calendarSyncPending: false, incluyeGoogleMeet: null },
    meetingLink: null,
    linkPending: false,
    label: "lun 21 dic, 10:00",
  };

  it("075 R3 sin recursos el cuerpo de la cita es el de hoy", () => {
    // Las seis llaves de siempre, ni una más: ni `agenda`, ni `servicio`, ni `lugar`.
    expect(Object.keys(bookingPayload(conBooking as never)).sort()).toEqual(DE_HOY);
    expect(Object.keys(bookingPayload({ ...conBooking, recursos: undefined } as never)).sort()).toEqual(DE_HOY);
  });

  it("con recursos (la cita tiene profesional) gana agenda, servicio y lugar", () => {
    const recursos = {
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      servicio: { id: "sv_val", name: "Valoración" },
      lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
    };
    const cuerpo = bookingPayload({ ...conBooking, recursos } as never);
    expect(Object.keys(cuerpo).sort()).toEqual([...DE_HOY, "agenda", "lugar", "servicio"].sort());
    expect(cuerpo).toMatchObject(recursos);
  });

  it("una dirección o un enlace sin cargar viajan como null, no se omiten", () => {
    const recursos = {
      agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
      servicio: { id: "sv_val", name: "Valoración" },
      lugar: { name: "Poblado", address: null, mapsUrl: null },
    };
    expect(bookingPayload({ ...conBooking, recursos } as never)).toMatchObject({
      lugar: { name: "Poblado", address: null, mapsUrl: null },
    });
  });
});

describe("códigos de estado", () => {
  it("los conflictos de hueco son 409, no 400", () => {
    expect(bookingErrorStatus("slot_taken")).toBe(409);
    expect(bookingErrorStatus("slot_not_offered")).toBe(409);
  });

  it("no encontrado es 404 y payload inválido 422", () => {
    expect(bookingErrorStatus("not_found")).toBe(404);
    expect(bookingErrorStatus("invalid")).toBe(422);
  });
});

describe("forma del error", () => {
  it("el sobre va ANIDADO y `slots` es HERMANO de `error`", async () => {
    const slots = [{ startUtc: "2026-08-05T15:30:00.000Z", label: "mié 5 ago, 09:30" }];
    const res = bookingErrorResponse(
      new BookingError("slot_taken", "Ese horario acaba de ocuparse", slots)
    );
    expect(res.status).toBe(409);

    const body = (await res.json()) as {
      error: { code: string; message: string };
      slots: { label: string }[];
    };
    // Anidado: un mock con la forma plana `{code}` hizo que todo 409 se leyera
    // como conflicto genérico y el camino de re-oferta nunca se activara.
    expect(body.error.code).toBe("slot_taken");
    expect(body.error.message).toContain("ocuparse");
    // Hermano: es lo que el cliente usa para re-ofrecer sin otra ida y vuelta.
    expect(body.slots).toHaveLength(1);
    expect(body.slots[0]!.label).toBe("mié 5 ago, 09:30");
  });

  it("`invalid` sale como `invalid_body`, el código que ya usa el resto de la API", async () => {
    const res = bookingErrorResponse(new BookingError("invalid", "Instante inválido"));
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("invalid_body");
  });

  it("un error que no es del dominio se relanza en vez de disfrazarse de 409", () => {
    expect(() => bookingErrorResponse(new Error("se cayó la base"))).toThrow(
      "se cayó la base"
    );
  });
});

describe("la agenda apagada", () => {
  it("responde 404 sin cuerpo: ese endpoint no existe en esta instancia", () => {
    const res = agendaDisabledResponse();
    // 404 y no 403: un 403 confirmaría que la agenda existe pero está vedada.
    expect(res.status).toBe(404);
  });
});
