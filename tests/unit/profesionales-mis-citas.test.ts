import { drizzle } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";

/**
 * 075 · T51 — «Mis citas»: lo que la cuenta del doctor (rol `profesional`)
 * recibe de la API de citas.
 *
 * Las lecturas se prueban con las funciones y las rutas REALES; solo la base se
 * simula: `getDb` es el constructor de Drizzle de verdad y, al ejecutar, devuelve
 * las filas de la prueba (`h.filas`). Que Postgres filtre las citas de otro
 * doctor lo prueba el guion `e2e-profesionales-cuenta` (sección `api`); aquí se
 * fija lo que el servidor le entrega a quien SÍ lee una cita.
 */

const h = vi.hoisted(() => ({
  sesion: null as unknown as SessionContext,
  /** Lo que devuelve la consulta de citas: las filas ya unidas (la forma de `Row`). */
  filas: [] as unknown[],
  /** Las sedes donde el actor gestiona (`agenda.operar`): el rol nunca debe heredarlas a la cita. */
  gestionables: [] as "todas" | string[],
  /** El perfil de profesional vinculado a la cuenta (T51c). */
  perfil: null as { id: string; nombre: string } | null,
  /** Lo que `puedeOperarCita` contesta (llevar el chat). */
  opera: false,
  llamadas: [] as string[],
  /** La bandera `PROFESIONALES`. */
  bandera: true,
}));

vi.mock("@/lib/auth/session", () => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!h.sesion) throw new UnauthorizedError("sin sesión");
      return h.sesion;
    },
    getSessionOrNull: async () => h.sesion,
  };
});
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const compilador = drizzle.mock({ schema });
  type Cadena = Record<string, (...args: unknown[]) => unknown>;
  // Cada paso del constructor real sigue siendo el real; solo al esperar el
  // resultado (`then`) se contestan las filas de la prueba.
  const envolver = (objetivo: Cadena): Cadena =>
    new Proxy(objetivo, {
      get(o, propiedad, receptor) {
        if (propiedad === "then" && typeof o.execute === "function") {
          return (resuelve: (v: unknown[]) => unknown, rechaza?: (e: unknown) => unknown) =>
            Promise.resolve(h.filas).then(resuelve, rechaza);
        }
        const valor = Reflect.get(o, propiedad, receptor);
        if (typeof valor !== "function") return valor;
        return (...args: unknown[]) => {
          const salida = valor.apply(receptor, args);
          if (salida === receptor || salida === o) return receptor;
          if (salida && typeof salida === "object" && ("where" in salida || "from" in salida)) {
            return envolver(salida as Cadena);
          }
          return salida;
        };
      },
    });
  return {
    schema,
    getDb: () => ({
      select: (...args: unknown[]) => envolver((compilador.select as unknown as (...a: unknown[]) => Cadena)(...args)),
    }),
  };
});
vi.mock("@/server/agenda/sede", () => ({
  sedesActivas: async () => [{ id: "sd_poblado", nombre: "Poblado" }, { id: "sd_laureles", nombre: "Laureles" }],
}));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Bogota" }) }));
vi.mock("@/server/agenda/acceso", () => ({
  filtroCitasDelActor: async () => undefined,
  sedesGestionables: async () => h.gestionables,
  puedeOperarCita: async () => h.opera,
  gestionaCitaSinChat: () => false,
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  perfilDelActor: async () => h.perfil,
  sedesDondeAgenda: async () => [],
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => true }));
vi.mock("@/server/recordatorios/estado", () => ({
  enviosDeCita: async () => {
    h.llamadas.push("envios");
    return { recordatoriosActivos: true, envios: [{ id: "env_1", tipo: "recordatorio", destino: "5730012345678" }] };
  },
}));
vi.mock("@/server/recordatorios/avisos", () => ({
  avisarCambioDeCita: async () => ({ estado: "enviado" }),
  disponibilidadDeAvisos: async () => {
    h.llamadas.push("avisos");
    return { cancelacion: { disponible: true }, reprogramacion: { disponible: true } };
  },
}));
vi.mock("@/server/agenda/service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/service")>();
  const hecho = (nombre: string) => async () => {
    h.llamadas.push(nombre);
    return { label: "lunes 10:00", anteriorUtc: "2026-12-21T15:00:00.000Z" };
  };
  return {
    ...real,
    markBookingStatus: hecho("estado"),
    cancelBooking: hecho("cancelar"),
    rescheduleBooking: hecho("mover"),
  };
});
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));

