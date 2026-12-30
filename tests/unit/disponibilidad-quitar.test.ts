/**
 * 078 T18 — Quitar fechas sueltas y ausencias: un día o lo que falta de una
 * serie, y su ruta. Zona `America/Bogota`; hoy es el martes 29 de diciembre de 2026.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

const h = vi.hoisted(() => ({
  citas: [] as unknown[],
  canceladas: [] as string[],
  permiso: "directo" as "directo" | "propio" | "no",
  bandera: true,
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  withAuth: (fn: (session: unknown, req: Request) => Promise<Response>) => (req: Request) =>
    fn({ userId: "usr_1", organizationId: "org_1" }, req),
}));
vi.mock("@/server/agenda/profesionales/flag", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/flag")>()),
  profesionalesEnabled: () => h.bandera,
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", maxDaysAhead: 60, weeklyHours: {} }),
}));
vi.mock("@/server/agenda/profesionales/acceso", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/acceso")>()),
  puedeEditarHorario: async () => h.permiso,
}));
vi.mock("@/server/agenda/profesionales/solicitudes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/profesionales/solicitudes")>()),
  citasFuturas: async () => h.citas,
}));
vi.mock("@/server/agenda/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/service")>()),
  cancelBooking: async ({ bookingId }: { bookingId: string }) => {
    h.canceladas.push(bookingId);
  },
}));

import { quitarFechas, simularQuitar, type QuitadoFechas } from "@/server/agenda/profesionales/fechas";
import { POST } from "@/app/api/agenda/disponibilidad/fechas/quitar/route";

const AHORA = new Date("2026-12-29T15:00:00Z");
const actor = { userId: "usr_1", organizationId: "org_1", memberId: "mem_1", role: "owner", politica: {} } as never;
const fila = (id: string, fecha: string, serieId: string | null = null) =>
  ({ id, profesionalId: "pr_1", sedeId: "s1", fecha, inicio: "09:00", fin: "12:00", salaId: null, serieId });
const bloqueo = (id: string, scheduledAt: string, serieFechaId: string | null = null) =>
  ({ id, scheduledAt: new Date(scheduledAt), durationMinutes: 1440, notes: null, serieFechaId });
const cita = (scheduledAt: string) => ({
  id: "bk_1", scheduledAt: new Date(scheduledAt), durationMinutes: 45, sedeId: "s1", servicioId: null,
  contactoNombre: "Ana", servicioNombre: null,
});
const serie = (id: string, clase: "atiende" | "no_atiende") =>
  ({ id, clase, repite: true, dias: ["tue"], desde: "2026-12-01", hasta: "2027-03-31", omitirFestivos: true });
const pedir = (extra: Partial<QuitadoFechas>): QuitadoFechas =>
  ({ profesionalId: "pr_1", alcance: "dia", ids: [], ausenciaIds: [], serieId: null, ...extra });

beforeEach(() => {
  falsa.reset();
  Object.assign(h, { citas: [], canceladas: [], permiso: "directo", bandera: true });
  falsa.con(schema.profesional, [{ id: "pr_1", nombre: "Dra. Fechas" }]);
  falsa.con(schema.sede, [{ id: "s1", nombre: "Poblado", predeterminada: true }]);
});

describe("quitarFechas", () => {
  it("078 Y1 quitar una fecha sin citas aplica", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", "2027-03-09"), fila("ff_2", "2027-03-16")]);
    falsa.retornosDelete = [[fila("ff_1", "2027-03-09")]];
    h.citas = [cita("2027-03-16T14:00:00Z")];
    expect(await quitarFechas(actor, pedir({ ids: ["ff_1"] }), AHORA)).toMatchObject({
      estado: "aplicado", quitadas: [{ id: "ff_1" }], creadas: [], ausenciasQuitadas: [],
    });
    expect(falsa.de(schema.franjaFecha, "delete")).toHaveLength(1);
    expect(falsa.de(schema.solicitudCambio)).toEqual([]);
  });

  it("078 Y2 quitar una fecha con una cita queda en solicitud", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", "2027-03-09")]);
    h.citas = [cita("2027-03-09T14:00:00Z")];
    expect(await quitarFechas(actor, pedir({ ids: ["ff_1"] }), AHORA)).toMatchObject({ estado: "pendiente", afectadas: 1 });
    expect(falsa.de(schema.franjaFecha)).toEqual([]);
    expect(falsa.de(schema.solicitudCambio, "insert")[0]!.valores).toMatchObject({
      tipo: "fechas", propuesta: { dias: ["2027-03-09"], operacion: { quitar: ["ff_1"], poner: [] } },
    });
  });

  it("078 U3 quitar una ausencia siempre aplica", async () => {
    falsa.con(schema.booking, [bloqueo("bq_1", "2027-03-09T05:00:00Z")]);
    // Una cita ese mismo día, que ya estaba fuera de su horario, no la detiene.
    h.citas = [cita("2027-03-09T14:00:00Z")];
    expect(await quitarFechas(actor, pedir({ ausenciaIds: ["bq_1"] }), AHORA)).toMatchObject({
      estado: "aplicado", quitadas: [], ausenciasQuitadas: [{ id: "bq_1" }],
    });
    expect(h.canceladas).toEqual(["bq_1"]);
    expect(falsa.de(schema.solicitudCambio)).toEqual([]);
  });

  it("toda la serie: solo sus días por venir, y su fila se queda", async () => {
    falsa.con(schema.serieFecha, [serie("sf_1", "atiende")]);
    falsa.con(schema.franjaFecha, [
      fila("ff_hoy", "2026-12-29", "sf_1"), fila("ff_1", "2027-03-09", "sf_1"), fila("ff_2", "2027-03-16", "sf_1"), fila("ff_3", "2027-03-23"),
    ]);
    expect(await simularQuitar(actor, pedir({ alcance: "serie", serieId: "sf_1" }), AHORA)).toEqual({ estado: "simulado", afectadas: [], cuantos: 2 });
    expect(falsa.escrituras).toEqual([]);
    await quitarFechas(actor, pedir({ alcance: "serie", serieId: "sf_1" }), AHORA);
    expect(falsa.de(schema.serieFecha)).toEqual([]);
    expect(falsa.de(schema.franjaFecha, "delete")).toHaveLength(1);
  });

  it("toda la serie de ausencias: los bloqueos que empiezan después de hoy", async () => {
    falsa.con(schema.serieFecha, [serie("sf_2", "no_atiende")]);
    falsa.conEnOrden(schema.booking, [[bloqueo("bq_hoy", "2026-12-29T05:00:00Z", "sf_2"), bloqueo("bq_1", "2027-01-05T05:00:00Z", "sf_2")]]);
    expect(await simularQuitar(actor, pedir({ alcance: "serie", serieId: "sf_2" }), AHORA)).toMatchObject({ cuantos: 1 });
  });

  it("un id ajeno, una serie ajena o nada que quitar se rechazan", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", "2027-03-09")]);
    const codigo = async (e: Partial<QuitadoFechas>) => await quitarFechas(actor, pedir(e), AHORA);
    expect(await codigo({ ids: ["ff_1", "ff_ajena"] })).toMatchObject({ codigo: "no_encontrado" });
    expect(await codigo({ ausenciaIds: ["bq_ajeno"] })).toMatchObject({ codigo: "no_encontrado" });
    expect(await codigo({ alcance: "serie", serieId: "sf_ajena" })).toMatchObject({ codigo: "no_encontrado" });
    expect(await codigo({})).toMatchObject({ codigo: "datos_invalidos" });
    expect(await codigo({ alcance: "serie" })).toMatchObject({ codigo: "datos_invalidos" });
    expect(falsa.escrituras).toEqual([]);
  });

  it("un día con un cambio en Pendientes no se quita", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", "2027-03-09")]);
    falsa.con(schema.solicitudCambio, [{ id: "sol_1", propuesta: { tipo: "fechas", operacion: {}, dias: ["2027-03-09"] } }]);
    expect(await quitarFechas(actor, pedir({ ids: ["ff_1"] }), AHORA)).toMatchObject({
      codigo: "ya_hay_solicitud", mensaje: "Ya hay un cambio en Pendientes para el 9 mar.",
    });
  });
});

describe("POST …/fechas/quitar", () => {
  const llamar = (cuerpo: unknown, query = "") => POST(new Request(`http://localhost/api/agenda/disponibilidad/fechas/quitar${query}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
  }) as never);
  const cuerpo = { profesionalId: "pr_1", alcance: "dia", ids: ["ff_1"] };

  it("cada resultado con su estado HTTP", async () => {
    falsa.con(schema.franjaFecha, [fila("ff_1", "2099-03-09")]);
    const simulado = await llamar(cuerpo, "?simular=1");
    expect([simulado.status, await simulado.json()]).toEqual([200, { afectadas: [], cuantos: 1 }]);
    expect((await llamar(cuerpo)).status).toBe(200);
    h.citas = [cita("2099-03-09T14:00:00Z")];
    expect((await llamar(cuerpo)).status).toBe(202);
    expect((await llamar({ ...cuerpo, ids: ["ff_ajena"] })).status).toBe(404);
    expect((await llamar({ ...cuerpo, ids: [] })).status).toBe(422);
    expect((await llamar({ ...cuerpo, alcance: "semana" })).status).toBe(422);
    h.permiso = "no";
    expect((await llamar(cuerpo)).status).toBe(403);
    falsa.con(schema.profesional, []);
    expect((await llamar(cuerpo)).status).toBe(404);
  });

  it("con la bandera apagada responde 404", async () => {
    h.bandera = false;
    expect((await llamar(cuerpo)).status).toBe(404);
  });
});
