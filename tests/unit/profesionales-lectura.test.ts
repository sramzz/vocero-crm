import { PgDialect } from "drizzle-orm/pg-core";
import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol, type Politica } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";

/**
 * 075 T39 — Quién lee y quién gestiona cada cita (plan § 7 «Lectura de citas»).
 *
 * Las condiciones de lectura son SQL: aquí se arman con el compilador real de
 * Drizzle (`drizzle.mock`) y se comparan ya traducidas a texto y parámetros.
 * Que Postgres las ejecute como se espera lo prueban los guiones en vivo
 * (`e2e-profesionales-gestion`, sección `permisos`). Lo que se fija aquí es la
 * decisión: quién recibe qué cláusula, y quién NO la recibe.
 */

const h = vi.hoisted(() => ({
  /** Lo que devuelve `sedesConCapacidad` (sin importar la capacidad). */
  sedes: [] as "todas" | string[],
  llamadasSedes: [] as string[],
  /** El perfil de profesional vinculado a la cuenta, si lo hay. */
  perfil: null as { id: string; nombre: string } | null,
  llamadasPerfil: 0,
  /** Con filas, `getDb` devuelve una base de mentira que captura el `where`. */
  conFilas: false,
  filas: [] as unknown[],
  consultas: [] as { donde: unknown }[],
  /** Con centinela, `filtroCitasDelActor` devuelve un texto reconocible y cuenta las llamadas. */
  centinela: false,
  llamadasFiltro: 0,
}));

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const compilador = drizzle.mock({ schema });
  const falsa = {
    select: () => {
      const consulta: { donde: unknown } = { donde: undefined };
      const cadena: Record<string, unknown> = {};
      for (const paso of ["from", "leftJoin", "innerJoin", "orderBy", "limit"]) cadena[paso] = () => cadena;
      cadena.where = (condicion: unknown) => {
        consulta.donde = condicion;
        return cadena;
      };
      cadena.then = (resuelve: (v: unknown[]) => unknown, rechaza?: (e: unknown) => unknown) => {
        h.consultas.push(consulta);
        return Promise.resolve(h.filas).then(resuelve, rechaza);
      };
      return cadena;
    },
  };
  return { schema, getDb: () => (h.conFilas ? falsa : compilador) };
});
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => [] }));
vi.mock("@/server/agenda/sede", () => ({ sedesActivas: async () => [{ id: "sede_poblado", nombre: "Poblado" }] }));
vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ({ timezone: "America/Bogota" }) }));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  sedesConCapacidad: async (_actor: unknown, capacidad: string) => {
    h.llamadasSedes.push(capacidad);
    return h.sedes;
  },
  perfilDelActor: async () => {
    h.llamadasPerfil += 1;
    return h.perfil;
  },
}));

const SENTINELA = "filtro_citas_del_actor";
vi.mock("@/server/agenda/acceso", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/agenda/acceso")>();
  return {
    ...real,
    filtroCitasDelActor: async (actor: SessionContext) => {
      h.llamadasFiltro += 1;
      return h.centinela ? sql.raw(SENTINELA) : real.filtroCitasDelActor(actor);
    },
  };
});

const { filtroCitasDelActor, filtroLecturaCitas } = await import("@/server/agenda/acceso");
const { listBookings, getBookingById, listBookingsInRange } = await import("@/server/agenda/queries");
const { puedeGestionarCitaEn } = await import("@/server/agenda/profesionales/acceso");
const { contactoLegible, conversacionLegible } = await import("@/server/agenda/acceso");

function actor(role: string, over: Partial<SessionContext> = {}): SessionContext {
  const politica = politicaDelRol(role);
  if (!politica) throw new Error(`rol sin política: ${role}`);
  return { userId: `usr_${role}`, memberId: `mem_${role}`, organizationId: "org_a", role, politica, ...over };
}

const dialecto = new PgDialect();
function compilado(condicion: SQL | undefined): { sql: string; params: unknown[] } {
  if (!condicion) throw new Error("se esperaba una condición SQL y llegó undefined");
  const { sql: texto, params } = dialecto.sqlToQuery(condicion);
  return { sql: texto, params };
}

const PROFESIONAL = '"booking"."profesional_id"';
const SEDE = '"booking"."sede_id"';

beforeEach(() => {
  h.sedes = [];
  h.llamadasSedes = [];
  h.perfil = null;
  h.llamadasPerfil = 0;
  h.conFilas = false;
  h.filas = [];
  h.consultas = [];
  h.centinela = false;
  h.llamadasFiltro = 0;
});

