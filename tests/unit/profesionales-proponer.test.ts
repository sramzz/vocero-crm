import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto, PropuestaCambio } from "@/lib/agenda-profesionales";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T21 — Leer y reemplazar franjas, ausencias como bloqueos, proponer un
 * cambio de horario y las rutas del horario y de las ausencias. La base es de
 * mentira (regla 4); banderas y sesión, simuladas (regla 5).
 */

const h = vi.hoisted(() => ({
  publicados: [] as { organizationId: string; event: unknown }[],
  /** Lo que `puedeEditarHorario` responde: la decisión no es lo que se prueba aquí. */
  permiso: "directo" as "directo" | "propio" | "no",
  permisoPidio: [] as { profesionalId: string; sedeIds: string[] }[],
  /** Para las rutas: bandera, sesión y rol de quien llama. */
  on: true,
  sesion: true,
  rol: "supervisor",
  cancelados: [] as { organizationId: string; bookingId: string }[],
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
        userId: "u_sup", memberId: "mem_sup", organizationId: "org_1",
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
vi.mock("@/server/events/bus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/events/bus")>()),
  publish: (organizationId: string, event: unknown) => {
    h.publicados.push({ organizationId, event });
  },
}));

vi.mock("@/server/agenda/settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => ({
    timezone: "America/Bogota",
    weeklyHours: { mon: [{ start: "08:00", end: "18:00" }], sat: [{ start: "08:00", end: "13:00" }] },
  }),
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  puedeEditarHorario: async (_actor: unknown, profesionalId: string, sedeIds: string[]) => {
    h.permisoPidio.push({ profesionalId, sedeIds: [...sedeIds].sort() });
    return h.permiso;
  },
}));

vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  cancelBooking: async (input: { organizationId: string; bookingId: string }) => {
    h.cancelados.push(input);
  },
}));

import { BookingError, createBlock } from "@/server/agenda/service";
import { leerFranjas, reemplazarFranjas } from "@/server/agenda/profesionales/franjas";
import { dbFalsa } from "./helpers/db-falsa-075";

beforeEach(() => {
  falsa.reset();
  h.publicados = [];
  h.permiso = "directo";
  h.permisoPidio = [];
  h.on = true;
  h.sesion = true;
  h.rol = "supervisor";
  h.cancelados = [];
});

const franja = (
  dia: FranjaDto["dia"], inicio: string, fin: string, sedeId = "sede_p", servicioIds: string[] | null = null
): FranjaDto => ({ dia, inicio, fin, sedeId, servicioIds });

describe("leerFranjas y reemplazarFranjas", () => {
  it("leerFranjas devuelve las franjas en orden de semana y de hora", async () => {
    falsa.con(schema.franjaProfesional, [
      { id: "fr_3", dia: "tue", inicio: "08:00", fin: "12:00", sedeId: "sede_l", servicioIds: ["svc_a"] },
      { id: "fr_2", dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sede_p", servicioIds: null },
      { id: "fr_1", dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds: null },
      { id: "fr_4", dia: "sun", inicio: "09:00", fin: "10:00", sedeId: "sede_p", servicioIds: null },
    ]);
    expect(await leerFranjas("org_1", "prof_1")).toEqual([
      franja("mon", "08:00", "12:00"),
      franja("mon", "14:00", "18:00"),
      franja("tue", "08:00", "12:00", "sede_l", ["svc_a"]),
      franja("sun", "09:00", "10:00"),
    ]);
  });

  it("leerFranjas sin filas devuelve una lista vacía", async () => {
    expect(await leerFranjas("org_1", "prof_1")).toEqual([]);
  });

  it("reemplazarFranjas borra las del profesional y escribe las nuevas con su prefijo", async () => {
    const tx = dbFalsa() as unknown as Parameters<typeof reemplazarFranjas>[0];
    await reemplazarFranjas(tx, "org_1", "prof_1", [
      franja("mon", "08:00", "12:00"),
      franja("mon", "14:00", "18:00", "sede_p", ["svc_a"]),
    ]);
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
    const valores = falsa.de(schema.franjaProfesional, "insert")[0]!.valores as Record<string, unknown>[];
    expect(valores).toHaveLength(2);
    expect(valores[0]).toMatchObject({
      organizationId: "org_1", profesionalId: "prof_1", sedeId: "sede_p", dia: "mon",
      inicio: "08:00", fin: "12:00", servicioIds: null,
    });
    expect(valores[1]).toMatchObject({ inicio: "14:00", servicioIds: ["svc_a"] });
    expect(String(valores[0]!.id)).toMatch(/^fr_/);
    expect(valores[0]!.id).not.toBe(valores[1]!.id);
  });

  it("reemplazarFranjas con una lista vacía solo borra (el doctor deja de atender)", async () => {
    const tx = dbFalsa() as unknown as Parameters<typeof reemplazarFranjas>[0];
    await reemplazarFranjas(tx, "org_1", "prof_1", []);
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete"]);
  });
});

describe("createBlock con profesional", () => {
  const entrada = { organizationId: "org_1", startUtc: "2026-12-22T14:00:00.000Z", durationMinutes: 480 };

  it("escribe profesionalId y salaId en la fila del bloqueo", async () => {
    const bloqueo = await createBlock({ ...entrada, notes: "Congreso", profesionalId: "prof_1", salaId: "sala_1" });
    const [escritura] = falsa.de(schema.booking, "insert");
    expect(escritura?.valores).toMatchObject({
      kind: "block", profesionalId: "prof_1", salaId: "sala_1", notes: "Congreso", durationMinutes: 480,
    });
    expect(bloqueo).toMatchObject({ profesionalId: "prof_1" });
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).toEqual(["booking.updated"]);
  });

  it("sin profesional ni sala escribe null (el bloqueo de hoy no cambia)", async () => {
    await createBlock(entrada);
    const [escritura] = falsa.de(schema.booking, "insert");
    expect(escritura?.valores).toMatchObject({ profesionalId: null, salaId: null });
  });

  it("23P01 (restricción de exclusión) se traduce a slot_taken", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    await expect(createBlock({ ...entrada, profesionalId: "prof_1" })).rejects.toMatchObject({
      name: "BookingError", code: "slot_taken",
    });
    expect(h.publicados).toEqual([]);
  });

  it("075 M5 40P01 (deadlock) se traduce a slot_taken, sin reintento ni 500", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("deadlock detected"), { code: "40P01" }));
    await expect(createBlock({ ...entrada, profesionalId: "prof_1" })).rejects.toMatchObject({
      name: "BookingError", code: "slot_taken",
    });
    expect(falsa.de(schema.booking, "insert")).toHaveLength(1);
    expect(h.publicados).toEqual([]);
  });

  it("23P01 envuelto en `cause` también", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("envuelto"), { cause: { code: "23P01" } }));
    await expect(createBlock({ ...entrada, profesionalId: "prof_1" })).rejects.toBeInstanceOf(BookingError);
  });

  it("23505 sigue siendo slot_taken", async () => {
    falsa.fallos.insert.push(Object.assign(new Error("único"), { code: "23505" }));
    await expect(createBlock(entrada)).rejects.toMatchObject({ code: "slot_taken" });
  });

  it("cualquier otro error se propaga sin tocarlo", async () => {
    const raro = Object.assign(new Error("caído"), { code: "57P01" });
    falsa.fallos.insert.push(raro);
    await expect(createBlock(entrada)).rejects.toBe(raro);
  });

  it("un instante inválido es BookingError invalid y no escribe", async () => {
    await expect(createBlock({ ...entrada, startUtc: "no-es-fecha" })).rejects.toMatchObject({ code: "invalid" });
    expect(falsa.de(schema.booking)).toEqual([]);
  });
});