const { listBookings, getBookingById, listBookingsInRange, citaParaElRol } = await import("@/server/agenda/queries");
const rutaCita = await import("@/app/api/bookings/[id]/route");
const rutaCitas = await import("@/app/api/bookings/route");
const rutaMiPerfil = await import("@/app/api/agenda/mi-perfil/route");

function actor(role: string): SessionContext {
  const politica = politicaDelRol(role);
  if (!politica) throw new Error(`rol sin política: ${role}`);
  return { userId: `usr_${role}`, memberId: `mem_${role}`, organizationId: "org_a", role, politica };
}

const PACIENTE_TEL = "573001234567";

/**
 * Una fila de la consulta con TODO lo que un operador vería: el hilo, el envío
 * del enlace, el estado de Google y el permiso de gestionar el enlace.
 */
function fila(parcial: { booking?: Record<string, unknown>; contactName?: string | null } & Record<string, unknown> = {}) {
  const { booking: sobre, contactName, ...resto } = parcial;
  return {
    booking: {
      id: "bk_1",
      organizationId: "org_a",
      kind: "session",
      status: "agendada",
      source: "manual",
      scheduledAt: new Date("2026-12-21T15:00:00.000Z"),
      durationMinutes: 30,
      contactId: "ct_1",
      conversationId: "cv_ajena",
      sedeId: "sd_poblado",
      connector: "google",
      meetingLink: "https://meet.example/abc",
      linkPending: true,
      linkNeedsDelivery: true,
      incluyeGoogleMeet: true,
      titulo: null,
      ubicacion: "Cra 43A #1-50",
      calendarSyncPending: true,
      limpiezaMinutos: 5,
      isTest: false,
      notes: "Trae radiografías",
      ...sobre,
    },
    contactId: "ct_1",
    contactName: contactName === undefined ? "Ana Pérez" : contactName,
    sede: { id: "sd_poblado", nombre: "Poblado" },
    profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz", activo: true },
    sala: { id: "sa_c1", nombre: "Consultorio 1" },
    servicio: { id: "sv_val", nombre: "Valoración" },
    envio: { id: "msg_1", status: "sent", author: "Operadora Laura" },
    channel: "whatsapp",
    estadoGoogle: "disconnected",
    puedeGestionar: true,
    ...resto,
  };
}

/** La cita de la fila de arriba como la ve la cuenta del doctor: el objeto ENTERO. */
const CITA_DEL_ROL = {
  id: "bk_1",
  kind: "session",
  status: "agendada",
  source: "manual",
  scheduledAtUtc: "2026-12-21T15:00:00.000Z",
  durationMinutes: 30,
  date: "21 dic 2026",
  time: "10:00",
  weekday: "lunes",
  contact: { id: "ct_1", name: "Ana Pérez" },
  conversationId: null,
  connector: null,
  meetingLink: "https://meet.example/abc",
  linkPending: false,
  incluyeGoogleMeet: null,
  titulo: null,
  ubicacion: null,
  calendarSyncPending: false,
  sede: { id: "sd_poblado", nombre: "Poblado" },
  tituloMostrado: "Valoración — Ana Pérez · Dra. Ruiz · Consultorio 1 · Poblado",
  sedeEnTitulo: "Poblado",
  variasSedes: true,
  profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz", activo: true },
  sala: { id: "sa_c1", nombre: "Consultorio 1" },
  servicio: { id: "sv_val", nombre: "Valoración" },
  limpiezaMinutos: 5,
  puedoGestionar: false,
  linkDelivery: null,
  reconnectGoogle: false,
  canManageLink: false,
  isTest: false,
  notes: "Trae radiografías",
};

beforeEach(() => {
  h.sesion = actor("profesional");
  h.filas = [fila()];
  h.gestionables = [];
  h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
  h.opera = false;
  h.llamadas = [];
  h.bandera = true;
});

const RANGO = { from: "2026-12-21", to: "2026-12-27" };

