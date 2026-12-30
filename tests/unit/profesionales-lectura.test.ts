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
  /** Los `where` ya compilados de cada consulta ejecutada (con `conFilas`). */
  consultas: [] as { sql: string; params: unknown[] }[],
  /** Con centinela, `filtroCitasDelActor` devuelve un texto reconocible y cuenta las llamadas. */
  centinela: false,
  llamadasFiltro: 0,
  /** La bandera `PROFESIONALES`. Encendida salvo en las pruebas de «apagada = hoy». */
  bandera: true,
}));

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const { PgDialect: Dialecto } = await import("drizzle-orm/pg-core");
  const compilador = drizzle.mock({ schema });
  /**
   * Con filas, cada `select` es el constructor REAL de Drizzle (así las
   * condiciones se compilan de verdad) y solo se intercepta el momento de
   * ejecutar: se anota el `where` ya traducido y se devuelven las filas de la
   * prueba. Las subconsultas que nunca se esperan no anotan nada.
   */
  type Anotacion = { donde?: unknown };
  type Cadena = Record<string, (...args: unknown[]) => unknown>;
  const envolver = (objetivo: Cadena, nota: Anotacion): Cadena =>
    new Proxy(objetivo, {
      get(o, propiedad, receptor) {
        if (propiedad === "where") {
          return (condicion: unknown) => {
            nota.donde = condicion;
            o.where!.call(receptor, condicion);
            return receptor;
          };
        }
        if (propiedad === "then" && typeof o.execute === "function") {
          return (resuelve: (v: unknown[]) => unknown, rechaza?: (e: unknown) => unknown) => {
            h.consultas.push(
              nota.donde ? new Dialecto().sqlToQuery(nota.donde as never) : { sql: "", params: [] }
            );
            return Promise.resolve(h.filas).then(resuelve, rechaza);
          };
        }
        const valor = Reflect.get(o, propiedad, receptor);
        if (typeof valor !== "function") return valor;
        return (...args: unknown[]) => {
          const salida = valor.apply(receptor, args);
          if (salida === receptor || salida === o) return receptor;
          if (salida && typeof salida === "object" && ("where" in salida || "from" in salida)) {
            return envolver(salida as Cadena, nota);
          }
          return salida;
        };
      },
    });
  const capturadora = {
    select: (...args: unknown[]) =>
      envolver((compilador.select as unknown as (...a: unknown[]) => Cadena)(...args), {}),
  };
  return { schema, getDb: () => (h.conFilas ? capturadora : compilador) };
});
vi.mock("@/server/agenda/profesionales/flag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/flag")>()),
  profesionalesEnabled: () => h.bandera,
}));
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
    filtroCitasDelActor: async (actor: SessionContext, opciones?: { ausenciasDeMisDoctores?: boolean }) => {
      h.llamadasFiltro += 1;
      return h.centinela ? sql.raw(SENTINELA) : real.filtroCitasDelActor(actor, opciones);
    },
  };
});

const { filtroCitasDelActor, filtroLecturaCitas } = await import("@/server/agenda/acceso");
const { listBookings, getBookingById, listBookingsInRange } = await import("@/server/agenda/queries");
const { puedeGestionarCitaEn } = await import("@/server/agenda/profesionales/acceso");
const { contactoLegible, conversacionLegible } = await import("@/server/agenda/acceso");
const { eventoVisible } = await import("@/server/events/visibilidad");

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