// ── T21b · proponer un cambio ────────────────────────────────────────────────

import {
  proponerCambio,
  resumenDePropuesta,
  simularCambio,
  solicitudPendienteDe,
} from "@/server/agenda/profesionales/solicitudes";

const actor = {
  userId: "u_sup", memberId: "mem_sup", organizationId: "org_1", role: "supervisor", politica: {},
} as unknown as SessionContext;

const TZ = "America/Bogota";
const NOMBRES = { sede: { sede_p: "Poblado", sede_l: "Laureles" } };
/** Instante UTC de una hora de pared de Bogotá. */
const bogota = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-05:00`);
const AHORA = bogota("2026-12-20", "10:00");

const horario = (...franjas: FranjaDto[]): PropuestaCambio => ({ tipo: "horario", franjas });
const ausenciaDe = (desde: string, hasta: string, motivo: string | null = null): PropuestaCambio => ({
  tipo: "ausencia", desdeUtc: bogota("2026-12-21", desde).toISOString(), hastaUtc: bogota("2026-12-21", hasta).toISOString(), motivo,
});

describe("resumenDePropuesta", () => {
  it("una ausencia de un día: «No atiende el {fecha} de {hora} a {hora}.»", () => {
    expect(resumenDePropuesta([], ausenciaDe("14:00", "17:30"), NOMBRES, TZ)).toBe(
      "No atiende el lunes 21 de diciembre de 14:00 a 17:30."
    );
  });

  it("una ausencia de varios días lo dice con las dos fechas", () => {
    const p: PropuestaCambio = {
      tipo: "ausencia", desdeUtc: bogota("2026-12-21", "08:00").toISOString(),
      hastaUtc: bogota("2026-12-23", "18:00").toISOString(), motivo: "Congreso",
    };
    expect(resumenDePropuesta([], p, NOMBRES, TZ)).toBe(
      "No atiende del lunes 21 de diciembre a las 08:00 al miércoles 23 de diciembre a las 18:00."
    );
  });

  it("una ausencia que acaba a medianoche (todo el día) dice 24:00", () => {
    const p: PropuestaCambio = {
      tipo: "ausencia", desdeUtc: bogota("2026-12-21", "00:00").toISOString(),
      hastaUtc: bogota("2026-12-22", "00:00").toISOString(), motivo: null,
    };
    expect(resumenDePropuesta([], p, NOMBRES, TZ)).toBe("No atiende el lunes 21 de diciembre de 00:00 a 24:00.");
  });

  it("un horario que quita una tarde: «Deja el lunes de 14:00 a 18:00 en Poblado.»", () => {
    const vigentes = [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00")];
    expect(resumenDePropuesta(vigentes, horario(franja("mon", "08:00", "12:00")), NOMBRES, TZ)).toBe(
      "Deja el lunes de 14:00 a 18:00 en Poblado."
    );
  });

  it("un horario que añade un día: «Añade el sábado de 08:00 a 10:00 en Poblado.»", () => {
    const vigentes = [franja("mon", "08:00", "12:00")];
    expect(
      resumenDePropuesta(vigentes, horario(franja("mon", "08:00", "12:00"), franja("sat", "08:00", "10:00")), NOMBRES, TZ)
    ).toBe("Añade el sábado de 08:00 a 10:00 en Poblado.");
  });

  it("lo que deja va antes que lo que añade, cada cosa por día de la semana", () => {
    const vigentes = [franja("mon", "14:00", "18:00"), franja("tue", "08:00", "12:00", "sede_l")];
    const propuesta = horario(franja("sat", "08:00", "10:00"), franja("fri", "08:00", "12:00", "sede_l"));
    expect(resumenDePropuesta(vigentes, propuesta, NOMBRES, TZ)).toBe(
      "Deja el lunes de 14:00 a 18:00 en Poblado. Deja el martes de 08:00 a 12:00 en Laureles. " +
        "Añade el viernes de 08:00 a 12:00 en Laureles. Añade el sábado de 08:00 a 10:00 en Poblado."
    );
  });

  it("el ejemplo del plan: deja el lunes por la tarde y añade el sábado", () => {
    const vigentes = [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00")];
    const propuesta = horario(franja("mon", "08:00", "12:00"), franja("sat", "08:00", "10:00"));
    expect(resumenDePropuesta(vigentes, propuesta, NOMBRES, TZ)).toBe(
      "Deja el lunes de 14:00 a 18:00 en Poblado. Añade el sábado de 08:00 a 10:00 en Poblado."
    );
  });

  it("una franja con los mismos horarios y otros servicios es «Cambia lo que atiende»", () => {
    const vigentes = [franja("thu", "08:00", "12:00", "sede_l", null)];
    const propuesta = horario(franja("thu", "08:00", "12:00", "sede_l", ["svc_endo"]));
    expect(resumenDePropuesta(vigentes, propuesta, NOMBRES, TZ)).toBe(
      "Cambia lo que atiende el jueves de 08:00 a 12:00 en Laureles."
    );
  });

  it("sin diferencias: «Sin cambios en el horario.»", () => {
    const v = [franja("mon", "08:00", "12:00")];
    expect(resumenDePropuesta(v, horario(franja("mon", "08:00", "12:00")), NOMBRES, TZ)).toBe("Sin cambios en el horario.");
  });

  it("una sede que no está en los nombres no rompe el texto", () => {
    expect(resumenDePropuesta([franja("mon", "08:00", "12:00", "sede_x")], horario(), NOMBRES, TZ)).toBe(
      "Deja el lunes de 08:00 a 12:00 en otra sede."
    );
  });
});

const profesionalRuiz = [{ id: "prof_1", nombre: "Dra. Ruiz", activo: true }];
const vigentesRuiz = [
  { id: "fr_1", dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds: null },
  { id: "fr_2", dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sede_p", servicioIds: null },
];
const sedes = [{ id: "sede_p", nombre: "Poblado" }, { id: "sede_l", nombre: "Laureles" }];
/** Una cita futura de Ruiz el lunes 21 a las 15:00, en Poblado. */
const citaLunes15 = {
  id: "bk_1", scheduledAt: bogota("2026-12-21", "15:00"), durationMinutes: 30, sedeId: "sede_p",
  servicioId: "svc_a", contactoNombre: "Ana", servicioNombre: "Valoración",
};

function escenario(opciones: { citas?: unknown[]; solicitudAbierta?: boolean } = {}) {
  falsa.con(schema.profesional, profesionalRuiz);
  falsa.con(schema.franjaProfesional, vigentesRuiz);
  falsa.con(schema.sede, sedes);
  falsa.con(schema.booking, opciones.citas ?? []);
  falsa.con(schema.solicitudCambio, opciones.solicitudAbierta ? [{ id: "sol_vieja" }] : []);
}

const quitarLaTarde = horario(franja("mon", "08:00", "12:00"));
const ids = (e: { valores?: unknown }[]) => e.map((x) => x.valores as Record<string, unknown>);

describe("proponerCambio · sin citas afectadas", () => {
  it("075 S1 un cambio propio sin citas crea cambio_aplicado", async () => {
    escenario();
    h.permiso = "propio";
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toEqual({ estado: "aplicado" });
    // Se aplicó el horario nuevo…
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
    // …y quien configura se entera: un pendiente cambio_aplicado en Poblado.
    const pendientes = ids(falsa.de(schema.pendienteAgenda, "insert"));
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({
      tipo: "cambio_aplicado", sedeId: "sede_p", profesionalId: "prof_1",
      detalle: { tipo: "cambio_aplicado", resumen: "Dra. Ruiz: Deja el lunes de 14:00 a 18:00 en Poblado." },
    });
    expect(falsa.de(schema.solicitudCambio)).toEqual([]);
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).toContain("agenda.pendientes");
  });

  it("S1 quien configura (directo) aplica sin dejar pendiente", async () => {
    escenario();
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toEqual({ estado: "aplicado" });
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
    expect(falsa.de(schema.pendienteAgenda)).toEqual([]);
  });

  it("S1 un cambio propio que toca dos sedes deja un pendiente por sede, cada uno con lo suyo", async () => {
    escenario();
    h.permiso = "propio";
    const propuesta = horario(
      franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"), franja("sat", "08:00", "10:00", "sede_l")
    );
    await proponerCambio(actor, "prof_1", propuesta, AHORA);
    const pendientes = ids(falsa.de(schema.pendienteAgenda, "insert"));
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({
      sedeId: "sede_l", detalle: { resumen: "Dra. Ruiz: Añade el sábado de 08:00 a 10:00 en Laureles." },
    });
  });

  it("S1 un cambio propio que no cambia nada no deja pendientes", async () => {
    escenario();
    h.permiso = "propio";
    await proponerCambio(actor, "prof_1", horario(franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00")), AHORA);
    expect(falsa.de(schema.pendienteAgenda)).toEqual([]);
  });

  it("S1 una ausencia propia sin citas crea el bloqueo con el profesional y deja un pendiente", async () => {
    escenario();
    h.permiso = "propio";
    const r = await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "17:30", "Congreso"), AHORA);
    expect(r).toEqual({ estado: "aplicado" });
    const [bloqueo] = falsa.de(schema.booking, "insert");
    expect(bloqueo?.valores).toMatchObject({
      kind: "block", profesionalId: "prof_1", notes: "Congreso", durationMinutes: 210,
      scheduledAt: bogota("2026-12-21", "14:00"),
    });
    expect(ids(falsa.de(schema.pendienteAgenda, "insert"))[0]).toMatchObject({
      tipo: "cambio_aplicado", sedeId: "sede_p",
      detalle: { resumen: "Dra. Ruiz: No atiende el lunes 21 de diciembre de 14:00 a 17:30." },
    });
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
  });

  it("pidió permiso con las sedes de lo vigente y de lo propuesto", async () => {
    escenario();
    await proponerCambio(actor, "prof_1", horario(franja("sat", "08:00", "10:00", "sede_l")), AHORA);
    expect(h.permisoPidio).toEqual([{ profesionalId: "prof_1", sedeIds: ["sede_l", "sede_p"] }]);
  });

  it("sin permiso → rechazado sin_permiso y no escribe nada", async () => {
    escenario();
    h.permiso = "no";
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toMatchObject({ estado: "rechazado", codigo: "sin_permiso" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("un profesional que no existe → sin_permiso (no revela nada)", async () => {
    escenario();
    falsa.con(schema.profesional, []);
    expect(await proponerCambio(actor, "prof_x", quitarLaTarde, AHORA)).toMatchObject({ codigo: "sin_permiso" });
  });
});

describe("proponerCambio · con citas afectadas", () => {
  it("075 S2 un cambio con citas afectadas queda pendiente", async () => {
    escenario({ citas: [citaLunes15] });
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toMatchObject({ estado: "pendiente", afectadas: 1 });
    expect((r as { solicitudId: string }).solicitudId).toMatch(/^sol_/);

    const [solicitud] = ids(falsa.de(schema.solicitudCambio, "insert"));
    expect(solicitud).toMatchObject({
      organizationId: "org_1", profesionalId: "prof_1", tipo: "horario", autorUserId: "u_sup",
      propuesta: quitarLaTarde,
    });
    // Un pendiente solicitud_cambio por sede con citas afectadas.
    const pendientes = ids(falsa.de(schema.pendienteAgenda, "insert"));
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({
      tipo: "solicitud_cambio", sedeId: "sede_p", profesionalId: "prof_1", solicitudId: solicitud!.id,
      detalle: {
        tipo: "solicitud_cambio", afectadas: 1,
        resumen: "Dra. Ruiz: Deja el lunes de 14:00 a 18:00 en Poblado.",
      },
    });
    expect(h.publicados.map((p) => (p.event as { type: string }).type)).toContain("agenda.pendientes");
  });

  it("075 AO4 una propuesta con afectadas no cambia las franjas", async () => {
    escenario({ citas: [citaLunes15] });
    await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
    expect(falsa.de(schema.booking)).toEqual([]);
  });

  it("AO4 una ausencia con citas encima tampoco crea el bloqueo", async () => {
    escenario({ citas: [citaLunes15] });
    const r = await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "17:00"), AHORA);
    expect(r).toMatchObject({ estado: "pendiente", afectadas: 1 });
    expect(falsa.de(schema.booking)).toEqual([]);
    expect(ids(falsa.de(schema.solicitudCambio, "insert"))[0]).toMatchObject({ tipo: "ausencia" });
  });

  it("S2 un pendiente por cada sede con citas afectadas, con su propia cuenta", async () => {
    const enLaureles = { ...citaLunes15, id: "bk_2", sedeId: "sede_l" };
    const otraEnPoblado = { ...citaLunes15, id: "bk_3", scheduledAt: bogota("2026-12-21", "16:00") };
    escenario({ citas: [citaLunes15, enLaureles, otraEnPoblado] });
    falsa.con(schema.franjaProfesional, [
      ...vigentesRuiz, { id: "fr_9", dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sede_l", servicioIds: null },
    ]);
    const r = await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "17:00"), AHORA);
    expect(r).toMatchObject({ estado: "pendiente", afectadas: 3 });
    const porSede = Object.fromEntries(
      ids(falsa.de(schema.pendienteAgenda, "insert")).map((p) => [p.sedeId, (p.detalle as { afectadas: number }).afectadas])
    );
    expect(porSede).toEqual({ sede_p: 2, sede_l: 1 });
  });

  it("S2 una cita sin sede deja un pendiente sin sede", async () => {
    escenario({ citas: [{ ...citaLunes15, sedeId: null }] });
    await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "17:00"), AHORA);
    expect(ids(falsa.de(schema.pendienteAgenda, "insert"))[0]).toMatchObject({ sedeId: null });
  });

  it("S2 una cita que sí cabe en el horario nuevo no cuenta", async () => {
    escenario({ citas: [{ ...citaLunes15, scheduledAt: bogota("2026-12-21", "09:00") }] });
    expect(await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA)).toEqual({ estado: "aplicado" });
  });

  it("segunda propuesta con una solicitud abierta → ya_hay_solicitud, sin escribir", async () => {
    escenario({ citas: [citaLunes15], solicitudAbierta: true });
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toMatchObject({ estado: "rechazado", codigo: "ya_hay_solicitud" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("la carrera: la base rechaza la segunda solicitud abierta (23505) → ya_hay_solicitud", async () => {
    escenario({ citas: [citaLunes15] });
    falsa.fallos.insert.push(Object.assign(new Error("único"), { code: "23505" }));
    const r = await proponerCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toMatchObject({ estado: "rechazado", codigo: "ya_hay_solicitud" });
  });
});

describe("proponerCambio · validación", () => {
  it("franjas que se cruzan → franjas_invalidas con el mensaje de validarFranjas", async () => {
    escenario();
    const r = await proponerCambio(actor, "prof_1", horario(franja("mon", "08:00", "12:00"), franja("mon", "11:00", "13:00")), AHORA);
    expect(r).toEqual({ estado: "rechazado", codigo: "franjas_invalidas", mensaje: "Dos franjas del lunes se cruzan." });
    expect(falsa.escrituras).toEqual([]);
  });

  it("una sede que ya no existe (llave rota) → franjas_invalidas, no un error", async () => {
    escenario();
    falsa.fallos.insert.push(Object.assign(new Error("llave"), { code: "23503" }));
    const r = await proponerCambio(actor, "prof_1", horario(franja("mon", "08:00", "12:00", "sede_borrada")), AHORA);
    expect(r).toMatchObject({ estado: "rechazado", codigo: "franjas_invalidas" });
  });

  it("ausencia con fin igual al inicio → rango_invalido", async () => {
    escenario();
    expect(await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "14:00"), AHORA)).toMatchObject({ codigo: "rango_invalido" });
  });

  it("ausencia con fin anterior al inicio → rango_invalido", async () => {
    escenario();
    expect(await proponerCambio(actor, "prof_1", ausenciaDe("17:00", "14:00"), AHORA)).toMatchObject({ codigo: "rango_invalido" });
  });

  it("ausencia con fechas que no son fechas → rango_invalido", async () => {
    escenario();
    const rota: PropuestaCambio = { tipo: "ausencia", desdeUtc: "mañana", hastaUtc: "pasado", motivo: null };
    expect(await proponerCambio(actor, "prof_1", rota, AHORA)).toMatchObject({ codigo: "rango_invalido" });
  });

  it("ausencia de más de 31 días → rango_invalido; de exactamente 31 días se acepta", async () => {
    escenario();
    const desde = bogota("2026-12-21", "00:00");
    const con = (dias: number): PropuestaCambio => ({
      tipo: "ausencia", desdeUtc: desde.toISOString(),
      hastaUtc: new Date(desde.getTime() + dias * 86_400_000).toISOString(), motivo: null,
    });
    expect(await proponerCambio(actor, "prof_1", con(31), AHORA)).toEqual({ estado: "aplicado" });
    const [bloqueo] = falsa.de(schema.booking, "insert");
    expect((bloqueo?.valores as { durationMinutes: number }).durationMinutes).toBe(44_640);
    falsa.reset();
    escenario();
    expect(await proponerCambio(actor, "prof_1", con(31.001), AHORA)).toMatchObject({ codigo: "rango_invalido" });
  });

  it("ausencia que ya pasó entera → rango_invalido; una que sigue en curso se acepta", async () => {
    escenario();
    const pasada: PropuestaCambio = {
      tipo: "ausencia", desdeUtc: bogota("2026-12-18", "08:00").toISOString(),
      hastaUtc: bogota("2026-12-19", "08:00").toISOString(), motivo: null,
    };
    expect(await proponerCambio(actor, "prof_1", pasada, AHORA)).toMatchObject({ codigo: "rango_invalido" });
    const enCurso: PropuestaCambio = {
      tipo: "ausencia", desdeUtc: bogota("2026-12-20", "08:00").toISOString(),
      hastaUtc: bogota("2026-12-20", "18:00").toISOString(), motivo: null,
    };
    expect(await proponerCambio(actor, "prof_1", enCurso, AHORA)).toEqual({ estado: "aplicado" });
  });

  it("ausencia que se cruza con otra ausencia (23P01 del bloqueo) → rango_invalido", async () => {
    escenario();
    falsa.fallos.insert.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    const r = await proponerCambio(actor, "prof_1", ausenciaDe("14:00", "17:00"), AHORA);
    expect(r).toMatchObject({ estado: "rechazado", codigo: "rango_invalido", mensaje: "Ya tiene una ausencia en esas horas" });
  });

  it("075 M6 una ausencia que choca con una cita ya empezada lo dice", async () => {
    escenario();
    const empezada = { id: "bk_9", scheduledAt: bogota("2026-12-20", "09:00"), durationMinutes: 60 };
    // 1ª lectura (citas futuras): ninguna; 2ª (¿qué choca?): la cita que ya empezó.
    falsa.conEnOrden(schema.booking, [[], [empezada]]);
    falsa.fallos.insert.push(Object.assign(new Error("exclusion"), { code: "23P01" }));
    const r = await proponerCambio(
      actor, "prof_1",
      { tipo: "ausencia", desdeUtc: bogota("2026-12-20", "08:00").toISOString(), hastaUtc: bogota("2026-12-20", "18:00").toISOString(), motivo: null },
      AHORA
    );
    expect(r).toMatchObject({ estado: "rechazado", codigo: "rango_invalido", mensaje: "Tiene una cita en esas horas." });
  });
});

describe("simularCambio", () => {
  it("devuelve las citas afectadas con su detalle y no escribe nada", async () => {
    escenario({ citas: [citaLunes15] });
    const r = await simularCambio(actor, "prof_1", quitarLaTarde, AHORA);
    expect(r).toEqual({
      estado: "simulado",
      afectadas: [{
        bookingId: "bk_1", label: "lun 21 dic, 15:00", startUtc: bogota("2026-12-21", "15:00").toISOString(),
        contactoNombre: "Ana", servicioNombre: "Valoración", sedeId: "sede_p",
      }],
    });
    expect(falsa.escrituras).toEqual([]);
  });

  it("sin citas afectadas, la lista va vacía", async () => {
    escenario();
    expect(await simularCambio(actor, "prof_1", quitarLaTarde, AHORA)).toEqual({ estado: "simulado", afectadas: [] });
  });

  it("con una solicitud ya abierta igual simula (el aviso es de quien guarda)", async () => {
    escenario({ solicitudAbierta: true });
    expect(await simularCambio(actor, "prof_1", quitarLaTarde, AHORA)).toMatchObject({ estado: "simulado" });
  });

  it("rechaza lo mismo que proponerCambio: permiso y franjas mal", async () => {
    escenario();
    h.permiso = "no";
    expect(await simularCambio(actor, "prof_1", quitarLaTarde, AHORA)).toMatchObject({ estado: "rechazado", codigo: "sin_permiso" });
    h.permiso = "directo";
    expect(
      await simularCambio(actor, "prof_1", horario(franja("mon", "12:00", "08:00")), AHORA)
    ).toMatchObject({ estado: "rechazado", codigo: "franjas_invalidas" });
    expect(await simularCambio(actor, "prof_1", ausenciaDe("17:00", "14:00"), AHORA)).toMatchObject({ codigo: "rango_invalido" });
  });
});

describe("solicitudPendienteDe", () => {
  const filaSolicitud = {
    id: "sol_1", tipo: "horario", estado: "pendiente", propuesta: quitarLaTarde,
    createdAt: new Date("2026-12-20T15:00:00Z"), profesionalNombre: "Dra. Ruiz", autorNombre: "Sara",
  };

  it("sin solicitud abierta → null", async () => {
    escenario();
    expect(await solicitudPendienteDe("org_1", "prof_1")).toBeNull();
  });

  it("devuelve la solicitud con su resumen, las citas que siguen afectadas y los permisos en false", async () => {
    escenario({ citas: [citaLunes15] });
    falsa.con(schema.solicitudCambio, [filaSolicitud]);
    const dto = await solicitudPendienteDe("org_1", "prof_1", AHORA);
    expect(dto).toMatchObject({
      id: "sol_1", profesional: { id: "prof_1", nombre: "Dra. Ruiz" }, tipo: "horario", estado: "pendiente",
      propuesta: quitarLaTarde, resumen: "Deja el lunes de 14:00 a 18:00 en Poblado.", autorNombre: "Sara",
      createdAt: "2026-12-20T15:00:00.000Z", puedoAprobar: false, puedoRetirar: false,
    });
    expect(dto?.afectadas.map((a) => a.bookingId)).toEqual(["bk_1"]);
  });

  it("cuando las citas ya se resolvieron, afectadas va vacía", async () => {
    escenario({ citas: [] });
    falsa.con(schema.solicitudCambio, [filaSolicitud]);
    expect((await solicitudPendienteDe("org_1", "prof_1", AHORA))?.afectadas).toEqual([]);
  });
});

// ── T21c · rutas del horario de un profesional ───────────────────────────────

import { GET as leerHorario, PUT as guardarHorario } from "@/app/api/agenda/profesionales/[id]/franjas/route";

const ctx = { params: Promise.resolve({ id: "prof_1" }) };
const putFranjas = (cuerpo: unknown, simular = false) =>
  guardarHorario(
    new Request(`http://localhost/api/agenda/profesionales/prof_1/franjas${simular ? "?simular=1" : ""}`, {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
    }),
    ctx
  );
