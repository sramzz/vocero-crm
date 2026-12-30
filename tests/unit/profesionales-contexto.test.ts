import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfesionalDto, ServicioDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T36 — Lo que el cerebro lee del catálogo: las agendas (profesionales
 * activos), los servicios activos y el habitual del contacto (contrato § 1.1).
 * La base es de mentira (regla 4); banderas y modo, simulados (regla 5).
 */

const h = vi.hoisted(() => ({
  modo: true,
  profesionales: [] as unknown[],
  servicios: [] as unknown[],
  pidioInactivos: [] as boolean[],
  /** 077 — lo que `getOffers` devuelve, si falla, y cuántas veces se pidió. */
  ofertas: [] as unknown[],
  ofertaFalla: false,
  pidioOfertas: 0,
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => true,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return {
    ...original,
    getSettings: async () => ({ ...original.DEFAULT_CALENDAR_SETTINGS, timezone: "America/Bogota" }),
  };
});
vi.mock("@/server/recordatorios/estado", () => ({
  recordatoriosEnviadosParaBot: async () => [],
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({
  modoProfesional: async () => h.modo,
}));
vi.mock("@/server/agenda/profesionales/profesionales", () => ({
  listarProfesionales: async (_org: string, o: { incluirInactivos: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivos);
    return h.profesionales;
  },
}));
vi.mock("@/server/agenda/profesionales/servicios", () => ({
  listarServicios: async (_org: string, o: { incluirInactivos: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivos);
    return h.servicios;
  },
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => {
    h.pidioOfertas++;
    if (h.ofertaFalla) throw new Error("sin base");
    return h.ofertas;
  },
}));

import { catalogoParaCerebro, descripcionDeAgenda, ofertaVigenteDe } from "@/server/agenda/profesionales/contexto";
import { citasEnContexto, citasParaContexto, type FilaCita } from "@/server/agenda/context";

const doctor = (id: string, nombre: string, esp: string[], sedes: string[]): ProfesionalDto => ({
  id, nombre, orden: 0, activo: true, solicitudPendiente: false, cuenta: null,
  especialidades: esp.map((n) => ({ id: `esp_${n}`, nombre: n, orden: 0, peso: 1 })),
  serviciosExcluidos: [],
  sedes: sedes.map((n) => ({ id: `sede_${n}`, nombre: n })),
});
const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  falsa.reset();
  h.modo = true;
  h.profesionales = [];
  h.servicios = [];
  h.pidioInactivos = [];
});

describe("descripcionDeAgenda", () => {
  it("075 N1 la descripción de la agenda lleva especialidades y sedes", () => {
    expect(descripcionDeAgenda(["Endodoncia", "Diseño de sonrisa"], ["Poblado"])).toBe(
      "Endodoncia, Diseño de sonrisa · Poblado"
    );
    expect(descripcionDeAgenda(["Odontología general"], ["Poblado", "Laureles"])).toBe(
      "Odontología general · Poblado, Laureles"
    );
  });

  it("sin especialidades ni sedes es una cadena vacía, nunca null", () => {
    expect(descripcionDeAgenda([], [])).toBe("");
  });

  it("solo especialidades: sin el separador; solo sedes: el separador por delante", () => {
    expect(descripcionDeAgenda(["Endodoncia"], [])).toBe("Endodoncia");
    expect(descripcionDeAgenda([], ["Poblado"])).toBe("· Poblado");
  });
});

describe("catalogoParaCerebro", () => {
  it("con el modo apagado es null y ni se toca el catálogo", async () => {
    h.modo = false;
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", [], [])];
    expect(await catalogoParaCerebro("org_1", "ct_1")).toBeNull();
    expect(h.pidioInactivos).toEqual([]);
    expect(falsa.escrituras).toEqual([]);
  });

  it("pide solo los activos, de los dos catálogos", async () => {
    await catalogoParaCerebro("org_1", "ct_1");
    expect(h.pidioInactivos).toEqual([false, false]);
  });

  it("agendas: id, nombre y descripción de cada profesional, en el orden recibido", async () => {
    h.profesionales = [
      doctor("pr_a", "Dra. Ruiz", ["Odontología general", "Diseño de sonrisa"], ["Poblado"]),
      doctor("pr_b", "Dr. Gómez", [], []),
    ];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.agendas).toEqual([
      { id: "pr_a", name: "Dra. Ruiz", description: "Odontología general, Diseño de sonrisa · Poblado" },
      { id: "pr_b", name: "Dr. Gómez", description: "" },
    ]);
  });

  it("servicios: las llaves del contrato; bookable viene de agendablePorAgente y default de predeterminado", async () => {
    h.servicios = [
      servicio("sv_v", { nombre: "Valoración", descripcion: "Primera visita.", duracionMinutos: 30, predeterminado: true }),
      servicio("sv_e", { nombre: "Endodoncia", descripcion: null, duracionMinutos: 90, agendablePorAgente: false }),
      servicio("sv_x", { nombre: "Limpieza", descripcion: "   " }),
    ];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.servicios).toEqual([
      { id: "sv_v", name: "Valoración", description: "Primera visita.", durationMinutes: 30, bookable: true, default: true, especialidad: null },
      { id: "sv_e", name: "Endodoncia", description: null, durationMinutes: 90, bookable: false, default: false, especialidad: null },
      { id: "sv_x", name: "Limpieza", description: null, durationMinutes: 30, bookable: true, default: false, especialidad: null },
    ]);
  });

  it("077 A1 cada servicio dice su especialidad, o null", async () => {
    h.servicios = [
      servicio("sv_v"),
      servicio("sv_d", { especialidad: { id: "esp_s", nombre: "Diseño de sonrisa" } }),
    ];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.servicios[0]).toHaveProperty("especialidad", null);
    expect(r?.servicios[1]?.especialidad).toEqual({ id: "esp_s", name: "Diseño de sonrisa" });
  });

  it("agendaHabitual: el profesional que atendió al contacto, solo id y nombre", async () => {
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", [], []), doctor("pr_b", "Dr. Gómez", [], [])];
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_a" }]);
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(r?.agendaHabitual).toEqual({ id: "pr_a", name: "Dra. Ruiz" });
  });

  it("agendaHabitual es null sin habitual y también si el habitual ya no está entre los activos", async () => {
    h.profesionales = [doctor("pr_b", "Dr. Gómez", [], [])];
    falsa.con(schema.contact, [{ profesionalHabitualId: null }]);
    expect((await catalogoParaCerebro("org_1", "ct_1"))?.agendaHabitual).toBeNull();

    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_dado_de_baja" }]);
    expect((await catalogoParaCerebro("org_1", "ct_1"))?.agendaHabitual).toBeNull();

    falsa.con(schema.contact, []);
    expect((await catalogoParaCerebro("org_1", "ct_inexistente"))?.agendaHabitual).toBeNull();
  });

  it("sin catálogo cargado sigue siendo un objeto con listas vacías (no null): el modo está encendido", async () => {
    expect(await catalogoParaCerebro("org_1", "ct_1")).toEqual({ agendas: [], servicios: [], agendaHabitual: null });
  });
});

