import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T38 — `POST` y `PATCH /api/bot/bookings` con el modo por profesional
 * (contrato § 1.3): la petición no cambia, el profesional y el servicio salen
 * de la oferta guardada y la respuesta gana `agenda`, `servicio` y `lugar`.
 * 077 — `servicioId` no elige: viaja como `servicioEsperado`, para comprobarlo.
 * El servicio de agenda es simulado (tiene sus propias pruebas); la base, de
 * mentira (regla 4); banderas y modo, simulados (regla 5).
 */

const h = vi.hoisted(() => ({
  modo: true,
  modoFalla: false,
  creaciones: [] as Record<string, unknown>[],
  movimientos: [] as Record<string, unknown>[],
  /** Lo que devuelve el servicio; `undefined` ⇒ una reserva normal. */
  resultado: undefined as unknown,
  /** Un error que el servicio lanza (se construye dentro de la prueba). */
  fallo: undefined as undefined | (() => unknown),
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/profesionales/modo", () => ({
  modoProfesional: async () => {
    if (h.modoFalla) throw new Error("conexión perdida");
    return h.modo;
  },
}));
vi.mock("@/server/agenda/service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/service")>();
  const resultado = () => (h.resultado ?? RESERVA_DE_HOY) as never;
  return {
    ...original,
    createSessionBooking: async (input: Record<string, unknown>) => {
      h.creaciones.push(input);
      if (h.fallo) throw h.fallo();
      return resultado();
    },
    rescheduleForConversation: async (input: Record<string, unknown>) => {
      h.movimientos.push(input);
      if (h.fallo) throw h.fallo();
      return resultado();
    },
  };
});

const RESERVA_DE_HOY = {
  booking: { id: "bk_1", calendarSyncPending: false, incluyeGoogleMeet: null },
  meetingLink: null,
  linkPending: false,
  label: "mar 22 dic, 10:00",
};
const RECURSOS = {
  agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
  servicio: { id: "sv_val", name: "Valoración" },
  lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
};
const DE_HOY = ["bookingId", "calendarSyncPending", "includeGoogleMeet", "label", "linkPending", "meetingLink"];

let POST: typeof import("@/app/api/bot/bookings/route").POST;
let PATCH: typeof import("@/app/api/bot/bookings/route").PATCH;
let BookingError: typeof import("@/server/agenda/service").BookingError;

beforeAll(async () => {
  ({ POST, PATCH } = await import("@/app/api/bot/bookings/route"));
  ({ BookingError } = await import("@/server/agenda/service"));
}, 60_000);

beforeEach(() => {
  falsa.reset();
  h.modo = true;
  h.modoFalla = false;
  h.creaciones = [];
  h.movimientos = [];
  h.resultado = undefined;
  h.fallo = undefined;
});

const cuerpo = (extra: Record<string, unknown> = {}) => ({
  conversationId: "cv_1",
  startUtc: "2026-12-22T15:00:00.000Z",
  ...extra,
});