const getFranjas = () => leerHorario(new Request("http://localhost/api/agenda/profesionales/prof_1/franjas"), ctx);
const codigoDe = async (r: Response) => ((await r.json()) as { error: { code: string; message: string } }).error;

/** Lo que dejan por escrito las rutas de franjas: sedes y servicios activos que existen. */
function referencias(opciones: { sedes?: string[]; servicios?: string[] } = {}) {
  falsa.con(schema.sede, (opciones.sedes ?? ["sede_p", "sede_l"]).map((id) => ({ id, nombre: id })));
  falsa.con(schema.servicio, (opciones.servicios ?? ["svc_a", "svc_endo"]).map((id) => ({ id, especialidadId: null, activo: true })));
}

describe("GET /api/agenda/profesionales/{id}/franjas", () => {
  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await getFranjas()).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await getFranjas()).status).toBe(404);
  });

  it("devuelve horario, ausencias futuras, solicitud, lo que cae fuera del negocio, zona y permiso", async () => {
    escenario();
    falsa.con(schema.franjaProfesional, [
      ...vigentesRuiz,
      { id: "fr_s", dia: "sat", inicio: "07:00", fin: "09:00", sedeId: "sede_p", servicioIds: null },
    ]);
    const ahora = Date.now();
    falsa.con(schema.booking, [
      // Una ausencia que sigue en curso y otra que ya pasó entera: solo sale la primera.
      { id: "bk_aus1", scheduledAt: new Date(ahora + 3_600_000), durationMinutes: 120, notes: "Congreso" },
      { id: "bk_vieja", scheduledAt: new Date(ahora - 7_200_000), durationMinutes: 60, notes: null },
    ]);
    const r = await getFranjas();
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.profesional).toMatchObject({ id: "prof_1", nombre: "Dra. Ruiz" });
    expect(cuerpo.franjas.map((f: FranjaDto) => `${f.dia} ${f.inicio}-${f.fin}`)).toEqual([
      "mon 08:00-12:00", "mon 14:00-18:00", "sat 07:00-09:00",
    ]);
    expect(cuerpo.ausencias).toEqual([{
      id: "bk_aus1", desdeUtc: new Date(ahora + 3_600_000).toISOString(),
      hastaUtc: new Date(ahora + 3_600_000 + 7_200_000).toISOString(), motivo: "Congreso",
    }]);
    expect(cuerpo.solicitud).toBeNull();
    expect(cuerpo.fueraDelHorarioDelNegocio).toEqual([{ dia: "sat", inicio: "07:00", fin: "08:00" }]);
    expect(cuerpo.timezone).toBe("America/Bogota");
    expect(cuerpo.puedo).toBe("directo");
  });

  it("el propio profesional lee su horario con puedo «propio»", async () => {
    escenario();
    h.permiso = "propio";
    expect((await (await getFranjas()).json()).puedo).toBe("propio");
  });

  it("075 P3 el propio profesional recibe las sedes activas: su cuenta no lee Ajustes → Sedes", async () => {
    escenario();
    h.permiso = "propio";
    falsa.con(schema.sede, [
      { id: "sede_p", nombre: "Poblado", predeterminada: true },
      { id: "sede_l", nombre: "Laureles", predeterminada: false },
    ]);

    const cuerpo = await (await getFranjas()).json();

    // Solo id y nombre: ni la dirección ni el enlace de Maps salen de aquí.
    expect(cuerpo.sedes).toEqual([
      { id: "sede_p", nombre: "Poblado" },
      { id: "sede_l", nombre: "Laureles" },
    ]);
  });

  it("quien configura no recibe `sedes`: las lee de Ajustes → Sedes, con su alcance (control)", async () => {
    escenario();
    h.permiso = "directo";
    falsa.con(schema.sede, [{ id: "sede_p", nombre: "Poblado", predeterminada: true }]);

    const cuerpo = await (await getFranjas()).json();

    expect("sedes" in cuerpo).toBe(false);
  });

  it("sin permiso sobre ese horario → 403 forbidden", async () => {
    escenario();
    h.permiso = "no";
    const r = await getFranjas();
    expect(r.status).toBe(403);
    expect((await codigoDe(r)).code).toBe("forbidden");
  });

  it("un profesional que no existe → 404 not_found", async () => {
    escenario();
    falsa.con(schema.profesional, []);
    const r = await getFranjas();
    expect(r.status).toBe(404);
    expect((await codigoDe(r)).code).toBe("not_found");
  });

  it("con una solicitud abierta la devuelve", async () => {
    escenario({ citas: [citaLunes15] });
    falsa.con(schema.solicitudCambio, [{
      id: "sol_1", tipo: "horario", estado: "pendiente", propuesta: quitarLaTarde,
      createdAt: new Date("2026-12-20T15:00:00Z"), profesionalNombre: "Dra. Ruiz", autorNombre: "Sara",
    }]);
    const cuerpo = await (await getFranjas()).json();
    // T53: la ruta pasa a quien llama, y los permisos se calculan de verdad (antes valían false).
    // El supervisor de esta prueba opera las sedes que la base falsa le devuelve, entre ellas la de la cita.
    expect(cuerpo.solicitud).toMatchObject({ id: "sol_1", estado: "pendiente", puedoAprobar: true });
  });
});

