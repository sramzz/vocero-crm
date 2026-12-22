import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { googleConnector } from "@/server/agenda/connectors/google";
import { ConnectorError } from "@/server/agenda/connectors/types";
import { clearGoogleTokenCache } from "@/server/agenda/connectors/google-credentials";

/**
 * 069 (C03b/C04b/C04c) — Cómo el conector de Google arma el evento: sin Meet
 * no pide conferencia, nunca hay invitados, y un 409 con id propio recupera el
 * evento en vez de duplicarlo.
 */

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    GOOGLE_CAL_BASE_URL: "https://cal.google.test/v3",
    GOOGLE_OAUTH_BASE_URL: "https://oauth.google.test",
  }),
}));

const REQ = {
  topic: "Control",
  startUtc: "2026-08-05T15:00:00.000Z",
  durationMinutes: 30,
  timezone: "America/Mexico_City",
  notes: "Traer documento",
  location: "Consultorio 2",
  eventId: "abcde12345",
};

const creds = {
  clientId: "cli_1",
  clientSecret: "sec_1",
  refreshToken: "ref_1",
  calendarId: "primary",
  status: "connected" as const,
};

type Llamada = { url: string; method: string; body: Record<string, unknown> | null };
const calls: Llamada[] = [];
let respuestaInsert: () => Response;

beforeEach(() => {
  clearGoogleTokenCache();
  calls.length = 0;
  respuestaInsert = () => Response.json({ id: "abcde12345" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url.endsWith("/token")) return Response.json({ access_token: "tk", expires_in: 3600 });
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ url, method, body });
      if (url.endsWith("/token")) return Response.json({ access_token: "tk", expires_in: 3600 });
      if (method === "POST") return respuestaInsert();
      if (method === "PATCH") return Response.json({ id: "abcde12345" });
      return Response.json({
        id: "abcde12345",
        conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.test/x" }] },
      });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("google: el evento que se manda", () => {
  it("CON Meet: título, descripción, ubicación, id propio y conferencia", async () => {
    const out = await googleConnector.createMeeting(creds, { ...REQ, includeConference: true });
    const insert = calls.find((c) => c.method === "POST")!;
    expect(insert.url).toContain("conferenceDataVersion=1");
    expect(insert.body).toMatchObject({
      id: "abcde12345",
      summary: "Control",
      description: "Traer documento",
      location: "Consultorio 2",
    });
    expect(insert.body).toHaveProperty("conferenceData.createRequest.conferenceSolutionKey.type", "hangoutsMeet");
    expect(out.joinUrl).toBe("https://meet.google.test/x");
  });

  it("omitir includeConference equivale a CON Meet (compatibilidad)", async () => {
    await googleConnector.createMeeting(creds, REQ);
    expect(calls.find((c) => c.method === "POST")!.body).toHaveProperty("conferenceData");
  });

  it("SIN Meet: ni conferenceData ni conferenceDataVersion, y no espera ningún enlace", async () => {
    const out = await googleConnector.createMeeting(creds, { ...REQ, includeConference: false });
    const insert = calls.find((c) => c.method === "POST")!;
    expect(insert.url).not.toContain("conferenceData");
    expect(insert.body).not.toHaveProperty("conferenceData");
    expect(insert.body).toMatchObject({
      summary: "Control",
      description: "Traer documento",
      location: "Consultorio 2",
    });
    expect(out).toEqual({ externalId: "abcde12345", joinUrl: null });
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(0);
  });

  it("jamás manda invitados ni sendUpdates, con o sin Meet", async () => {
    await googleConnector.createMeeting(creds, { ...REQ, includeConference: true });
    await googleConnector.createMeeting(creds, { ...REQ, eventId: "zzzzz99999", includeConference: false });
    const inserts = calls.filter((c) => c.method === "POST");
    expect(inserts).toHaveLength(2);
    for (const c of inserts) {
      expect(c.url).not.toContain("sendUpdates");
      expect(c.body).not.toHaveProperty("attendees");
    }
  });

  it("texto vacío: no manda description ni location", async () => {
    await googleConnector.createMeeting(creds, {
      ...REQ,
      notes: undefined,
      location: undefined,
      includeConference: false,
    });
    const body = calls.find((c) => c.method === "POST")!.body!;
    expect(body).not.toHaveProperty("description");
    expect(body).not.toHaveProperty("location");
  });
});

describe("google: reintento idempotente", () => {
  it("409 (respuesta perdida): recupera el MISMO evento, lo pone al día y no vuelve a insertar", async () => {
    respuestaInsert = () =>
      Response.json({ error: { code: 409, message: "The requested identifier already exists." } }, { status: 409 });
    const out = await googleConnector.createMeeting(creds, { ...REQ, includeConference: false });
    expect(out).toEqual({ externalId: "abcde12345", joinUrl: null });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    const parche = calls.find((c) => c.method === "PATCH")!;
    expect(parche.url).toContain("/events/abcde12345");
    expect(parche.body).toMatchObject({ summary: "Control", location: "Consultorio 2" });
    expect(parche.body).not.toHaveProperty("conferenceData");
  });

  it("409 de un evento con Meet: recupera y entrega el enlace del mismo evento", async () => {
    respuestaInsert = () => Response.json({}, { status: 409 });
    const out = await googleConnector.createMeeting(creds, { ...REQ, includeConference: true });
    expect(out.externalId).toBe("abcde12345");
    expect(out.joinUrl).toBe("https://meet.google.test/x");
  });

  it("un 409 sin id propio no se «recupera»: se propaga", async () => {
    respuestaInsert = () => Response.json({}, { status: 409 });
    await expect(googleConnector.createMeeting(creds, { ...REQ, eventId: undefined })).rejects.toBeInstanceOf(
      ConnectorError
    );
  });

  it("un 500 se propaga (el motor lo marca «falta sincronizar»)", async () => {
    respuestaInsert = () => Response.json({}, { status: 500 });
    await expect(googleConnector.createMeeting(creds, REQ)).rejects.toBeInstanceOf(ConnectorError);
  });

  it("mover solo parcha las horas: mismo evento y sin conferencia", async () => {
    await googleConnector.updateMeeting(creds, "abcde12345", {
      startUtc: REQ.startUtc,
      durationMinutes: 30,
      timezone: REQ.timezone,
    });
    const parche = calls.find((c) => c.method === "PATCH")!;
    expect(Object.keys(parche.body ?? {}).sort()).toEqual(["end", "start"]);
  });

  it("075 con `topic`, el parche también cambia el título (summary) y nada más", async () => {
    await googleConnector.updateMeeting(creds, "abcde12345", {
      startUtc: REQ.startUtc,
      durationMinutes: 30,
      timezone: REQ.timezone,
      topic: "Valoración — Marta · Dr. Gómez · Consultorio 1",
    });
    const parche = calls.find((c) => c.method === "PATCH")!;
    expect(Object.keys(parche.body ?? {}).sort()).toEqual(["end", "start", "summary"]);
    expect(parche.body).toMatchObject({ summary: "Valoración — Marta · Dr. Gómez · Consultorio 1" });
  });

  it("075 un `topic` en blanco no toca el título", async () => {
    await googleConnector.updateMeeting(creds, "abcde12345", {
      startUtc: REQ.startUtc,
      durationMinutes: 30,
      timezone: REQ.timezone,
      topic: "   ",
    });
    const parche = calls.find((c) => c.method === "PATCH")!;
    expect(Object.keys(parche.body ?? {}).sort()).toEqual(["end", "start"]);
  });
});
