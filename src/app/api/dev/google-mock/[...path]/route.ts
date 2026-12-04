import { mockGuard } from "@/lib/dev-guard";
import { z } from "zod";
import { parseBody } from "@/lib/api";
import {
  googleMockSnapshot,
  googleMockState,
  mockRefreshTokenIsBad,
  resetGoogleMock,
} from "@/server/dev/google-mock-state";

export const dynamic = "force-dynamic";

/**
 * 015 — Google de mentira para el self-test, tras `mockGuard()` (404
 * incondicional en producción).
 *
 * Cubre lo que el conector usa: refrescar el token, crear/leer/mover/borrar un
 * evento y leer el calendario. Y reproduce la asincronía de la conferencia:
 * al crear NO hay enlace de Meet, y aparece en una lectura posterior.
 */

type Ctx = { params: Promise<{ path: string[] }> };

const TOKEN = "google-token-de-mentira";
const configuracionSchema = z.object({
  lecturasPendientes: z.number().int().min(0).max(100).optional(),
  rechazarCredenciales: z.boolean().default(false),
  /** 069 — las próximas N altas responden 500 SIN crear el evento. */
  fallarAntesDeCrear: z.number().int().min(0).max(100).optional(),
  /** 069 — las próximas N altas CREAN el evento y luego responden 500. */
  perderRespuesta: z.number().int().min(0).max(100).optional(),
});

/** El alfabeto que exige Google al id de un evento nuevo: base32hex, 5–1024. */
const ID_GOOGLE = /^[a-v0-9]{5,1024}$/;

type CuerpoEvento = {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  conferenceData?: { createRequest?: { requestId?: string } };
  attendees?: unknown;
};

export async function POST(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const { path } = await ctx.params;
  const route = path.join("/");

  if (route === "token") {
    const body = await req.text();
    if (mockRefreshTokenIsBad(body)) {
      return Response.json(
        { error: "invalid_grant", error_description: "Token has been expired or revoked." },
        { status: 400 }
      );
    }
    return Response.json({ access_token: TOKEN, expires_in: 3600 });
  }

  if (route === "_reset") {
    resetGoogleMock();
    return Response.json({ ok: true });
  }
  if (route === "_config") {
    const config = await parseBody(req, configuracionSchema);
    if (!config.ok) return config.response;
    const estado = googleMockState();
    if (config.data.lecturasPendientes !== undefined) {
      estado.conferenceDelayReads = config.data.lecturasPendientes;
    }
    estado.rechazarCredenciales = config.data.rechazarCredenciales;
    if (config.data.fallarAntesDeCrear !== undefined) {
      estado.fallarAntesDeCrear = config.data.fallarAntesDeCrear;
    }
    if (config.data.perderRespuesta !== undefined) {
      estado.perderRespuesta = config.data.perderRespuesta;
    }
    return Response.json({ ok: true });
  }

  // POST /calendars/{id}/events
  if (path[0] === "calendars" && path[2] === "events" && path.length === 3) {
    const unauthorized = requireToken(req);
    if (unauthorized) return unauthorized;

    const body = (await req.json().catch(() => ({}))) as CuerpoEvento;
    const url = new URL(req.url);
    const state = googleMockState();
    state.inserts += 1;

    if (state.fallarAntesDeCrear > 0) {
      state.fallarAntesDeCrear -= 1;
      return Response.json({ error: { code: 500, message: "Backend Error" } }, { status: 500 });
    }

    const clientSuppliedId = typeof body.id === "string";
    if (clientSuppliedId && !ID_GOOGLE.test(body.id!)) {
      return Response.json(
        { error: { code: 400, message: "Invalid resource id value." } },
        { status: 400 }
      );
    }
    const id = clientSuppliedId ? body.id! : `evt_${state.nextId++}`;
    if (state.events.has(id)) {
      state.conflicts += 1;
      return Response.json(
        { error: { code: 409, message: "The requested identifier already exists." } },
        { status: 409 }
      );
    }
    // Como Google: la conferencia solo se crea si viaja la petición Y
    // `conferenceDataVersion=1`; sin lo segundo se ignora en silencio.
    const conferenceRequested =
      Boolean(body.conferenceData?.createRequest) &&
      url.searchParams.get("conferenceDataVersion") === "1";
    state.events.set(id, {
      id,
      summary: body.summary ?? "",
      description: body.description ?? null,
      location: body.location ?? null,
      start: body.start?.dateTime ?? "",
      end: body.end?.dateTime ?? "",
      conferenceRequested,
      conferenceRequestId: body.conferenceData?.createRequest?.requestId ?? null,
      attendeesPresent: body.attendees !== undefined || url.searchParams.has("sendUpdates"),
      sendUpdates: url.searchParams.get("sendUpdates"),
      clientSuppliedId,
      conferenceInPatch: false,
      reads: 0,
      meetLink: null,
      updates: 0,
    });

    if (state.perderRespuesta > 0) {
      // «Evento creado, respuesta perdida»: el evento quedó, el cliente no lo sabe.
      state.perderRespuesta -= 1;
      return Response.json({ error: { code: 500, message: "Backend Error" } }, { status: 500 });
    }
    // Sin enlace todavía: la conferencia se está creando. Es el
    // comportamiento real de Google y por eso el conector re-lee.
    return Response.json({
      id,
      summary: body.summary,
      ...(conferenceRequested
        ? { conferenceData: { createRequest: { status: { statusCode: "pending" } } } }
        : {}),
    });
  }

  return new Response(null, { status: 404 });
}