describe("filtroCitasDelActor — quién lee qué", () => {
  it("el propietario lee todo: sin filtro, y ni siquiera pregunta por sus sedes ni su perfil", async () => {
    h.sedes = "todas";
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    expect(await filtroCitasDelActor(actor("owner"))).toBeUndefined();
    expect(h.llamadasSedes).toEqual([]);
    expect(h.llamadasPerfil).toBe(0);
  });

  it("el administrador (lee toda la organización) tampoco lleva filtro", async () => {
    expect(await filtroCitasDelActor(actor("admin"))).toBeUndefined();
  });

  it("el operador sin perfil: exactamente el filtro de hoy, sin sede ni profesional", async () => {
    const operador = actor("member");
    const hoy = compilado(filtroLecturaCitas(operador));
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora).toEqual(hoy);
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).not.toContain(PROFESIONAL);
  });

  it("el operador no gana citas por sede aunque alguien le simule sedes: no tiene agenda.operar", async () => {
    h.sedes = ["sede_poblado"];
    const operador = actor("member");
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.params).not.toContain("sede_poblado");
  });

  it("el supervisor de Poblado: el filtro de hoy O las citas de Poblado, y de ninguna otra sede", async () => {
    h.sedes = ["sede_poblado"];
    const supervisor = actor("supervisor");
    const hoy = compilado(filtroLecturaCitas(supervisor));
    const ahora = compilado(await filtroCitasDelActor(supervisor));
    expect(ahora.sql).toContain(SEDE);
    expect(ahora.sql).toContain(" or ");
    expect(ahora.params).toContain("sede_poblado");
    expect(ahora.params).not.toContain("sede_laureles");
    expect(ahora.sql).not.toContain(PROFESIONAL);
    // Lo de hoy sigue dentro: la cláusula nueva se SUMA, no sustituye.
    expect(ahora.sql).toContain(hoy.sql);
    expect(h.llamadasSedes).toEqual(["agenda.operar"]);
  });

  it("el supervisor con dos sedes lee las dos", async () => {
    h.sedes = ["sede_poblado", "sede_laureles"];
    const ahora = compilado(await filtroCitasDelActor(actor("supervisor")));
    expect(ahora.params).toEqual(expect.arrayContaining(["sede_poblado", "sede_laureles"]));
  });

  it("el supervisor sin ninguna sede vinculada no gana nada (y no rompe con una lista vacía)", async () => {
    h.sedes = [];
    const supervisor = actor("supervisor");
    const ahora = compilado(await filtroCitasDelActor(supervisor));
    expect(ahora).toEqual(compilado(filtroLecturaCitas(supervisor)));
    expect(ahora.sql).not.toContain(SEDE);
  });

  it("la cuenta profesional con perfil lee las citas con SU profesional_id", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    const ahora = compilado(await filtroCitasDelActor(actor("profesional")));
    expect(ahora.sql).toContain(`${PROFESIONAL} = $`);
    expect(ahora.params).toContain("pr_ruiz");
    expect(ahora.params).not.toContain("pr_gomez");
    // No lee por sede ni por contacto: su único camino es el suyo.
    expect(ahora.sql).not.toContain(SEDE);
    // Sin `agenda.operar` en su política, ni siquiera se consultan sus sedes.
    expect(h.llamadasSedes).toEqual([]);
  });

  it("la cuenta profesional NO gana el filtro de contactos: su parte de «lo de hoy» es la de quien no ve nada", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    const profesional = actor("profesional");
    const hoy = compilado(filtroLecturaCitas(profesional));
    // Con política vacía, ningún contacto es visible: el ámbito evalúa a «false».
    expect(hoy.sql).toContain("false");
    expect(hoy.sql).not.toContain("true");
    const ahora = compilado(await filtroCitasDelActor(profesional));
    expect(ahora.sql).toContain(hoy.sql);
  });

  it("la cuenta profesional sin perfil (sin vincular o ya retirada) no lee ninguna cita", async () => {
    h.perfil = null;
    const profesional = actor("profesional");
    const ahora = compilado(await filtroCitasDelActor(profesional));
    expect(ahora).toEqual(compilado(filtroLecturaCitas(profesional)));
    expect(ahora.sql).not.toContain(PROFESIONAL);
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).toContain("false");
  });

  it("un operador vinculado a un perfil de profesional lee además las suyas", async () => {
    h.perfil = { id: "pr_gomez", nombre: "Dr. Gómez" };
    const operador = actor("member");
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora.sql).toContain(`${PROFESIONAL} = $`);
    expect(ahora.params).toContain("pr_gomez");
    expect(ahora.sql).toContain(compilado(filtroLecturaCitas(operador)).sql);
  });

  it("un supervisor que además es profesional suma sus sedes Y sus citas", async () => {
    h.sedes = ["sede_poblado"];
    h.perfil = { id: "pr_gomez", nombre: "Dr. Gómez" };
    const ahora = compilado(await filtroCitasDelActor(actor("supervisor")));
    expect(ahora.sql).toContain(SEDE);
    expect(ahora.sql).toContain(`${PROFESIONAL} = $`);
    expect(ahora.params).toEqual(expect.arrayContaining(["sede_poblado", "pr_gomez"]));
  });

  it("una política con agenda.operar de toda la organización pero sin tramo.leer de toda la organización no se abre sola (decisión: solo «sedes» suma)", async () => {
    // Ningún rol del catálogo es así; se fija para que un rol futuro no amplíe la lectura sin querer.
    h.sedes = "todas";
    const rara: Politica = { "agenda.operar": "organizacion", "tramo.leer": "sedes" };
    const ahora = compilado(await filtroCitasDelActor(actor("member", { politica: rara })));
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).not.toContain(PROFESIONAL);
  });
});