describe("075 P2 la forma de la cita para la cuenta del doctor", () => {
  it("075 P2 la cita del rol no trae teléfono ni conversación", async () => {
    h.gestionables = ["sd_poblado"]; // aunque «gestionara» la sede, la cita no lo dice

    const [lista] = await listBookings("org_a", h.sesion);
    const detalle = await getBookingById("org_a", "bk_1", h.sesion);
    const { bookings } = await listBookingsInRange("org_a", RANGO, h.sesion);

    // El objeto ENTERO: una llave nueva en `BookingListItem` rompe esta prueba.
    expect(lista).toEqual(CITA_DEL_ROL);
    expect(detalle).toEqual(CITA_DEL_ROL);
    expect(bookings).toEqual([CITA_DEL_ROL]);
    expect(Object.keys(lista!).sort()).toEqual(Object.keys(CITA_DEL_ROL).sort());
    expect(JSON.stringify([lista, detalle, bookings])).not.toMatch(/cv_|msg_|Operadora/);
  });

  it("el mismo registro, leído por el propietario, SÍ trae lo que al rol se le quita (control)", async () => {
    h.sesion = actor("owner");
    h.gestionables = "todas";

    const [lista] = await listBookings("org_a", h.sesion);

    expect(lista).toMatchObject({
      conversationId: "cv_ajena",
      connector: "google",
      linkPending: true,
      linkNeedsDelivery: true,
      calendarSyncPending: true,
      ubicacion: "Cra 43A #1-50",
      canManageLink: true,
      puedoGestionar: true,
      reconnectGoogle: true,
      linkDelivery: { messageId: "msg_1", author: "Operadora Laura", status: "sent" },
    });
  });

  it("lo que mañana sume `BookingListItem` no llega al rol hasta que alguien lo permita", () => {
    const completa = { ...CITA_DEL_ROL, llaveNueva: "dato de otro" } as never;

    expect(citaParaElRol(completa)).toEqual(CITA_DEL_ROL);
    expect("llaveNueva" in citaParaElRol(completa)).toBe(false);
  });

  it("`contact` es solo { id, name }", async () => {
    h.filas = [fila({ contactName: "Ana Pérez" })];

    const [cita] = await listBookings("org_a", h.sesion);

    expect(Object.keys(cita!.contact!).sort()).toEqual(["id", "name"]);
  });

  it("un contacto sin nombre de perfil queda con su teléfono de nombre: al rol se le dice «Paciente sin nombre», también en el título", async () => {
    h.filas = [fila({ contactName: PACIENTE_TEL })];

    const [cita] = await listBookings("org_a", h.sesion);

    expect(cita!.contact).toEqual({ id: "ct_1", name: "Paciente sin nombre" });
    expect(cita!.tituloMostrado).toBe("Valoración — Paciente sin nombre · Dra. Ruiz · Consultorio 1 · Poblado");
    expect(JSON.stringify(cita)).not.toContain("5730012");
  });

  it("el propietario sigue viendo el nombre tal cual (control del caso anterior)", async () => {
    h.sesion = actor("owner");
    h.filas = [fila({ contactName: PACIENTE_TEL })];

    const [cita] = await listBookings("org_a", h.sesion);

    expect(cita!.contact!.name).toBe(PACIENTE_TEL);
  });

  it("un teléfono escrito en la nota o en el título de la cita se tapa; una fecha o una hora no", async () => {
    h.filas = [
      fila({
        booking: {
          notes: "Llamar al +57 300 123 4567 si se retrasa. Traer radiografía del 2026-12-01 a las 10:30",
          titulo: "Valoración (WhatsApp 573001234567)",
        },
      }),
    ];

    const [cita] = await listBookings("org_a", h.sesion);

    expect(cita!.notes).toBe("Llamar al (teléfono oculto) si se retrasa. Traer radiografía del 2026-12-01 a las 10:30");
    expect(cita!.titulo).toBe("Valoración (WhatsApp (teléfono oculto))");
    expect(cita!.tituloMostrado).toBe("Valoración (WhatsApp (teléfono oculto)) · Dra. Ruiz · Consultorio 1 · Poblado");
  });

  it("una nota que no es un teléfono, o falta, queda como está", async () => {
    h.filas = [fila({ booking: { notes: null } }), fila({ booking: { id: "bk_2", notes: "Sala 3, piso 12, 2 radiografías" } })];

    const citas = await listBookings("org_a", h.sesion);

    expect(citas.map((c) => c.notes)).toEqual([null, "Sala 3, piso 12, 2 radiografías"]);
  });
});