export async function GET(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const { path } = await ctx.params;

  if (path.join("/") === "_state") return Response.json(googleMockSnapshot());

  const unauthorized = requireToken(req);
  if (unauthorized) return unauthorized;

  // GET /calendars/{id} — la prueba de conexión.
  if (path[0] === "calendars" && path.length === 2) {
    return Response.json({ id: path[1], summary: "Calendario de prueba" });
  }
  if (path[0] === "calendars" && path[2] === "events" && path.length === 3) {
    return Response.json({ summary: "Calendario de prueba", items: [...googleMockState().events.values()] });
  }

  // GET /calendars/{id}/events/{eventId}
  const event = eventFrom(path);
  if (!event) return new Response(null, { status: 404 });

  const state = googleMockState();
  event.reads += 1;
  if (event.conferenceRequested && !event.meetLink && event.reads > state.conferenceDelayReads) {
    event.meetLink = `https://meet.google.mock/${event.id}`;
  }

  return Response.json({
    id: event.id,
    summary: event.summary,
    description: event.description ?? undefined,
    location: event.location ?? undefined,
    ...(event.conferenceRequested
      ? {
          conferenceData: event.meetLink
            ? {
                createRequest: { status: { statusCode: "success" } },
                entryPoints: [{ entryPointType: "video", uri: event.meetLink }],
              }
            : { createRequest: { status: { statusCode: "pending" } } },
        }
      : {}),
  });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const unauthorized = requireToken(req);
  if (unauthorized) return unauthorized;

  const { path } = await ctx.params;
  const event = eventFrom(path);
  if (!event) return new Response(null, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as CuerpoEvento;
  if (body.start?.dateTime) event.start = body.start.dateTime;
  if (body.end?.dateTime) event.end = body.end.dateTime;
  if (body.summary !== undefined) event.summary = body.summary;
  if (body.description !== undefined) event.description = body.description;
  if (body.location !== undefined) event.location = body.location;
  if (body.conferenceData) event.conferenceInPatch = true;
  event.updates += 1;
  // El evento se movió: su enlace de Meet es el mismo.
  return Response.json({ id: event.id });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const unauthorized = requireToken(req);
  if (unauthorized) return unauthorized;

  const { path } = await ctx.params;
  const event = eventFrom(path);
  if (!event) return new Response(null, { status: 404 });

  const state = googleMockState();
  state.events.delete(event.id);
  state.deleted.push(event.id);
  return new Response(null, { status: 204 });
}

function eventFrom(path: string[]) {
  if (path[0] !== "calendars" || path[2] !== "events" || !path[3]) return null;
  return googleMockState().events.get(path[3]) ?? null;
}

function requireToken(req: Request): Response | null {
  if (!googleMockState().rechazarCredenciales && req.headers.get("authorization") === `Bearer ${TOKEN}`) return null;
  return Response.json(
    { error: { code: 401, message: "Invalid Credentials" } },
    { status: 401 }
  );
}