/* -------- T36b: el bloque `booking` del contexto -------- */

const TZ = "America/Bogota";
// Lunes 21 dic 2026, 09:00 en Bogotá.
const AHORA = new Date("2026-12-21T14:00:00.000Z");
const MARTES_10 = new Date("2026-12-22T15:00:00.000Z");

function cita(extra: Partial<FilaCita> = {}): FilaCita {
  return {
    id: "bk_1", kind: "session", status: "agendada", isTest: false, scheduledAt: MARTES_10,
    durationMinutes: 30, meetingLink: null, linkPending: false,
    updatedAt: new Date("2026-12-20T12:00:00.000Z"), sedeNombre: "Poblado",
    ...extra,
  };
}
const conDoctor = {
  profesional: { id: "pr_a", nombre: "Dra. Ruiz" },
  servicio: { id: "sv_v", nombre: "Valoración" },
  lugar: { nombre: "Poblado", direccion: "Cra 43A # 1-50", mapsUrl: "https://maps.app.goo.gl/x" },
};

// 077 — Una hora ofrecida que aún no pasó, y una que sí (respecto de AHORA).
const FUTURA = "2026-12-22T15:00:00.000Z";
const PASADA = "2026-12-01T15:00:00.000Z";

describe("ofertaVigenteDe", () => {
  const diseno = {
    id: "sv_d", name: "Diseño", description: null, durationMinutes: 60, bookable: true, default: false,
    especialidad: null,
  };

  it("077 A2 ofertaVigenteDe: el servicio de las horas ofrecidas", () => {
    expect(ofertaVigenteDe([{ startUtc: FUTURA, servicioId: "sv_d" }], [diseno], AHORA)).toEqual({
      servicio: { id: "sv_d", name: "Diseño", durationMinutes: 60 },
    });
    // Que una hora ya haya pasado no esconde las que siguen en pie.
    expect(
      ofertaVigenteDe(
        [{ startUtc: PASADA, servicioId: "sv_d" }, { startUtc: FUTURA, servicioId: "sv_d" }], [diseno], AHORA
      )
    ).toEqual({ servicio: { id: "sv_d", name: "Diseño", durationMinutes: 60 } });
  });

  it("077 A2 ofertaVigenteDe: null sin horas, sin servicio, con el servicio inactivo o con horas pasadas", () => {
    expect(ofertaVigenteDe([], [diseno], AHORA)).toBeNull();
    expect(ofertaVigenteDe([{ startUtc: FUTURA }], [diseno], AHORA)).toBeNull();
    expect(ofertaVigenteDe([{ startUtc: FUTURA, servicioId: null }], [diseno], AHORA)).toBeNull();
    // `servicios` solo trae los activos: uno que no está es uno que el CRM rechazaría.
    expect(ofertaVigenteDe([{ startUtc: FUTURA, servicioId: "sv_x" }], [diseno], AHORA)).toBeNull();
    expect(ofertaVigenteDe([{ startUtc: PASADA, servicioId: "sv_d" }], [diseno], AHORA)).toBeNull();
  });
});