describe("PUT /api/agenda/profesionales/{id}/franjas", () => {
  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await putFranjas({ franjas: [] })).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await putFranjas({ franjas: [] })).status).toBe(404);
  });

  it("075 R06 una franja con la lista de servicios vacía es 422 invalid_body (también simulando) y no escribe; null sigue siendo «todos»", async () => {
    escenario();
    referencias();
    for (const simular of [false, true]) {
      const r = await putFranjas({ franjas: [{ ...franja("mon", "08:00", "12:00"), servicioIds: [] }] }, simular);
      expect(r.status).toBe(422);
      expect((await codigoDe(r)).code).toBe("invalid_body");
    }
    expect(falsa.escrituras).toEqual([]);

    const todos = await putFranjas({ franjas: [{ ...franja("mon", "08:00", "12:00"), servicioIds: null }] });
    expect(todos.status).toBe(200);
  });

  it("un horario sin citas afectadas se aplica: 200 aplicado", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00")] });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ estado: "aplicado" });
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
  });

  it("D4 el 200 trae lo que queda fuera del horario del negocio", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("sat", "07:00", "12:00")] });
    expect(await r.json()).toEqual({
      estado: "aplicado", fueraDelHorarioDelNegocio: [{ dia: "sat", inicio: "07:00", fin: "08:00" }],
    });
  });

  it("un horario que deja citas fuera → 202 pendiente con su solicitud, sin tocar las franjas", async () => {
    escenario({ citas: [citaLunes15] });
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00")] });
    expect(r.status).toBe(202);
    const cuerpo = await r.json();
    expect(cuerpo).toMatchObject({ estado: "pendiente", afectadas: 1 });
    expect(cuerpo.solicitudId).toMatch(/^sol_/);
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
  });

  it("?simular=1 devuelve las citas afectadas y no escribe nada", async () => {
    escenario({ citas: [citaLunes15] });
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00")] }, true);
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.afectadas).toHaveLength(1);
    expect(cuerpo.afectadas[0]).toMatchObject({ bookingId: "bk_1", contactoNombre: "Ana", servicioNombre: "Valoración" });
    expect(falsa.escrituras).toEqual([]);
    expect(h.publicados).toEqual([]);
  });

  it("?simular=1 también valida: franjas cruzadas → 422 franjas_invalidas, sin escribir", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00"), franja("mon", "11:00", "13:00")] }, true);
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("franjas_invalidas");
    expect(falsa.escrituras).toEqual([]);
  });

  it("D1 franjas que se cruzan → 422 franjas_invalidas y el mensaje dice cuál", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00"), franja("mon", "11:00", "13:00")] });
    expect(r.status).toBe(422);
    expect(await codigoDe(r)).toEqual({ code: "franjas_invalidas", message: "Dos franjas del lunes se cruzan." });
    expect(falsa.escrituras).toEqual([]);
  });

  it("D1 una franja que acaba antes de empezar → 422 franjas_invalidas", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "12:00", "08:00")] });
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("franjas_invalidas");
  });

  it("una sede inactiva o que no existe → 422 franjas_invalidas, sin escribir", async () => {
    escenario();
    referencias({ sedes: ["sede_l"] }); // sede_p está retirada: la consulta de activas no la trae
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00", "sede_p")] });
    expect(r.status).toBe(422);
    const error = await codigoDe(r);
    expect(error.code).toBe("franjas_invalidas");
    expect(error.message).toMatch(/sede/i);
    expect(falsa.escrituras).toEqual([]);
  });

  it("un servicio inactivo o ajeno en servicioIds → 422 franjas_invalidas", async () => {
    escenario();
    referencias({ servicios: ["svc_a"] });
    const r = await putFranjas({ franjas: [franja("thu", "08:00", "12:00", "sede_p", ["svc_a", "svc_endo"])] });
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("franjas_invalidas");
    expect(falsa.escrituras).toEqual([]);
  });

  it("D2 un servicio activo en servicioIds se guarda", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [franja("thu", "08:00", "12:00", "sede_p", ["svc_endo"])] });
    expect(r.status).toBe(200);
    const valores = falsa.de(schema.franjaProfesional, "insert")[0]!.valores as { servicioIds: string[] }[];
    expect(valores[0]!.servicioIds).toEqual(["svc_endo"]);
  });

  it("una solicitud ya abierta → 409 ya_hay_solicitud", async () => {
    escenario({ citas: [citaLunes15], solicitudAbierta: true });
    referencias();
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00")] });
    expect(r.status).toBe(409);
    expect((await codigoDe(r)).code).toBe("ya_hay_solicitud");
  });

  it("D1 sin permiso sobre ese horario → 403 forbidden, antes de mirar sedes y servicios", async () => {
    escenario();
    referencias({ sedes: [] });
    h.permiso = "no";
    const r = await putFranjas({ franjas: [franja("mon", "08:00", "12:00")] });
    expect(r.status).toBe(403);
    expect((await codigoDe(r)).code).toBe("forbidden");
    expect(falsa.escrituras).toEqual([]);
  });

  it("un profesional que no existe → 404", async () => {
    escenario();
    falsa.con(schema.profesional, []);
    expect((await putFranjas({ franjas: [] })).status).toBe(404);
  });

  it("un cuerpo que no es el esperado → 422 invalid_body", async () => {
    escenario();
    expect((await codigoDe(await putFranjas({ franjas: "lunes" }))).code).toBe("invalid_body");
    expect((await codigoDe(await putFranjas({ franjas: [{ dia: "lunes", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds: null }] }))).code).toBe("invalid_body");
  });

  it("un horario vacío (deja de atender) es válido", async () => {
    escenario();
    referencias();
    const r = await putFranjas({ franjas: [] });
    expect(r.status).toBe(200);
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete"]);
  });
});

