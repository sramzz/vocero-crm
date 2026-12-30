import { beforeEach, describe, expect, it, vi } from "vitest";
import { labelInTz } from "@/lib/time/slots";

/**
 * 075 T42 — `PATCH /api/bookings/{id}`: quién puede (T42a: el supervisor opera
 * las citas de su sede, `reassign`) y cómo se avisa (T42b).
 *
 * La ruta se prueba entera con sus colaboradores simulados (regla 4: sin
 * Postgres). Lo que cada prueba mira es qué se llamó y qué respondió la ruta.
 */

const h = vi.hoisted(() => ({
  bandera: true,
  /** El interruptor «Agendar por profesional» de la organización (solo cuenta con la bandera). */
  modo: true,
  sesion: {
    userId: "usr_1",
    memberId: "mem_1",
    organizationId: "org_1",
    role: "owner",
    politica: {} as Record<string, string>,
  },
  /** Lo que `puedeOperarCita` contesta (llevar el chat). */
  opera: false,
  /** Las sedes que el actor gestiona (`agenda.operar`). */
  sedes: "todas" as "todas" | string[],
  /** El perfil de profesional de la cuenta, si lo tiene. */
  perfil: null as { id: string; nombre: string } | null,
  /** La cita que el actor puede leer (`null` = no la ve). */
  cita: null as unknown,
  /** Si se pone, la segunda lectura de la cita (tras reasignar) devuelve esta. */
  citaDespues: null as unknown,
  lecturas: 0,
  llamadas: [] as string[],
  /** Argumentos con que se llamó a cada colaborador. */
  args: {} as Record<string, unknown>,
  /** El profesional que queda en la cita tras `reasignarCita` (el anterior es `pr_ruiz`). */
  destino: "pr_gomez",
  /** Qué hace `reasignarCita`. */
  reasignar: null as null | (() => Promise<unknown>),
  /** Lo que `avisarCambioDeCita` contesta (T42b). */
  aviso: { estado: "enviado", envioId: "env_1" } as unknown,
  /** Si `crearPendiente` falla (T42b). */
  falloPendiente: false,
  pendientes: [] as unknown[],
}));