describe("citasEnContexto con recursos", () => {
  it("075 N3 con conRecursos cada cita vigente trae agenda, servicio y lugar", () => {
    const r = citasEnContexto([cita(conDoctor)], TZ, AHORA, true);
    expect(r.next).toMatchObject({
      agenda: { id: "pr_a", name: "Dra. Ruiz" },
      servicio: { id: "sv_v", name: "Valoración" },
      lugar: { name: "Poblado", address: "Cra 43A # 1-50", mapsUrl: "https://maps.app.goo.gl/x" },
    });
  });

  it("la que ya empezó (unresolved) también las trae", () => {
    const ayer = cita({ ...conDoctor, scheduledAt: new Date("2026-12-21T13:00:00.000Z") });
    const r = citasEnContexto([ayer], TZ, AHORA, true);
    expect(r.unresolved).toMatchObject({ agenda: { id: "pr_a", name: "Dra. Ruiz" } });
  });

  it("una cita sin profesional (de antes de la feature) trae las tres llaves en null, y `sede` sigue como texto", () => {
    const r = citasEnContexto([cita({ profesional: null, servicio: null, lugar: null })], TZ, AHORA, true);
    expect(r.next).toMatchObject({ agenda: null, servicio: null, lugar: null, sede: "Poblado" });
    // También si el dato viene sin las llaves (una fila armada a mano).
    expect(citasEnContexto([cita()], TZ, AHORA, true).next).toMatchObject({ agenda: null, servicio: null, lugar: null });
  });

  it("sin profesional, el lugar es null aunque la fila traiga sede: el contrato ata las tres llaves al profesional", () => {
    const r = citasEnContexto([cita({ profesional: null, lugar: conDoctor.lugar })], TZ, AHORA, true);
    expect(r.next).toMatchObject({ agenda: null, servicio: null, lugar: null });
  });

  it("dirección y Maps pueden ser null", () => {
    const r = citasEnContexto(
      [cita({ ...conDoctor, lugar: { nombre: "Poblado", direccion: null, mapsUrl: null } })], TZ, AHORA, true
    );
    expect(r.next?.lugar).toEqual({ name: "Poblado", address: null, mapsUrl: null });
  });

  it("la cerrada no trae las llaves nuevas", () => {
    const cerrada = cita({ ...conDoctor, status: "cancelada", updatedAt: AHORA });
    const r = citasEnContexto([cerrada], TZ, AHORA, true);
    expect(r.lastClosed).not.toHaveProperty("agenda");
    expect(r.lastClosed).not.toHaveProperty("servicio");
    expect(r.lastClosed).not.toHaveProperty("lugar");
  });

  it("R3 sin conRecursos las llaves NO existen, aunque la fila las traiga", () => {
    const r = citasEnContexto([cita(conDoctor)], TZ, AHORA);
    expect(Object.keys(r.next!).sort()).toEqual(
      ["endUtc", "id", "label", "linkPending", "meetingLink", "sede", "startUtc", "status"]
    );
    expect(Object.keys(citasEnContexto([cita(conDoctor)], TZ, AHORA, false).next!).sort()).toEqual(
      Object.keys(r.next!).sort()
    );
  });
});

