/**
 * 078 T19 — Las solicitudes de tipo `fechas`: su frase, sus sedes, aprobarlas,
 * y que no se confundan con la única del horario semanal. Zona `America/Bogota`;
 * hoy es el martes 29 de diciembre de 2026.
 */
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto, PropuestaCambio } from "@/lib/agenda-profesionales";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import type { OperacionFechas } from "@/lib/disponibilidad-fechas";
import { falsa } from "./helpers/db-falsa-075";

const h = vi.hoisted(() => ({
  bloqueos: [] as Record<string, unknown>[],
  sedes: [] as { id: string }[],
  /** La condición de cada lectura de `solicitud_cambio`. */
  condiciones: [] as unknown[],
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  const conCondiciones = () => {
    const db = dbFalsa() as { select: () => Record<string, (x: unknown) => unknown> };
    const select = db.select;
    db.select = () => {
      const c = select();
      const { from, where } = c as { from: (t: unknown) => unknown; where: (x: unknown) => unknown };
      let tabla: unknown;
      c.from = (t) => { tabla = t; return from(t); };
      c.where = (x) => { if (tabla === original.schema.solicitudCambio) h.condiciones.push(x); return where(x); };
      return c;
    };
    return db;
  };
  return { ...original, getDb: conCondiciones };
});
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes }));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", maxDaysAhead: 60, weeklyHours: {} }),
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  perfilDelActor: async () => null,
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createBlock: async (input: Record<string, unknown>) => {
    h.bloqueos.push(input);
    return { id: "bk_nuevo" };
  },
}));

import {
  aprobarSolicitud, cerrarSolicitudAbierta, proponerCambio, rechazarSolicitud, resumenDePropuesta, sedesTocadas,
  solicitudPendienteDe,
} from "@/server/agenda/profesionales/solicitudes";

const AHORA = new Date("2026-12-29T15:00:00Z");
const actorDe = (rol: string): SessionContext =>
  ({ userId: `u_${rol}`, memberId: `mem_${rol}`, organizationId: "org_1", role: rol, politica: politicaDelRol(rol)! });
const VACIA: OperacionFechas = { quitar: [], quitarAusencias: [], poner: [], ausencias: [], series: [] };
const deFechas = (operacion: Partial<OperacionFechas>, dias: string[]): PropuestaCambio =>
  ({ tipo: "fechas", operacion: { ...VACIA, ...operacion }, dias });
const suelta = (id: string, fecha: string, sedeId = "s1") =>
  ({ id, profesionalId: "pr_1", sedeId, fecha, inicio: "09:00", fin: "12:00", salaId: null, serieId: null });
const poner = (fecha: string, inicio = "09:00", fin = "11:00", sedeId = "s1") =>
  ({ sedeId, fecha, inicio, fin, salaId: null, serieId: null });
const diaEntero = (fecha: string, siguiente: string) =>
  ({ desdeUtc: `${fecha}T05:00:00.000Z`, hastaUtc: `${siguiente}T05:00:00.000Z`, motivo: null, serieId: null });
const franja = (dia: FranjaDto["dia"], inicio: string, fin: string, sedeId = "s1"): FranjaDto =>
  ({ dia, inicio, fin, sedeId, servicioIds: null });
const solicitud = (propuesta: PropuestaCambio) => ({
  id: "sol_1", profesionalId: "pr_1", tipo: propuesta.tipo, estado: "pendiente", propuesta, createdAt: AHORA,
  profesionalNombre: "Dra. Fechas", autorNombre: "Recepción", autorUserId: "u_autor",
});
const cita = { id: "bk_1", scheduledAt: new Date("2027-03-09T14:00:00Z"), durationMinutes: 45, sedeId: "s1", servicioId: null, contactoNombre: "Ana", servicioNombre: null };
const parametros = (condicion: unknown) => new PgDialect().sqlToQuery(condicion as SQL).params;

beforeEach(() => {
  falsa.reset();
  Object.assign(h, { bloqueos: [], sedes: [], condiciones: [] });
  falsa.con(schema.profesional, [{ id: "pr_1", nombre: "Dra. Fechas" }]);
  falsa.con(schema.sede, [{ id: "s1", nombre: "Poblado" }]);
});