const SIN_LA_CONVERSACION =
  "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva.";

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => h.sesion,
  getSessionOrNull: async () => h.sesion,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({
  modoProfesional: async () => h.bandera && h.modo,
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota" }),
}));
vi.mock("@/server/agenda/queries", () => ({
  getBookingById: async (_org: string, id: string) => {
    h.llamadas.push(`leer ${id}`);
    h.lecturas += 1;
    return h.lecturas > 1 && h.citaDespues ? h.citaDespues : h.cita;
  },
}));
vi.mock("@/server/agenda/acceso", () => ({
  puedeOperarCita: async (_actor: unknown, id: string) => {
    h.llamadas.push(`operar ${id}`);
    return h.opera;
  },
  gestionaCitaSinChat: () => false,
}));
vi.mock("@/server/agenda/profesionales/acceso", async (original) => {
  const real = await original<typeof import("@/server/agenda/profesionales/acceso")>();
  return {
    ...real,
    puedeGestionarCita: async (_actor: unknown, cita: { sedeId: string | null }) => {
      h.llamadas.push(`gestionar ${cita.sedeId}`);
      return real.puedeGestionarCitaEn(h.sedes, cita.sedeId);
    },
    perfilDelActor: async () => {
      h.llamadas.push("perfil");
      return h.perfil;
    },
  };
});
vi.mock("@/server/agenda/service", async (original) => {
  const real = await original<typeof import("@/server/agenda/service")>();
  const hecho = (nombre: string, resultado: unknown) => async (input: unknown) => {
    h.llamadas.push(nombre);
    h.args[nombre] = input;
    return resultado;
  };
  return {
    ...real,
    cancelBooking: hecho("cancelar", undefined),
    markBookingStatus: hecho("estado", undefined),
    rescheduleBooking: hecho("mover", { label: "martes, 10:00", anteriorUtc: "2026-12-21T15:00:00.000Z" }),
    retryMeetingLink: hecho("reintentar-enlace", { meetingLink: null, linkPending: false }),
    retryCalendarSync: hecho("reintentar-sync", { meetingLink: null, linkPending: false, booking: { calendarSyncPending: false } }),
  };
});
vi.mock("@/server/agenda/profesionales/reserva", () => ({
  reasignarCita: async (input: unknown) => {
    h.llamadas.push("reasignar");
    h.args.reasignar = input;
    if (h.reasignar) return h.reasignar();
    return {
      booking: { id: "bk_1", scheduledAt: new Date("2026-12-21T15:00:00.000Z"), profesionalId: h.destino },
      profesionalAnterior: "pr_ruiz",
    };
  },
}));
vi.mock("@/server/agenda/enviar-enlace", () => ({
  enviarEnlaceDeCita: async () => {
    h.llamadas.push("enviar-enlace");
    return { messageId: "msg_1" };
  },
}));
vi.mock("@/server/recordatorios/avisos", () => ({
  avisarCambioDeCita: async (input: { tipo: string }) => {
    h.llamadas.push(`avisar ${input.tipo}`);
    h.args.avisar = input;
    return h.aviso;
  },
  disponibilidadDeAvisos: async () => ({}),
}));
vi.mock("@/server/recordatorios/estado", () => ({
  enviosDeCita: async () => ({ recordatoriosActivos: false, envios: [] }),
}));
vi.mock("@/server/agenda/profesionales/pendientes", () => ({
  crearPendiente: async (input: unknown) => {
    h.llamadas.push("pendiente");
    if (h.falloPendiente) throw new Error("la base no contesta");
    h.pendientes.push(input);
    return `pd_${h.pendientes.length}`;
  },
}));
vi.mock("@/server/events/bus", () => ({
  publish: (_org: string, evento: { type: string }) => {
    h.llamadas.push(`publicar ${evento.type}`);
  },
}));

const { PATCH } = await import("@/app/api/bookings/[id]/route");
const { BookingError } = await import("@/server/agenda/service");

/** Lo que las pruebas leen de la respuesta. */
type Cuerpo = {
  error: { code: string; message: string };
  ok?: boolean;
  label?: string;
  aviso?: { estado: string };
  pendienteId?: string | null;
};

