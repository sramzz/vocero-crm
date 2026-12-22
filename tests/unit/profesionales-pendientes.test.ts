import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetallePendiente } from "@/lib/agenda-profesionales";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import type { SseEvent } from "@/server/events/bus";
import { eventoVisible } from "@/server/events/visibilidad";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T20 — Pendientes de la agenda: quién ve qué, cómo se crean y se
 * resuelven, y el evento `agenda.pendientes` con quien lo recibe. La base es de
 * mentira (regla 4): los `select` devuelven las filas registradas para la
 * tabla de su `from`, así que la regla de quién ve qué vive en el código y es
 * lo que se prueba. (Las rutas de T20c se prueban al final de este archivo.)
 */

const h = vi.hoisted(() => ({
  sedes: [] as { id: string }[],
  publicados: [] as { organizationId: string; event: unknown }[],
  /** Para las rutas: bandera, sesión y rol de quien llama. */
  on: true,
  sesion: true,
  rol: "owner",
  /** T54 — lo que dice `disponibilidadDeAvisos` por llave, y lo que contesta `avisarCambioDeCita`. */
  disponibilidad: {} as Record<string, { disponible: boolean; motivo: string | null }>,
  avisos: [] as Record<string, unknown>[],
  resultadoDelAviso: { estado: "enviado", envioId: "env_1" } as { estado: string; envioId: string | null; motivo?: string },
  /** Respuestas de `avisarCambioDeCita`, una por llamada y en orden; agotadas, vale `resultadoDelAviso`. */
  resultadosEnOrden: [] as { estado: string; envioId: string | null; motivo?: string }[],
  /** T54b — el modo por profesional. */
  modo: true,
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.on,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/auth/session", async () => {
  class UnauthorizedError extends Error {}
  const { politicaDelRol } = await import("@/lib/auth/capacidades");
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!h.sesion) throw new UnauthorizedError("No autenticado");
      return {
        userId: `u_${h.rol}`, memberId: `mem_${h.rol}`, organizationId: "org_1",
        role: h.rol, politica: politicaDelRol(h.rol),
      };
    },
  };
});

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes }));
// `conversacionVisible` arma una subconsulta con la base real; aquí no importa.
vi.mock("@/server/inbox/acceso-tramos", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/inbox/acceso-tramos")>()),
  conversacionVisible: () => undefined,
}));
// T54: la plantilla lista y el envío son de la 070; aquí se simulan (su prueba es suya).
vi.mock("@/server/recordatorios/avisos", () => ({
  disponibilidadDeAvisos: async () => h.disponibilidad,
  avisarCambioDeCita: async (entrada: Record<string, unknown>) => {
    h.avisos.push(entrada);
    return h.resultadosEnOrden.shift() ?? h.resultadoDelAviso;
  },
}));
vi.mock("@/server/agenda/profesionales/modo", () => ({ modoProfesional: async () => h.modo }));
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (organizationId: string, event: unknown) => {
    h.publicados.push({ organizationId, event });
  },
}));

import { GET as listar } from "@/app/api/agenda/pendientes/route";
import { GET as cuenta } from "@/app/api/agenda/pendientes/cuenta/route";
import { PATCH as accionar } from "@/app/api/agenda/pendientes/[id]/route";
import {
  avisarDesdePendiente,
  contarPendientes,
  crearPendiente,
  listarPendientes,
  MAXIMO_AVISOS_A_EVALUAR,
  resolverPendiente,
} from "@/server/agenda/profesionales/pendientes";

const actorDe = (rol: string): SessionContext => ({
  userId: `u_${rol}`,
  memberId: `mem_${rol}`,
  organizationId: "org_1",
  role: rol,
  politica: politicaDelRol(rol)!,
});

const evento: SseEvent = { type: "agenda.pendientes", data: {} };

beforeEach(() => {
  falsa.reset();
  h.sedes = [];
  h.publicados = [];
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
  h.disponibilidad = {};
  h.avisos = [];
  h.resultadoDelAviso = { estado: "enviado", envioId: "env_1" };
  h.resultadosEnOrden = [];
  h.modo = true;
});

describe("eventoVisible · agenda.pendientes", () => {
  it("lo recibe el operador (member): lee sedes", async () => {
    expect(await eventoVisible(actorDe("member"), evento)).toBe(evento);
  });

  it("lo recibe el supervisor", async () => {
    expect(await eventoVisible(actorDe("supervisor"), evento)).toBe(evento);
  });

  it("lo recibe el propietario", async () => {
    expect(await eventoVisible(actorDe("owner"), evento)).toBe(evento);
  });

  it("lo recibe el administrador (lee todas las sedes)", async () => {
    expect(await eventoVisible(actorDe("admin"), evento)).toBe(evento);
  });

  it("no lo recibe el rol profesional", async () => {
    expect(await eventoVisible(actorDe("profesional"), evento)).toBeNull();
  });

  it("no lo recibe quien no tiene política alguna sobre sedes o agenda, aunque lea todos los tramos", async () => {
    const lector: SessionContext = { ...actorDe("admin"), politica: { "tramo.leer": "organizacion" } };
    expect(await eventoVisible(lector, evento)).toBeNull();
  });

  it("lo recibe quien solo puede operar la agenda", async () => {
    const operador: SessionContext = { ...actorDe("profesional"), politica: { "agenda.operar": "sedes" } };
    expect(await eventoVisible(operador, evento)).toBe(evento);
  });
});

// ── servidor ────────────────────────────────────────────────────────────────

const POBLADO = { id: "sede_p", nombre: "Poblado" };
const LAURELES = { id: "sede_l", nombre: "Laureles" };

type FilaPendiente = {
  id: string;
  tipo: "solicitud_cambio" | "avisar_cliente" | "cambio_aplicado";
  sedeId: string | null;
  sedeNombre: string | null;
  profesionalId: string | null;
  profesionalNombre: string | null;
  bookingId: string | null;
  solicitudId: string | null;
  detalle: DetallePendiente;
  createdAt: Date;
};