// ── T21d · rutas de ausencias ────────────────────────────────────────────────

import { POST as crearAusencia } from "@/app/api/agenda/ausencias/route";
import { DELETE as quitarAusencia } from "@/app/api/agenda/ausencias/[id]/route";

const manana = (hhmm: string) => {
  const dia = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return new Date(`${dia}T${hhmm}:00Z`);
};
const postAusencia = (cuerpo: unknown, simular = false) =>
  crearAusencia(
    new Request(`http://localhost/api/agenda/ausencias${simular ? "?simular=1" : ""}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
    })
  );
const ausenciaBody = (desde = manana("15:00"), hasta = manana("17:00"), extra: Record<string, unknown> = {}) => ({
  profesionalId: "prof_1", desdeUtc: desde.toISOString(), hastaUtc: hasta.toISOString(), ...extra,
});
const borrar = (id: string) =>
  quitarAusencia(new Request(`http://localhost/api/agenda/ausencias/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });

describe("POST /api/agenda/ausencias", () => {
  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await postAusencia(ausenciaBody())).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await postAusencia(ausenciaBody())).status).toBe(404);
  });

  it("D3 una ausencia sin citas se aplica: 200 aplicado y queda un bloqueo con el profesional y el motivo", async () => {
    escenario();
    const r = await postAusencia(ausenciaBody(manana("15:00"), manana("17:00"), { motivo: "Congreso" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "aplicado" });
    const [bloqueo] = falsa.de(schema.booking, "insert");
    expect(bloqueo?.valores).toMatchObject({ kind: "block", profesionalId: "prof_1", notes: "Congreso", durationMinutes: 120 });
  });

  it("S2 una ausencia con citas encima → 202 pendiente y no crea el bloqueo", async () => {
    const encima = { ...citaLunes15, scheduledAt: manana("15:30") };
    escenario({ citas: [encima] });
    const r = await postAusencia(ausenciaBody());
    expect(r.status).toBe(202);
    expect(await r.json()).toMatchObject({ estado: "pendiente", afectadas: 1 });
    expect(falsa.de(schema.booking)).toEqual([]);
  });

  it("?simular=1 devuelve las citas afectadas y no escribe nada", async () => {
    const encima = { ...citaLunes15, scheduledAt: manana("15:30") };
    escenario({ citas: [encima] });
    const r = await postAusencia(ausenciaBody(), true);
    expect(r.status).toBe(200);
    expect((await r.json()).afectadas.map((a: { bookingId: string }) => a.bookingId)).toEqual(["bk_1"]);
    expect(falsa.escrituras).toEqual([]);
    expect(h.publicados).toEqual([]);
  });

  it("D3 hastaUtc <= desdeUtc → 422 rango_invalido (también simulando)", async () => {
    escenario();
    for (const simular of [false, true]) {
      const r = await postAusencia(ausenciaBody(manana("17:00"), manana("15:00")), simular);
      expect(r.status).toBe(422);
      expect((await codigoDe(r)).code).toBe("rango_invalido");
    }
    expect((await codigoDe(await postAusencia(ausenciaBody(manana("15:00"), manana("15:00"))))).code).toBe("rango_invalido");
    expect(falsa.escrituras).toEqual([]);
  });

  it("075 R04 una fecha fuera de 2000–2100 es 422 rango_invalido (no 500), también simulando, y no escribe", async () => {
    escenario();
    const fuera: [string, string][] = [
      ["+010000-01-01T00:00:00.000Z", "+010000-01-02T00:00:00.000Z"],
      ["+275759-01-01T00:00:00.000Z", "+275759-01-02T00:00:00.000Z"],
      ["9999-12-31T23:00:00Z", "+010000-01-01T02:00:00.000Z"],
      ["9999-06-01T00:00:00Z", "9999-06-02T00:00:00Z"],
      ["2026-02-30T10:00:00Z", manana("17:00").toISOString()],
    ];
    for (const [desdeUtc, hastaUtc] of fuera) {
      for (const simular of [false, true]) {
        const r = await postAusencia({ profesionalId: "prof_1", desdeUtc, hastaUtc }, simular);
        expect(r.status, `${desdeUtc} → ${hastaUtc}`).toBe(422);
        expect((await codigoDe(r)).code).toBe("rango_invalido");
      }
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("más de 31 días → 422 rango_invalido", async () => {
    escenario();
    const hasta = new Date(manana("15:00").getTime() + 32 * 86_400_000);
    expect((await codigoDe(await postAusencia(ausenciaBody(manana("15:00"), hasta)))).code).toBe("rango_invalido");
  });

  it("una que ya pasó entera → 422 rango_invalido", async () => {
    escenario();
    const ayer = new Date(Date.now() - 2 * 86_400_000);
    const r = await postAusencia(ausenciaBody(ayer, new Date(ayer.getTime() + 3_600_000)));
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("rango_invalido");
  });

  it("otra solicitud abierta → 409 ya_hay_solicitud", async () => {
    escenario({ citas: [{ ...citaLunes15, scheduledAt: manana("15:30") }], solicitudAbierta: true });
    const r = await postAusencia(ausenciaBody());
    expect(r.status).toBe(409);
    expect((await codigoDe(r)).code).toBe("ya_hay_solicitud");
  });

  it("sin permiso sobre ese horario → 403 forbidden y no escribe", async () => {
    escenario();
    h.permiso = "no";
    const r = await postAusencia(ausenciaBody());
    expect(r.status).toBe(403);
    expect((await codigoDe(r)).code).toBe("forbidden");
    expect(falsa.escrituras).toEqual([]);
  });

  it("un profesional que no existe → 404 not_found", async () => {
    escenario();
    falsa.con(schema.profesional, []);
    const r = await postAusencia(ausenciaBody());
    expect(r.status).toBe(404);
    expect((await codigoDe(r)).code).toBe("not_found");
  });

  it("un cuerpo incompleto → 422 invalid_body", async () => {
    escenario();
    const r = await postAusencia({ profesionalId: "prof_1" });
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("invalid_body");
  });

  it("fechas que no son fechas → 422 rango_invalido, no un error", async () => {
    escenario();
    const r = await postAusencia({ profesionalId: "prof_1", desdeUtc: "mañana", hastaUtc: "pasado mañana" });
    expect(r.status).toBe(422);
    expect((await codigoDe(r)).code).toBe("rango_invalido");
  });

  it("un motivo vacío se guarda como null", async () => {
    escenario();
    await postAusencia(ausenciaBody(manana("15:00"), manana("17:00"), { motivo: "  " }));
    expect(falsa.de(schema.booking, "insert")[0]?.valores).toMatchObject({ notes: null });
  });
});

describe("DELETE /api/agenda/ausencias/{id}", () => {
  const bloqueo = { id: "bk_aus", kind: "block", profesionalId: "prof_1" };

  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await borrar("bk_aus")).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await borrar("bk_aus")).status).toBe(404);
  });

  it("D3 quitar la ausencia la cancela: 200 { ok: true }", async () => {
    escenario();
    falsa.con(schema.booking, [bloqueo]);
    const r = await borrar("bk_aus");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(h.cancelados).toEqual([{ organizationId: "org_1", bookingId: "bk_aus" }]);
  });

  it("una cita que no es un bloqueo → 404 y no se cancela", async () => {
    escenario();
    falsa.con(schema.booking, [{ id: "bk_1", kind: "session", profesionalId: "prof_1" }]);
    const r = await borrar("bk_1");
    expect(r.status).toBe(404);
    expect((await codigoDe(r)).code).toBe("not_found");
    expect(h.cancelados).toEqual([]);
  });

  it("un bloqueo sin profesional (general o de sala) → 404: tiene sus propias rutas", async () => {
    escenario();
    falsa.con(schema.booking, [{ id: "bk_gen", kind: "block", profesionalId: null }]);
    expect((await borrar("bk_gen")).status).toBe(404);
    expect(h.cancelados).toEqual([]);
  });

  it("un id que no existe (o de otra organización) → 404", async () => {
    escenario();
    falsa.con(schema.booking, []);
    expect((await borrar("bk_nadie")).status).toBe(404);
    expect(h.cancelados).toEqual([]);
  });

  it("sin permiso sobre el horario de ese profesional → 403 y no se cancela", async () => {
    escenario();
    falsa.con(schema.booking, [bloqueo]);
    h.permiso = "no";
    const r = await borrar("bk_aus");
    expect(r.status).toBe(403);
    expect(h.cancelados).toEqual([]);
  });

  it("pidió permiso con las sedes del horario vigente del profesional", async () => {
    escenario();
    falsa.con(schema.booking, [bloqueo]);
    await borrar("bk_aus");
    expect(h.permisoPidio).toEqual([{ profesionalId: "prof_1", sedeIds: ["sede_p"] }]);
  });
});
