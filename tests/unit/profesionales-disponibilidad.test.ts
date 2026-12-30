import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { labelInTz, zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";
import type { EntradaCargada } from "@/server/agenda/profesionales/carga";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T28 — La fachada del motor: `huecosProfesional` y `buscarHueco`. La
 * carga (`./carga`), la sede del hilo y la base se simulan (reglas 4 y 5); el
 * motor es el de verdad. Lo que se prueba: el servicio inválido, el pedido que
 * no hace el servicio, el habitual, la sede, las etiquetas y que nada escribe.
 */

const h = vi.hoisted(() => ({
  /** Lo que devolverá `cargarEntrada`; `null` ⇒ el servicio no existe. */
  carga: null as unknown,
  llamadasCarga: [] as Record<string, unknown>[],
  sedeDeCita: "sd_poblado" as string | null,
  /** true ⇒ la carga simulada honra la ventana pedida (como la verdadera) en vez de la fija de `cargada()`. */
  ventanaReal: false,
  llamadasSede: [] as Record<string, unknown>[],
}));

vi.mock("@/server/agenda/profesionales/carga", () => ({
  cargarEntrada: async (_org: string, opts: Record<string, unknown>) => {
    h.llamadasCarga.push(opts);
    const cargada = h.carga as { entrada: Record<string, unknown> } | null;
    if (h.ventanaReal && cargada) {
      return { ...cargada, entrada: { ...cargada.entrada, desdeISO: opts.fromISO, hastaISO: opts.toISO } };
    }
    return h.carga;
  },
}));
vi.mock("@/server/agenda/sede", () => ({
  resolverSedeDeCita: async (input: Record<string, unknown>) => {
    h.llamadasSede.push(input);
    return h.sedeDeCita;
  },
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { buscarHueco, huecosProfesional } from "@/server/agenda/profesionales/disponibilidad";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const MARTES = "2026-12-22";
const POBLADO = "sd_poblado";
const LAURELES = "sd_laureles";

function en(hhmm: string, dia = LUNES): Date {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${dia} ${hhmm}`);
  return fecha;
}
const franja = (profesionalId: string, sedeId: string, dia: WeekdayKey, inicio: string, fin: string) => ({
  profesionalId, sedeId, dia, inicio, fin, servicioIds: null,
});

const ajustes: CalendarSettings = {
  ...DEFAULT_CALENDAR_SETTINGS,
  weeklyHours: { mon: [{ start: "08:00", end: "18:00" }], tue: [{ start: "08:00", end: "18:00" }] },
  timezone: TZ,
  maxDaysAhead: 7,
  agendarPorProfesional: true,
};

/** Ruiz (general y diseño) y Gómez (endodoncia y diseño); lunes en Poblado, martes Gómez en Laureles. */
function cargada(cambios: Partial<EntradaCargada["entrada"]> = {}): EntradaCargada {
  return {
    entrada: {
      servicio: { id: "sv_dis", duracionMinutos: 60, especialidadId: "es_diseno", equipamientoRequerido: null },
      profesionales: [
        { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] },
        { id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_diseno", "es_endo"] },
        { id: "pr_perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] },
      ],
      franjas: [
        franja("pr_ruiz", POBLADO, "mon", "08:00", "12:00"),
        franja("pr_gomez", POBLADO, "mon", "09:00", "13:00"),
        franja("pr_gomez", LAURELES, "tue", "09:00", "13:00"),
        franja("pr_perez", POBLADO, "mon", "08:00", "12:00"),
      ],
      salas: [
        { id: "sa_c1", sedeId: POBLADO, orden: 1, equipamiento: [], limpiezaMinutos: 10 },
        { id: "sa_l1", sedeId: LAURELES, orden: 2, equipamiento: [], limpiezaMinutos: 5 },
      ],
      ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
      horarioNegocio: ajustes.weeklyHours, timezone: TZ, pasoMinutos: 30,
      desdeISO: LUNES, hastaISO: LUNES, minInicioMs: 0, regla: "orden", citasPorDia: {},
      ...cambios,
    },
    nombres: {
      profesional: { pr_ruiz: "Dra. Ruiz", pr_gomez: "Dr. Gómez", pr_perez: "Dra. Pérez" },
      sede: { [POBLADO]: "Poblado", [LAURELES]: "Laureles" },
      sala: { sa_c1: "Consultorio 1", sa_l1: "Consultorio L1" },
    },
  };
}

const consulta = (extra: Record<string, unknown> = {}) => ({
  servicioId: "sv_dis", fromISO: LUNES, toISO: LUNES, now: en("07:00"), settings: ajustes, ...extra,
});

beforeEach(() => {
  falsa.reset();
  h.carga = cargada();
  h.llamadasCarga.length = 0;
  h.llamadasSede.length = 0;
  h.sedeDeCita = POBLADO;
  h.ventanaReal = false;
});

describe("huecosProfesional", () => {
  it("un servicio inexistente o inactivo → servicio_invalido, sin horas", async () => {
    h.carga = null;
    expect(await huecosProfesional("org_1", consulta())).toEqual({
      huecos: [], preferido: null, motivoVacio: "servicio_invalido",
    });
  });

  it("075 AO3 un pedido que no hace el servicio es profesional_no_apto", async () => {
    // Pérez hace Ortodoncia, no Diseño de sonrisa.
    const r = await huecosProfesional("org_1", consulta({ profesionalId: "pr_perez" }));
    expect(r.motivoVacio).toBe("profesional_no_apto");
    expect(r.huecos).toEqual([]);
    expect(r.preferido).toBeNull();
  });

  it("un pedido que no existe en el negocio (o está inactivo, así que no se cargó) también es profesional_no_apto", async () => {
    const r = await huecosProfesional("org_1", consulta({ profesionalId: "pr_fantasma" }));
    expect(r.motivoVacio).toBe("profesional_no_apto");
    expect(r.huecos).toEqual([]);
  });

  it("sin pedido ni habitual, las horas vienen con quién las atiende y dónde, y no hay motivo de vacío", async () => {
    const r = await huecosProfesional("org_1", consulta());
    expect(r.motivoVacio).toBeNull();
    expect(r.preferido).toBeNull();
    expect(r.huecos.length).toBeGreaterThan(0);
    const primero = r.huecos[0]!;
    expect(primero.profesional).toEqual({ id: "pr_ruiz", nombre: "Dra. Ruiz" });
    expect(primero.sede).toEqual({ id: POBLADO, nombre: "Poblado" });
    expect(primero.salaId).toBe("sa_c1");
    expect(primero.motivo).toBe("orden");
    expect(primero.endUtc).toBe(new Date(Date.parse(primero.startUtc) + 60 * 60_000).toISOString());
  });

  it("cada hora trae su etiqueta en la zona del negocio", async () => {
    const r = await huecosProfesional("org_1", consulta());
    for (const hueco of r.huecos) expect(hueco.label).toBe(labelInTz(hueco.startUtc, TZ));
    expect(r.huecos[0]!.label).toMatch(/08:00$/);
  });

  it("el profesional pedido: solo sus horas, motivo «pedido», y vuelve como preferido", async () => {
    const r = await huecosProfesional("org_1", consulta({ profesionalId: "pr_gomez" }));
    expect(r.preferido).toEqual({ id: "pr_gomez", nombre: "Dr. Gómez", motivo: "pedido", origen: null });
    expect(r.huecos.length).toBeGreaterThan(0);
    expect(new Set(r.huecos.map((x) => x.profesional.id))).toEqual(new Set(["pr_gomez"]));
    expect(new Set(r.huecos.map((x) => x.motivo))).toEqual(new Set(["pedido"]));
  });

  it("con habitual (lo lee del contacto): solo sus horas; si pide algo antes («cualquiera»), también las de otros", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_gomez" }]);
    const solo = await huecosProfesional("org_1", consulta({ contactId: "ct_1" }));
    expect(solo.preferido).toEqual({ id: "pr_gomez", nombre: "Dr. Gómez", motivo: "habitual", origen: "asistio" });
    expect(new Set(solo.huecos.map((x) => x.profesional.id))).toEqual(new Set(["pr_gomez"]));
    expect(new Set(solo.huecos.map((x) => x.motivo))).toEqual(new Set(["habitual"]));

    const abierto = await huecosProfesional("org_1", consulta({ contactId: "ct_1", cualquierProfesional: true }));
    const quienes = new Set(abierto.huecos.map((x) => x.profesional.id));
    expect(quienes).toEqual(new Set(["pr_gomez", "pr_ruiz"]));
    // A las 08:00 solo atiende Ruiz (Gómez entra a las 09:00); a las 09:00 gana el habitual.
    expect(abierto.huecos.find((x) => x.label.endsWith("08:00"))?.profesional.id).toBe("pr_ruiz");
    expect(abierto.huecos.find((x) => x.label.endsWith("09:00"))?.profesional.id).toBe("pr_gomez");
  });

  it("un habitual que no hace el servicio se ignora: se ofrece con la regla de la clínica", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_perez" }]);
    const r = await huecosProfesional("org_1", consulta({ contactId: "ct_1" }));
    expect(r.preferido).toBeNull();
    expect(r.huecos.length).toBeGreaterThan(0);
  });

  it("un contacto sin habitual no tiene preferido", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: null }]);
    expect((await huecosProfesional("org_1", consulta({ contactId: "ct_1" }))).preferido).toBeNull();
  });

  it("sin contactId no se lee nada del contacto", async () => {
    // Si se leyera, la base falsa devolvería este habitual y filtraría las horas.
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_gomez" }]);
    const r = await huecosProfesional("org_1", consulta());
    expect(r.preferido).toBeNull();
    expect(new Set(r.huecos.map((x) => x.profesional.id)).size).toBeGreaterThan(1);
  });

  it("075 O1 la sede preferida es la del hilo del contacto; si no tiene horas, se ofrecen las de otra", async () => {
    h.carga = cargada({ desdeISO: LUNES, hastaISO: MARTES });
    // Lunes: Ruiz y Gómez en Poblado. Martes: Gómez en Laureles.
    h.sedeDeCita = LAURELES;
    const enLaureles = await huecosProfesional("org_1", consulta({ contactId: "ct_1", conversationId: "cv_1", fromISO: LUNES, toISO: MARTES }));
    expect(new Set(enLaureles.huecos.map((x) => x.sede.id))).toEqual(new Set([LAURELES]));
    expect(h.llamadasSede).toEqual([{ organizationId: "org_1", explicita: null, conversationId: "cv_1", contactId: "ct_1" }]);

    // La sede preferida sin horas → vale cualquiera.
    h.carga = cargada({ salas: [{ id: "sa_c1", sedeId: POBLADO, orden: 1, equipamiento: [], limpiezaMinutos: 10 }] });
    h.sedeDeCita = LAURELES;
    const sinHoras = await huecosProfesional("org_1", consulta({ contactId: "ct_1" }));
    expect(new Set(sinHoras.huecos.map((x) => x.sede.id))).toEqual(new Set([POBLADO]));
  });

  it("una sede elegida a mano manda; sin contacto no se consulta la sede del hilo", async () => {
    h.carga = cargada({ desdeISO: LUNES, hastaISO: MARTES });
    const r = await huecosProfesional("org_1", consulta({ sedeId: LAURELES, fromISO: LUNES, toISO: MARTES }));
    expect(new Set(r.huecos.map((x) => x.sede.id))).toEqual(new Set([LAURELES]));
    expect(h.llamadasSede).toEqual([]);
  });

  it("con contacto y sede elegida, la sede elegida se pasa como explícita", async () => {
    await huecosProfesional("org_1", consulta({ contactId: "ct_1", sedeId: POBLADO }));
    expect(h.llamadasSede[0]).toMatchObject({ explicita: POBLADO, contactId: "ct_1" });
  });

  it("la ventana por defecto es de hoy a hoy + maxDaysAhead, en la zona del negocio", async () => {
    // 2026-12-22 03:00Z es todavía lunes 21 en Bogotá.
    await huecosProfesional("org_1", { servicioId: "sv_dis", now: new Date("2026-12-22T03:00:00Z"), settings: ajustes });
    expect(h.llamadasCarga[0]).toMatchObject({ servicioId: "sv_dis", fromISO: LUNES, toISO: "2026-12-28" });
  });

  it("pasa a la carga la ventana pedida, la cita excluida, los ajustes y la hora", async () => {
    const now = en("07:00");
    await huecosProfesional("org_1", consulta({ fromISO: LUNES, toISO: MARTES, excludeBookingId: "bk_mover", now }));
    expect(h.llamadasCarga[0]).toMatchObject({
      servicioId: "sv_dis", fromISO: LUNES, toISO: MARTES, excludeBookingId: "bk_mover", now, settings: ajustes,
    });
  });

  it("una duración distinta (mover una cita ya creada) pisa la del servicio", async () => {
    const r = await huecosProfesional("org_1", consulta({ duracionMinutos: 30 }));
    for (const hueco of r.huecos) expect(Date.parse(hueco.endUtc) - Date.parse(hueco.startUtc)).toBe(30 * 60_000);
  });

  it("075 R5 una fecha imposible en las horas se ignora, no rompe", async () => {
    const hoy = { now: new Date("2026-12-22T03:00:00Z"), settings: ajustes };
    // Ni `from` ni `to` son días reales: valen como si no vinieran (hoy → hoy + maxDaysAhead).
    await huecosProfesional("org_1", { servicioId: "sv_dis", fromISO: "2027-13-45", toISO: "2027-13-46", ...hoy });
    expect(h.llamadasCarga[0]).toMatchObject({ fromISO: LUNES, toISO: "2026-12-28" });
    // Un `to` desmedido se recorta al tope (400 días contando el primero).
    await huecosProfesional("org_1", { servicioId: "sv_dis", fromISO: LUNES, toISO: "9999-12-31", ...hoy });
    expect(h.llamadasCarga[1]).toMatchObject({ fromISO: LUNES, toISO: "2028-01-24" });
    // Un `from` en el último día del calendario no empuja la ventana fuera de él.
    await huecosProfesional("org_1", { servicioId: "sv_dis", fromISO: "9999-12-31", ...hoy });
    expect(h.llamadasCarga[2]).toMatchObject({ fromISO: "9999-12-31", toISO: "9999-12-31" });
    // Y la respuesta sigue siendo una respuesta, no una excepción.
    const r = await huecosProfesional("org_1", { servicioId: "sv_dis", fromISO: "2027-02-30", toISO: "mañana", ...hoy });
    expect(r.motivoVacio).toBeNull();
  });

  it("no escribe nada en la base", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_gomez" }]);
    await huecosProfesional("org_1", consulta({ contactId: "ct_1", conversationId: "cv_1" }));
    await huecosProfesional("org_1", consulta({ profesionalId: "pr_perez" }));
    expect(falsa.escrituras).toEqual([]);
  });
});

describe("buscarHueco", () => {
  const cuando = en("10:00").toISOString();

  it("devuelve el hueco exacto de un instante, con su profesional y sala", async () => {
    const hueco = await buscarHueco("org_1", cuando, consulta());
    expect(hueco).not.toBeNull();
    expect(hueco!.startUtc).toBe(cuando);
    expect(hueco!.profesional.id).toBe("pr_ruiz");
    expect(hueco!.salaId).toBe("sa_c1");
  });

  it("compara por instante: otro offset del mismo instante vale, un minuto de diferencia no", async () => {
    expect(await buscarHueco("org_1", "2026-12-21T10:00:00-05:00", consulta())).not.toBeNull();
    expect(await buscarHueco("org_1", "2026-12-21T10:01:00-05:00", consulta())).toBeNull();
  });

  it("un instante sin hora disponible → null", async () => {
    expect(await buscarHueco("org_1", en("20:00").toISOString(), consulta())).toBeNull();
  });

  it("un texto que no es fecha → null, sin leer nada", async () => {
    expect(await buscarHueco("org_1", "mañana", consulta())).toBeNull();
    expect(h.llamadasCarga).toEqual([]);
  });

  it("075 R5 un instante fuera de rango al agendar no es un 500", async () => {
    const dia = /^\d{4}-\d{2}-\d{2}$/;
    const real = (v: unknown) => typeof v === "string" && dia.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
    // Instantes que Date entiende pero que no caben en un día de calendario de cuatro cifras, o que
    // lo rozan: nunca hay hueco, y lo que sí se lee lleva una ventana que Postgres acepta.
    for (const instante of ["9999-12-31T23:59:59Z", "+275760-09-13T00:00:00.000Z", "-271821-04-20T00:00:00.000Z", "0000-01-01T00:00:00Z"]) {
      h.llamadasCarga.length = 0;
      await expect(buscarHueco("org_1", instante, consulta({ fromISO: undefined, toISO: undefined })), instante).resolves.toBeNull();
      for (const llamada of h.llamadasCarga) {
        expect(real(llamada.fromISO) && real(llamada.toISO), `${instante} → ${String(llamada.fromISO)}..${String(llamada.toISO)}`).toBe(true);
      }
    }
  });

  it("recalcula el día local del instante ±1 día", async () => {
    // 22:30 del lunes en Bogotá ya es martes en UTC: la ventana sale del día LOCAL.
    await buscarHueco("org_1", en("22:30").toISOString(), consulta({ fromISO: undefined, toISO: undefined }));
    expect(h.llamadasCarga[0]).toMatchObject({ fromISO: "2026-12-20", toISO: "2026-12-22" });
  });

  it("con profesionalId, solo vale el hueco de ese profesional", async () => {
    // A las 10:00 el pedido es Gómez: hay hueco, y es suyo.
    const de = await buscarHueco("org_1", cuando, consulta({ profesionalId: "pr_gomez" }));
    expect(de?.profesional.id).toBe("pr_gomez");
    // Si no atiende a esa hora (Gómez entra a las 09:00 y Ruiz a las 08:00), no se le cambia de doctor.
    expect(await buscarHueco("org_1", en("08:00").toISOString(), consulta({ profesionalId: "pr_gomez" }))).toBeNull();
  });

  it("un pedido que no hace el servicio no encuentra hueco", async () => {
    expect(await buscarHueco("org_1", cuando, consulta({ profesionalId: "pr_perez" }))).toBeNull();
  });

  it("con el habitual de otro doctor, pedir a quien se ofreció no se esconde tras «solo el habitual»", async () => {
    falsa.con(schema.contact, [{ profesionalHabitualId: "pr_gomez" }]);
    // A las 08:00 solo Ruiz atiende. Pedida a Ruiz, se encuentra aunque el habitual sea Gómez.
    const hueco = await buscarHueco("org_1", en("08:00").toISOString(), consulta({ profesionalId: "pr_ruiz", contactId: "ct_1" }));
    expect(hueco?.profesional.id).toBe("pr_ruiz");
  });

  it("el servicio inexistente no da hueco", async () => {
    h.carga = null;
    expect(await buscarHueco("org_1", cuando, consulta())).toBeNull();
  });

  it("no escribe nada en la base", async () => {
    await buscarHueco("org_1", cuando, consulta({ contactId: "ct_1" }));
    expect(falsa.escrituras).toEqual([]);
  });
});

/* ───── Toda hora que se ofrece se puede confirmar (O1, A3) ───── */

describe("la sede al confirmar: lo ofrecido es confirmable", () => {
  /** Ruiz atiende el lunes en Laureles y el martes en Poblado (el montaje del revisor). */
  const ruizEnDosSedes = () =>
    cargada({
      profesionales: [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] }],
      franjas: [franja("pr_ruiz", LAURELES, "mon", "09:00", "12:00"), franja("pr_ruiz", POBLADO, "tue", "09:00", "12:00")],
    });

  beforeEach(() => {
    h.ventanaReal = true;
  });

  it("075 O1 una hora ofrecida en otra sede se puede confirmar", async () => {
    h.carga = ruizEnDosSedes();
    h.sedeDeCita = POBLADO; // la sede del contacto
    const ofrecidas = await huecosProfesional("org_1", consulta({ contactId: "ct_1", fromISO: LUNES, toISO: LUNES }));
    // El lunes Ruiz solo atiende en Laureles: se ofrece Laureles aunque el contacto sea de Poblado.
    expect(ofrecidas.huecos.length).toBeGreaterThan(0);
    expect(new Set(ofrecidas.huecos.map((x) => x.sede.id))).toEqual(new Set([LAURELES]));

    for (const oferta of ofrecidas.huecos) {
      // Al confirmar se mira ±1 día (y el martes sí hay horas en Poblado): no puede descartar lo ofrecido.
      const confirmada = await buscarHueco("org_1", oferta.startUtc, consulta({ contactId: "ct_1", fromISO: undefined, toISO: undefined }));
      expect(confirmada, oferta.label).not.toBeNull();
      expect(confirmada).toMatchObject({ startUtc: oferta.startUtc, sede: { id: LAURELES }, profesional: { id: "pr_ruiz" }, salaId: oferta.salaId });
    }
  });

  it("075 O1 toda hora que devuelve huecosProfesional es confirmable con los mismos criterios, sea cual sea la ventana", async () => {
    const montajes = [ruizEnDosSedes(), cargada()];
    const ventanas: [string, string][] = [[LUNES, LUNES], [MARTES, MARTES], [LUNES, MARTES]];
    let comprobadas = 0;
    for (const montaje of montajes) {
      for (const sedeDelHilo of [POBLADO, LAURELES, null]) {
        for (const profesionalId of [undefined, "pr_ruiz", "pr_gomez"]) {
          for (const [fromISO, toISO] of ventanas) {
            h.carga = montaje;
            h.sedeDeCita = sedeDelHilo;
            const criterios = consulta({ contactId: "ct_1", profesionalId, cualquierProfesional: true });
            const ofrecidas = await huecosProfesional("org_1", { ...criterios, fromISO, toISO });
            for (const oferta of ofrecidas.huecos) {
              const confirmada = await buscarHueco("org_1", oferta.startUtc, criterios);
              expect(confirmada, `${oferta.label} sede=${oferta.sede.nombre} hilo=${sedeDelHilo} pedido=${profesionalId} ${fromISO}..${toISO}`).not.toBeNull();
              // Y es la misma hora, con el mismo doctor, sala y sede que se enseñaron.
              expect(confirmada).toMatchObject({
                startUtc: oferta.startUtc, profesional: oferta.profesional, sede: oferta.sede, salaId: oferta.salaId,
              });
              comprobadas++;
            }
          }
        }
      }
    }
    expect(comprobadas).toBeGreaterThan(50);
  });

  it("075 O1 al confirmar, si la hora existe en dos sedes gana la preferida", async () => {
    // A las 10:00 del lunes: Ruiz en Poblado y Gómez en Laureles, los dos hacen Diseño de sonrisa.
    h.carga = cargada({
      franjas: [franja("pr_ruiz", POBLADO, "mon", "09:00", "12:00"), franja("pr_gomez", LAURELES, "mon", "09:00", "12:00")],
    });
    const diez = en("10:00").toISOString();
    h.sedeDeCita = LAURELES;
    expect(await buscarHueco("org_1", diez, consulta({ contactId: "ct_1" }))).toMatchObject({
      sede: { id: LAURELES }, profesional: { id: "pr_gomez" }, salaId: "sa_l1",
    });
    h.sedeDeCita = POBLADO;
    expect(await buscarHueco("org_1", diez, consulta({ contactId: "ct_1" }))).toMatchObject({
      sede: { id: POBLADO }, profesional: { id: "pr_ruiz" }, salaId: "sa_c1",
    });
    // Una sede elegida a mano pesa igual que la del hilo.
    h.sedeDeCita = LAURELES;
    expect(await buscarHueco("org_1", diez, consulta({ sedeId: LAURELES }))).toMatchObject({ sede: { id: LAURELES } });
  });

  it("075 A3 mover conserva la sede cuando puede", async () => {
    // Ruiz atiende el lunes en Poblado por la mañana y en Laureles por la tarde.
    h.carga = cargada({
      profesionales: [{ id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] }],
      franjas: [franja("pr_ruiz", POBLADO, "mon", "09:00", "12:00"), franja("pr_ruiz", LAURELES, "mon", "14:00", "17:00")],
    });
    // Mover la cita (que está en Poblado): lo que `rescheduleBooking` pide a `resolverRecursos`.
    const mover = (hhmm: string) =>
      buscarHueco("org_1", en(hhmm).toISOString(), consulta({
        sedeId: POBLADO, profesionalId: "pr_ruiz", cualquierProfesional: true, excludeBookingId: "bk_1", duracionMinutos: 60, fromISO: undefined, toISO: undefined,
      }));
    // A una hora en que sigue atendiendo en Poblado, se queda en Poblado.
    expect(await mover("10:00")).toMatchObject({ sede: { id: POBLADO }, profesional: { id: "pr_ruiz" }, salaId: "sa_c1" });
    // A una hora en que solo atiende en Laureles, cambia de sede y la respuesta trae el lugar nuevo.
    const cambiada = await mover("15:00");
    expect(cambiada).toMatchObject({ sede: { id: LAURELES, nombre: "Laureles" }, profesional: { id: "pr_ruiz" }, salaId: "sa_l1" });
  });
});