const detalle: Record<FilaPendiente["tipo"], DetallePendiente> = {
  solicitud_cambio: { tipo: "solicitud_cambio", resumen: "Dra. Ruiz: Deja el lunes por la tarde.", afectadas: 1 },
  avisar_cliente: { tipo: "avisar_cliente", aviso: "cancelacion", resumen: "Cita de Ana", anteriorUtc: null },
  cambio_aplicado: { tipo: "cambio_aplicado", resumen: "Dra. Ruiz: Añade el sábado." },
};

let n = 0;
const fila = (tipo: FilaPendiente["tipo"], sede: { id: string; nombre: string } | null, extra: Partial<FilaPendiente> = {}): FilaPendiente => {
  n += 1;
  return {
    id: `pend_${n}`, tipo, sedeId: sede?.id ?? null, sedeNombre: sede?.nombre ?? null,
    profesionalId: "prof_1", profesionalNombre: "Dra. Ruiz", bookingId: null, solicitudId: null,
    detalle: detalle[tipo], createdAt: new Date(`2026-12-2${n % 9}T10:00:00Z`),
    ...extra,
  };
};

const ids = (r: { pendientes: { id: string }[] }) => r.pendientes.map((p) => p.id);

describe("listarPendientes · quién ve qué", () => {
  it("075 S5 el operador ve solo los avisos de su sede", async () => {
    const avisoP = fila("avisar_cliente", POBLADO);
    const avisoL = fila("avisar_cliente", LAURELES);
    const solicitudP = fila("solicitud_cambio", POBLADO);
    const aplicadoP = fila("cambio_aplicado", POBLADO);
    falsa.con(schema.pendienteAgenda, [avisoP, avisoL, solicitudP, aplicadoP]);
    h.sedes = [{ id: POBLADO.id }];

    const r = await listarPendientes(actorDe("member"));

    // Del operador de Poblado: el aviso y el cambio de Poblado; nada de
    // Laureles y nada de las solicitudes (eso es de quien opera la agenda).
    expect(ids(r)).toEqual([avisoP.id, aplicadoP.id]);
    expect(r.pendientes.map((p) => p.tipo)).toEqual(["avisar_cliente", "cambio_aplicado"]);
  });

  it("S5 el supervisor de Poblado ve la solicitud y el aviso de Poblado, y nada de Laureles", async () => {
    const solicitudP = fila("solicitud_cambio", POBLADO);
    const avisoP = fila("avisar_cliente", POBLADO);
    const solicitudL = fila("solicitud_cambio", LAURELES);
    const avisoL = fila("avisar_cliente", LAURELES);
    falsa.con(schema.pendienteAgenda, [solicitudP, solicitudL, avisoP, avisoL]);
    h.sedes = [{ id: POBLADO.id }];

    const r = await listarPendientes(actorDe("supervisor"));

    expect(ids(r)).toEqual([solicitudP.id, avisoP.id]);
  });

  it("S5 el rol profesional no ve nada", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO), fila("solicitud_cambio", POBLADO)]);
    // listarSedes le devuelve [] (política vacía).
    const r = await listarPendientes(actorDe("profesional"));
    expect(r).toEqual({ pendientes: [], citasSinProfesional: 0, citasDeInactivos: 0 });
    expect(await contarPendientes(actorDe("profesional"))).toBe(0);
  });

  it("S5 el propietario ve todo, también lo que no tiene sede", async () => {
    const sinSede = fila("avisar_cliente", null);
    const solicitudSinSede = fila("solicitud_cambio", null);
    const enL = fila("avisar_cliente", LAURELES);
    falsa.con(schema.pendienteAgenda, [sinSede, solicitudSinSede, enL]);
    const r = await listarPendientes(actorDe("owner"));
    expect(ids(r)).toEqual([sinSede.id, solicitudSinSede.id, enL.id]);
    expect(r.pendientes[0]!.sede).toBeNull();
  });

  it("S5 lo que no tiene sede no lo ve quien solo tiene sedes", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", null), fila("solicitud_cambio", null)]);
    h.sedes = [{ id: POBLADO.id }];
    expect((await listarPendientes(actorDe("supervisor"))).pendientes).toEqual([]);
  });

  it("S5 el administrador ve avisos de todas las sedes pero no las solicitudes (no opera la agenda)", async () => {
    const aviso = fila("avisar_cliente", LAURELES);
    falsa.con(schema.pendienteAgenda, [aviso, fila("solicitud_cambio", LAURELES)]);
    expect(ids(await listarPendientes(actorDe("admin")))).toEqual([aviso.id]);
  });

  it("S5 un supervisor sin ninguna sede vinculada no ve nada", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO), fila("solicitud_cambio", POBLADO)]);
    h.sedes = [];
    expect((await listarPendientes(actorDe("supervisor"))).pendientes).toEqual([]);
  });

  it("devuelve la forma de PendienteDto con la sede y el profesional", async () => {
    const f = fila("avisar_cliente", POBLADO, { bookingId: "bk_1" });
    falsa.con(schema.pendienteAgenda, [f]);
    h.sedes = [{ id: POBLADO.id }];
    const [dto] = (await listarPendientes(actorDe("member"))).pendientes;
    expect(dto).toEqual({
      id: f.id, tipo: "avisar_cliente", sede: POBLADO, profesional: { id: "prof_1", nombre: "Dra. Ruiz" },
      bookingId: "bk_1", solicitudId: null, conversationId: null, detalle: f.detalle,
      avisoDisponible: false, avisoMotivo: "La cita ya no existe", createdAt: f.createdAt.toISOString(),
    });
  });

  it("trae la conversación de la cita cuando el actor puede verla, y null si no", async () => {
    const conCita = fila("avisar_cliente", POBLADO, { bookingId: "bk_1" });
    const sinChat = fila("avisar_cliente", POBLADO, { bookingId: "bk_2" });
    falsa.con(schema.pendienteAgenda, [conCita, sinChat]);
    // Solo la conversación de bk_1 es visible para este actor.
    falsa.con(schema.booking, [{ bookingId: "bk_1", conversationId: "cv_1" }]);
    h.sedes = [{ id: POBLADO.id }];
    const r = await listarPendientes(actorDe("member"));
    expect(r.pendientes.map((p) => p.conversationId)).toEqual(["cv_1", null]);
  });

  it("los contadores de citas por revisar son 0 cuando no hay ninguna", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO)]);
    h.sedes = [{ id: POBLADO.id }];
    const r = await listarPendientes(actorDe("member"));
    expect(r.citasSinProfesional).toBe(0);
    expect(r.citasDeInactivos).toBe(0);
  });
});

