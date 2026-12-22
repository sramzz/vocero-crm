import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto, PropuestaCambio } from "@/lib/agenda-profesionales";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { dbFalsa as dbFalsaAhora, falsa } from "./helpers/db-falsa-075";

/**
 * 075 T53 — Resolver una solicitud de cambio: leerla con sus permisos,
 * aprobarla, rechazarla y retirarla (plan § 8, contrato § 2.7). La base es de
 * mentira (regla 4): las carreras y el SQL los prueba el guion en vivo; aquí,
 * la decisión del servidor — el UPDATE que reclama la solicitud devuelve su fila
 * al ganador y nada al que llega tarde.
 */

const h = vi.hoisted(() => ({
  publicados: [] as { organizationId: string; event: unknown }[],
  /** Sedes que el actor «lee» (`listarSedes`): el alcance de un supervisor. */
  sedes: [] as { id: string }[],
  /** El perfil de profesional de quien llama; `null` si no tiene cuenta vinculada. */
  perfil: null as { id: string; nombre: string } | null,
  /** Lo que se le pidió a `createBlock` y si debe fallar. */
  bloqueos: [] as Record<string, unknown>[],
  bloqueoFalla: null as unknown,
  /** Para las rutas (T53b): bandera, sesión y rol. */
  on: true,
  sesion: true,
  rol: "owner",
  userId: "u_owner",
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
        userId: h.userId, memberId: `mem_${h.rol}`, organizationId: "org_1",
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
    weeklyHours: { mon: [{ start: "08:00", end: "18:00" }] },
  }),
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  perfilDelActor: async () => h.perfil,
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  createBlock: async (input: Record<string, unknown>) => {
    h.bloqueos.push(input);
    if (h.bloqueoFalla) throw h.bloqueoFalla;
    return { id: "bk_bloqueo" };
  },
}));

import {
  aprobarSolicitud,
  listarSolicitud,
  rechazarSolicitud,
  retirarSolicitud,
  solicitudPendienteDe,
  cerrarSolicitudAbierta,
} from "@/server/agenda/profesionales/solicitudes";
import { BookingError } from "@/server/agenda/service";

const AHORA = new Date("2026-12-20T15:00:00Z");
const bogota = (dia: string, hhmm: string) => new Date(`${dia}T${hhmm}:00-05:00`);

const actorDe = (rol: string, userId = `u_${rol}`): SessionContext => ({
  userId, memberId: `mem_${rol}`, organizationId: "org_1", role: rol, politica: politicaDelRol(rol)!,
});

const franja = (dia: FranjaDto["dia"], inicio: string, fin: string, sedeId = "sede_p"): FranjaDto => ({
  dia, inicio, fin, sedeId, servicioIds: null,
});
const quitarLaTarde: PropuestaCambio = { tipo: "horario", franjas: [franja("mon", "08:00", "12:00")] };
const ausencia: PropuestaCambio = {
  tipo: "ausencia",
  desdeUtc: bogota("2026-12-21", "14:00").toISOString(),
  hastaUtc: bogota("2026-12-21", "17:00").toISOString(),
  motivo: "Congreso",
};