async function patch(body: unknown) {
  const respuesta = await PATCH(
    new Request("http://localhost/api/bookings/bk_1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "bk_1" }) }
  );
  return { status: respuesta.status, body: (await respuesta.json().catch(() => ({}))) as Cuerpo };
}

const POBLADO = { id: "sd_poblado", nombre: "Poblado" };
const LAURELES = { id: "sd_laureles", nombre: "Laureles" };

/** Una cita que el actor lee: Ruiz, lunes 10:00 en Poblado. */
const citaDe = (parcial: Record<string, unknown> = {}) => ({
  id: "bk_1",
  kind: "session",
  status: "agendada",
  isTest: false,
  scheduledAtUtc: "2026-12-21T15:00:00.000Z",
  contact: { id: "ct_1", name: "Ana Pérez" },
  sede: POBLADO,
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz", activo: true },
  ...parcial,
});

const supervisorDePoblado = () => {
  h.sesion = { ...h.sesion, role: "supervisor", politica: { "agenda.operar": "sedes" } };
  h.sedes = [POBLADO.id];
};

beforeEach(() => {
  h.bandera = true;
  h.modo = true;
  h.sesion = { userId: "usr_1", memberId: "mem_1", organizationId: "org_1", role: "owner", politica: { "agenda.operar": "organizacion" } };
  h.opera = false;
  h.sedes = "todas";
  h.perfil = null;
  h.cita = citaDe();
  h.citaDespues = null;
  h.lecturas = 0;
  h.llamadas = [];
  h.args = {};
  h.reasignar = null;
  h.destino = "pr_gomez";
  h.aviso = { estado: "enviado", envioId: "env_1" };
  h.falloPendiente = false;
  h.pendientes = [];
});

describe("075 T42a — quién cambia una cita", () => {
  it("075 A6 el supervisor cancela sin el chat en su sede", async () => {
    supervisorDePoblado();

    const respuesta = await patch({ action: "cancel" });

    expect(respuesta.status).toBe(200);
    expect(h.llamadas).toContain("cancelar");
    expect(h.args.cancelar).toMatchObject({ organizationId: "org_1", bookingId: "bk_1" });
  });

  it("el supervisor también mueve y reasigna las de su sede", async () => {
    supervisorDePoblado();

    expect((await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z" })).status).toBe(200);
    expect((await patch({ action: "reassign", profesionalId: "pr_gomez" })).status).toBe(200);
    expect(h.llamadas.filter((l) => ["mover", "reasignar"].includes(l))).toEqual(["mover", "reasignar"]);
  });

  it("no opera una cita de otra sede: la lee, así que 403 con el texto de hoy, y no llama al servicio", async () => {
    supervisorDePoblado();
    h.cita = citaDe({ sede: LAURELES });

    for (const cuerpo of [
      { action: "cancel" },
      { action: "reschedule", startUtc: "2026-12-22T15:00:00Z" },
      { action: "reassign", profesionalId: "pr_gomez" },
    ]) {
      const respuesta = await patch(cuerpo);
      expect(respuesta.status).toBe(403);
      expect(respuesta.body.error).toEqual({ code: "forbidden", message: SIN_LA_CONVERSACION });
    }
    expect(h.llamadas.filter((l) => ["cancelar", "mover", "reasignar"].includes(l))).toEqual([]);
  });

  it("una cita que el actor ni lee es 404, sin pistas", async () => {
    supervisorDePoblado();
    h.cita = null;

    const respuesta = await patch({ action: "cancel" });

    expect(respuesta.status).toBe(404);
    expect(respuesta.body.error.code).toBe("not_found");
    expect(h.llamadas).not.toContain("cancelar");
  });

  it("un bloqueo o una cita sin sede solo la gestiona quien alcanza toda la organización", async () => {
    supervisorDePoblado();
    h.cita = citaDe({ sede: null });
    expect((await patch({ action: "cancel" })).status).toBe(403);

    h.sedes = "todas";
    expect((await patch({ action: "cancel" })).status).toBe(200);
  });

  it("el operador sin el chat no cambia nada: 403 con el texto de hoy", async () => {
    h.sesion = { ...h.sesion, role: "member", politica: {} };
    h.sedes = [];

    for (const cuerpo of [{ action: "cancel" }, { action: "reschedule", startUtc: "2026-12-22T15:00:00Z" }]) {
      const respuesta = await patch(cuerpo);
      expect(respuesta.status).toBe(403);
      expect(respuesta.body.error.message).toBe(SIN_LA_CONVERSACION);
    }
    expect(h.llamadas).not.toContain("cancelar");
  });

  it("el operador que lleva el chat sí (lo de hoy), también reasignando", async () => {
    h.sesion = { ...h.sesion, role: "member", politica: {} };
    h.sedes = [];
    h.opera = true;

    expect((await patch({ action: "cancel" })).status).toBe(200);
    expect((await patch({ action: "reassign", salaId: "sa_2" })).status).toBe(200);
  });

  it("el propietario conserva lo que podía: cancela y mueve cualquier cita sin llevar el chat", async () => {
    h.cita = citaDe({ sede: LAURELES });

    expect((await patch({ action: "cancel" })).status).toBe(200);
    expect((await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z" })).status).toBe(200);
  });

  it("el propietario sigue sin poder marcar el resultado ni mandar el enlace sin llevar el chat", async () => {
    expect((await patch({ action: "status", status: "realizada" })).status).toBe(403);
    expect((await patch({ action: "send_link" })).status).toBe(403);
    expect(h.llamadas).not.toContain("estado");
    expect(h.llamadas).not.toContain("enviar-enlace");
  });

  it("gestionar la sede tampoco abre el resultado: el supervisor sin chat no marca «realizada»", async () => {
    supervisorDePoblado();

    expect((await patch({ action: "status", status: "no_show" })).status).toBe(403);
    expect(h.llamadas).not.toContain("estado");
  });

  it("el profesional de la cita marca «realizada» y «no_show», y no puede cancelar ni mover", async () => {
    h.sesion = { ...h.sesion, role: "profesional", politica: {} };
    h.sedes = [];
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };

    expect((await patch({ action: "status", status: "realizada" })).status).toBe(200);
    expect(h.args.estado).toMatchObject({ bookingId: "bk_1", status: "realizada" });
    expect((await patch({ action: "cancel" })).status).toBe(403);
    expect((await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z" })).status).toBe(403);
    expect((await patch({ action: "reassign", salaId: "sa_2" })).status).toBe(403);
    expect(h.llamadas).not.toContain("cancelar");
  });

  describe("075 R02 — la cuenta del doctor no reabre una cita cancelada", () => {
    const comoDoctor = (status: string) => {
      h.sesion = { ...h.sesion, role: "profesional", politica: {} };
      h.sedes = [];
      h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
      h.cita = citaDe({ status });
    };

    it("sobre una cita cancelada: 409 estado_incompatible, sin llamar al servicio", async () => {
      comoDoctor("cancelada");

      for (const status of ["realizada", "no_show"]) {
        const respuesta = await patch({ action: "status", status });
        expect(respuesta.status).toBe(409);
        expect(respuesta.body.error).toEqual({
          code: "estado_incompatible",
          message: "Esta cita está cancelada: pídele a recepción que la vuelva a agendar.",
        });
      }
      expect(h.llamadas).not.toContain("estado");
    });

    it("pasar de «realizada» a «no_show» y al revés sigue permitido", async () => {
      comoDoctor("realizada");
      expect((await patch({ action: "status", status: "no_show" })).status).toBe(200);
      comoDoctor("no_show");
      expect((await patch({ action: "status", status: "realizada" })).status).toBe(200);
      expect(h.llamadas.filter((l) => l === "estado")).toHaveLength(2);
    });

    it("los demás roles no cambian: quien lleva el chat reabre una cancelada como antes de la 075", async () => {
      h.opera = true;
      h.cita = citaDe({ status: "cancelada" });

      expect((await patch({ action: "status", status: "realizada" })).status).toBe(200);
      expect(h.llamadas).toContain("estado");
    });
  });

  it("un profesional que no es el de la cita no marca nada", async () => {
    h.sesion = { ...h.sesion, role: "profesional", politica: {} };
    h.sedes = [];
    h.perfil = { id: "pr_gomez", nombre: "Dr. Gómez" };

    expect((await patch({ action: "status", status: "realizada" })).status).toBe(403);
    expect(h.llamadas).not.toContain("estado");
  });

  it("una cuenta sin perfil de profesional no marca nada por eso", async () => {
    h.sesion = { ...h.sesion, role: "profesional", politica: {} };
    h.sedes = [];
    h.perfil = null;
    h.cita = citaDe({ profesional: null });

    expect((await patch({ action: "status", status: "realizada" })).status).toBe(403);
  });
});

describe("075 T42a — reassign", () => {
  it("pasa a reasignarCita lo que vino, en la organización de la sesión, y responde con la hora", async () => {
    const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez", salaId: "sa_2" });

    expect(respuesta.status).toBe(200);
    expect(h.args.reasignar).toEqual({
      organizationId: "org_1",
      bookingId: "bk_1",
      profesionalId: "pr_gomez",
      salaId: "sa_2",
    });
    expect(respuesta.body).toMatchObject({ ok: true, label: expect.stringMatching(/\S/) });
  });

  it("sin ninguno de los dos: 422 invalid_body y no toca nada", async () => {
    const respuesta = await patch({ action: "reassign" });

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.code).toBe("invalid_body");
    expect(h.llamadas).not.toContain("reasignar");
  });

  it("una cita sin profesional (la agenda de hoy) no se reasigna: 422 invalid_body", async () => {
    h.cita = citaDe({ profesional: null });

    const respuesta = await patch({ action: "reassign", salaId: "sa_2" });

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.code).toBe("invalid_body");
    expect(h.llamadas).not.toContain("reasignar");
  });

  it("un destino ocupado: 409 slot_taken, con el sobre de siempre", async () => {
    h.reasignar = async () => {
      throw new BookingError("slot_taken", "Ese profesional o ese consultorio ya no está libre a esa hora.");
    };

    const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez" });

    expect(respuesta.status).toBe(409);
    expect(respuesta.body.error).toEqual({
      code: "slot_taken",
      message: "Ese profesional o ese consultorio ya no está libre a esa hora.",
    });
  });

  it("una cita que desapareció: 404", async () => {
    h.reasignar = async () => {
      throw new BookingError("not_found", "La cita no existe");
    };

    expect((await patch({ action: "reassign", profesionalId: "pr_gomez" })).status).toBe(404);
  });

  it("cualquier otro error no se disfraza de uno del dominio: es un 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.reasignar = async () => {
      throw new Error("boom");
    };

    expect((await patch({ action: "reassign", profesionalId: "pr_gomez" })).status).toBe(500);
  });

  it("no publica por su cuenta: reasignarCita ya publicó booking.updated", async () => {
    await patch({ action: "reassign", profesionalId: "pr_gomez" });

    expect(h.llamadas.filter((l) => l.startsWith("publicar"))).toEqual([]);
  });
});

describe("075 R04 — reschedule con profesionalId y una fecha imposible", () => {
  it("fuera de 2000–2100 es 422 invalid_body (no 500) y no llama al servicio", async () => {
    for (const startUtc of ["+010000-01-01T00:00:00.000Z", "+275760-09-13T00:00:00.000Z", "9999-12-31T23:00:00Z", "2026-02-30T10:00:00Z"]) {
      const respuesta = await patch({ action: "reschedule", startUtc, profesionalId: "pr_gomez" });
      expect(respuesta.status, startUtc).toBe(422);
      expect(respuesta.body.error.code).toBe("invalid_body");
    }
    expect(h.llamadas).not.toContain("mover");
  });

  it("sin los campos de la 075 la ruta es la de siempre: la fecha la valida el servicio", async () => {
    expect((await patch({ action: "reschedule", startUtc: "+010000-01-01T00:00:00.000Z" })).status).toBe(200);
    expect(h.llamadas).toContain("mover");
  });

  it("una fecha normal con profesionalId sigue pasando", async () => {
    expect((await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00.000Z", profesionalId: "pr_gomez" })).status).toBe(200);
    expect(h.llamadas).toContain("mover");
  });
});

describe("075 T42a — reschedule con profesionalId", () => {
  it("lo pasa a rescheduleBooking (mover y cambiar de profesional)", async () => {
    await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", profesionalId: "pr_gomez" });

    expect(h.args.mover).toMatchObject({ bookingId: "bk_1", startUtc: "2026-12-22T15:00:00Z", profesionalId: "pr_gomez" });
  });

  it("sin profesionalId, no manda la llave", async () => {
    await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z" });

    expect(h.args.mover).not.toHaveProperty("profesionalId");
  });
});

describe("075 T42a — con la bandera apagada, la ruta es la de hoy", () => {
  beforeEach(() => {
    h.bandera = false;
  });

  it("reassign no existe: 422 invalid_body, como cualquier acción desconocida, sin leer nada", async () => {
    const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez" });

    expect(respuesta.status).toBe(422);
    expect(respuesta.body.error.code).toBe("invalid_body");
    expect(h.llamadas).toEqual([]);
  });

  it("el supervisor no gana nada: sin el chat, 403 con el texto de hoy, aunque gestione la sede", async () => {
    supervisorDePoblado();

    const respuesta = await patch({ action: "cancel" });

    expect(respuesta.status).toBe(403);
    expect(respuesta.body.error.message).toBe(SIN_LA_CONVERSACION);
    expect(h.llamadas).not.toContain("gestionar sd_poblado");
    expect(h.llamadas).not.toContain("cancelar");
  });

  it("el propietario cancela y mueve sin el chat, y no consulta perfiles ni sedes", async () => {
    expect((await patch({ action: "cancel" })).status).toBe(200);
    expect((await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z" })).status).toBe(200);
    // Como hoy: el propietario ni pregunta quién lleva el chat.
    expect(h.llamadas).toEqual(["cancelar", "mover"]);
  });

  it("el profesionalId se ignora: rescheduleBooking no lo recibe", async () => {
    await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", profesionalId: "pr_gomez" });

    expect(h.args.mover).not.toHaveProperty("profesionalId");
  });

  it("el profesional de la cita no gana el resultado: sigue la regla de hoy", async () => {
    h.sesion = { ...h.sesion, role: "profesional", politica: {} };
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };

    expect((await patch({ action: "status", status: "realizada" })).status).toBe(403);
    expect(h.llamadas).not.toContain("perfil");
  });

  it("una cita ajena que ni lee: 404", async () => {
    h.sesion = { ...h.sesion, role: "member", politica: {} };
    h.cita = null;

    expect((await patch({ action: "cancel" })).status).toBe(404);
  });
});

/** La etiqueta de la cita (lunes 21, 10:00 a. m. en Bogotá), como la pinta el servidor. */
const ETIQUETA_ACTUAL = labelInTz("2026-12-21T15:00:00.000Z", "America/Bogota");

describe("075 T42b — cómo se avisa al cancelar, mover o reasignar", () => {
  it("notificar: true sigue avisando por el CRM, como hoy", async () => {
    const cancelar = await patch({ action: "cancel", notificar: true });
    const mover = await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", notificar: true });

    expect(cancelar.status).toBe(200);
    expect(cancelar.body.aviso).toEqual({ estado: "enviado", envioId: "env_1" });
    expect(mover.body.aviso).toEqual({ estado: "enviado", envioId: "env_1" });
    expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual(["avisar cancelacion", "avisar reprogramacion"]);
    expect(h.pendientes).toEqual([]);
  });

  it("aviso: \"crm\" que sale: la respuesta lo dice y no hay pendiente", async () => {
    const respuesta = await patch({ action: "cancel", aviso: "crm" });

    expect(respuesta.body).toEqual({ ok: true, aviso: { estado: "enviado", envioId: "env_1" }, pendienteId: null });
    expect(h.pendientes).toEqual([]);
  });

  it("aviso: \"recepcion\" crea el pendiente y no envía nada", async () => {
    const respuesta = await patch({ action: "cancel", aviso: "recepcion" });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.pendienteId).toBe("pd_1");
    expect(respuesta.body).not.toHaveProperty("aviso");
    expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
    expect(h.pendientes).toEqual([
      {
        organizationId: "org_1",
        tipo: "avisar_cliente",
        sedeId: "sd_poblado",
        profesionalId: "pr_ruiz",
        bookingId: "bk_1",
        detalle: {
          tipo: "avisar_cliente",
          aviso: "cancelacion",
          resumen: `Se canceló la cita de Ana Pérez del ${ETIQUETA_ACTUAL}.`,
          anteriorUtc: null,
        },
      },
    ]);
  });

  it("075 S7 aviso crm omitido crea pendiente", async () => {
    h.aviso = { estado: "omitido", envioId: "env_1", motivo: "plantilla_no_lista" };

    const respuesta = await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", aviso: "crm" });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.aviso).toMatchObject({ estado: "omitido" });
    expect(respuesta.body.pendienteId).toBe("pd_1");
    expect(h.pendientes).toEqual([
      expect.objectContaining({
        tipo: "avisar_cliente",
        detalle: {
          tipo: "avisar_cliente",
          aviso: "reprogramacion",
          resumen: "La cita de Ana Pérez pasó al martes, 10:00.",
          anteriorUtc: "2026-12-21T15:00:00.000Z",
        },
      }),
    ]);
  });

  it.each(["fallido", "incierto", "reintentar", "ya_reclamado", "enviando"])(
    "aviso: \"crm\" que queda en «%s» (no enviado) también deja el pendiente",
    async (estado) => {
      h.aviso = { estado, envioId: null };

      expect((await patch({ action: "cancel", aviso: "crm" })).body.pendienteId).toBe("pd_1");
    }
  );

  it("aviso: \"ninguno\" no avisa ni crea nada, aunque venga notificar", async () => {
    const respuesta = await patch({ action: "cancel", aviso: "ninguno", notificar: true });

    expect(respuesta.body).toEqual({ ok: true, pendienteId: null });
    expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
    expect(h.pendientes).toEqual([]);
  });

  it("075 R8 un aviso que falla no deshace el cambio", async () => {
    h.aviso = { estado: "fallido", envioId: null, motivo: "error_desconocido" };

    const respuesta = await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", aviso: "crm" });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.ok).toBe(true);
    expect(respuesta.body.aviso).toMatchObject({ estado: "fallido" });
    expect(h.llamadas.filter((l) => l === "mover")).toHaveLength(1);
    expect(h.pendientes).toHaveLength(1);
  });

  it("075 R8 si ni el pendiente se puede crear, el cambio sigue hecho: 200 sin pendienteId", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.falloPendiente = true;

    const respuesta = await patch({ action: "cancel", aviso: "recepcion" });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.pendienteId).toBeNull();
    expect(h.llamadas).toContain("cancelar");
  });

  it("una cita del Laboratorio nunca crea pendiente: ni con recepción ni con un aviso que no sale", async () => {
    h.cita = citaDe({ isTest: true });
    h.aviso = { estado: "omitido", envioId: null, motivo: "cita_de_prueba" };

    const recepcion = await patch({ action: "cancel", aviso: "recepcion" });
    const crm = await patch({ action: "cancel", aviso: "crm" });

    expect(recepcion.body.pendienteId).toBeNull();
    expect(crm.body.pendienteId).toBeNull();
    expect(h.pendientes).toEqual([]);
  });

  it("publica la cita de nuevo después del aviso (para que nadie se quede viendo «Enviando…»)", async () => {
    await patch({ action: "cancel", aviso: "crm" });

    expect(h.llamadas.slice(h.llamadas.indexOf("cancelar"))).toEqual([
      "cancelar",
      "avisar cancelacion",
      "publicar booking.updated",
    ]);
  });

  describe("reassign", () => {
    it("cambia el profesional: avisa con cambio_profesional", async () => {
      const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez", aviso: "crm" });

      expect(respuesta.status).toBe(200);
      expect(h.args.avisar).toMatchObject({ tipo: "cambio_profesional", bookingId: "bk_1", anteriorAt: null, actorUserId: "usr_1" });
      expect(respuesta.body).toMatchObject({ ok: true, aviso: { estado: "enviado" }, pendienteId: null });
    });

    it("solo cambia de sala: no avisa, no crea pendiente, y la respuesta no trae aviso", async () => {
      h.destino = "pr_ruiz"; // el profesional no cambió

      const respuesta = await patch({ action: "reassign", salaId: "sa_2", aviso: "crm" });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).not.toHaveProperty("aviso");
      expect(respuesta.body.pendienteId).toBeNull();
      expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
      expect(h.pendientes).toEqual([]);
    });

    it("el aviso por recepción dice con quién es ahora (el nombre sale de la cita ya cambiada)", async () => {
      h.citaDespues = citaDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez", activo: true } });

      const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez", aviso: "recepcion" });

      expect(respuesta.body.pendienteId).toBe("pd_1");
      expect(h.pendientes).toEqual([
        expect.objectContaining({
          profesionalId: "pr_gomez",
          detalle: {
            tipo: "avisar_cliente",
            aviso: "cambio_profesional",
            resumen: `La cita de Ana Pérez del ${ETIQUETA_ACTUAL} ahora es con Dr. Gómez.`,
            anteriorUtc: null,
          },
        }),
      ]);
    });

    it("un aviso que no sale al reasignar deja el pendiente y el cambio hecho", async () => {
      h.aviso = { estado: "omitido", envioId: "env_1", motivo: "plantilla_no_lista" };
      h.citaDespues = citaDe({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez", activo: true } });

      const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez", aviso: "crm" });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ aviso: { estado: "omitido" }, pendienteId: "pd_1" });
      expect(h.llamadas).toContain("reasignar");
    });

    it("sin pedir aviso, ni avisa ni crea pendiente", async () => {
      const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez" });

      expect(respuesta.body).toMatchObject({ ok: true, pendienteId: null });
      expect(respuesta.body).not.toHaveProperty("aviso");
      expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
    });

    it("un destino ocupado no avisa: el cambio no se hizo", async () => {
      h.reasignar = async () => {
        throw new BookingError("slot_taken", "Ese profesional o ese consultorio ya no está libre a esa hora.");
      };

      const respuesta = await patch({ action: "reassign", profesionalId: "pr_gomez", aviso: "crm" });

      expect(respuesta.status).toBe(409);
      expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
      expect(h.pendientes).toEqual([]);
    });
  });

  describe("con la bandera encendida y el interruptor apagado (modo de hoy)", () => {
    beforeEach(() => {
      h.modo = false;
    });

    it("notificar: true es lo de siempre: avisa, y el aviso que no sale NO crea pendiente ni agrega llaves", async () => {
      h.aviso = { estado: "omitido", envioId: "env_1" };

      const respuesta = await patch({ action: "cancel", notificar: true });

      expect(respuesta.body).toEqual({ ok: true, aviso: { estado: "omitido", envioId: "env_1" } });
      expect(h.pendientes).toEqual([]);
    });

    it("aviso se ignora: ni avisa ni crea pendiente, y la respuesta es la de hoy", async () => {
      const recepcion = await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", aviso: "recepcion" });

      expect(recepcion.body).toEqual({ ok: true, label: "martes, 10:00" });
      expect(h.llamadas.filter((l) => l.startsWith("avisar"))).toEqual([]);
      expect(h.pendientes).toEqual([]);
    });
  });

  describe("con la bandera apagada", () => {
    beforeEach(() => {
      h.bandera = false;
    });

    it("la respuesta de cancelar y mover es la de hoy, sin pendienteId, y un aviso que no sale no crea nada", async () => {
      h.aviso = { estado: "omitido", envioId: null };

      const cancelar = await patch({ action: "cancel", notificar: true });
      const mover = await patch({ action: "reschedule", startUtc: "2026-12-22T15:00:00Z", notificar: true });

      expect(cancelar.body).toEqual({ ok: true, aviso: { estado: "omitido", envioId: null } });
      expect(mover.body).toEqual({ ok: true, label: "martes, 10:00", aviso: { estado: "omitido", envioId: null } });
      expect(h.pendientes).toEqual([]);
    });

    it("aviso: \"recepcion\" se ignora", async () => {
      const respuesta = await patch({ action: "cancel", aviso: "recepcion" });

      expect(respuesta.body).toEqual({ ok: true });
      expect(h.pendientes).toEqual([]);
    });
  });
});