describe("075 R7 el detalle de la cita para la cuenta del doctor", () => {
  const detalle = async () => {
    const respuesta = await rutaCita.GET(new Request("http://localhost/api/bookings/bk_1"), {
      params: Promise.resolve({ id: "bk_1" }),
    });
    return { status: respuesta.status, json: (await respuesta.json()) as { booking: Record<string, unknown> } };
  };

  it("075 R7 el detalle del rol va sin envíos ni avisos", async () => {
    const { status, json } = await detalle();

    expect(status).toBe(200);
    expect(json.booking).toEqual(CITA_DEL_ROL);
    for (const llave of ["envios", "avisos", "recordatoriosActivos"]) {
      expect(llave in json.booking).toBe(false);
    }
    // Ni siquiera se leyeron: lo que no se lee no se puede filtrar.
    expect(h.llamadas).toEqual([]);
  });

  it("el propietario recibe el detalle de siempre, con envíos y avisos (control)", async () => {
    h.sesion = actor("owner");

    const { json } = await detalle();

    expect(json.booking).toMatchObject({ recordatoriosActivos: true, conversationId: "cv_ajena" });
    expect(Object.keys(json.booking)).toEqual(expect.arrayContaining(["envios", "avisos", "recordatoriosActivos"]));
    expect(h.llamadas.sort()).toEqual(["avisos", "envios"]);
  });

  it("una cita que no es del doctor no se lee: 404 (la consulta no la devuelve)", async () => {
    h.filas = [];

    const { status, json } = await detalle();

    expect(status).toBe(404);
    expect(JSON.stringify(json)).not.toMatch(/Ana|cv_|Gómez/);
  });

  it("la lista del rol llega con las llaves de la cita del rol y nada más en cada elemento", async () => {
    const respuesta = await rutaCitas.GET(new Request("http://localhost/api/bookings"));
    const json = (await respuesta.json()) as { bookings: Record<string, unknown>[] };

    expect(respuesta.status).toBe(200);
    expect(json).toEqual({ bookings: [CITA_DEL_ROL] });
  });
});

describe("075 P2 la cuenta del doctor solo marca el resultado de lo suyo", () => {
  const patch = async (body: unknown) => {
    const respuesta = await rutaCita.PATCH(
      new Request("http://localhost/api/bookings/bk_1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: "bk_1" }) }
    );
    return { status: respuesta.status, json: (await respuesta.json()) as { error?: { code: string } } };
  };

  it("marca «Asistió» y «No asistió» en su cita", async () => {
    for (const status of ["realizada", "no_show"]) {
      h.llamadas = [];
      const r = await patch({ action: "status", status });
      expect(r.status).toBe(200);
      expect(h.llamadas).toEqual(["estado"]);
    }
  });

  it("075 P2 no marca una cita ajena: la que no lee es 404 y la que lee de otro doctor es 403", async () => {
    // No la lee (otro doctor, otra sede): la consulta no la devuelve.
    h.filas = [];
    const noLaLee = await patch({ action: "status", status: "realizada" });
    expect(noLaLee.status).toBe(404);

    // La lee, pero es de otro profesional (por ejemplo, si algún día el filtro se abre).
    h.filas = [fila({ profesional: { id: "pr_gomez", nombre: "Dr. Gómez", activo: true } })];
    const deOtro = await patch({ action: "status", status: "realizada" });
    expect(deOtro.status).toBe(403);

    expect(h.llamadas).toEqual([]);
  });

  it("075 P2 no puede mover ni cancelar ni reasignar ni tocar el enlace, ni siquiera su cita", async () => {
    for (const cuerpo of [
      { action: "cancel" },
      { action: "reschedule", startUtc: "2026-12-22T15:00:00Z" },
      { action: "reassign", profesionalId: "pr_gomez" },
      { action: "retry_link" },
      { action: "retry_sync" },
      { action: "send_link" },
    ]) {
      const r = await patch(cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(403);
      expect(r.json.error?.code).toBe("forbidden");
    }
    expect(h.llamadas).toEqual([]);
  });
});

describe("075 P1 GET /api/agenda/mi-perfil", () => {
  const miPerfil = async () => {
    const respuesta = await rutaMiPerfil.GET();
    return { status: respuesta.status, json: (await respuesta.json().catch(() => null)) as unknown };
  };

  it("dice quién es: solo id y nombre del profesional vinculado", async () => {
    // El perfil real trae más cosas (cuenta, contacto…): no salen.
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz", memberId: "mem_profesional" } as never;

    const { status, json } = await miPerfil();

    expect(status).toBe(200);
    expect(json).toEqual({ profesional: { id: "pr_ruiz", nombre: "Dra. Ruiz" } });
  });

  it("una cuenta sin vincular recibe { profesional: null }, no un error", async () => {
    h.perfil = null;

    const { status, json } = await miPerfil();

    expect(status).toBe(200);
    expect(json).toEqual({ profesional: null });
  });

  it("sin sesión es 401 y con la bandera apagada es 404 (la ruta no existe)", async () => {
    h.bandera = false;
    expect((await miPerfil()).status).toBe(404);

    h.bandera = true;
    h.sesion = null as never;
    expect((await miPerfil()).status).toBe(401);
  });
});