/** Los parámetros se numeran distinto según dónde se incrusta la condición: se comparan sin número. */
const sinNumeros = (texto: string) => texto.replace(/\$\d+/g, "$");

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
  h.bandera = true;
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

  it("el operador sin sedes ni perfil: exactamente el filtro de hoy", async () => {
    const operador = actor("member");
    const hoy = compilado(filtroLecturaCitas(operador));
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora).toEqual(hoy);
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).not.toContain(PROFESIONAL);
  });

  it("080 P7 el operador de Poblado: el filtro de hoy O las citas de Poblado", async () => {
    h.sedes = ["sede_poblado"];
    const operador = actor("member");
    const hoy = compilado(filtroLecturaCitas(operador));
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora.sql).toContain(SEDE);
    expect(ahora.sql).toContain(" or ");
    expect(ahora.params).toContain("sede_poblado");
    expect(ahora.params).not.toContain("sede_laureles");
    expect(ahora.sql).not.toContain(PROFESIONAL);
    // Lo de hoy sigue dentro: la cláusula nueva se SUMA, no sustituye.
    expect(ahora.sql).toContain(hoy.sql);
    expect(h.llamadasSedes).toEqual(["agenda.agendar"]);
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

  it("080 P7 solo el alcance sedes de agenda.agendar suma por sede", async () => {
    h.sedes = "todas";
    const rara: Politica = { "agenda.agendar": "organizacion", "tramo.leer": "sedes" };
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

describe("con la bandera PROFESIONALES apagada, leer y gestionar citas es lo de hoy", () => {
  beforeEach(() => {
    h.bandera = false;
  });

  it("075 R3 con la bandera apagada el supervisor lee exactamente lo de hoy", async () => {
    h.sedes = ["sede_poblado"];
    h.perfil = { id: "prof_ruiz", nombre: "Dra. Ruiz" };
    const supervisor = actor("supervisor");
    const hoy = compilado(filtroLecturaCitas(supervisor));
    const ahora = compilado(await filtroCitasDelActor(supervisor));
    expect(ahora).toEqual(hoy);
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).not.toContain(PROFESIONAL);
    // Ni siquiera pregunta: sin la feature no hay sedes que operar ni perfil que buscar.
    expect(h.llamadasSedes).toEqual([]);
    expect(h.llamadasPerfil).toBe(0);
  });

  it("080 P7 con la bandera apagada el operador lee exactamente lo de hoy", async () => {
    h.sedes = ["sede_poblado"];
    h.perfil = { id: "prof_ruiz", nombre: "Dra. Ruiz" };
    const operador = actor("member");
    const ahora = compilado(await filtroCitasDelActor(operador));
    expect(ahora).toEqual(compilado(filtroLecturaCitas(operador)));
    expect(ahora.sql).not.toContain(SEDE);
    expect(ahora.sql).not.toContain(PROFESIONAL);
    expect(h.llamadasSedes).toEqual([]);
    expect(h.llamadasPerfil).toBe(0);
  });

  it("con la bandera apagada una cuenta vinculada a un profesional tampoco gana sus citas", async () => {
    h.perfil = { id: "prof_ruiz", nombre: "Dra. Ruiz" };
    const operador = actor("member");
    expect(compilado(await filtroCitasDelActor(operador))).toEqual(compilado(filtroLecturaCitas(operador)));
    expect(h.llamadasPerfil).toBe(0);
  });

  it("con la bandera apagada el propietario sigue sin filtro", async () => {
    expect(await filtroCitasDelActor(actor("owner"))).toBeUndefined();
  });

  it("075 R3 con la bandera apagada puedoGestionar es false para todos, sin preguntar por sedes", async () => {
    h.conFilas = true;
    h.sedes = "todas";
    h.filas = [cita("bk_poblado", "sede_poblado"), cita("bk_sin_sede", null)];
    for (const rol of ["owner", "supervisor", "member"]) {
      const items = await listBookings("org_a", actor(rol), AJUSTES);
      expect(items.map((i) => i.puedoGestionar)).toEqual([false, false]);
    }
    h.filas = [cita("bk_poblado", "sede_poblado")];
    expect((await getBookingById("org_a", "bk_poblado", actor("owner"), AJUSTES))?.puedoGestionar).toBe(false);
    const rango = await listBookingsInRange("org_a", { from: "2026-12-21", to: "2026-12-21" }, actor("owner"), AJUSTES);
    expect(rango.bookings.map((i) => i.puedoGestionar)).toEqual([false]);
    expect(h.llamadasSedes).toEqual([]);
  });

  it("con la bandera apagada booking.updated no se abre por sede al supervisor", async () => {
    h.conFilas = true;
    h.sedes = ["sede_poblado"];
    h.filas = [];
    const evento = { type: "booking.updated", data: { bookingId: "bk_1" } } as const;
    expect(await eventoVisible(actor("supervisor"), evento)).toBeNull();
    const donde = h.consultas[0]!;
    expect(donde.sql).not.toContain(SEDE);
    expect(donde.params).not.toContain("sede_poblado");
  });
});

describe("las consultas de citas usan el filtro nuevo, siempre dentro de la organización", () => {
  beforeEach(() => {
    h.conFilas = true;
    h.centinela = true;
    h.sedes = "todas";
  });

  async function dondeDeLaConsulta(): Promise<{ sql: string; params: unknown[] }> {
    expect(h.consultas).toHaveLength(1);
    return h.consultas[0]!;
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

  it("080 P8 leer por sede no toca el filtro de contactos ni el de conversaciones", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [];
    const operador = actor("member");
    expect(await contactoLegible(operador, "ct_x")).toBe(false);
    expect(await conversacionLegible(operador, "cv_x")).toBe(false);
    expect(h.consultas).toHaveLength(2);
    for (const donde of h.consultas) {
      expect(donde.sql).not.toContain(SEDE);
      expect(donde.params).not.toContain("sede_poblado");
    }
    // Leer un contacto o un chat no pregunta por las sedes de la agenda.
    expect(h.llamadasSedes).toEqual([]);
  });
});

/* ───────────── T39b · el evento booking.updated llega a quien lee esa cita ───────────── */

describe("eventoVisible — booking.updated", () => {
  const evento = { type: "booking.updated", data: { bookingId: "bk_1" } } as const;

  beforeEach(() => {
    h.conFilas = true;
  });

  it("el propietario recibe todos los eventos de cita sin consultar nada", async () => {
    expect(await eventoVisible(actor("owner"), evento)).toBe(evento);
    expect(h.consultas).toHaveLength(0);
  });

  it("el supervisor de Poblado: la consulta incluye la sede de Poblado (y solo esa) y la cita pedida", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [{ id: "bk_1" }];
    expect(await eventoVisible(actor("supervisor"), evento)).toBe(evento);
    const donde = h.consultas[0]!;
    expect(donde.sql).toContain(`${SEDE} in (`);
    expect(donde.params).toEqual(expect.arrayContaining(["org_a", "bk_1", "sede_poblado"]));
    expect(donde.params).not.toContain("sede_laureles");
    expect(donde.sql).not.toContain(PROFESIONAL);
  });

  it("el supervisor NO se entera de una cita que la consulta no le devuelve (otra sede)", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [];
    expect(await eventoVisible(actor("supervisor"), evento)).toBeNull();
  });

  it("el profesional de la cita se entera: la consulta pide la cita CON su profesional_id", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    h.filas = [{ id: "bk_1" }];
    expect(await eventoVisible(actor("profesional"), evento)).toBe(evento);
    const donde = h.consultas[0]!;
    expect(donde.sql).toContain(`${PROFESIONAL} = $`);
    expect(donde.params).toEqual(expect.arrayContaining(["org_a", "bk_1", "pr_ruiz"]));
    expect(donde.sql).not.toContain(SEDE);
  });

  it("otro profesional pregunta por SU profesional_id, nunca por el de Ruiz", async () => {
    h.perfil = { id: "pr_gomez", nombre: "Dr. Gómez" };
    h.filas = [];
    expect(await eventoVisible(actor("profesional", { memberId: "mem_gomez" }), evento)).toBeNull();
    const donde = h.consultas[0]!;
    expect(donde.params).toContain("pr_gomez");
    expect(donde.params).not.toContain("pr_ruiz");
  });

  it("una cuenta profesional sin perfil activo no gana ninguna cláusula: su consulta no puede devolver la cita", async () => {
    h.perfil = null;
    h.filas = [];
    expect(await eventoVisible(actor("profesional"), evento)).toBeNull();
    const donde = h.consultas[0]!;
    expect(donde.sql).not.toContain(PROFESIONAL);
    expect(donde.sql).not.toContain(SEDE);
    expect(donde.sql).toContain("false");
  });

  it("080 P7 el operador se entera de las citas de su sede", async () => {
    h.sedes = ["sede_poblado"];
    h.filas = [{ id: "bk_1" }];
    const operador = actor("member");
    expect(await eventoVisible(operador, evento)).toBe(evento);
    const donde = h.consultas[0]!;
    expect(sinNumeros(donde.sql)).toContain(sinNumeros(compilado(filtroLecturaCitas(operador)).sql));
    expect(donde.sql).toContain(`${SEDE} in (`);
    expect(donde.params).toEqual(expect.arrayContaining(["org_a", "bk_1", "sede_poblado"]));
    expect(donde.sql).not.toContain(PROFESIONAL);
  });

  it("siempre dentro de la organización del actor", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    h.filas = [];
    await eventoVisible(actor("profesional", { organizationId: "org_b" }), evento);
    const donde = h.consultas[0]!;
    expect(donde.params).toContain("org_b");
    expect(donde.params).not.toContain("org_a");
  });

  it("los demás eventos no cambian: una nota o un mensaje nuevos no se abren al profesional", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    h.filas = [];
    const mensaje = { type: "message.new", data: { message: { id: "msg_1" } } } as never;
    expect(await eventoVisible(actor("profesional"), mensaje)).toBeNull();
    const donde = h.consultas[0]!;
    expect(donde.sql).not.toContain(PROFESIONAL);
  });
});