describe("la frase de una solicitud de fechas", () => {
  const frase = (operacion: Partial<OperacionFechas>, dias: string[]) =>
    resumenDePropuesta([], deFechas(operacion, dias), { sede: {} }, "America/Bogota");

  it("dice qué se quita, qué se cambia y qué días no atiende", () => {
    expect(frase({ quitar: ["a", "b"] }, ["2027-03-03", "2027-03-10"])).toBe("Quita 2 días (3 mar, 10 mar).");
    expect(frase({ quitar: ["a"], poner: [poner("2027-03-03")] }, ["2027-03-03"])).toBe("Cambia el 3 mar a 09:00–11:00.");
    expect(frase({ poner: [poner("2027-03-03"), poner("2027-03-03", "14:00", "16:00")] }, ["2027-03-03"]))
      .toBe("Atiende el 3 mar de 09:00–11:00 y 14:00–16:00.");
    expect(frase({ quitar: ["a"], poner: [poner("2027-03-10")] }, ["2027-03-03", "2027-03-10"]))
      .toBe("Quita el 3 mar. Atiende el 10 mar de 09:00–11:00.");
    expect(frase({ quitarAusencias: ["q"] }, ["2027-03-03"])).toBe("Quita «No atiende»: el 3 mar.");
    const tres = ["2027-03-03", "2027-03-04", "2027-03-05"];
    expect(frase({ ausencias: [diaEntero(tres[0]!, tres[1]!), diaEntero(tres[1]!, tres[2]!), diaEntero(tres[2]!, "2027-03-06")] }, tres))
      .toBe("No atiende 3 días (del 3 al 5 mar).");
    expect(frase({ ausencias: [{ ...diaEntero("2027-03-03", ""), desdeUtc: "2027-03-03T14:00:00.000Z", hastaUtc: "2027-03-03T16:00:00.000Z" }] }, ["2027-03-03"]))
      .toBe("No atiende el 3 mar de 09:00–11:00.");
  });

  it("nombra como mucho cinco días", () => {
    const dias = ["02", "09", "16", "23", "30"].map((d) => `2027-03-${d}`).concat("2027-04-06", "2027-04-13");
    expect(frase({ quitar: dias }, dias)).toBe("Quita 7 días (2 mar, 9 mar, 16 mar, 23 mar, 30 mar y 2 más).");
  });
});

it("sedesTocadas: las que se ponen y se quitan; con ausencias, todas donde atiende", () => {
  const fechas = [suelta("ff_1", "2027-03-09", "s2"), suelta("ff_2", "2027-03-16", "s3")];
  const semanales = [franja("mon", "08:00", "12:00", "s9")];
  expect(sedesTocadas(semanales, deFechas({ quitar: ["ff_1"], poner: [poner("2027-03-09")] }, []), fechas)).toEqual(["s1", "s2"]);
  expect(sedesTocadas(semanales, deFechas({ quitarAusencias: ["q"] }, []), fechas)).toEqual(["s2", "s3", "s9"]);
  expect(sedesTocadas([], deFechas({ quitarAusencias: ["q"] }, []))).toEqual([null]);
  expect(sedesTocadas([], { tipo: "ausencia", desdeUtc: "", hastaUtc: "", motivo: null }, fechas)).toEqual(["s2", "s3"]);
});

