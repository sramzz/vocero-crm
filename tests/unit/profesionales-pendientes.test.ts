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
}));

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
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (organizationId: string, event: unknown) => {
    h.publicados.push({ organizationId, event });
  },
}));

import {
  contarPendientes,
  crearPendiente,
  listarPendientes,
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
      avisoDisponible: false, createdAt: f.createdAt.toISOString(),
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

  it("los contadores de citas sin profesional y de inactivos valen 0 por ahora (T54)", async () => {
    falsa.con(schema.pendienteAgenda, [fila("avisar_cliente", POBLADO)]);
    h.sedes = [{ id: POBLADO.id }];
    const r = await listarPendientes(actorDe("member"));
    expect(r.citasSinProfesional).toBe(0);
    expect(r.citasDeInactivos).toBe(0);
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