/** La fila tal como la devuelve la base: planas, con los nombres de las columnas. */
const filaDeBase = (extra: Record<string, unknown> = {}) => ({
  id: "bk_1", kind: "session", status: "agendada", isTest: false, scheduledAt: MARTES_10,
  durationMinutes: 30, meetingLink: null, linkPending: false,
  updatedAt: new Date("2026-12-20T12:00:00.000Z"), sedeNombre: "Poblado",
  profesionalId: "pr_a", profesionalNombre: "Dra. Ruiz", servicioId: "sv_v", servicioNombre: "Valoración",
  sedeDireccion: "Cra 43A # 1-50", sedeMapsUrl: "https://maps.app.goo.gl/x",
  ...extra,
});

describe("citasParaContexto con el catálogo", () => {
  beforeEach(() => {
    vi.stubEnv("AGENDA", "on");
    h.ofertas = [];
    h.ofertaFalla = false;
    h.pidioOfertas = 0;
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", ["Odontología general"], ["Poblado"])];
    h.servicios = [servicio("sv_v", { nombre: "Valoración", predeterminado: true })];
    falsa.con(schema.booking, [filaDeBase()]);
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_a" }]);
  });

  it("075 N1 con el modo encendido, booking trae agendas, servicios y agendaHabitual", async () => {
    const r = await citasParaContexto("org_1", "ct_1", AHORA);
    expect(r).toMatchObject({
      timezone: TZ,
      agendas: [{ id: "pr_a", name: "Dra. Ruiz", description: "Odontología general · Poblado" }],
      servicios: [{ id: "sv_v", name: "Valoración", bookable: true, default: true }],
      agendaHabitual: { id: "pr_a", name: "Dra. Ruiz" },
    });
    expect(r?.next).toMatchObject({
      id: "bk_1",
      agenda: { id: "pr_a", name: "Dra. Ruiz" },
      servicio: { id: "sv_v", name: "Valoración" },
      lugar: { name: "Poblado", address: "Cra 43A # 1-50", mapsUrl: "https://maps.app.goo.gl/x" },
      sede: "Poblado",
    });
  });

  it("una cita de antes de la feature (sin profesional en la base) sale con agenda, servicio y lugar en null", async () => {
    falsa.con(schema.booking, [filaDeBase({
      profesionalId: null, profesionalNombre: null, servicioId: null, servicioNombre: null,
    })]);
    const r = await citasParaContexto("org_1", "ct_1", AHORA);
    expect(r?.next).toMatchObject({ agenda: null, servicio: null, lugar: null, sede: "Poblado" });
  });

  it("R3 con el modo apagado el bloque es EXACTAMENTE el de hoy: ni una llave nueva, ni null", async () => {
    h.modo = false;
    const r = await citasParaContexto("org_1", "ct_1", AHORA);
    expect(Object.keys(r!).sort()).toEqual(["lastClosed", "next", "timezone", "unresolved"]);
    expect(r?.next).toEqual({
      id: "bk_1",
      status: "agendada",
      startUtc: "2026-12-22T15:00:00.000Z",
      endUtc: "2026-12-22T15:30:00.000Z",
      label: "mañana martes, 22 de diciembre, 10:00",
      meetingLink: null,
      linkPending: false,
      sede: "Poblado",
      recordatoriosEnviados: [],
    });
    expect(h.pidioInactivos).toEqual([]);
  });

  it("si el catálogo no se puede leer, el bloque sigue sin las llaves nuevas: callar la agenda sería peor", async () => {
    h.profesionales = null as unknown as unknown[];
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await citasParaContexto("org_1", "ct_1", AHORA);
    expect(r).not.toBeNull();
    expect(r?.next?.id).toBe("bk_1");
    expect(Object.keys(r!).sort()).toEqual(["lastClosed", "next", "timezone", "unresolved"]);
    expect(r?.next).not.toHaveProperty("agenda");
    expect(consola).toHaveBeenCalled();
    consola.mockRestore();
  });

  it("077 A2 el contexto trae ofertaVigente cuando recibe la conversación", async () => {
    h.ofertas = [{ startUtc: FUTURA, label: "x", servicioId: "sv_v" }];
    const r = await citasParaContexto("org_1", "ct_1", AHORA, "cv_1");
    expect(r?.ofertaVigente).toEqual({ servicio: { id: "sv_v", name: "Valoración", durationMinutes: 30 } });

    h.ofertas = [];
    const sinOferta = await citasParaContexto("org_1", "ct_1", AHORA, "cv_1");
    expect(sinOferta).toHaveProperty("ofertaVigente", null);
  });

  it("077 A2 sin conversación, o si la oferta no se puede leer, la llave falta", async () => {
    expect(await citasParaContexto("org_1", "ct_1", AHORA)).not.toHaveProperty("ofertaVigente");
    expect(h.pidioOfertas).toBe(0);

    h.ofertaFalla = true;
    const consola = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await citasParaContexto("org_1", "ct_1", AHORA, "cv_1");
    expect(r).not.toHaveProperty("ofertaVigente");
    // El resto del bloque sigue: callar las citas sería peor.
    expect(r?.next?.id).toBe("bk_1");
    expect(r?.servicios).toHaveLength(1);
    expect(consola).toHaveBeenCalled();
    consola.mockRestore();
  });

  it("077 A5 con el modo apagado no hay ofertaVigente ni se lee la oferta", async () => {
    h.modo = false;
    h.ofertas = [{ startUtc: FUTURA, label: "x", servicioId: "sv_v" }];
    const r = await citasParaContexto("org_1", "ct_1", AHORA, "cv_1");
    expect(Object.keys(r!).sort()).toEqual(["lastClosed", "next", "timezone", "unresolved"]);
    expect(h.pidioOfertas).toBe(0);
  });

  it("la ruta del contexto devuelve `booking` entero, sin quitarle nada", () => {
    const fuente = readFileSync("src/app/api/bot/context/route.ts", "utf8");
    expect(fuente).toMatch(/\.\.\.\(booking \? \{ booking \} : \{\}\)/);
  });
});