const vigentes = [
  { id: "fr_1", dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p", servicioIds: null },
  { id: "fr_2", dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sede_p", servicioIds: null },
];
/** Una cita futura de la doctora el lunes 21 a las 15:00. */
const cita = (id: string, sedeId: string | null, hora = "15:00") => ({
  id, scheduledAt: bogota("2026-12-21", hora), durationMinutes: 30, sedeId,
  servicioId: "svc_a", contactoNombre: "Ana", servicioNombre: "Valoración",
});

function fila(extra: Record<string, unknown> = {}) {
  return {
    id: "sol_1", profesionalId: "prof_1", tipo: "horario", estado: "pendiente", propuesta: quitarLaTarde,
    createdAt: new Date("2026-12-20T14:00:00Z"), profesionalNombre: "Dra. Ruiz", autorNombre: "Dra. Ruiz",
    autorUserId: "u_profesional", ...extra,
  };
}

/** La solicitud en la base, con las citas que quedan (las afectadas) y los pendientes que dejó por sede. */
function escenario(opciones: { solicitud?: Record<string, unknown>; citas?: unknown[]; pendientesEn?: (string | null)[] } = {}) {
  falsa.con(schema.solicitudCambio, [fila(opciones.solicitud)]);
  falsa.con(schema.franjaProfesional, vigentes);
  falsa.con(schema.sede, [{ id: "sede_p", nombre: "Poblado" }, { id: "sede_l", nombre: "Laureles" }]);
  falsa.con(schema.booking, opciones.citas ?? []);
  falsa.con(schema.pendienteAgenda, (opciones.pendientesEn ?? ["sede_p"]).map((sedeId, i) => ({ id: `pend_${i}`, sedeId })));
}

/** El UPDATE que reclama la solicitud: devuelve su fila a quien llega primero. */
const ganaElReclamo = () => {
  falsa.retornosUpdate = [[{ id: "sol_1" }]];
};

beforeEach(() => {
  falsa.reset();
  h.publicados = [];
  h.sedes = [];
  h.perfil = null;
  h.bloqueos = [];
  h.bloqueoFalla = null;
  h.on = true;
  h.sesion = true;
  h.rol = "owner";
  h.userId = "u_owner";
});

const POBLADO = { id: "sede_p" };
const LAURELES = { id: "sede_l" };

describe("listarSolicitud · lo que ve y puede cada quien", () => {
  it("el propietario ve la solicitud con sus citas afectadas y puede aprobarla y retirarla", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    const dto = await listarSolicitud(actorDe("owner"), "sol_1", AHORA);
    expect(dto).toMatchObject({
      id: "sol_1", estado: "pendiente", profesional: { id: "prof_1", nombre: "Dra. Ruiz" },
      resumen: "Deja el lunes de 14:00 a 18:00 en Poblado.", autorNombre: "Dra. Ruiz",
      puedoAprobar: true, puedoRetirar: true,
    });
    expect(dto?.afectadas.map((a) => a.bookingId)).toEqual(["bk_1"]);
  });

  it("el supervisor de Poblado la aprueba si TODAS las afectadas son de Poblado", async () => {
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_p", "16:00")] });
    h.sedes = [POBLADO];
    const dto = await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA);
    expect(dto).toMatchObject({ puedoAprobar: true, puedoRetirar: true });
  });

  it("075 S4 con una afectada de otra sede la ve (hay pendiente en la suya) pero no la aprueba ni la retira", async () => {
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_l", "16:00")], pendientesEn: ["sede_p", "sede_l"] });
    h.sedes = [POBLADO];
    const dto = await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA);
    expect(dto).toMatchObject({ estado: "pendiente", puedoAprobar: false, puedoRetirar: false });
  });

  it("un supervisor de otra sede no la ve: responde null como si no existiera", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")], pendientesEn: ["sede_p"] });
    h.sedes = [LAURELES];
    expect(await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBeNull();
  });

  it("un supervisor sin sedes vinculadas no la ve", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.sedes = [];
    expect(await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBeNull();
  });

  it("el operador (member) no la ve: no opera la agenda", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.sedes = [POBLADO];
    expect(await listarSolicitud(actorDe("member"), "sol_1", AHORA)).toBeNull();
  });

  it("la doctora autora la ve y la puede retirar, pero no aprobar", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    const dto = await listarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA);
    expect(dto).toMatchObject({ puedoAprobar: false, puedoRetirar: true });
  });

  it("otro doctor (ni autor ni el de la solicitud) no la ve", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_2", nombre: "Dr. Gómez" };
    expect(await listarSolicitud(actorDe("profesional", "u_otro"), "sol_1", AHORA)).toBeNull();
  });

  it("sin citas afectadas, el supervisor la aprueba si el cambio toca alguna sede suya", async () => {
    escenario({ citas: [], solicitud: { propuesta: { tipo: "horario", franjas: [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "16:00")] } } });
    h.sedes = [POBLADO];
    expect(await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toMatchObject({ puedoAprobar: true });
    h.sedes = [LAURELES];
    // De Laureles no la ve: ni el cambio ni los pendientes son suyos.
    expect(await listarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBeNull();
  });

  it("una solicitud ya resuelta no trae afectadas ni se puede aprobar o retirar", async () => {
    escenario({ solicitud: { estado: "aprobada" }, citas: [cita("bk_1", "sede_p")] });
    const dto = await listarSolicitud(actorDe("owner"), "sol_1", AHORA);
    expect(dto).toMatchObject({ estado: "aprobada", afectadas: [], puedoAprobar: false, puedoRetirar: false });
  });

  it("una que no existe es null", async () => {
    falsa.con(schema.solicitudCambio, []);
    expect(await listarSolicitud(actorDe("owner"), "sol_nada", AHORA)).toBeNull();
  });

  it("solicitudPendienteDe, con el actor, calcula los permisos de verdad (sin actor siguen en false)", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    expect(await solicitudPendienteDe("org_1", "prof_1", AHORA)).toMatchObject({ puedoAprobar: false, puedoRetirar: false });
    expect(await solicitudPendienteDe("org_1", "prof_1", AHORA, actorDe("owner"))).toMatchObject({
      puedoAprobar: true, puedoRetirar: true,
    });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    expect(await solicitudPendienteDe("org_1", "prof_1", AHORA, actorDe("profesional", "u_profesional"))).toMatchObject({
      puedoAprobar: false, puedoRetirar: true,
    });
  });
});