/* ───────── el perfil que abre «lo mío»: de esta cuenta, de esta organización y activo ───────── */

describe("perfilDelActor (el real) — quién cuenta como «el profesional de la cita»", () => {
  const real = async () =>
    (await vi.importActual<typeof import("@/server/agenda/profesionales/acceso")>(
      "@/server/agenda/profesionales/acceso"
    )).perfilDelActor;

  beforeEach(() => {
    h.conFilas = true;
  });

  it("busca el perfil de ESTE miembro, en SU organización, y solo si sigue activo", async () => {
    h.filas = [{ id: "pr_ruiz", nombre: "Dra. Ruiz" }];
    const perfil = await (await real())(actor("profesional", { memberId: "mem_ruiz", organizationId: "org_b" }));
    expect(perfil).toEqual({ id: "pr_ruiz", nombre: "Dra. Ruiz" });
    const donde = h.consultas[0]!;
    expect(donde.sql).toContain('"profesional"."member_id" = $');
    expect(donde.sql).toContain('"profesional"."activo" = $');
    expect(donde.params).toEqual(expect.arrayContaining(["org_b", "mem_ruiz", true]));
    expect(donde.params).not.toContain("org_a");
  });

  it("un profesional dado de baja (o una cuenta sin perfil) no tiene perfil: no lee nada «suyo»", async () => {
    h.filas = [];
    expect(await (await real())(actor("profesional"))).toBeNull();
  });
});