describe("el OpenAPI describe lo que devuelve el contexto", () => {
  type Esquemas = Record<string, { properties: Record<string, unknown> }>;
  const esquemas = (JSON.parse(readFileSync("docs/openapi.json", "utf8")) as { components: { schemas: Esquemas } })
    .components.schemas;
  const llaves = (nombre: string) => Object.keys(esquemas[nombre]!.properties).sort();

  it("AgendaEnContexto y ServicioEnContexto tienen las llaves que arma catalogoParaCerebro", async () => {
    h.profesionales = [doctor("pr_a", "Dra. Ruiz", ["Odontología general"], ["Poblado"])];
    h.servicios = [servicio("sv_v", { predeterminado: true })];
    const r = await catalogoParaCerebro("org_1", "ct_1");
    expect(Object.keys(r!.agendas[0]!).sort()).toEqual(llaves("AgendaEnContexto"));
    expect(Object.keys(r!.servicios[0]!).sort()).toEqual(llaves("ServicioEnContexto"));
  });

  it("077 A1 A2 el OpenAPI declara especialidad y ofertaVigente", () => {
    expect(esquemas.ServicioEnContexto!.properties).toHaveProperty("especialidad");
    const booking = esquemas.Contexto!.properties.booking as {
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(booking.properties).toHaveProperty("ofertaVigente");
    // Falta con el modo apagado: nunca es obligatoria.
    expect(booking.required ?? []).not.toContain("ofertaVigente");
  });

  it("booking declara agendas, servicios y agendaHabitual; la cita, agenda, servicio y lugar", () => {
    const booking = (esquemas.Contexto!.properties.booking as { properties: Record<string, unknown> }).properties;
    for (const llave of ["agendas", "servicios", "agendaHabitual", "next", "unresolved"]) {
      expect(booking, llave).toHaveProperty(llave);
    }
    for (const llave of ["agenda", "servicio", "lugar", "sede", "recordatoriosEnviados"]) {
      expect(esquemas.CitaEnContexto!.properties, llave).toHaveProperty(llave);
    }
  });
});