describe("aprobarSolicitud", () => {
  it("075 S4 aprobar con citas sin resolver se niega: dice cuántas y no escribe nada", async () => {
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_p", "16:00")] });
    const r = await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA);
    expect(r).toEqual({ resultado: "citas_sin_resolver", afectadas: 2 });
    expect(falsa.escrituras).toEqual([]);
    expect(h.publicados).toEqual([]);
    expect(h.bloqueos).toEqual([]);
  });

  it("sin afectadas aplica el horario, la marca aprobada y resuelve sus pendientes, y publica una vez", async () => {
    escenario({ citas: [] });
    ganaElReclamo();
    const r = await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA);
    expect(r).toEqual({ resultado: "ok" });

    const [reclamo] = falsa.de(schema.solicitudCambio, "update");
    expect(reclamo?.valores).toMatchObject({ estado: "aprobada", resueltaPorUserId: "u_owner" });
    expect((reclamo?.valores as { resueltaAt: Date }).resueltaAt).toBeInstanceOf(Date);
    // Las franjas de la propuesta, no las de antes.
    expect(falsa.de(schema.franjaProfesional).map((e) => e.op)).toEqual(["delete", "insert"]);
    const nuevas = falsa.de(schema.franjaProfesional, "insert")[0]!.valores as Record<string, unknown>[];
    expect(nuevas).toHaveLength(1);
    expect(nuevas[0]).toMatchObject({ profesionalId: "prof_1", dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sede_p" });
    const [pendientes] = falsa.de(schema.pendienteAgenda, "update");
    expect(pendientes?.valores).toMatchObject({ estado: "resuelto", resueltoPorUserId: "u_owner" });
    expect(h.publicados).toEqual([{ organizationId: "org_1", event: { type: "agenda.pendientes", data: {} } }]);
  });

  it("el reclamo va ANTES que las franjas: quien llega tarde no toca el horario", async () => {
    escenario({ citas: [] });
    ganaElReclamo();
    await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA);
    const orden = falsa.escrituras.map((e) => (e.tabla === schema.solicitudCambio ? "reclamo" : e.tabla === schema.franjaProfesional ? "franjas" : "pendientes"));
    expect(orden[0]).toBe("reclamo");
    expect(orden.indexOf("franjas")).toBeGreaterThan(0);
  });

  it("075 S4 dos aprobaciones a la vez: una gana y la otra recibe ya_resuelta sin escribir el horario ni publicar", async () => {
    escenario({ citas: [] });
    // Las dos pasaron la lectura (pendiente, sin afectadas). El reclamo lo gana una:
    // la otra espera su UPDATE y ya no encuentra la fila pendiente.
    falsa.retornosUpdate = [[{ id: "sol_1" }], []];
    const [a, b] = await Promise.all([
      aprobarSolicitud(actorDe("owner"), "sol_1", AHORA),
      aprobarSolicitud(actorDe("owner"), "sol_1", AHORA),
    ]);
    expect([a.resultado, b.resultado].sort()).toEqual(["ok", "ya_resuelta"]);
    expect(falsa.de(schema.franjaProfesional, "insert")).toHaveLength(1);
    expect(h.publicados).toHaveLength(1);
  });

  it("una solicitud que ya no está pendiente → ya_resuelta, sin escribir", async () => {
    escenario({ solicitud: { estado: "retirada" } });
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "ya_resuelta" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("una ausencia aprobada crea el bloqueo del profesional con su motivo y su duración", async () => {
    escenario({ solicitud: { tipo: "ausencia", propuesta: ausencia }, citas: [] });
    ganaElReclamo();
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toEqual({ resultado: "ok" });
    expect(h.bloqueos).toEqual([{
      organizationId: "org_1", startUtc: ausencia.tipo === "ausencia" ? ausencia.desdeUtc : "", durationMinutes: 180,
      notes: "Congreso", profesionalId: "prof_1",
    }]);
    // Una ausencia no toca las franjas.
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
  });

  it("si el bloqueo no cabe (slot_taken) no se aprueba: no_aplicable, y no se publica", async () => {
    escenario({ solicitud: { tipo: "ausencia", propuesta: ausencia }, citas: [] });
    ganaElReclamo();
    h.bloqueoFalla = new BookingError("slot_taken", "Ese horario ya está ocupado");
    const r = await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA);
    expect(r).toMatchObject({ resultado: "no_aplicable" });
    expect(h.publicados).toEqual([]);
  });

  it("si una sede del horario ya no existe (23503) no se aprueba: no_aplicable", async () => {
    escenario({ citas: [] });
    ganaElReclamo();
    falsa.fallos.insert.push(Object.assign(new Error("fk"), { code: "23503" }));
    expect(await aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).toMatchObject({ resultado: "no_aplicable" });
    expect(h.publicados).toEqual([]);
  });

  it("un error inesperado al escribir se propaga (no se confunde con una regla)", async () => {
    escenario({ citas: [] });
    ganaElReclamo();
    falsa.fallos.insert.push(new Error("la base se cayó"));
    await expect(aprobarSolicitud(actorDe("owner"), "sol_1", AHORA)).rejects.toThrow("la base se cayó");
  });

  it("el supervisor de otra sede ni la ve: no_encontrada, sin escribir", async () => {
    escenario({ citas: [] });
    h.sedes = [LAURELES];
    expect(await aprobarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toEqual({ resultado: "no_encontrada" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("un supervisor que la ve pero no cubre lo que toca → sin_permiso", async () => {
    // El cambio toca Laureles; el pendiente era de Poblado (una afectada ya movida).
    escenario({
      citas: [],
      solicitud: { propuesta: { tipo: "horario", franjas: [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00"), franja("tue", "08:00", "12:00", "sede_l")] } },
      pendientesEn: ["sede_p"],
    });
    h.sedes = [POBLADO];
    expect(await aprobarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toEqual({ resultado: "sin_permiso" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("la doctora autora no aprueba su propia solicitud → sin_permiso", async () => {
    escenario({ citas: [] });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    expect(await aprobarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA)).toEqual({ resultado: "sin_permiso" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("una solicitud que no existe → no_encontrada", async () => {
    falsa.con(schema.solicitudCambio, []);
    expect(await aprobarSolicitud(actorDe("owner"), "sol_nada", AHORA)).toEqual({ resultado: "no_encontrada" });
  });
});

describe("rechazarSolicitud", () => {
  it("la deja rechazada, resuelve sus pendientes, NO toca las franjas ni las citas y publica", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    ganaElReclamo();
    expect(await rechazarSolicitud(actorDe("owner"), "sol_1", AHORA)).toBe("ok");
    expect(falsa.de(schema.solicitudCambio, "update")[0]?.valores).toMatchObject({ estado: "rechazada", resueltaPorUserId: "u_owner" });
    expect(falsa.de(schema.pendienteAgenda, "update")).toHaveLength(1);
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
    expect(falsa.de(schema.booking)).toEqual([]);
    expect(h.bloqueos).toEqual([]);
    expect(h.publicados).toHaveLength(1);
  });

  it("dos a la vez: una gana y la otra recibe ya_resuelta", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    falsa.retornosUpdate = [[{ id: "sol_1" }], []];
    const r = await Promise.all([
      rechazarSolicitud(actorDe("owner"), "sol_1", AHORA),
      rechazarSolicitud(actorDe("owner"), "sol_1", AHORA),
    ]);
    expect([...r].sort()).toEqual(["ok", "ya_resuelta"]);
    expect(h.publicados).toHaveLength(1);
  });

  it("una ya resuelta → ya_resuelta; una inexistente → no_encontrada", async () => {
    escenario({ solicitud: { estado: "aprobada" } });
    expect(await rechazarSolicitud(actorDe("owner"), "sol_1", AHORA)).toBe("ya_resuelta");
    falsa.con(schema.solicitudCambio, []);
    expect(await rechazarSolicitud(actorDe("owner"), "sol_nada", AHORA)).toBe("no_encontrada");
  });

  it("el supervisor de otra sede no la ve; el de una sede que no cubre todas las afectadas no la rechaza", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")], pendientesEn: ["sede_p"] });
    h.sedes = [LAURELES];
    expect(await rechazarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBe("no_encontrada");
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_l", "16:00")], pendientesEn: ["sede_p", "sede_l"] });
    h.sedes = [POBLADO];
    expect(await rechazarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBe("sin_permiso");
    expect(falsa.escrituras).toEqual([]);
  });

  it("la doctora autora no rechaza → sin_permiso", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    expect(await rechazarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA)).toBe("sin_permiso");
  });
});

describe("retirarSolicitud", () => {
  it("la doctora autora la retira: queda retirada, resuelve sus pendientes y no toca franjas ni citas", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    ganaElReclamo();
    expect(await retirarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA)).toBe("ok");
    expect(falsa.de(schema.solicitudCambio, "update")[0]?.valores).toMatchObject({ estado: "retirada", resueltaPorUserId: "u_profesional" });
    expect(falsa.de(schema.pendienteAgenda, "update")).toHaveLength(1);
    expect(falsa.de(schema.franjaProfesional)).toEqual([]);
    expect(falsa.de(schema.booking)).toEqual([]);
    expect(h.publicados).toHaveLength(1);
  });

  it("un supervisor que puede aprobarla también la retira", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.sedes = [POBLADO];
    ganaElReclamo();
    expect(await retirarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBe("ok");
  });

  it("retirar por otro doctor → sin_permiso, sin escribir", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_2", nombre: "Dr. Gómez" };
    expect(await retirarSolicitud(actorDe("profesional", "u_otro"), "sol_1", AHORA)).toBe("sin_permiso");
    expect(falsa.escrituras).toEqual([]);
  });

  it("el operador (member) no la retira → sin_permiso", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.sedes = [POBLADO];
    expect(await retirarSolicitud(actorDe("member"), "sol_1", AHORA)).toBe("sin_permiso");
  });

  it("un supervisor de otra sede no la ve: no_encontrada", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")], pendientesEn: ["sede_p"] });
    h.sedes = [LAURELES];
    expect(await retirarSolicitud(actorDe("supervisor"), "sol_1", AHORA)).toBe("no_encontrada");
  });

  it("una ya retirada → ya_resuelta (retirar dos veces no escribe la segunda)", async () => {
    escenario({ solicitud: { estado: "retirada" } });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    expect(await retirarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA)).toBe("ya_resuelta");
    expect(falsa.escrituras).toEqual([]);
  });

  it("si otro la resolvió entre la lectura y el reclamo → ya_resuelta y no se publica", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    falsa.retornosUpdate = [[]];
    expect(await retirarSolicitud(actorDe("profesional", "u_profesional"), "sol_1", AHORA)).toBe("ya_resuelta");
    expect(h.publicados).toEqual([]);
  });
});

// ── T53b · rutas (contrato § 2.7) ────────────────────────────────────────────

import { GET as leerRuta, PATCH as resolverRuta } from "@/app/api/agenda/solicitudes/[id]/route";

const ctxSol = (id = "sol_1") => ({ params: Promise.resolve({ id }) });
const getSol = (id = "sol_1") => leerRuta(new Request(`http://localhost/api/agenda/solicitudes/${id}`), ctxSol(id));
const patchSol = (cuerpo: unknown, id = "sol_1") =>
  resolverRuta(
    new Request(`http://localhost/api/agenda/solicitudes/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
    }),
    ctxSol(id)
  );
const errorDe = async (r: Response) => ((await r.json()) as { error: { code: string; message: string } }).error;

/** Quién llama a las rutas. */
const como = (rol: string, userId = `u_${rol}`) => {
  h.rol = rol;
  h.userId = userId;
};

describe("GET /api/agenda/solicitudes/{id}", () => {
  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await getSol()).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await getSol()).status).toBe(404);
  });

  it("200 { solicitud } con las citas afectadas y los permisos de quien llama", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    const r = await getSol();
    expect(r.status).toBe(200);
    const { solicitud } = (await r.json()) as { solicitud: { id: string; afectadas: { bookingId: string }[]; puedoAprobar: boolean } };
    expect(solicitud.id).toBe("sol_1");
    expect(solicitud.afectadas.map((a) => a.bookingId)).toEqual(["bk_1"]);
    expect(solicitud.puedoAprobar).toBe(true);
  });

  it("una que no existe → 404 not_found", async () => {
    falsa.con(schema.solicitudCambio, []);
    const r = await getSol("sol_nada");
    expect(r.status).toBe(404);
    expect((await errorDe(r)).code).toBe("not_found");
  });

  it("un supervisor de otra sede → 404, y no recibe nada de la solicitud", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    como("supervisor");
    h.sedes = [LAURELES];
    const r = await getSol();
    expect(r.status).toBe(404);
    expect(JSON.stringify(await r.json())).not.toContain("Ruiz");
  });

  it("el operador → 404 (no opera la agenda)", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    como("member");
    h.sedes = [POBLADO];
    expect((await getSol()).status).toBe(404);
  });

  it("la cuenta del doctor no la lee por aquí (lee la suya en su horario): 403 antes de consultar nada", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    como("profesional", "u_profesional");
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    const r = await getSol();
    expect(r.status).toBe(403);
    expect((await errorDe(r)).code).toBe("forbidden");
  });
});

describe("PATCH /api/agenda/solicitudes/{id}", () => {
  it("sin sesión 401; con la bandera apagada 404", async () => {
    h.sesion = false;
    expect((await patchSol({ accion: "aprobar" })).status).toBe(401);
    h.sesion = true;
    h.on = false;
    expect((await patchSol({ accion: "aprobar" })).status).toBe(404);
    expect(falsa.escrituras).toEqual([]);
  });

  it("una acción que no es aprobar, rechazar ni retirar → 422 invalid_body", async () => {
    escenario();
    for (const cuerpo of [{ accion: "borrar" }, {}, { accion: 1 }]) {
      const r = await patchSol(cuerpo);
      expect(r.status).toBe(422);
      expect((await errorDe(r)).code).toBe("invalid_body");
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("aprobar con citas sin resolver → 409 citas_sin_resolver con su número, sin escribir", async () => {
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_p", "16:00")] });
    const r = await patchSol({ accion: "aprobar" });
    expect(r.status).toBe(409);
    const cuerpo = (await r.json()) as { error: { code: string }; afectadas: number };
    expect(cuerpo.error.code).toBe("citas_sin_resolver");
    expect(cuerpo.afectadas).toBe(2);
    expect(falsa.escrituras).toEqual([]);
  });

  it("aprobar → 200 { estado: aprobada }; rechazar → rechazada; retirar → retirada", async () => {
    escenario({ citas: [] });
    ganaElReclamo();
    let r = await patchSol({ accion: "aprobar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "aprobada" });

    escenario({ citas: [cita("bk_1", "sede_p")] });
    ganaElReclamo();
    r = await patchSol({ accion: "rechazar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "rechazada" });

    escenario({ citas: [cita("bk_1", "sede_p")] });
    ganaElReclamo();
    r = await patchSol({ accion: "retirar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "retirada" });
  });

  it("una solicitud que ya no está pendiente → 409 ya_resuelta (en las tres acciones)", async () => {
    escenario({ solicitud: { estado: "aprobada" } });
    for (const accion of ["aprobar", "rechazar", "retirar"]) {
      const r = await patchSol({ accion });
      expect(r.status).toBe(409);
      expect((await errorDe(r)).code).toBe("ya_resuelta");
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("la que otro resolvió justo antes (el reclamo llega tarde) → 409 ya_resuelta", async () => {
    escenario({ citas: [] });
    falsa.retornosUpdate = [[]];
    const r = await patchSol({ accion: "aprobar" });
    expect(r.status).toBe(409);
    expect((await errorDe(r)).code).toBe("ya_resuelta");
  });

  it("una que no existe → 404 not_found", async () => {
    falsa.con(schema.solicitudCambio, []);
    const r = await patchSol({ accion: "aprobar" }, "sol_nada");
    expect(r.status).toBe(404);
    expect((await errorDe(r)).code).toBe("not_found");
  });

  it("un supervisor de otra sede → 404 en las tres acciones, y no cambia nada", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")], pendientesEn: ["sede_p"] });
    como("supervisor");
    h.sedes = [LAURELES];
    for (const accion of ["aprobar", "rechazar", "retirar"]) {
      const r = await patchSol({ accion });
      expect(r.status).toBe(404);
      expect((await errorDe(r)).code).toBe("not_found");
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("un supervisor que la ve pero no cubre todas las citas → 403 forbidden", async () => {
    escenario({ citas: [cita("bk_1", "sede_p"), cita("bk_2", "sede_l", "16:00")], pendientesEn: ["sede_p", "sede_l"] });
    como("supervisor");
    h.sedes = [POBLADO];
    for (const accion of ["aprobar", "rechazar", "retirar"]) {
      const r = await patchSol({ accion });
      expect(r.status).toBe(403);
      expect((await errorDe(r)).code).toBe("forbidden");
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("el operador no aprueba, rechaza ni retira → 403", async () => {
    escenario({ citas: [cita("bk_1", "sede_p")] });
    como("member");
    h.sedes = [POBLADO];
    for (const accion of ["aprobar", "rechazar", "retirar"]) {
      expect((await patchSol({ accion })).status).toBe(403);
    }
    expect(falsa.escrituras).toEqual([]);
  });

  it("la cuenta del doctor retira la suya (200) y no aprueba ni rechaza (403)", async () => {
    como("profesional", "u_profesional");
    h.perfil = { id: "prof_1", nombre: "Dra. Ruiz" };
    escenario({ citas: [cita("bk_1", "sede_p")] });
    for (const accion of ["aprobar", "rechazar"]) {
      const r = await patchSol({ accion });
      expect(r.status).toBe(403);
      expect((await errorDe(r)).code).toBe("forbidden");
    }
    expect(falsa.escrituras).toEqual([]);
    ganaElReclamo();
    const r = await patchSol({ accion: "retirar" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "retirada" });
  });

  it("la cuenta de OTRO doctor no retira la solicitud ajena → 403, sin escribir", async () => {
    como("profesional", "u_otro");
    h.perfil = { id: "prof_2", nombre: "Dr. Gómez" };
    escenario({ citas: [cita("bk_1", "sede_p")] });
    const r = await patchSol({ accion: "retirar" });
    expect(r.status).toBe(403);
    expect(falsa.escrituras).toEqual([]);
  });

  it("una propuesta que ya no se puede aplicar → 409 no_aplicable y sigue pendiente", async () => {
    escenario({ solicitud: { tipo: "ausencia", propuesta: ausencia }, citas: [] });
    ganaElReclamo();
    h.bloqueoFalla = new BookingError("slot_taken", "Ese horario ya está ocupado");
    const r = await patchSol({ accion: "aprobar" });
    expect(r.status).toBe(409);
    expect((await errorDe(r)).code).toBe("no_aplicable");
  });
});

describe("075 C6 cerrarSolicitudAbierta: la baja de un profesional retira su solicitud", () => {
  const tx = () => dbFalsaAhora();
  const entrada = { organizationId: "org_1", profesionalId: "prof_1", userId: "u_boss" };

  it("con una solicitud pendiente: la deja retirada, resuelve sus pendientes y devuelve true", async () => {
    falsa.retornosUpdate = [[{ id: "sol_1" }]];
    expect(await cerrarSolicitudAbierta(tx() as never, entrada)).toBe(true);
    expect(falsa.de(schema.solicitudCambio, "update")[0]?.valores).toMatchObject({ estado: "retirada", resueltaPorUserId: "u_boss" });
    expect(falsa.de(schema.pendienteAgenda, "update")[0]?.valores).toMatchObject({ estado: "resuelto", resueltoPorUserId: "u_boss" });
  });

  it("sin solicitud pendiente (o ya resuelta por otro): false y no toca pendientes", async () => {
    falsa.retornosUpdate = [[]];
    expect(await cerrarSolicitudAbierta(tx() as never, entrada)).toBe(false);
    expect(falsa.de(schema.pendienteAgenda)).toHaveLength(0);
  });
});