/* ───────── T44a: una ausencia larga sigue ocupando el rango ───────── */

describe("listBookingsInRange — los bloqueos largos (ausencias de hasta 31 días)", () => {
  const RANGO = { from: "2026-12-21", to: "2026-12-21" };
  // Medianoche de Bogotá del 21 de dic = 05:00 UTC.
  const INICIO = Date.parse("2026-12-21T05:00:00.000Z");
  const hace = (ms: number) => new Date(INICIO - ms).toISOString();
  const fechas = (params: unknown[]) =>
    params.filter((p): p is string => typeof p === "string" && /^\d{4}-\d\d-\d\dT/.test(p));

  beforeEach(() => {
    h.conFilas = true;
    h.sedes = "todas";
  });

  it("sin la opción, mira 24 horas hacia atrás y nada de «block» entra en la condición (lo de hoy)", async () => {
    await listBookingsInRange("org_a", RANGO, actor("owner"), AJUSTES);
    const donde = h.consultas[0]!;
    expect(donde.sql).not.toContain('"booking"."kind" =');
    expect(donde.params).not.toContain("block");
    expect(fechas(donde.params)).toContain(hace(24 * 3_600_000));
    expect(fechas(donde.params).some((f) => f === hace(31 * 24 * 3_600_000))).toBe(false);
  });

  it("075 D3 con bloqueosLargos, los bloqueos miran 31 días atrás y las citas siguen mirando 24 horas", async () => {
    await listBookingsInRange("org_a", RANGO, actor("owner"), AJUSTES, { bloqueosLargos: true });
    const donde = h.consultas[0]!;
    expect(donde.sql).toContain('"booking"."kind" = $');
    expect(donde.params).toContain("block");
    expect(fechas(donde.params)).toEqual(expect.arrayContaining([hace(24 * 3_600_000), hace(31 * 24 * 3_600_000)]));
    expect(donde.params).toContain("org_a");
  });

  it("de lo que empezó antes, solo se queda lo que sigue ocupando el rango", async () => {
    const bloque = (id: string, inicio: string, minutos: number) => ({
      booking: { ...cita(id, null).booking, kind: "block", scheduledAt: new Date(inicio), durationMinutes: minutos },
      contactId: null, contactName: null, sede: null, envio: null, channel: null, estadoGoogle: null,
    });
    h.filas = [
      bloque("bk_larga", "2026-12-10T13:00:00.000Z", 20 * 24 * 60),
      bloque("bk_corta", "2026-12-10T13:00:00.000Z", 60),
    ];
    const r = await listBookingsInRange("org_a", RANGO, actor("owner"), AJUSTES, { bloqueosLargos: true });
    expect(r.bookings.map((b) => b.id)).toEqual(["bk_larga"]);
  });
});

/* ───────── La ausencia de un doctor la ve quien ve su columna ───────── */

