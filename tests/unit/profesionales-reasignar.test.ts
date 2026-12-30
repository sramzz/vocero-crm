import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import type { CalendarSettings, WeeklyHours } from "@/server/agenda/settings";
import type {
  EntradaMotor,
  FranjaMotor,
  IntervaloUtc,
  ProfesionalMotor,
  SalaMotor,
  ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T41 — Reasignar una cita: quién puede atenderla a SU hora y el cambio.
 * T41a: `quienesPueden` (pura) y `reasignarCita` / `opcionesDeReasignacion`
 * (la base, la carga del motor, los ajustes y el bus se simulan: regla 4).
 * Zona `America/Bogota` (UTC−5, sin horario de verano).
 */

const TZ = "America/Bogota";
const LUNES = "2026-12-21";

const h = vi.hoisted(() => ({
  /** Lo que devolverá `cargarEntrada`. */
  carga: null as unknown,
  llamadasCarga: [] as { organizationId: string; opts: Record<string, unknown> }[],
  eventos: [] as { organizationId: string; evento: unknown }[],
  /** Los valores que cada `where` de la base simulada comparó. */
  consultados: [] as unknown[],
  /** Los valores del `where` de cada UPDATE (R09). */
  escritos: [] as unknown[][],
  /** Cuántas veces se tomó el turno de la agenda (M5). */
  turnos: 0,
  /** T41b — la ruta: la sesión, la bandera, la cita que ve el actor y lo que puede gestionar. */
  ruta: {
    sesion: { userId: "usr_1", organizationId: "org_1", role: "owner" } as unknown,
    bandera: true,
    cita: { id: "bk_1", sede: { id: "sd_poblado", nombre: "Poblado" } } as unknown,
    gestiona: true,
    opera: false,
    llamadas: [] as string[],
  },
}));

function parametros(nodo: unknown): unknown[] {
  if (typeof nodo !== "object" || nodo === null) return [];
  const o = nodo as { queryChunks?: unknown[]; value?: unknown; encoder?: unknown };
  if (Array.isArray(o.queryChunks)) return o.queryChunks.flatMap(parametros);
  if ("encoder" in o && "value" in o) return [o.value];
  return [];
}

vi.mock("@/server/agenda/profesionales/carga", async (original) => ({
  ...(await original<typeof import("@/server/agenda/profesionales/carga")>()),
  cargarEntrada: async (organizationId: string, opts: Record<string, unknown>) => {
    h.llamadasCarga.push({ organizationId, opts });
    return h.carga;
  },
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", bufferMinutes: 10 }) as unknown as CalendarSettings,
}));
vi.mock("@/server/agenda/profesionales/turno", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/profesionales/turno")>();
  return {
    ...original,
    tomarTurnoDeAgenda: async (...a: Parameters<typeof original.tomarTurnoDeAgenda>) => {
      h.turnos++;
      return original.tomarTurnoDeAgenda(...a);
    },
  };
});
vi.mock("@/server/events/bus", () => ({
  publish: (organizationId: string, evento: unknown) => {
    h.eventos.push({ organizationId, evento });
  },
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const base = dbFalsa() as { select: () => Record<string, (...a: unknown[]) => unknown> } & Record<string, unknown>;
      return {
        ...base,
        update: (...a: unknown[]) => {
          const escritura = (base.update as (...x: unknown[]) => Record<string, (...y: unknown[]) => unknown>)(...a);
          const poner = escritura.set!;
          escritura.set = (...v: unknown[]) => {
            const siguiente = poner(...v) as Record<string, (...y: unknown[]) => unknown>;
            const donde = siguiente.where!;
            siguiente.where = (condicion: unknown) => {
              h.escritos.push(parametros(condicion));
              return donde(condicion);
            };
            return siguiente;
          };
          return escritura;
        },
        select: () => {
          const consulta = base.select();
          const donde = consulta.where!;
          consulta.where = (condicion: unknown) => {
            h.consultados.push(...parametros(condicion));
            return donde(condicion);
          };
          return consulta;
        },
      };
    },
  };
});

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => {
    if (!h.ruta.sesion) throw new (await import("@/lib/auth/session")).UnauthorizedError();
    return h.ruta.sesion;
  },
  getSessionOrNull: async () => h.ruta.sesion,
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.ruta.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/queries", () => ({
  getBookingById: async (_org: string, id: string) => {
    h.ruta.llamadas.push(`leer ${id}`);
    return h.ruta.cita;
  },
}));
vi.mock("@/server/agenda/acceso", () => ({
  puedeOperarCita: async (_actor: unknown, id: string) => {
    h.ruta.llamadas.push(`operar ${id}`);
    return h.ruta.opera;
  },
  gestionaCitaSinChat: () => false,
}));
vi.mock("@/server/agenda/profesionales/acceso", () => ({
  puedeGestionarCita: async (_actor: unknown, cita: { sedeId: string | null }) => {
    h.ruta.llamadas.push(`gestionar ${cita.sedeId}`);
    return h.ruta.gestiona;
  },
  sedesDondeAgenda: async () => [],
}));