/* ───────────── las tres consultas usan el filtro nuevo, dentro de scoped() ───────────── */

function cita(id: string, sedeId: string | null, over: Record<string, unknown> = {}) {
  return {
    booking: {
      id, organizationId: "org_a", kind: "session", status: "agendada", source: "manual",
      scheduledAt: new Date("2026-12-21T15:00:00.000Z"), durationMinutes: 30, conversationId: null,
      connector: "enlace-fijo", meetingLink: null, linkPending: false, linkNeedsDelivery: false,
      incluyeGoogleMeet: null, titulo: null, ubicacion: null, calendarSyncPending: false,
      isTest: false, notes: null, limpiezaMinutos: 0, sedeId,
      ...over,
    },
    contactId: "ct_1", contactName: "Marta G.",
    sede: sedeId ? { id: sedeId, nombre: sedeId } : null,
    envio: null, channel: null, estadoGoogle: null, profesional: null, sala: null, servicio: null,
  };
}

const AJUSTES = { timezone: "America/Bogota" } as import("@/server/agenda/settings").CalendarSettings;

describe("las consultas de citas usan el filtro nuevo, siempre dentro de la organización", () => {
  beforeEach(() => {
    h.conFilas = true;
    h.centinela = true;
    h.sedes = "todas";
  });

  async function dondeDeLaConsulta(): Promise<{ sql: string; params: unknown[] }> {
    expect(h.consultas).toHaveLength(1);
    return compilado(h.consultas[0]!.donde as SQL);
  }

  it("listBookings", async () => {
    await listBookings("org_a", actor("owner"), AJUSTES);
    const donde = await dondeDeLaConsulta();
    expect(donde.sql).toContain(SENTINELA);
    expect(donde.params).toContain("org_a");
    expect(h.llamadasFiltro).toBe(1);
  });

  it("getBookingById", async () => {
    await getBookingById("org_a", "bk_1", actor("owner"), AJUSTES);
    const donde = await dondeDeLaConsulta();
    expect(donde.sql).toContain(SENTINELA);
    expect(donde.params).toEqual(expect.arrayContaining(["org_a", "bk_1"]));
  });

  it("listBookingsInRange", async () => {
    await listBookingsInRange("org_a", { from: "2026-12-21", to: "2026-12-21" }, actor("owner"), AJUSTES);
    const donde = await dondeDeLaConsulta();
    expect(donde.sql).toContain(SENTINELA);
    expect(donde.params).toContain("org_a");
  });

  it("un filtro undefined (el propietario) deja la consulta solo con su organización", async () => {
    h.centinela = false;
    await listBookings("org_a", actor("owner"), AJUSTES);
    const donde = await dondeDeLaConsulta();
    expect(donde.params).toEqual(["org_a"]);
    expect(donde.sql).not.toContain(" or ");
  });
});

/* ───────────────────────────── puedoGestionar ───────────────────────────── */

describe("puedeGestionarCitaEn — la regla de puedeGestionarCita sin consultar por cita", () => {
  it("«todas» gestiona cualquiera, también una sin sede", () => {
    expect(puedeGestionarCitaEn("todas", "sede_laureles")).toBe(true);
    expect(puedeGestionarCitaEn("todas", null)).toBe(true);
  });

  it("una lista gestiona las citas de esas sedes y de ninguna otra", () => {
    expect(puedeGestionarCitaEn(["sede_poblado"], "sede_poblado")).toBe(true);
    expect(puedeGestionarCitaEn(["sede_poblado"], "sede_laureles")).toBe(false);
  });

  it("una cita sin sede solo la gestiona «todas»", () => {
    expect(puedeGestionarCitaEn(["sede_poblado"], null)).toBe(false);
  });

  it("sin sedes no gestiona nada", () => {
    expect(puedeGestionarCitaEn([], "sede_poblado")).toBe(false);
    expect(puedeGestionarCitaEn([], null)).toBe(false);
  });
});