describe("las ausencias de los doctores (filtro con ausenciasDeMisDoctores)", () => {
  const FRANJA = '"franja_profesional"';
  const RANGO = { from: "2026-12-21", to: "2026-12-21" };

  it("075 V1 el supervisor ve las ausencias de los doctores de sus sedes y no las de otros", async () => {
    h.sedes = ["sede_poblado"];
    const supervisor = actor("supervisor");
    const hoy = compilado(filtroLecturaCitas(supervisor));
    const ahora = compilado(await filtroCitasDelActor(supervisor, { ausenciasDeMisDoctores: true }));
    // Se SUMA a lo que ya leía: lo de hoy y las citas de sus sedes siguen dentro.
    expect(ahora.sql).toContain(hoy.sql);
    expect(ahora.sql).toContain(`${SEDE} in (`);
    // Solo un bloqueo (la ausencia) con profesional, de un doctor con franja en SUS sedes.
    expect(ahora.sql).toContain('"booking"."kind" = $');
    expect(ahora.params).toContain("block");
    expect(ahora.sql).toContain(`"booking"."profesional_id" in (select`);
    expect(ahora.sql).toContain(FRANJA);
    expect(ahora.sql).toContain(`${FRANJA}."sede_id" in (`);
    expect(ahora.params).toContain("sede_poblado");
    expect(ahora.params).not.toContain("sede_laureles");
  });

  it("sin la opción el filtro es el de siempre: ninguna franja, ningún bloqueo", async () => {
    h.sedes = ["sede_poblado"];
    const ahora = compilado(await filtroCitasDelActor(actor("supervisor")));
    expect(ahora.sql).not.toContain(FRANJA);
    expect(ahora.params).not.toContain("block");
  });

  it("080 P7 el operador ve las ausencias de los doctores de sus sedes", async () => {
    h.sedes = ["sede_poblado"];
    const operador = actor("member");
    const hoy = compilado(filtroLecturaCitas(operador));
    const ahora = compilado(await filtroCitasDelActor(operador, { ausenciasDeMisDoctores: true }));
    expect(ahora.sql).toContain(hoy.sql);
    expect(ahora.sql).toContain(`${SEDE} in (`);
    expect(ahora.sql).toContain('"booking"."kind" = $');
    expect(ahora.params).toContain("block");
    expect(ahora.sql).toContain(`"booking"."profesional_id" in (select`);
    expect(ahora.sql).toContain(FRANJA);
    expect(ahora.sql).toContain(`${FRANJA}."sede_id" in (`);
    expect(ahora.params).toContain("sede_poblado");
    expect(ahora.params).not.toContain("sede_laureles");
  });

  it("un supervisor sin sedes no gana ausencias (y no rompe con la lista vacía)", async () => {
    h.sedes = [];
    const supervisor = actor("supervisor");
    const ahora = compilado(await filtroCitasDelActor(supervisor, { ausenciasDeMisDoctores: true }));
    expect(ahora).toEqual(compilado(filtroLecturaCitas(supervisor)));
  });

  it("el propietario sigue sin filtro; el doctor lee las suyas por su perfil, como antes", async () => {
    h.sedes = "todas";
    expect(await filtroCitasDelActor(actor("owner"), { ausenciasDeMisDoctores: true })).toBeUndefined();
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    const profesional = compilado(await filtroCitasDelActor(actor("profesional"), { ausenciasDeMisDoctores: true }));
    expect(profesional.sql).toContain(`${PROFESIONAL} = $`);
    expect(profesional.sql).not.toContain(FRANJA);
  });

  it("con la bandera apagada no cambia nada, ni con la opción", async () => {
    h.bandera = false;
    h.sedes = ["sede_poblado"];
    const supervisor = actor("supervisor");
    expect(compilado(await filtroCitasDelActor(supervisor, { ausenciasDeMisDoctores: true }))).toEqual(
      compilado(filtroLecturaCitas(supervisor))
    );
  });

  it("listBookingsInRange la pide solo con bloqueosLargos (lo que enciende el modo por doctor)", async () => {
    h.conFilas = true;
    h.sedes = ["sede_poblado"];
    await listBookingsInRange("org_a", RANGO, actor("supervisor"), AJUSTES);
    expect(h.consultas[0]!.sql).not.toContain(FRANJA);
    h.consultas = [];
    await listBookingsInRange("org_a", RANGO, actor("supervisor"), AJUSTES, { bloqueosLargos: true });
    expect(h.consultas[0]!.sql).toContain(FRANJA);
    expect(h.consultas[0]!.params).toContain("sede_poblado");
  });
});