describe("075 S5 citas por revisar: sin profesional y de profesionales inactivos", () => {
  /** El primer `select` de `booking` es el de «sin profesional»; el segundo, el de inactivos. */
  const cuentas = (sin: number | null, inactivos: number) =>
    falsa.conEnOrden(schema.booking, sin === null ? [[{ n: inactivos }]] : [[{ n: sin }], [{ n: inactivos }]]);

  it("075 S5 el propietario ve las dos cuentas y las dos entran en la lista", async () => {
    cuentas(2, 3);
    const r = await listarPendientes(actorDe("owner"));
    expect(r.citasSinProfesional).toBe(2);
    expect(r.citasDeInactivos).toBe(3);
  });

  it("075 S5 el supervisor de una sede las cuenta (las de su sede las decide la consulta)", async () => {
    h.sedes = [{ id: POBLADO.id }];
    cuentas(1, 4);
    const r = await listarPendientes(actorDe("supervisor"));
    expect([r.citasSinProfesional, r.citasDeInactivos]).toEqual([1, 4]);
  });

  it("075 S5 con el modo por profesional apagado no hay «citas sin profesional», pero las de inactivos siguen", async () => {
    h.modo = false;
    cuentas(null, 2);
    const r = await listarPendientes(actorDe("owner"));
    expect(r.citasSinProfesional).toBe(0);
    expect(r.citasDeInactivos).toBe(2);
    // Solo se hizo UNA consulta de citas: la de inactivos.
    expect(falsa.enOrden.get(schema.booking)).toEqual([]);
  });

  it("075 S5 el operador no opera la agenda: 0 y 0, sin ni siquiera consultar", async () => {
    h.sedes = [{ id: POBLADO.id }];
    cuentas(5, 5);
    const r = await listarPendientes(actorDe("member"));
    expect([r.citasSinProfesional, r.citasDeInactivos]).toEqual([0, 0]);
    expect(falsa.enOrden.get(schema.booking)).toHaveLength(2);
  });

  it("075 S5 el rol profesional tampoco: 0 y 0 sin consultar", async () => {
    cuentas(5, 5);
    const r = await listarPendientes(actorDe("profesional"));
    expect(r).toEqual({ pendientes: [], citasSinProfesional: 0, citasDeInactivos: 0 });
    expect(falsa.enOrden.get(schema.booking)).toHaveLength(2);
  });

  it("075 S5 un supervisor sin ninguna sede vinculada: 0 y 0 sin consultar", async () => {
    h.sedes = [];
    cuentas(5, 5);
    const r = await listarPendientes(actorDe("supervisor"));
    expect([r.citasSinProfesional, r.citasDeInactivos]).toEqual([0, 0]);
    expect(falsa.enOrden.get(schema.booking)).toHaveLength(2);
  });

  it("una consulta sin filas (o un total que no es número) cuenta 0, no rompe", async () => {
    falsa.conEnOrden(schema.booking, [[], [{ n: undefined }]]);
    const r = await listarPendientes(actorDe("owner"));
    expect([r.citasSinProfesional, r.citasDeInactivos]).toEqual([0, 0]);
  });

  it("075 S5 el número de la barra suma los pendientes abiertos y las dos cuentas", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO), fila("cambio_aplicado", POBLADO)]);
    h.sedes = [{ id: POBLADO.id }];
    cuentas(3, 4);
    expect(await contarPendientes(actorDe("supervisor"))).toBe(2 + 3 + 4);
  });

  it("el número de la barra del operador no suma citas (no las opera)", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO)]);
    h.sedes = [{ id: POBLADO.id }];
    cuentas(3, 4);
    expect(await contarPendientes(actorDe("member"))).toBe(1);
  });
});

describe("contarPendientes", () => {
  it("cuenta lo que ve el actor", async () => {
    falsa.con(schema.pendienteAgenda, [
      fila("avisar_cliente", POBLADO), fila("avisar_cliente", LAURELES), fila("solicitud_cambio", POBLADO),
    ]);
    h.sedes = [{ id: POBLADO.id }];
    expect(await contarPendientes(actorDe("supervisor"))).toBe(2);
    expect(await contarPendientes(actorDe("member"))).toBe(1);
  });
});

describe("crearPendiente", () => {
  const entrada = {
    organizationId: "org_1", tipo: "cambio_aplicado" as const, sedeId: POBLADO.id,
    profesionalId: "prof_1", detalle: detalle.cambio_aplicado,
  };

  it("guarda la fila abierta con su prefijo y publica agenda.pendientes", async () => {
    const id = await crearPendiente(entrada);
    expect(id).toMatch(/^pend_/);
    const [escritura] = falsa.de(schema.pendienteAgenda, "insert");
    expect(escritura?.valores).toMatchObject({
      id, organizationId: "org_1", tipo: "cambio_aplicado", sedeId: POBLADO.id, profesionalId: "prof_1",
      bookingId: null, solicitudId: null, detalle: detalle.cambio_aplicado,
    });
    expect(h.publicados).toEqual([{ organizationId: "org_1", event: { type: "agenda.pendientes", data: {} } }]);
  });

  it("guarda sin sede (null) y con la cita o la solicitud que se le pase", async () => {
    await crearPendiente({ ...entrada, tipo: "avisar_cliente", sedeId: null, bookingId: "bk_9", solicitudId: "sol_9" });
    const [escritura] = falsa.de(schema.pendienteAgenda, "insert");
    expect(escritura?.valores).toMatchObject({ sedeId: null, bookingId: "bk_9", solicitudId: "sol_9" });
  });
});