async function llamar(metodo: typeof POST, body: unknown) {
  const res = await metodo(
    new Request("http://crm.test/api/bot/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("reservar por el cerebro con el modo por profesional", () => {
  it("075 N3 reservar responde con agenda, servicio y lugar", async () => {
    h.resultado = { ...RESERVA_DE_HOY, recursos: RECURSOS };
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(201);
    expect(json).toEqual({
      bookingId: "bk_1",
      meetingLink: null,
      linkPending: false,
      calendarSyncPending: false,
      includeGoogleMeet: null,
      label: "mar 22 dic, 10:00",
      ...RECURSOS,
    });
  });

  it("mover responde 200 con agenda, servicio y lugar", async () => {
    h.resultado = { ...RESERVA_DE_HOY, recursos: RECURSOS };
    const { status, json } = await llamar(PATCH, cuerpo());
    expect(status).toBe(200);
    expect(json).toMatchObject(RECURSOS);
  });

  it("075 R1 agendaId, profesionalId y sedeId del cuerpo se ignoran", async () => {
    h.resultado = { ...RESERVA_DE_HOY, recursos: RECURSOS };
    const intruso = { servicioId: "sv_endo", agendaId: "pr_gomez", profesionalId: "pr_gomez", sedeId: "sede_lau" };
    const { status } = await llamar(POST, cuerpo(intruso));
    expect(status).toBe(201);
    expect(h.creaciones).toHaveLength(1);
    const llamada = h.creaciones[0]!;
    for (const llave of ["servicioId", "agendaId", "profesionalId", "sedeId"]) {
      expect(llamada, llave).not.toHaveProperty(llave);
    }
    // Lo que sí manda el cerebro, y lo que el CRM fija: la oferta es obligatoria.
    expect(llamada).toMatchObject({
      organizationId: "org_1", conversationId: "cv_1", startUtc: "2026-12-22T15:00:00.000Z",
      source: "ai", requireOffer: true,
    });
  });

  it("077 A3 la ruta pasa servicioId como servicioEsperado, y nada más del cuerpo", async () => {
    expect((await llamar(POST, cuerpo({ servicioId: "sv_endo", agendaId: "pr_gomez" }))).status).toBe(201);
    expect(h.creaciones[0]).toMatchObject({ servicioEsperado: "sv_endo" });
    for (const llave of ["servicioId", "agendaId", "profesionalId"]) {
      expect(h.creaciones[0], llave).not.toHaveProperty(llave);
    }

    await llamar(POST, cuerpo());
    expect(h.creaciones[1]).toHaveProperty("servicioEsperado", null);

    // Mover conserva el tipo de la cita: no lee `servicioId`.
    await llamar(PATCH, cuerpo({ servicioId: "sv_endo" }));
    expect(Object.keys(h.movimientos[0]!).sort()).toEqual(["conversationId", "organizationId", "startUtc"]);
  });

  it("077 A4 un servicioId que no es texto llega como null y no es un 422", async () => {
    for (const servicioId of [42, null, "", "   ", { a: 1 }]) {
      h.creaciones = [];
      const { status } = await llamar(POST, cuerpo({ servicioId }));
      expect(status, JSON.stringify(servicioId)).toBe(201);
      expect(h.creaciones[0], JSON.stringify(servicioId)).toHaveProperty("servicioEsperado", null);
    }
  });

  it("al mover, tampoco pasan servicioId ni profesionalId: la cita toma los de la oferta", async () => {
    h.resultado = { ...RESERVA_DE_HOY, recursos: RECURSOS };
    await llamar(PATCH, cuerpo({ servicioId: "sv_endo", agendaId: "pr_gomez", profesionalId: "pr_gomez" }));
    expect(h.movimientos).toHaveLength(1);
    expect(Object.keys(h.movimientos[0]!).sort()).toEqual(["conversationId", "organizationId", "startUtc"]);
  });

  it("un cuerpo mal formado sigue siendo 422 invalid_body", async () => {
    const { status, json } = await llamar(POST, { conversationId: "cv_1" });
    expect(status).toBe(422);
    expect((json.error as { code: string }).code).toBe("invalid_body");
    expect(h.creaciones).toEqual([]);
  });
});

describe("el modo apagado responde lo de hoy, llave por llave", () => {
  it("R3 reservar: las seis llaves de siempre, ni una más", async () => {
    h.modo = false;
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(201);
    expect(Object.keys(json).sort()).toEqual(DE_HOY);
  });

  it("R3 mover: las seis llaves de siempre, ni una más", async () => {
    h.modo = false;
    const { status, json } = await llamar(PATCH, cuerpo());
    expect(status).toBe(200);
    expect(Object.keys(json).sort()).toEqual(DE_HOY);
  });

  it("R3 el 409 slot_not_offered lista solo startUtc y label, aunque las ofertas guardadas traigan profesional, servicio y sede", async () => {
    h.modo = false;
    h.fallo = () =>
      new BookingError("slot_not_offered", "Ese horario no se ofreció en esta conversación", [
        { startUtc: "2026-12-22T15:00:00.000Z", label: "mar 22 dic, 10:00", profesionalId: null, servicioId: null, sedeId: null },
        { startUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 11:00", profesionalId: "pr_ruiz", servicioId: "sv_val", sedeId: "sede_pob" },
      ]);
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(409);
    expect(Object.keys(json).sort()).toEqual(["error", "slots"]);
    expect(json.error).toEqual({ code: "slot_not_offered", message: "Ese horario no se ofreció en esta conversación" });
    expect(json.slots).toEqual([
      { startUtc: "2026-12-22T15:00:00.000Z", label: "mar 22 dic, 10:00" },
      { startUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 11:00" },
    ]);
  });

  it("R3 el 409 slot_taken de hoy: slots con startUtc y label", async () => {
    h.modo = false;
    h.fallo = () =>
      new BookingError("slot_taken", "Ese horario acaba de ocuparse", [
        { startUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 11:00" },
      ]);
    const { status, json } = await llamar(PATCH, cuerpo());
    expect(status).toBe(409);
    expect(json).toEqual({
      error: { code: "slot_taken", message: "Ese horario acaba de ocuparse" },
      slots: [{ startUtc: "2026-12-22T16:00:00.000Z", label: "mar 22 dic, 11:00" }],
    });
  });

  it("los demás errores de hoy no cambian: 404 not_found y 422 invalid_body", async () => {
    h.modo = false;
    h.fallo = () => new BookingError("not_found", "Conversación no encontrada");
    expect(await llamar(POST, cuerpo())).toMatchObject({
      status: 404,
      json: { error: { code: "not_found", message: "Conversación no encontrada" }, slots: [] },
    });
    h.fallo = () => new BookingError("invalid", "Instante inválido");
    expect(await llamar(POST, cuerpo())).toMatchObject({
      status: 422,
      json: { error: { code: "invalid_body", message: "Instante inválido" }, slots: [] },
    });
  });
});

describe("el 409 con el modo por profesional trae agenda y lugar en cada hora (contrato § 1.3)", () => {
  const oferta = (inicio: string, profesionalId: string | null, sedeId: string | null) => ({
    startUtc: inicio, label: `etiqueta ${inicio.slice(11, 16)}`, profesionalId, servicioId: "sv_val", sedeId,
  });
  beforeEach(() => {
    falsa.con(schema.profesional, [{ id: "pr_ruiz", nombre: "Dra. Ruiz" }, { id: "pr_gomez", nombre: "Dr. Gómez" }]);
    falsa.con(schema.sede, [
      { id: "sede_pob", nombre: "Poblado", direccion: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
      { id: "sede_lau", nombre: "Laureles", direccion: null, mapsUrl: null },
    ]);
  });

  it("075 R1 slot_taken: las alternativas llevan agenda y lugar y NO los ids internos", async () => {
    h.fallo = () =>
      new BookingError("slot_taken", "Ese horario ya no está disponible", [
        oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob"),
        oferta("2026-12-22T17:00:00.000Z", "pr_gomez", "sede_lau"),
      ]);
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(409);
    expect(json.slots).toEqual([
      {
        startUtc: "2026-12-22T16:00:00.000Z", label: "etiqueta 16:00",
        agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
        lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
      },
      {
        startUtc: "2026-12-22T17:00:00.000Z", label: "etiqueta 17:00",
        agenda: { id: "pr_gomez", name: "Dr. Gómez" },
        lugar: { name: "Laureles", address: null, mapsUrl: null },
      },
    ]);
  });

  it("077 A3 servicio_distinto responde 409 con las horas ofrecidas", async () => {
    h.fallo = () => new BookingError("servicio_distinto", "x", [oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob")]);
    const { status, json } = await llamar(POST, cuerpo({ servicioId: "sv_endo" }));
    expect(status).toBe(409);
    expect(json.error).toEqual({ code: "servicio_distinto", message: "x" });
    expect(json.slots).toEqual([
      {
        startUtc: "2026-12-22T16:00:00.000Z", label: "etiqueta 16:00",
        agenda: { id: "pr_ruiz", name: "Dra. Ruiz" },
        lugar: { name: "Poblado", address: "Cra 43A # 1-50, Medellín", mapsUrl: "https://maps.app.goo.gl/x" },
      },
    ]);
    expect(JSON.stringify(json.slots)).not.toMatch(/profesionalId|servicioId|sedeId/);
  });

  it("también al mover (PATCH): slot_taken con alternativas con agenda y lugar", async () => {
    h.fallo = () =>
      new BookingError("slot_taken", "Ese horario ya no está disponible", [oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob")]);
    const { status, json } = await llamar(PATCH, cuerpo());
    expect(status).toBe(409);
    expect((json.slots as { agenda: unknown }[])[0]).toMatchObject({ agenda: { id: "pr_ruiz", name: "Dra. Ruiz" } });
  });

  it("slot_not_offered: lo ofrecido también con agenda y lugar", async () => {
    h.fallo = () =>
      new BookingError("slot_not_offered", "Ese horario no se ofreció en esta conversación", [
        oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob"),
      ]);
    const { json } = await llamar(POST, cuerpo());
    expect((json.slots as unknown[])[0]).toMatchObject({ agenda: { name: "Dra. Ruiz" }, lugar: { name: "Poblado" } });
    expect(JSON.stringify(json.slots)).not.toMatch(/profesionalId|servicioId|sedeId/);
  });

  it("una oferta sin profesional (de antes de encender el modo) sale solo con startUtc y label", async () => {
    h.fallo = () =>
      new BookingError("slot_not_offered", "x", [
        { startUtc: "2026-12-22T15:00:00.000Z", label: "mar 22 dic, 10:00", profesionalId: null, servicioId: null, sedeId: null },
      ]);
    const { json } = await llamar(POST, cuerpo());
    expect(json.slots).toEqual([{ startUtc: "2026-12-22T15:00:00.000Z", label: "mar 22 dic, 10:00" }]);
  });

  it("si no se pueden leer los nombres, el 409 sale igual, con startUtc y label: un hipo no esconde la re-oferta", async () => {
    falsa.con(schema.profesional, []);
    falsa.con(schema.sede, []);
    h.fallo = () =>
      new BookingError("slot_taken", "x", [oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob")]);
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(409);
    expect(json.slots).toEqual([{ startUtc: "2026-12-22T16:00:00.000Z", label: "etiqueta 16:00" }]);
  });

  it("si la lectura de la base falla, el 409 sale igual, con startUtc y label", async () => {
    h.modoFalla = true;
    const consola = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.fallo = () =>
      new BookingError("slot_taken", "x", [oferta("2026-12-22T16:00:00.000Z", "pr_ruiz", "sede_pob")]);
    const { status, json } = await llamar(POST, cuerpo());
    expect(status).toBe(409);
    expect(json.slots).toEqual([{ startUtc: "2026-12-22T16:00:00.000Z", label: "etiqueta 16:00" }]);
    expect(consola).toHaveBeenCalled();
    consola.mockRestore();
  });

  it("sin alternativas, `slots` es la lista vacía (la llave está)", async () => {
    h.fallo = () => new BookingError("slot_taken", "x", []);
    const { json } = await llamar(PATCH, cuerpo());
    expect(json.slots).toEqual([]);
  });
});

describe("el OpenAPI describe lo que devuelve reservar", () => {
  it("Cita tiene las llaves de la respuesta con agenda, servicio y lugar", async () => {
    h.resultado = { ...RESERVA_DE_HOY, recursos: RECURSOS };
    const { json } = await llamar(POST, cuerpo());
    const doc = JSON.parse(readFileSync("docs/openapi.json", "utf8")) as {
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
    };
    expect(Object.keys(json).sort()).toEqual(Object.keys(doc.components.schemas.Cita!.properties).sort());
  });

  it("077 A3 A4 el OpenAPI declara servicioId al reservar y servicio_distinto", () => {
    const doc = JSON.parse(readFileSync("docs/openapi.json", "utf8")) as {
      paths: Record<string, { post: {
        description: string;
        requestBody: { content: Record<string, { schema: { required: string[]; properties: Record<string, unknown> } }> };
      } }>;
      components: { responses: Record<string, { description: string }> };
    };
    const { post } = doc.paths["/api/bot/bookings"]!;
    const { schema: peticion } = post.requestBody.content["application/json"]!;
    expect(peticion.properties).toHaveProperty("servicioId");
    expect(peticion.required).not.toContain("servicioId");
    expect(doc.components.responses.ConflictoDeAgenda!.description).toContain("servicio_distinto");
    expect(post.description).not.toContain("`servicioId` o `agendaId` en el cuerpo se ignora");
  });

  it("el 409 describe sus horas con HoraOfrecida: startUtc, label, agenda y lugar", () => {
    const doc = JSON.parse(readFileSync("docs/openapi.json", "utf8")) as {
      components: { schemas: Record<string, { properties: Record<string, unknown> }> };
    };
    expect(Object.keys(doc.components.schemas.HoraOfrecida!.properties).sort()).toEqual(
      ["agenda", "label", "lugar", "startUtc"]
    );
  });
});