// T61: lo que `reasignarCita` le pide al servicio al terminar. Llama a la verdadera.
vi.mock("@/server/agenda/service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/service")>();
  return { ...original, sincronizarTituloDeCita: vi.fn(original.sincronizarTituloDeCita) };
});

import { opcionesDeReasignacion, quienesPueden, reasignarCita } from "@/server/agenda/profesionales/reserva";
import { turnosEnCola } from "@/server/agenda/profesionales/turno";
import { BookingError, sincronizarTituloDeCita } from "@/server/agenda/service";

const ms = (dia: string, hhmm: string): number => {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${dia} ${hhmm}`);
  return fecha.getTime();
};
const iso = (dia: string, hhmm: string) => new Date(ms(dia, hhmm)).toISOString();
const ocupa = (desde: string, hasta: string): IntervaloUtc => ({ startUtc: iso(LUNES, desde), endUtc: iso(LUNES, hasta) });

const ruiz: ProfesionalMotor = { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_general"] };
const gomez: ProfesionalMotor = { id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_endo"] };
const perez: ProfesionalMotor = { id: "pr_perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] };

const valoracion: ServicioMotor = { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const endodoncia: ServicioMotor = { id: "sv_endo", duracionMinutos: 30, especialidadId: "es_endo", equipamientoRequerido: null };

const NEGOCIO: WeeklyHours = { mon: [{ start: "08:00", end: "18:00" }] };

const franja = (parcial: Partial<FranjaMotor> = {}): FranjaMotor => ({
  profesionalId: "pr_ruiz",
  sedeId: "sd_poblado",
  dia: "mon",
  inicio: "08:00",
  fin: "18:00",
  servicioIds: null,
  ...parcial,
});
const sala = (parcial: Partial<SalaMotor> = {}): SalaMotor => ({
  id: "sa_1",
  sedeId: "sd_poblado",
  orden: 1,
  equipamiento: [],
  limpiezaMinutos: 10,
  ...parcial,
});

/** Lo que carga el motor con la cita ya excluida: la cita de Ruiz del lunes 10:00 no ocupa nada. */
function entrada(parcial: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: valoracion,
    profesionales: [ruiz, gomez, perez],
    franjas: [franja(), franja({ profesionalId: "pr_gomez" })],
    salas: [sala(), sala({ id: "sa_2", orden: 2 })],
    ocupadoProfesional: {},
    ocupadoSala: {},
    cierres: [],
    horarioNegocio: NEGOCIO,
    timezone: TZ,
    pasoMinutos: 30,
    desdeISO: LUNES,
    hastaISO: LUNES,
    minInicioMs: 0,
    regla: "orden",
    citasPorDia: {},
    preferidoId: null,
    motivoPreferido: null,
    soloPreferido: false,
    sedePreferidaId: null,
    ...parcial,
  };
}

/** La cita de Ruiz, lunes 10:00, 30 minutos, en el consultorio 1 de Poblado. */
const cita = (parcial: Partial<Parameters<typeof quienesPueden>[1]> = {}): Parameters<typeof quienesPueden>[1] => ({
  scheduledAt: new Date(ms(LUNES, "10:00")),
  duracionMinutos: 30,
  sedeId: "sd_poblado",
  profesionalId: "pr_ruiz",
  salaId: "sa_1",
  ...parcial,
});

describe("quienesPueden", () => {
  it("075 A4 opciones lista solo a quien puede a esa hora", () => {
    // Valoración de Ruiz un lunes a las 10:00, con Gómez libre → Gómez (y nadie más:
    // Pérez no tiene franja ese día en Poblado; Ruiz ya la tiene).
    expect(quienesPueden(entrada(), cita()).profesionalIds).toEqual(["pr_gomez"]);

    // Con Gómez ocupado a esa hora → nadie.
    expect(
      quienesPueden(entrada({ ocupadoProfesional: { pr_gomez: [ocupa("09:45", "10:15")] } }), cita()).profesionalIds
    ).toEqual([]);

    // Endodoncia solo la hace Gómez; la cita ya es suya → nadie más.
    expect(
      quienesPueden(entrada({ servicio: endodoncia }), cita({ profesionalId: "pr_gomez" })).profesionalIds
    ).toEqual([]);

    // Consultorio 2 libre → consultorio 2 (el 1 es el que ya tiene).
    expect(quienesPueden(entrada(), cita()).salaIds).toEqual(["sa_2"]);

    // Consultorio 2 ocupado hasta las 10:30 por otra cita: con 10 minutos de limpieza
    // la cita (10:00–10:30 + limpieza) choca; sin limpieza cabría.
    const ocupadaALas1030 = { sa_2: [ocupa("10:30", "11:00")] };
    expect(
      quienesPueden(entrada({ ocupadoSala: ocupadaALas1030, salas: [sala(), sala({ id: "sa_2", limpiezaMinutos: 15 })] }), cita())
        .salaIds
    ).toEqual([]);
    expect(
      quienesPueden(entrada({ ocupadoSala: ocupadaALas1030, salas: [sala(), sala({ id: "sa_2", limpiezaMinutos: 0 })] }), cita())
        .salaIds
    ).toEqual(["sa_2"]);
  });

  it("el profesional actual y la sala actual nunca se ofrecen", () => {
    const { profesionalIds, salaIds } = quienesPueden(entrada(), cita());
    expect(profesionalIds).not.toContain("pr_ruiz");
    expect(salaIds).not.toContain("sa_1");
  });

  it("exige una franja que contenga la cita ENTERA y en la sede de la cita", () => {
    const sinLaMitad = entrada({ franjas: [franja(), franja({ profesionalId: "pr_gomez", fin: "10:15" })] });
    expect(quienesPueden(sinLaMitad, cita()).profesionalIds).toEqual([]);

    const otraSede = entrada({ franjas: [franja(), franja({ profesionalId: "pr_gomez", sedeId: "sd_laureles" })] });
    expect(quienesPueden(otraSede, cita()).profesionalIds).toEqual([]);

    const otroDia = entrada({ franjas: [franja(), franja({ profesionalId: "pr_gomez", dia: "tue" })] });
    expect(quienesPueden(otroDia, cita()).profesionalIds).toEqual([]);

    const exacta = entrada({ franjas: [franja(), franja({ profesionalId: "pr_gomez", inicio: "10:00", fin: "10:30" })] });
    expect(quienesPueden(exacta, cita()).profesionalIds).toEqual(["pr_gomez"]);
  });

  it("una franja que no admite ese servicio no cuenta, y el horario del negocio recorta", () => {
    const soloOtroServicio = entrada({
      franjas: [franja(), franja({ profesionalId: "pr_gomez", servicioIds: ["sv_otro"] })],
    });
    expect(quienesPueden(soloOtroServicio, cita()).profesionalIds).toEqual([]);

    const negocioCerrado = entrada({ horarioNegocio: { mon: [{ start: "14:00", end: "18:00" }] } });
    expect(quienesPueden(negocioCerrado, cita()).profesionalIds).toEqual([]);
  });

  it("un cierre general o una ausencia que toque la cita lo impiden; una cita pegada no", () => {
    expect(quienesPueden(entrada({ cierres: [ocupa("10:00", "10:30")] }), cita())).toEqual({
      profesionalIds: [],
      salaIds: ["sa_2"],
    });
    // Termina a las 10:00 en punto: el fin no cuenta.
    expect(
      quienesPueden(entrada({ ocupadoProfesional: { pr_gomez: [ocupa("09:30", "10:00")] } }), cita()).profesionalIds
    ).toEqual(["pr_gomez"]);
    // Empieza a las 10:30 en punto: tampoco.
    expect(
      quienesPueden(entrada({ ocupadoProfesional: { pr_gomez: [ocupa("10:30", "11:00")] } }), cita()).profesionalIds
    ).toEqual(["pr_gomez"]);
  });

  it("los consultorios: solo los de su sede y con el equipamiento que el servicio exige", () => {
    const otraSede = entrada({ salas: [sala(), sala({ id: "sa_2", sedeId: "sd_laureles" })] });
    expect(quienesPueden(otraSede, cita()).salaIds).toEqual([]);

    const exigeRx: ServicioMotor = { ...valoracion, equipamientoRequerido: "Rayos X" };
    const conEquipo = entrada({
      servicio: exigeRx,
      salas: [sala({ equipamiento: ["rayos x"] }), sala({ id: "sa_2", orden: 2 }), sala({ id: "sa_3", orden: 3, equipamiento: ["Rayos X"] })],
    });
    expect(quienesPueden(conEquipo, cita()).salaIds).toEqual(["sa_3"]);
  });

  it("sale en el orden del motor: por orden y luego por id", () => {
    const tres = entrada({
      profesionales: [perez, gomez, ruiz],
      franjas: [franja(), franja({ profesionalId: "pr_gomez" }), franja({ profesionalId: "pr_perez" })],
      salas: [sala({ id: "sa_9", orden: 5 }), sala(), sala({ id: "sa_2", orden: 2 })],
    });
    expect(quienesPueden(tres, cita())).toEqual({ profesionalIds: ["pr_gomez", "pr_perez"], salaIds: ["sa_2", "sa_9"] });
  });

  it("078 K3 reasignar no ofrece el consultorio reservado", () => {
    // La cita de Ruiz está en el 2 a las 09:00; el 1 está reservado para Gómez de 09:00 a 12:00.
    const reservasSala = { sa_1: [{ ...ocupa("09:00", "12:00"), profesionalId: "pr_gomez" }] };
    const enEl2 = { scheduledAt: new Date(ms(LUNES, "09:00")), salaId: "sa_2" };
    expect(quienesPueden(entrada({ reservasSala }), cita(enEl2)).salaIds).toEqual([]);
    // Quien reservó sí puede volver a su consultorio.
    expect(quienesPueden(entrada({ reservasSala }), cita({ ...enEl2, profesionalId: "pr_gomez" })).salaIds).toEqual(["sa_1"]);
    // La limpieza de la cita (08:30–09:00, hasta las 09:10) tampoco entra en la reserva.
    const pegada = { scheduledAt: new Date(ms(LUNES, "08:30")), salaId: "sa_2" };
    expect(quienesPueden(entrada({ reservasSala }), cita(pegada)).salaIds).toEqual([]);
    // Sin reservas, igual que hoy.
    expect(quienesPueden(entrada(), cita(enEl2)).salaIds).toEqual(["sa_1"]);
  });

  it("078 K3 reasignar no ofrece a un doctor que atiende en otro consultorio", () => {
    // Gómez viene ese día con consultorio fijo 1.
    const conFecha = entrada({
      franjas: [franja(), franja({ profesionalId: "pr_gomez", inicio: "09:00", fin: "12:00", fecha: LUNES, salaId: "sa_1" })],
      reservasSala: { sa_1: [{ ...ocupa("09:00", "12:00"), profesionalId: "pr_gomez" }] },
    });
    expect(quienesPueden(conFecha, cita({ salaId: "sa_2" })).profesionalIds).toEqual([]);
    expect(quienesPueden(conFecha, cita({ salaId: "sa_1" })).profesionalIds).toEqual(["pr_gomez"]);
    // Y el consultorio de la cita, reservado para otro, no se le pasa a un tercero.
    const reservadoParaPerez = entrada({ reservasSala: { sa_1: [{ ...ocupa("10:30", "12:00"), profesionalId: "pr_perez" }] } });
    expect(quienesPueden(reservadoParaPerez, cita()).profesionalIds).toEqual([]);
  });

  it("una cita sin sede (de antes de la 075) no tiene a quién ofrecerle nada", () => {
    expect(quienesPueden(entrada(), cita({ sedeId: null }))).toEqual({ profesionalIds: [], salaIds: [] });
  });
});

const FILA = {
  id: "bk_1",
  organizationId: "org_1",
  kind: "session",
  status: "agendada",
  isTest: false,
  scheduledAt: new Date(ms(LUNES, "10:00")),
  durationMinutes: 30,
  servicioId: "sv_val",
  sedeId: "sd_poblado",
  profesionalId: "pr_ruiz",
  salaId: "sa_1",
  limpiezaMinutos: 10,
};

function cargaCon(parcial: Partial<EntradaMotor> = {}) {
  h.carga = {
    entrada: entrada(parcial),
    nombres: {
      profesional: { pr_ruiz: "Dra. Ruiz", pr_gomez: "Dr. Gómez", pr_perez: "Dra. Pérez" },
      sede: { sd_poblado: "Poblado" },
    },
  };
}

beforeEach(() => {
  falsa.reset();
  h.llamadasCarga = [];
  h.eventos = [];
  h.consultados = [];
  h.escritos = [];
  h.ruta.sesion = { userId: "usr_1", organizationId: "org_1", role: "owner" };
  h.ruta.bandera = true;
  h.ruta.cita = { id: "bk_1", sede: { id: "sd_poblado", nombre: "Poblado" } };
  h.ruta.gestiona = true;
  h.ruta.opera = false;
  h.ruta.llamadas = [];
  falsa.con(schema.booking, [FILA]);
  falsa.con(schema.sala, [
    { id: "sa_1", nombre: "Consultorio 1" },
    { id: "sa_2", nombre: "Consultorio 2" },
  ]);
  cargaCon();
});

describe("opcionesDeReasignacion", () => {
  it("trae los nombres, lee la ventana de ese día sin la propia cita y por la organización", async () => {
    await expect(opcionesDeReasignacion("org_1", "bk_1")).resolves.toEqual({
      profesionales: [{ id: "pr_gomez", nombre: "Dr. Gómez" }],
      salas: [{ id: "sa_2", nombre: "Consultorio 2" }],
    });

    expect(h.llamadasCarga).toHaveLength(1);
    expect(h.llamadasCarga[0]).toMatchObject({
      organizationId: "org_1",
      opts: { servicioId: "sv_val", fromISO: LUNES, toISO: LUNES, excludeBookingId: "bk_1" },
    });
    // La cita se busca dentro de la organización.
    expect(h.consultados).toEqual(expect.arrayContaining(["org_1", "bk_1"]));
  });

  it("sin cita no hay opciones: not_found", async () => {
    falsa.con(schema.booking, []);
    await expect(opcionesDeReasignacion("org_1", "bk_x")).rejects.toMatchObject({ code: "not_found" });
    expect(h.llamadasCarga).toEqual([]);
  });

  it("una cita de antes de la 075 (sin servicio) no tiene opciones y no carga el motor", async () => {
    falsa.con(schema.booking, [{ ...FILA, servicioId: null, profesionalId: null, salaId: null, sedeId: null }]);
    await expect(opcionesDeReasignacion("org_1", "bk_1")).resolves.toEqual({ profesionales: [], salas: [] });
    expect(h.llamadasCarga).toEqual([]);
  });

  it("un servicio que ya no existe o está inactivo no deja opciones", async () => {
    h.carga = null;
    await expect(opcionesDeReasignacion("org_1", "bk_1")).resolves.toEqual({ profesionales: [], salas: [] });
  });
});

describe("reasignarCita", () => {
  const motivo = (promesa: Promise<unknown>) =>
    promesa.then(
      () => null,
      (err: unknown) => err
    );

  beforeEach(() => {
    falsa.retornosUpdate = [[{ ...FILA }]];
    h.turnos = 0;
  });

  it("075 M5 reasignar comprueba y escribe dentro del turno, y lo suelta entre o no", async () => {
    await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" });
    expect(h.turnos).toBe(1);
    expect(turnosEnCola("org_1")).toBe(false);

    await motivo(reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_perez" }));
    expect(h.turnos).toBe(2);
    expect(turnosEnCola("org_1")).toBe(false);
  });

  it("un destino que no está en las opciones es slot_taken: no escribe ni publica", async () => {
    const err = await motivo(reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_perez" }));

    expect(err).toBeInstanceOf(BookingError);
    expect(err).toMatchObject({ code: "slot_taken" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
    expect(h.eventos).toEqual([]);
  });

  it("un destino que NO hace el servicio (Ruiz no hace Endodoncia) es slot_taken aunque esté libre y con franja", async () => {
    falsa.con(schema.booking, [{ ...FILA, servicioId: "sv_endo", profesionalId: "pr_gomez" }]);
    cargaCon({ servicio: endodoncia });

    const err = await motivo(reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_ruiz" }));

    expect(err).toMatchObject({ code: "slot_taken" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
    expect(h.eventos).toEqual([]);
  });

  it("una sala que no es de las opciones tampoco", async () => {
    const err = await motivo(reasignarCita({ organizationId: "org_1", bookingId: "bk_1", salaId: "sa_otra" }));

    expect(err).toMatchObject({ code: "slot_taken" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });

  it("con un profesional ocupado a esa hora: slot_taken", async () => {
    cargaCon({ ocupadoProfesional: { pr_gomez: [ocupa("10:00", "10:30")] } });

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "slot_taken" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });

  it("solo cambia el profesional: la sala se conserva, la hora no se toca y se publica el cambio", async () => {
    const resultado = await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" });

    const [escritura] = falsa.de(schema.booking, "update");
    expect(escritura?.valores).toEqual({ profesionalId: "pr_gomez" });
    expect(resultado).toEqual({ booking: FILA, profesionalAnterior: "pr_ruiz" });
    expect(h.eventos).toEqual([{ organizationId: "org_1", evento: { type: "booking.updated", data: { bookingId: "bk_1" } } }]);
  });

  it("075 V3 al reasignar pide poner al día el título del evento, sin esperarlo", async () => {
    vi.mocked(sincronizarTituloDeCita).mockClear();
    // El evento externo tarda para siempre: la reasignación responde igual.
    vi.mocked(sincronizarTituloDeCita).mockReturnValueOnce(new Promise<void>(() => {}));

    const resultado = await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" });

    expect(resultado.profesionalAnterior).toBe("pr_ruiz");
    expect(sincronizarTituloDeCita).toHaveBeenCalledTimes(1);
    expect(sincronizarTituloDeCita).toHaveBeenCalledWith("org_1", "bk_1");
  });

  it("un destino rechazado no toca el evento", async () => {
    vi.mocked(sincronizarTituloDeCita).mockClear();

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_perez" })
    ).rejects.toMatchObject({ code: "slot_taken" });

    expect(sincronizarTituloDeCita).not.toHaveBeenCalled();
  });

  it("solo cambia la sala: se actualiza su limpieza y el profesional no cambia", async () => {
    cargaCon({ salas: [sala(), sala({ id: "sa_2", orden: 2, limpiezaMinutos: 25 })] });

    const resultado = await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", salaId: "sa_2" });

    expect(falsa.de(schema.booking, "update")[0]?.valores).toEqual({ salaId: "sa_2", limpiezaMinutos: 25 });
    expect(resultado.profesionalAnterior).toBe("pr_ruiz");
  });

  it("cambiar los dos a la vez escribe los dos", async () => {
    await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez", salaId: "sa_2" });

    expect(falsa.de(schema.booking, "update")[0]?.valores).toEqual({
      profesionalId: "pr_gomez",
      salaId: "sa_2",
      limpiezaMinutos: 10,
    });
  });

  it("078 K3 al cambiar los dos a la vez, el consultorio se mira para el doctor nuevo", async () => {
    // El 2 está reservado para Ruiz, que hoy tiene la cita: Gómez no puede quedarse con él.
    cargaCon({ reservasSala: { sa_2: [{ ...ocupa("09:00", "12:00"), profesionalId: "pr_ruiz" }] } });
    const err = await motivo(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez", salaId: "sa_2" })
    );
    expect(err).toBeInstanceOf(BookingError);
    expect((err as BookingError).code).toBe("slot_taken");
    expect(falsa.de(schema.booking, "update")).toHaveLength(0);
  });

  it("078 K3 al cambiar los dos a la vez, el doctor con consultorio fijo entra en el suyo", async () => {
    cargaCon({
      franjas: [franja(), franja({ profesionalId: "pr_gomez", inicio: "09:00", fin: "12:00", fecha: LUNES, salaId: "sa_2" })],
      reservasSala: { sa_2: [{ ...ocupa("09:00", "12:00"), profesionalId: "pr_gomez" }] },
    });
    await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez", salaId: "sa_2" });
    expect(falsa.de(schema.booking, "update")[0]?.valores).toMatchObject({ profesionalId: "pr_gomez", salaId: "sa_2" });
  });

  it("nunca cambia scheduled_at ni la duración", async () => {
    await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez", salaId: "sa_2" });

    const escrito = falsa.de(schema.booking, "update")[0]?.valores as Record<string, unknown>;
    expect(Object.keys(escrito)).not.toContain("scheduledAt");
    expect(Object.keys(escrito)).not.toContain("durationMinutes");
  });

  it.each([
    ["23P01 directo", { code: "23P01" }],
    ["23P01 envuelto por Drizzle", { cause: { code: "23P01" } }],
    ["40P01 (deadlock entre las dos restricciones)", { code: "40P01" }],
  ])("si la base lo rechaza por choque (%s): slot_taken, sin evento", async (_caso, fallo) => {
    falsa.fallos.update.push(Object.assign(new Error("choque"), fallo));

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "slot_taken" });
    expect(h.eventos).toEqual([]);
  });

  it("cualquier otro error de la base se propaga tal cual", async () => {
    const roto = new Error("se cayó la conexión");
    falsa.fallos.update.push(roto);

    await expect(reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })).rejects.toBe(roto);
    expect(h.eventos).toEqual([]);
  });

  it("075 R09 la cita se cancela entre leerla y escribirla: invalid (no se reasigna una cancelada) y no se publica", async () => {
    // El UPDATE llevaba `status = 'agendada'`: si la cancelaron en medio no toca ninguna fila.
    falsa.retornosUpdate = [[]];

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "invalid", message: "Solo se reasigna una cita agendada." });
    expect(h.eventos).toEqual([]);
  });

  it("075 R09 el UPDATE lleva la organización, la cita y que siga agendada", async () => {
    await reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" });

    expect(h.escritos).toHaveLength(1);
    expect(h.escritos[0]).toEqual(expect.arrayContaining(["org_1", "bk_1", "agendada"]));
  });

  it("una cita que no existe en esa organización: not_found", async () => {
    falsa.con(schema.booking, []);

    await expect(
      reasignarCita({ organizationId: "org_2", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "not_found" });
    expect(h.consultados).toEqual(expect.arrayContaining(["org_2"]));
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });

  it.each([
    ["cancelada", { status: "cancelada" }],
    ["un bloqueo", { kind: "block" }],
  ])("una cita %s no se reasigna: invalid", async (_caso, cambio) => {
    falsa.con(schema.booking, [{ ...FILA, ...cambio }]);

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });

  it("sin nada que cambiar —nada pedido o lo que ya tiene— es invalid", async () => {
    await expect(reasignarCita({ organizationId: "org_1", bookingId: "bk_1" })).rejects.toMatchObject({ code: "invalid" });
    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_ruiz", salaId: "sa_1" })
    ).rejects.toMatchObject({ code: "invalid" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });

  it("una cita de antes de la 075 no se puede reasignar: no hay a quién ofrecerle nada", async () => {
    falsa.con(schema.booking, [{ ...FILA, servicioId: null, profesionalId: null, salaId: null, sedeId: null }]);

    await expect(
      reasignarCita({ organizationId: "org_1", bookingId: "bk_1", profesionalId: "pr_gomez" })
    ).rejects.toMatchObject({ code: "slot_taken" });
    expect(falsa.de(schema.booking, "update")).toEqual([]);
  });
});

describe("GET /api/bookings/{id}/opciones", () => {
  const llamar = async (id = "bk_1") => {
    const { GET } = await import("@/app/api/bookings/[id]/opciones/route");
    return GET(new Request(`http://localhost/api/bookings/${id}/opciones`), { params: Promise.resolve({ id }) });
  };

  it("200 con quién y dónde puede atender esa cita a su hora", async () => {
    const respuesta = await llamar();

    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({
      profesionales: [{ id: "pr_gomez", nombre: "Dr. Gómez" }],
      salas: [{ id: "sa_2", nombre: "Consultorio 2" }],
    });
    // La cita se lee con el filtro del actor y el permiso mira SU sede.
    expect(h.ruta.llamadas).toEqual(["leer bk_1", "gestionar sd_poblado"]);
  });

  it("sin la bandera la ruta no existe: 404 y ni lee la cita", async () => {
    h.ruta.bandera = false;

    const respuesta = await llamar();

    expect(respuesta.status).toBe(404);
    expect(h.ruta.llamadas).toEqual([]);
    expect(h.llamadasCarga).toEqual([]);
  });

  it("sin sesión: 401", async () => {
    h.ruta.sesion = null;

    expect((await llamar()).status).toBe(401);
    expect(h.llamadasCarga).toEqual([]);
  });

  it("una cita que el actor no lee (o que no existe): 404, sin pistas", async () => {
    h.ruta.cita = null;

    const respuesta = await llamar();

    expect(respuesta.status).toBe(404);
    expect(h.llamadasCarga).toEqual([]);
    expect(h.ruta.llamadas).toEqual(["leer bk_1"]);
  });

  it("una cita que lee pero no gestiona (otra sede, o sin el chat): 403", async () => {
    h.ruta.gestiona = false;
    h.ruta.opera = false;

    const respuesta = await llamar();

    expect(respuesta.status).toBe(403);
    expect(h.llamadasCarga).toEqual([]);
    expect(h.ruta.llamadas).toEqual(["leer bk_1", "gestionar sd_poblado", "operar bk_1"]);
  });

  it("quien lleva la conversación (lo de hoy) también puede, aunque no gestione la sede", async () => {
    h.ruta.gestiona = false;
    h.ruta.opera = true;

    expect((await llamar()).status).toBe(200);
  });

  it("una cita sin sede se mira como sin sede", async () => {
    h.ruta.cita = { id: "bk_1", sede: null };

    await llamar();

    expect(h.ruta.llamadas).toContain("gestionar null");
  });

  it("una cita de otra organización no se ve aunque el id exista: la base la busca por la de la sesión", async () => {
    h.ruta.cita = { id: "bk_1", sede: { id: "sd_poblado", nombre: "Poblado" } };
    falsa.con(schema.booking, []);

    const respuesta = await llamar();

    expect(respuesta.status).toBe(404);
    expect(h.consultados).toContain("org_1");
  });
});