describe("resolverPendiente", () => {
  it("un solicitud_cambio no se cierra a mano: no_resoluble, sin escribir ni publicar", async () => {
    const f = fila("solicitud_cambio", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    h.sedes = [{ id: POBLADO.id }];
    expect(await resolverPendiente(actorDe("supervisor"), f.id)).toBe("no_resoluble");
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
    expect(h.publicados).toEqual([]);
  });

  it("un aviso lo cierra quien lo ve: ok, queda resuelto por él y se publica", async () => {
    const f = fila("avisar_cliente", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    falsa.retornosUpdate = [[{ id: f.id }]];
    h.sedes = [{ id: POBLADO.id }];
    expect(await resolverPendiente(actorDe("member"), f.id)).toBe("ok");
    const [escritura] = falsa.de(schema.pendienteAgenda, "update");
    expect(escritura?.valores).toMatchObject({ estado: "resuelto", resueltoPorUserId: "u_member" });
    expect((escritura?.valores as { resueltoAt: Date }).resueltoAt).toBeInstanceOf(Date);
    expect(h.publicados).toHaveLength(1);
  });

  it("un cambio_aplicado también se cierra", async () => {
    const f = fila("cambio_aplicado", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    falsa.retornosUpdate = [[{ id: f.id }]];
    h.sedes = [{ id: POBLADO.id }];
    expect(await resolverPendiente(actorDe("supervisor"), f.id)).toBe("ok");
  });

  it("uno que el actor no ve (otra sede) es no_encontrado, aunque exista", async () => {
    const f = fila("avisar_cliente", LAURELES);
    falsa.con(schema.pendienteAgenda, [f]);
    h.sedes = [{ id: POBLADO.id }];
    expect(await resolverPendiente(actorDe("member"), f.id)).toBe("no_encontrado");
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
  });

  it("una solicitud_cambio que el actor no ve tampoco revela que es no_resoluble", async () => {
    const f = fila("solicitud_cambio", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    h.sedes = [{ id: POBLADO.id }];
    // El operador no opera la agenda: para él no existe.
    expect(await resolverPendiente(actorDe("member"), f.id)).toBe("no_encontrado");
  });

  it("uno que no existe (o ya está resuelto) es no_encontrado", async () => {
    falsa.con(schema.pendienteAgenda, []);
    expect(await resolverPendiente(actorDe("owner"), "pend_nadie")).toBe("no_encontrado");
  });

  it("si alguien lo cerró entre la lectura y la escritura, no_encontrado y no se publica", async () => {
    const f = fila("avisar_cliente", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    falsa.retornosUpdate = [[]];
    h.sedes = [{ id: POBLADO.id }];
    expect(await resolverPendiente(actorDe("member"), f.id)).toBe("no_encontrado");
    expect(h.publicados).toEqual([]);
  });

  it("el rol profesional no ve ni cierra nada", async () => {
    const f = fila("avisar_cliente", POBLADO);
    falsa.con(schema.pendienteAgenda, [f]);
    expect(await resolverPendiente(actorDe("profesional"), f.id)).toBe("no_encontrado");
  });
});

// ── T54a · avisar desde un pendiente ────────────────────────────────────────

const HORARIO = new Date("2026-12-22T15:00:00Z");
const ANTERIOR = "2026-12-21T15:00:00.000Z";
const lista = { disponible: true, motivo: null };
const todasListas = { cancelacion: lista, reprogramacion: lista, cambio_profesional: lista };

/** La cita del pendiente, como la lee `pendientes.ts`. */
const citaEn = (extra: Record<string, unknown> = {}) => ({
  id: "bk_1", scheduledAt: HORARIO, isTest: false, status: "agendada", ...extra,
});

/** Un aviso pendiente de la cita bk_1 en Poblado, visible para el operador de Poblado. */
function avisoPendiente(aviso: "cancelacion" | "reprogramacion" | "cambio_profesional" = "reprogramacion", extra: Partial<FilaPendiente> = {}) {
  const f = fila("avisar_cliente", POBLADO, {
    bookingId: "bk_1",
    detalle: { tipo: "avisar_cliente", aviso, resumen: "Cita de Ana", anteriorUtc: ANTERIOR },
    ...extra,
  });
  falsa.con(schema.pendienteAgenda, [f]);
  falsa.con(schema.booking, [citaEn(aviso === "cancelacion" ? { status: "cancelada" } : {})]);
  falsa.con(schema.envioCita, []);
  h.sedes = [{ id: POBLADO.id }];
  h.disponibilidad = todasListas;
  return f;
}

const disponibleDe = async (rol = "member") => (await listarPendientes(actorDe(rol))).pendientes[0]?.avisoDisponible;

describe("075 S7 avisoDisponible: el aviso por WhatsApp se ofrece una sola vez", () => {
  it("con la plantilla lista y sin envío previo se ofrece", async () => {
    avisoPendiente();
    expect(await disponibleDe()).toBe(true);
  });

  it("075 S7 con un envío ya registrado para esa cita, ese tipo y ese horario NO se ofrece", async () => {
    avisoPendiente();
    // `envioDeLaClave` encontró la fila de la clave (cita, tipo, 0, horario).
    falsa.con(schema.envioCita, [{ id: "env_0", estado: "fallido", motivo: "meta_error", estadoDelMensaje: null }]);
    expect(await disponibleDe()).toBe(false);
  });

  it("sin plantilla aprobada de ese tipo no se ofrece", async () => {
    avisoPendiente("reprogramacion");
    h.disponibilidad = { ...todasListas, reprogramacion: { disponible: false, motivo: "La plantilla no está aprobada" } };
    expect(await disponibleDe()).toBe(false);
  });

  it("cada tipo mira SU plantilla: la de cancelación no sirve para un cambio de doctor", async () => {
    avisoPendiente("cambio_profesional");
    h.disponibilidad = { cancelacion: lista, reprogramacion: lista, cambio_profesional: { disponible: false, motivo: "Sin plantilla" } };
    expect(await disponibleDe()).toBe(false);
    avisoPendiente("cancelacion");
    h.disponibilidad = { cancelacion: lista, reprogramacion: { disponible: false, motivo: "x" }, cambio_profesional: { disponible: false, motivo: "x" } };
    expect(await disponibleDe()).toBe(true);
  });

  it("un aviso de cambio de doctor sin la llave (modo por profesional apagado) no se ofrece", async () => {
    avisoPendiente("cambio_profesional");
    h.disponibilidad = { cancelacion: lista, reprogramacion: lista };
    expect(await disponibleDe()).toBe(false);
  });

  it("075 R5 una cita de prueba no ofrece aviso", async () => {
    avisoPendiente();
    falsa.con(schema.booking, [citaEn({ isTest: true })]);
    expect(await disponibleDe()).toBe(false);
  });

  it("una cita que ya no está como el aviso la dejó (reprogramación de una cita cancelada) no ofrece aviso", async () => {
    avisoPendiente("reprogramacion");
    falsa.con(schema.booking, [citaEn({ status: "cancelada" })]);
    expect(await disponibleDe()).toBe(false);
    avisoPendiente("cancelacion");
    falsa.con(schema.booking, [citaEn({ status: "agendada" })]);
    expect(await disponibleDe()).toBe(false);
  });

  it("un pendiente sin cita, o cuya cita ya no existe, no ofrece aviso", async () => {
    avisoPendiente();
    falsa.con(schema.booking, []);
    expect(await disponibleDe()).toBe(false);
    avisoPendiente("reprogramacion", { bookingId: null });
    expect(await disponibleDe()).toBe(false);
  });

  it("un cambio aplicado o una solicitud nunca ofrecen aviso", async () => {
    falsa.con(schema.pendienteAgenda, [fila("cambio_aplicado", POBLADO, { bookingId: "bk_1" })]);
    falsa.con(schema.booking, [citaEn()]);
    h.sedes = [{ id: POBLADO.id }];
    h.disponibilidad = todasListas;
    expect(await disponibleDe()).toBe(false);
  });

  it("ante un fallo al decidirlo, no se ofrece y la lista sale igual (nunca un 500)", async () => {
    avisoPendiente();
    h.disponibilidad = new Proxy({}, { get() { throw new Error("la base se cayó"); } }) as typeof h.disponibilidad;
    const r = await listarPendientes(actorDe("member"));
    expect(r.pendientes).toHaveLength(1);
    expect(r.pendientes[0]?.avisoDisponible).toBe(false);
  });
});

describe("075 S7 avisoMotivo: por qué no se ofrece el aviso", () => {
  const motivoDe = async () => (await listarPendientes(actorDe("member"))).pendientes[0];

  it("075 S7 el pendiente dice por qué no se ofrece el aviso", async () => {
    // Disponible: la llave existe y es null.
    avisoPendiente();
    expect(await motivoDe()).toMatchObject({ avisoDisponible: true, avisoMotivo: null });

    // Sin plantilla aprobada: el texto de la plantilla.
    avisoPendiente("reprogramacion");
    h.disponibilidad = { ...todasListas, reprogramacion: { disponible: false, motivo: "La plantilla de reprogramación no está aprobada" } };
    expect(await motivoDe()).toMatchObject({ avisoDisponible: false, avisoMotivo: "La plantilla de reprogramación no está aprobada" });

    // Ya se intentó (salió o falló): un texto propio.
    avisoPendiente();
    falsa.con(schema.envioCita, [{ id: "env_0", estado: "fallido", motivo: "meta_error", estadoDelMensaje: null }]);
    expect(await motivoDe()).toMatchObject({ avisoDisponible: false, avisoMotivo: "Ya hubo un intento de aviso para este cambio, y no se repite" });

    // Cita de prueba: otro texto distinto.
    avisoPendiente();
    falsa.con(schema.booking, [citaEn({ isTest: true })]);
    expect(await motivoDe()).toMatchObject({ avisoDisponible: false, avisoMotivo: "Es una cita de prueba: no se avisa por WhatsApp" });
  });

  describe("075 R09 el segundo cambio de profesional a la misma hora", () => {
    const YA_AVISADO_DE_OTRO =
      "A este paciente ya se le avisó de otro cambio de profesional para esta misma cita. Este cambio no sale solo: avísale por el chat.";

    it("si el aviso es cambio_profesional y el envío de la clave SALIÓ, dice la verdad: ya se le avisó de otro cambio", async () => {
      avisoPendiente("cambio_profesional");
      falsa.con(schema.envioCita, [{ id: "env_0", estado: "enviado", motivo: null, estadoDelMensaje: null }]);
      expect(await motivoDe()).toMatchObject({ avisoDisponible: false, avisoMotivo: YA_AVISADO_DE_OTRO });
    });

    it("si el envío previo de un cambio de profesional falló, sigue el texto de siempre", async () => {
      avisoPendiente("cambio_profesional");
      falsa.con(schema.envioCita, [{ id: "env_0", estado: "fallido", motivo: "meta_error", estadoDelMensaje: null }]);
      expect(await motivoDe()).toMatchObject({ avisoMotivo: "Ya hubo un intento de aviso para este cambio, y no se repite" });
    });

    it("los demás tipos no cambian aunque su envío haya salido", async () => {
      for (const tipo of ["reprogramacion", "cancelacion"] as const) {
        avisoPendiente(tipo);
        falsa.con(schema.envioCita, [{ id: "env_0", estado: "enviado", motivo: null, estadoDelMensaje: null }]);
        expect(await motivoDe(), tipo).toMatchObject({ avisoMotivo: "Ya hubo un intento de aviso para este cambio, y no se repite" });
      }
    });

    it("«Enviar aviso» de ese pendiente (una carrera) también dice la verdad", async () => {
      const f = avisoPendiente("cambio_profesional");
      h.resultadoDelAviso = { estado: "ya_reclamado", envioId: "env_1", motivo: "ya_avisado" };
      expect(await avisarDesdePendiente(actorDe("member"), f.id)).toEqual({ estado: "no_enviado", motivo: YA_AVISADO_DE_OTRO });
    });
  });

  it("los tres motivos son textos distintos entre sí", async () => {
    const textos = new Set<string | null | undefined>();
    avisoPendiente();
    h.disponibilidad = { ...todasListas, reprogramacion: { disponible: false, motivo: "Sin plantilla aprobada" } };
    textos.add((await motivoDe())?.avisoMotivo);
    avisoPendiente();
    falsa.con(schema.envioCita, [{ id: "env_0", estado: "enviado", motivo: null, estadoDelMensaje: null }]);
    textos.add((await motivoDe())?.avisoMotivo);
    avisoPendiente();
    falsa.con(schema.booking, [citaEn({ isTest: true })]);
    textos.add((await motivoDe())?.avisoMotivo);
    expect(textos.size).toBe(3);
    expect(textos.has(null)).toBe(false);
  });

  it("una cita que ya no existe o cambió dice su motivo", async () => {
    avisoPendiente();
    falsa.con(schema.booking, []);
    expect((await motivoDe())?.avisoMotivo).toBe("La cita ya no existe");
    avisoPendiente("cancelacion");
    falsa.con(schema.booking, [citaEn({ status: "agendada" })]);
    expect((await motivoDe())?.avisoMotivo).toBe("La cita cambió desde que se creó este pendiente");
  });

  it("ante un fallo al decidirlo, el motivo lo dice (nunca null con avisoDisponible falso)", async () => {
    avisoPendiente();
    h.disponibilidad = new Proxy({}, { get() { throw new Error("la base se cayó"); } }) as typeof h.disponibilidad;
    const p = await motivoDe();
    expect(p?.avisoDisponible).toBe(false);
    expect(typeof p?.avisoMotivo).toBe("string");
    expect(p?.avisoMotivo).not.toBe("");
  });

  it("los demás tipos de pendiente no llevan la llave", async () => {
    falsa.con(schema.pendienteAgenda, [fila("cambio_aplicado", POBLADO, { bookingId: "bk_1" }), fila("solicitud_cambio", POBLADO)]);
    falsa.con(schema.booking, [citaEn()]);
    h.sedes = [{ id: POBLADO.id }];
    h.disponibilidad = todasListas;
    const r = await listarPendientes(actorDe("supervisor"));
    expect(r.pendientes.length).toBe(2);
    for (const p of r.pendientes) expect("avisoMotivo" in p).toBe(false);
  });

  it("pasado el tope de avisos evaluados el motivo lo dice", async () => {
    const muchos = Array.from({ length: MAXIMO_AVISOS_A_EVALUAR + 1 }, (_, i) =>
      fila("avisar_cliente", POBLADO, { bookingId: "bk_1", detalle: { tipo: "avisar_cliente", aviso: "reprogramacion", resumen: `Cita ${i}`, anteriorUtc: ANTERIOR } }));
    falsa.con(schema.pendienteAgenda, muchos);
    falsa.con(schema.booking, [citaEn()]);
    falsa.con(schema.envioCita, []);
    h.sedes = [{ id: POBLADO.id }];
    h.disponibilidad = todasListas;
    const { pendientes } = await listarPendientes(actorDe("member"));
    const ultimo = pendientes[pendientes.length - 1];
    expect(ultimo?.avisoDisponible).toBe(false);
    expect(typeof ultimo?.avisoMotivo).toBe("string");
    expect(pendientes[0]?.avisoMotivo).toBeNull();
  });
});

describe("avisarDesdePendiente", () => {
  it("075 S7 con el resultado «enviado» resuelve el pendiente y lo cuenta: el aviso lleva el tipo y la hora de antes", async () => {
    const f = avisoPendiente("reprogramacion");
    falsa.retornosUpdate = [[{ id: f.id }]];
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toEqual({ estado: "enviado", motivo: null });
    expect(h.avisos).toEqual([{
      organizationId: "org_1", bookingId: "bk_1", tipo: "reprogramacion",
      anteriorAt: new Date(ANTERIOR), actorUserId: "u_member",
    }]);
    const [escritura] = falsa.de(schema.pendienteAgenda, "update");
    expect(escritura?.valores).toMatchObject({ estado: "resuelto", resueltoPorUserId: "u_member" });
    const tipos = h.publicados.map((p) => (p.event as { type: string }).type);
    expect(tipos).toContain("agenda.pendientes");
    expect(tipos).toContain("booking.updated");
  });

  it("una cancelación no lleva hora anterior si el detalle no la trae", async () => {
    const f = avisoPendiente("cancelacion", {
      detalle: { tipo: "avisar_cliente", aviso: "cancelacion", resumen: "x", anteriorUtc: null },
    });
    falsa.retornosUpdate = [[{ id: f.id }]];
    await avisarDesdePendiente(actorDe("member"), f.id);
    expect(h.avisos[0]).toMatchObject({ tipo: "cancelacion", anteriorAt: null });
  });

  it("075 S7 con «omitido» el pendiente SIGUE abierto y responde no_enviado con el porqué", async () => {
    const f = avisoPendiente();
    h.resultadoDelAviso = { estado: "omitido", envioId: "env_1", motivo: "plantilla_no_lista" };
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toEqual({ estado: "no_enviado", motivo: "La plantilla del aviso ya no está lista" });
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).not.toContain("agenda.pendientes");
  });

  it.each([
    ["fallido", "meta_error", "WhatsApp rechazó el mensaje"],
    ["incierto", "meta_unavailable", "WhatsApp no respondió a tiempo: no se sabe si el mensaje salió"],
    ["fallido", "not_connected", "WhatsApp no está conectado"],
    ["ya_reclamado", "ya_avisado", "Ya se le avisó a este paciente de este cambio"],
    ["ya_reclamado", "aviso_ya_intentado", "Ya hubo un intento de aviso para este cambio, y no se repite"],
    ["fallido", "error_desconocido", "No se pudo enviar el aviso"],
  ])("075 S7 Meta responde «%s» (%s): el pendiente sigue abierto y la respuesta lo dice, sin lanzar", async (estado, motivo, texto) => {
    const f = avisoPendiente();
    h.resultadoDelAviso = { estado, envioId: "env_1", motivo };
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toEqual({ estado: "no_enviado", motivo: texto });
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
  });

  it("un motivo que no conoce lo devuelve tal cual, y sin motivo dice el estado", async () => {
    const f = avisoPendiente();
    h.resultadoDelAviso = { estado: "fallido", envioId: "env_1", motivo: "codigo_nuevo" };
    expect(await avisarDesdePendiente(actorDe("member"), f.id)).toEqual({ estado: "no_enviado", motivo: "codigo_nuevo" });
    h.resultadoDelAviso = { estado: "incierto", envioId: "env_1" };
    expect(await avisarDesdePendiente(actorDe("member"), f.id)).toEqual({ estado: "no_enviado", motivo: "incierto" });
  });

  it("075 S7 avisar un cambio_aplicado o una solicitud → no_avisable, sin enviar nada", async () => {
    const aplicado = fila("cambio_aplicado", POBLADO);
    const solicitud = fila("solicitud_cambio", POBLADO);
    falsa.con(schema.pendienteAgenda, [aplicado]);
    h.sedes = [{ id: POBLADO.id }];
    expect(await avisarDesdePendiente(actorDe("supervisor"), aplicado.id)).toBe("no_avisable");
    falsa.con(schema.pendienteAgenda, [solicitud]);
    expect(await avisarDesdePendiente(actorDe("supervisor"), solicitud.id)).toBe("no_avisable");
    expect(h.avisos).toEqual([]);
  });

  it("075 S7 un pendiente de otra sede no se ve ni se avisa: no_encontrado, sin enviar", async () => {
    const f = avisoPendiente();
    h.sedes = [{ id: LAURELES.id }];
    expect(await avisarDesdePendiente(actorDe("member"), f.id)).toBe("no_encontrado");
    expect(await avisarDesdePendiente(actorDe("supervisor"), f.id)).toBe("no_encontrado");
    expect(h.avisos).toEqual([]);
  });

  it("el propietario ve todas las sedes y sí avisa", async () => {
    const f = avisoPendiente();
    h.sedes = [];
    falsa.retornosUpdate = [[{ id: f.id }]];
    expect(await avisarDesdePendiente(actorDe("owner"), f.id)).toEqual({ estado: "enviado", motivo: null });
  });

  it("el rol profesional no avisa nada", async () => {
    const f = avisoPendiente();
    h.sedes = [];
    expect(await avisarDesdePendiente(actorDe("profesional"), f.id)).toBe("no_encontrado");
    expect(h.avisos).toEqual([]);
  });

  it("uno que no existe, o que ya está resuelto, → no_encontrado (la segunda vez que se aprieta)", async () => {
    falsa.con(schema.pendienteAgenda, []);
    expect(await avisarDesdePendiente(actorDe("owner"), "pend_nadie")).toBe("no_encontrado");
    expect(h.avisos).toEqual([]);
  });

  it("075 R5 un pendiente de una cita de prueba no manda nada y no gasta el intento", async () => {
    const f = avisoPendiente();
    falsa.con(schema.booking, [citaEn({ isTest: true })]);
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toEqual({ estado: "no_enviado", motivo: "Es una cita de prueba: no se avisa por WhatsApp" });
    expect(h.avisos).toEqual([]);
  });

  it("075 S7 si ya hay un envío registrado para esa clave NO manda otro (aunque el botón se apretara)", async () => {
    const f = avisoPendiente();
    falsa.con(schema.envioCita, [{ id: "env_0", estado: "enviado", motivo: null, estadoDelMensaje: null }]);
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toMatchObject({ estado: "no_enviado" });
    expect(h.avisos).toEqual([]);
  });

  it("sin plantilla lista no manda ni reclama la clave: dice por qué", async () => {
    const f = avisoPendiente("reprogramacion");
    h.disponibilidad = { ...todasListas, reprogramacion: { disponible: false, motivo: "La plantilla no está aprobada" } };
    const r = await avisarDesdePendiente(actorDe("member"), f.id);
    expect(r).toEqual({ estado: "no_enviado", motivo: "La plantilla no está aprobada" });
    expect(h.avisos).toEqual([]);
  });

  it("075 S7 dos veces a la vez: sale UN mensaje; el otro responde no_enviado y el pendiente se resuelve una sola vez", async () => {
    const f = avisoPendiente();
    // Las dos pasan la comprobación; el reclamo de `envio_cita` lo gana una (lo que decide la 070).
    h.resultadosEnOrden = [
      { estado: "enviado", envioId: "env_1" },
      { estado: "ya_reclamado", envioId: "env_1", motivo: "aviso_ya_intentado" },
    ];
    falsa.retornosUpdate = [[{ id: f.id }]];
    const [a, b] = await Promise.all([
      avisarDesdePendiente(actorDe("member"), f.id),
      avisarDesdePendiente(actorDe("supervisor"), f.id),
    ]);
    expect([a, b].filter((r) => typeof r === "object" && r.estado === "enviado")).toHaveLength(1);
    expect([a, b].filter((r) => typeof r === "object" && r.estado === "no_enviado")).toHaveLength(1);
    expect(falsa.de(schema.pendienteAgenda, "update")).toHaveLength(1);
  });

  it("si el mensaje salió pero otro ya había cerrado el pendiente, el aviso cuenta como enviado", async () => {
    const f = avisoPendiente();
    falsa.retornosUpdate = [[]];
    expect(await avisarDesdePendiente(actorDe("member"), f.id)).toEqual({ estado: "enviado", motivo: null });
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).not.toContain("agenda.pendientes");
  });
});

// ── rutas (contrato § 2.8) ──────────────────────────────────────────────────

const patch = (id: string, cuerpo: unknown) =>
  accionar(
    new Request(`http://localhost/api/agenda/pendientes/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
    }),
    { params: Promise.resolve({ id }) }
  );
const codigo = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

describe("rutas de pendientes", () => {
  it("sin sesión responden 401 y con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await listar()).status).toBe(401);
    expect((await cuenta()).status).toBe(401);
    expect((await patch("pend_1", { accion: "resolver" })).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await listar()).status).toBe(404);
    expect((await cuenta()).status).toBe(404);
    expect((await patch("pend_1", { accion: "resolver" })).status).toBe(404);
  });

  it("GET trae los pendientes que ve quien llama y los dos números", async () => {
    const aviso = fila("avisar_cliente", POBLADO);
    falsa.con(schema.pendienteAgenda, [aviso]);
    const r = await listar();
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as { pendientes: { id: string }[]; citasSinProfesional: number; citasDeInactivos: number };
    expect(cuerpo.pendientes.map((p) => p.id)).toEqual([aviso.id]);
    expect(cuerpo.citasSinProfesional).toBe(0);
    expect(cuerpo.citasDeInactivos).toBe(0);
  });

  it("GET del rol profesional: lista vacía, no un error", async () => {
    h.rol = "profesional";
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO)]);
    const r = await listar();
    expect(r.status).toBe(200);
    expect(((await r.json()) as { pendientes: unknown[] }).pendientes).toEqual([]);
  });

  it("GET …/cuenta responde { total }", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO), fila("solicitud_cambio", LAURELES)]);
    const r = await cuenta();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ total: 2 });
  });

  it("PATCH resolver sobre un aviso → 200 { ok: true }", async () => {
    const aviso = fila("avisar_cliente", POBLADO);
    falsa.con(schema.pendienteAgenda, [aviso]);
    falsa.retornosUpdate = [[{ id: aviso.id }]];
    const r = await patch(aviso.id, { accion: "resolver" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });

  it("PATCH resolver sobre un solicitud_cambio → 422 y no escribe", async () => {
    const solicitud = fila("solicitud_cambio", POBLADO);
    falsa.con(schema.pendienteAgenda, [solicitud]);
    const r = await patch(solicitud.id, { accion: "resolver" });
    expect(r.status).toBe(422);
    expect(await codigo(r)).toBe("invalid_body");
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
  });

  it("PATCH resolver de uno que no existe o que no ve → 404", async () => {
    falsa.con(schema.pendienteAgenda, []);
    const r = await patch("pend_nadie", { accion: "resolver" });
    expect(r.status).toBe(404);
    expect(await codigo(r)).toBe("not_found");
  });

  it("075 S7 PATCH avisar con el mensaje enviado → 200 { estado: enviado, motivo: null } y el pendiente queda resuelto", async () => {
    const f = avisoPendiente();
    falsa.retornosUpdate = [[{ id: f.id }]];
    const r = await patch(f.id, { accion: "avisar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "enviado", motivo: null });
    expect(h.avisos).toHaveLength(1);
    expect(falsa.de(schema.pendienteAgenda, "update")).toHaveLength(1);
  });

  it("075 S7 PATCH avisar con Meta caído o sin respuesta → 200 no_enviado con el porqué, el pendiente sigue abierto (nunca 500)", async () => {
    const f = avisoPendiente();
    h.resultadoDelAviso = { estado: "incierto", envioId: "env_9", motivo: "meta_unavailable" };
    const r = await patch(f.id, { accion: "avisar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      estado: "no_enviado", motivo: "WhatsApp no respondió a tiempo: no se sabe si el mensaje salió",
    });
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
  });

  it("075 S7 PATCH avisar sin plantilla lista → 200 no_enviado y no manda nada", async () => {
    const f = avisoPendiente();
    h.disponibilidad = { ...todasListas, reprogramacion: { disponible: false, motivo: "Falta la plantilla" } };
    const r = await patch(f.id, { accion: "avisar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "no_enviado", motivo: "Falta la plantilla" });
    expect(h.avisos).toEqual([]);
  });

  it("075 S7 PATCH avisar un cambio_aplicado → 422 invalid_body, sin enviar ni escribir", async () => {
    const cambio = fila("cambio_aplicado", POBLADO);
    falsa.con(schema.pendienteAgenda, [cambio]);
    const r = await patch(cambio.id, { accion: "avisar" });
    expect(r.status).toBe(422);
    expect(await codigo(r)).toBe("invalid_body");
    expect(h.avisos).toEqual([]);
    expect(falsa.de(schema.pendienteAgenda, "update")).toEqual([]);
  });

  it("075 S7 PATCH avisar un pendiente que no existe, ya resuelto o de otra sede → 404, sin enviar", async () => {
    falsa.con(schema.pendienteAgenda, []);
    const r = await patch("pend_nadie", { accion: "avisar" });
    expect(r.status).toBe(404);
    expect(await codigo(r)).toBe("not_found");
    avisoPendiente();
    h.sedes = [{ id: LAURELES.id }];
    h.rol = "member";
    expect((await patch("pend_x", { accion: "avisar" })).status).toBe(404);
    expect(h.avisos).toEqual([]);
  });

  it("075 S7 PATCH avisar del rol profesional → 404 (no ve pendientes), sin enviar", async () => {
    const f = avisoPendiente();
    h.rol = "profesional";
    h.sedes = []; // sin `sedes.leer`, `listarSedes` no devuelve ninguna
    expect((await patch(f.id, { accion: "avisar" })).status).toBe(404);
    expect(h.avisos).toEqual([]);
  });

  it("PATCH con una acción desconocida o sin cuerpo válido → 422 invalid_body", async () => {
    const r = await patch("pend_1", { accion: "borrar" });
    expect(r.status).toBe(422);
    expect(await codigo(r)).toBe("invalid_body");
  });
});