describe("aprobar una solicitud de fechas", () => {
  const cambio = deFechas({ quitar: ["ff_1"], poner: [poner("2027-03-09")] }, ["2027-03-09"]);

  it("078 Y3 aprobar una solicitud de fechas aplica la operación", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(cambio)]);
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09")]);
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "ok" });
    expect(falsa.de(schema.solicitudCambio, "update")[0]!.valores).toMatchObject({ estado: "aprobada" });
    expect(falsa.de(schema.franjaFecha).map((e) => e.op)).toEqual(["delete", "insert"]);
    // Las horas nuevas quedan a nombre de quien pidió el cambio.
    expect(falsa.de(schema.franjaFecha, "insert")[0]!.valores).toMatchObject([{ fecha: "2027-03-09", fin: "11:00", autorUserId: "u_autor" }]);
    expect(falsa.de(schema.pendienteAgenda, "update")[0]!.valores).toMatchObject({ estado: "resuelto" });
  });

  it("los días que no atiende crean su bloqueo", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(deFechas({ ausencias: [diaEntero("2027-03-09", "2027-03-10")] }, ["2027-03-09"]))]);
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "ok" });
    expect(h.bloqueos).toMatchObject([{ profesionalId: "pr_1", startUtc: "2027-03-09T05:00:00.000Z", durationMinutes: 1440 }]);
  });

  it("con una cita que aún depende de la fecha no se aprueba; rechazarla no toca nada", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(deFechas({ quitar: ["ff_1"] }, ["2027-03-09"]))]);
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09")]);
    falsa.con(schema.booking, [cita]);
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "citas_sin_resolver", afectadas: 1 });
    expect(falsa.escrituras).toEqual([]);
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    expect(await rechazarSolicitud(actorDe("owner"), "sol_1", AHORA)).toBe("ok");
    expect(falsa.de(schema.franjaFecha)).toEqual([]);
  });

  it("ya resuelta por otro: no aplica nada", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(cambio)]);
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09")]);
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "ya_resuelta" });
    expect(falsa.de(schema.franjaFecha)).toEqual([]);
  });

  it("si la sede o el consultorio ya no existe → no_aplicable", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(deFechas({ poner: [poner("2027-03-09")] }, ["2027-03-09"]))]);
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    falsa.fallos.insert.push(Object.assign(new Error("fk"), { code: "23503" }));
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({
      resultado: "no_aplicable", mensaje: "La sede o el consultorio de esas fechas ya no existe",
    });
  });

  it("el supervisor de la sede que toca la aprueba aunque ya no queden citas; el de otra no la ve", async () => {
    falsa.con(schema.solicitudCambio, [solicitud(cambio)]);
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09")]);
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    h.sedes = [{ id: "s2" }];
    expect(await aprobarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toEqual({ resultado: "no_encontrada" });
    h.sedes = [{ id: "s1" }];
    expect(await aprobarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toEqual({ resultado: "ok" });
  });
});

describe("el horario semanal y las fechas sueltas", () => {
  it("078 Y4 una solicitud de fechas no cuenta como la abierta del horario semanal", async () => {
    await solicitudPendienteDe("org_1", "pr_1", AHORA);
    await proponerCambio(actorDe("owner"), "pr_1", { tipo: "horario", franjas: [franja("mon", "08:00", "12:00")] }, AHORA);
    expect(h.condiciones).toHaveLength(2);
    for (const condicion of h.condiciones) {
      expect(parametros(condicion)).toEqual(expect.arrayContaining(["horario", "ausencia"]));
      expect(parametros(condicion)).not.toContain("fechas");
    }
  });

  it("078 Y6 un horario semanal que cruza fechas se rechaza", async () => {
    // Martes 9 y martes 16 de marzo de 2027.
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09"), suelta("ff_2", "2027-03-16")]);
    const martes: PropuestaCambio = { tipo: "horario", franjas: [franja("tue", "10:00", "14:00")] };
    expect(await proponerCambio(actorDe("owner"), "pr_1", martes, AHORA)).toEqual({
      estado: "rechazado", codigo: "franjas_invalidas", mensaje: "Se cruza con fechas sueltas: 9 mar, 16 mar",
    });
    expect(falsa.escrituras).toEqual([]);
    // Y al aprobar uno que se pidió antes de cargar esas fechas.
    falsa.con(schema.solicitudCambio, [solicitud(martes)]);
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({
      resultado: "no_aplicable", mensaje: "Se cruza con fechas sueltas: 9 mar, 16 mar",
    });
    expect(falsa.escrituras).toEqual([]);
  });

  it("una cita dentro de una fecha suelta no frena el cambio del horario semanal", async () => {
    falsa.con(schema.franjaFecha, [suelta("ff_1", "2027-03-09")]);
    falsa.con(schema.booking, [cita]);
    expect(await proponerCambio(actorDe("owner"), "pr_1", { tipo: "horario", franjas: [franja("mon", "08:00", "12:00")] }, AHORA))
      .toEqual({ estado: "aplicado" });
  });

  it("078 Y7 cerrar las solicitudes de un doctor resuelve los pendientes de todas", async () => {
    const donde: SQL[] = [];
    const cerradas = [{ id: "sol_1" }, { id: "sol_2" }];
    const tx = { update: () => ({ set: () => ({
      where: (condicion: SQL) => {
        donde.push(condicion);
        return Object.assign(Promise.resolve([]), { returning: async () => cerradas });
      },
    }) }) };
    const pedido = { organizationId: "org_1", profesionalId: "pr_1", userId: "u_owner" };
    expect(await cerrarSolicitudAbierta(tx as never, pedido)).toBe(true);
    expect(parametros(donde[1])).toEqual(expect.arrayContaining(["sol_1", "sol_2"]));
    cerradas.length = 0;
    expect(await cerrarSolicitudAbierta(tx as never, pedido)).toBe(false);
  });
});