describe("puedoGestionar en el listado, el detalle y el rango", () => {
  const filas = () => [cita("bk_poblado", "sede_poblado"), cita("bk_laureles", "sede_laureles"), cita("bk_sin_sede", null)];
  const gestionables = (items: { id: string; puedoGestionar: boolean }[]) =>
    Object.fromEntries(items.map((i) => [i.id, i.puedoGestionar]));

  beforeEach(() => {
    h.conFilas = true;
  });

  it("el supervisor de Poblado: sí en Poblado; no en Laureles; no en una cita sin sede", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = filas();
    const items = await listBookings("org_a", actor("supervisor"), AJUSTES);
    expect(gestionables(items)).toEqual({ bk_poblado: true, bk_laureles: false, bk_sin_sede: false });
  });

  it("el propietario gestiona todas, incluida la que no tiene sede", async () => {
    h.sedes = "todas";
    h.filas = filas();
    const items = await listBookings("org_a", actor("owner"), AJUSTES);
    expect(gestionables(items)).toEqual({ bk_poblado: true, bk_laureles: true, bk_sin_sede: true });
  });

  it("el operador no gestiona ninguna: sigue necesitando llevar el chat", async () => {
    h.sedes = [];
    h.filas = filas();
    const items = await listBookings("org_a", actor("member"), AJUSTES);
    expect(Object.values(gestionables(items))).toEqual([false, false, false]);
  });

  it("la cuenta profesional ve la suya, pero no la gestiona", async () => {
    h.sedes = [];
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    h.filas = [cita("bk_suya", "sede_poblado", { profesionalId: "pr_ruiz" })];
    const items = await listBookings("org_a", actor("profesional"), AJUSTES);
    expect(gestionables(items)).toEqual({ bk_suya: false });
  });

  it("se pregunta por las sedes UNA vez por petición, no una por cita", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = Array.from({ length: 25 }, (_, i) => cita(`bk_${i}`, "sede_poblado"));
    await listBookings("org_a", actor("supervisor"), AJUSTES);
    // Una para el filtro de lectura y una para `puedoGestionar`: nunca una por cita.
    expect(h.llamadasSedes.length).toBeGreaterThanOrEqual(1);
    expect(h.llamadasSedes.length).toBeLessThanOrEqual(2);
  });

  it("el detalle y el rango rellenan lo mismo", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [cita("bk_poblado", "sede_poblado")];
    const detalle = await getBookingById("org_a", "bk_poblado", actor("supervisor"), AJUSTES);
    expect(detalle?.puedoGestionar).toBe(true);
    h.filas = [cita("bk_laureles", "sede_laureles")];
    const rango = await listBookingsInRange("org_a", { from: "2026-12-21", to: "2026-12-21" }, actor("supervisor"), AJUSTES);
    expect(rango.bookings.map((b) => b.puedoGestionar)).toEqual([false]);
  });

  it("una cita que el actor no puede leer no existe para él: el detalle devuelve null", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [];
    expect(await getBookingById("org_a", "bk_laureles", actor("supervisor"), AJUSTES)).toBeNull();
  });
});

/* ───────── contactoLegible / conversacionLegible (las horas de «Agendar») ───────── */

describe("contactoLegible y conversacionLegible — el filtro de lectura para los parámetros de la API", () => {
  beforeEach(() => {
    h.conFilas = true;
  });

  it("quien lee toda la organización (propietario, administrador) lee todo, sin consultar", async () => {
    expect(await contactoLegible(actor("owner"), "ct_1")).toBe(true);
    expect(await conversacionLegible(actor("owner"), "cv_1")).toBe(true);
    expect(await contactoLegible(actor("admin"), "ct_1")).toBe(true);
    expect(h.consultas).toHaveLength(0);
  });

  it("el supervisor lee el contacto que la consulta le devuelve y no el que no", async () => {
    h.filas = [{ id: "ct_1" }];
    expect(await contactoLegible(actor("supervisor"), "ct_1")).toBe(true);
    h.filas = [];
    expect(await contactoLegible(actor("supervisor"), "ct_de_otra_sede")).toBe(false);
    expect(h.consultas).toHaveLength(2);
  });

  it("lo mismo con la conversación", async () => {
    h.filas = [{ id: "cv_1" }];
    expect(await conversacionLegible(actor("member"), "cv_1")).toBe(true);
    h.filas = [];
    expect(await conversacionLegible(actor("member"), "cv_ajena")).toBe(false);
  });

  it("la cuenta profesional pregunta como cualquiera que no lee toda la organización (y su política no ve contactos)", async () => {
    h.filas = [];
    expect(await contactoLegible(actor("profesional"), "ct_1")).toBe(false);
    expect(await conversacionLegible(actor("profesional"), "cv_1")).toBe(false);
    expect(h.consultas).toHaveLength(2);
  });
});
