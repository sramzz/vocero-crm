/**
 * 075 — El motor, piezas base (T23): aptos, ventanas del día, inicios
 * alineados y «está libre». Todo puro: sin base, sin reloj, sin entorno.
 * Zona `America/Bogota` (UTC−5, sin horario de verano).
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos,
  estaLibre,
  iniciosAlineados,
  type EntradaMotor,
  profesionalesAptos,
  ventanasDelDia,
  type FranjaMotor,
  type IntervaloUtc,
  type ProfesionalMotor,
  type ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const MARTES = "2026-12-22";
const SABADO = "2026-12-26";

/** Instante (ms UTC) de una hora de pared en Bogotá. */
function ms(dia: string, hhmm: string): number {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${dia} ${hhmm}`);
  return fecha.getTime();
}
const iso = (dia: string, hhmm: string) => new Date(ms(dia, hhmm)).toISOString();
const horaLocal = (valor: number) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(valor);

const ruiz: ProfesionalMotor = { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_general", "es_diseno"] };
const gomez: ProfesionalMotor = { id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_endo", "es_diseno"] };
const perez: ProfesionalMotor = { id: "pr_perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] };

const valoracion: ServicioMotor = { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const endodoncia: ServicioMotor = { id: "sv_endo", duracionMinutos: 90, especialidadId: "es_endo", equipamientoRequerido: null };

const NEGOCIO: WeeklyHours = {
  mon: [{ start: "08:00", end: "18:00" }],
  tue: [{ start: "08:00", end: "18:00" }],
  sat: [{ start: "08:00", end: "18:00" }],
};

function franja(parcial: Partial<FranjaMotor> & Pick<FranjaMotor, "dia" | "inicio" | "fin">): FranjaMotor {
  return { profesionalId: "pr_ruiz", sedeId: "sd_poblado", servicioIds: null, ...parcial };
}

describe("profesionalesAptos", () => {
  it("un servicio sin especialidad lo puede atender cualquiera", () => {
    expect(profesionalesAptos(valoracion, [ruiz, gomez, perez]).map((p) => p.id)).toEqual(["pr_ruiz", "pr_gomez", "pr_perez"]);
  });

  it("un servicio con Endodoncia solo lo atiende Gómez", () => {
    expect(profesionalesAptos(endodoncia, [ruiz, gomez, perez]).map((p) => p.id)).toEqual(["pr_gomez"]);
  });

  it("075 M1 quien no tiene la especialidad del servicio nunca es apto", () => {
    const sinEspecialidades: ProfesionalMotor = { ...ruiz, id: "pr_nuevo", especialidadIds: [] };
    expect(profesionalesAptos(endodoncia, [ruiz, perez, sinEspecialidades])).toEqual([]);
  });

  it("no cambia la lista que recibe ni el orden en que llega", () => {
    const entrada = [perez, ruiz, gomez];
    const copia = [...entrada];
    expect(profesionalesAptos(valoracion, entrada).map((p) => p.id)).toEqual(["pr_perez", "pr_ruiz", "pr_gomez"]);
    expect(entrada).toEqual(copia);
  });

  it("sin profesionales no hay aptos", () => {
    expect(profesionalesAptos(valoracion, [])).toEqual([]);
  });
});

describe("ventanasDelDia", () => {
  it("075 D4 la franja se recorta al horario del negocio", () => {
    // Franja de lunes 07:00–12:00 y negocio abierto 08:00–18:00 → 08:00–12:00.
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "07:00", fin: "12:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([{ sedeId: "sd_poblado", desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "12:00"), salaId: null, deFecha: false }]);
  });

  it("075 D4 una franja que termina después del cierre del negocio se recorta por el final", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "16:00", fin: "20:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([{ sedeId: "sd_poblado", desdeMs: ms(LUNES, "16:00"), hastaMs: ms(LUNES, "18:00"), salaId: null, deFecha: false }]);
  });

  it("una franja que admite otro servicio no da tramos", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "08:00", fin: "12:00", servicioIds: ["otro"] })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([]);
  });

  it("una franja limitada a este servicio sí da tramo", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_endo",
      franjas: [franja({ dia: "mon", inicio: "09:00", fin: "17:00", servicioIds: ["sv_endo"] })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toHaveLength(1);
  });

  it("una franja con lista vacía de servicios no admite ninguno", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "08:00", fin: "12:00", servicioIds: [] })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([]);
  });

  it("un negocio con dos intervalos parte la franja en dos tramos (10–12 y 14–16)", () => {
    const negocio: WeeklyHours = { mon: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }] };
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "10:00", fin: "16:00" })],
      horarioNegocio: negocio,
    });
    expect(tramos).toEqual([
      { sedeId: "sd_poblado", desdeMs: ms(LUNES, "10:00"), hastaMs: ms(LUNES, "12:00"), salaId: null, deFecha: false },
      { sedeId: "sd_poblado", desdeMs: ms(LUNES, "14:00"), hastaMs: ms(LUNES, "16:00"), salaId: null, deFecha: false },
    ]);
  });

  it("un día en que el negocio no abre no da tramos", () => {
    const tramos = ventanasDelDia({
      diaISO: "2026-12-27", timezone: TZ, servicioId: "sv_val", // domingo
      franjas: [franja({ dia: "sun", inicio: "08:00", fin: "12:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([]);
  });

  it("solo cuentan las franjas del día de la semana de la fecha", () => {
    const franjas = [
      franja({ dia: "mon", inicio: "08:00", fin: "10:00" }),
      franja({ dia: "tue", inicio: "09:00", fin: "11:00" }),
    ];
    const lunes = ventanasDelDia({ diaISO: LUNES, timezone: TZ, servicioId: "sv_val", franjas, horarioNegocio: NEGOCIO });
    const martes = ventanasDelDia({ diaISO: MARTES, timezone: TZ, servicioId: "sv_val", franjas, horarioNegocio: NEGOCIO });
    expect(lunes.map((t) => t.desdeMs)).toEqual([ms(LUNES, "08:00")]);
    expect(martes.map((t) => t.desdeMs)).toEqual([ms(MARTES, "09:00")]);
  });

  it("un turno partido da un tramo por franja y deja vacío el mediodía", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [
        franja({ dia: "mon", inicio: "14:00", fin: "18:00" }),
        franja({ dia: "mon", inicio: "08:00", fin: "12:00" }),
      ],
      horarioNegocio: NEGOCIO,
    });
    const rangos = tramos.map((t) => `${horaLocal(t.desdeMs)}-${horaLocal(t.hastaMs)}`).sort();
    expect(rangos).toEqual(["08:00-12:00", "14:00-18:00"]);
  });

  it("cada tramo conserva la sede de su franja (dos sedes en el mismo día)", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [
        franja({ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sd_poblado" }),
        franja({ dia: "mon", inicio: "14:00", fin: "18:00", sedeId: "sd_laureles" }),
      ],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos.map((t) => t.sedeId).sort()).toEqual(["sd_laureles", "sd_poblado"]);
  });

  it("075 O1 un doctor en dos sedes en días distintos solo da tramo en la sede de ese día", () => {
    const franjas = [
      franja({ dia: "mon", inicio: "08:00", fin: "12:00", sedeId: "sd_poblado" }),
      franja({ dia: "tue", inicio: "09:00", fin: "17:00", sedeId: "sd_laureles" }),
    ];
    const lunes = ventanasDelDia({ diaISO: LUNES, timezone: TZ, servicioId: "sv_val", franjas, horarioNegocio: NEGOCIO });
    const martes = ventanasDelDia({ diaISO: MARTES, timezone: TZ, servicioId: "sv_val", franjas, horarioNegocio: NEGOCIO });
    expect(lunes.map((t) => t.sedeId)).toEqual(["sd_poblado"]);
    expect(martes.map((t) => t.sedeId)).toEqual(["sd_laureles"]);
  });

  it("una franja que termina justo donde empieza el negocio queda vacía (el fin no cuenta)", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "06:00", fin: "08:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([]);
  });

  it("los instantes salen en UTC: un bloque de las 20:00 en Bogotá ya es el día siguiente en UTC", () => {
    const negocio: WeeklyHours = { mon: [{ start: "08:00", end: "23:00" }] };
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "20:00", fin: "22:00" })],
      horarioNegocio: negocio,
    });
    expect(tramos).toHaveLength(1);
    expect(new Date(tramos[0]!.desdeMs).toISOString()).toBe("2026-12-22T01:00:00.000Z");
    expect(new Date(tramos[0]!.hastaMs).toISOString()).toBe("2026-12-22T03:00:00.000Z");
  });

  it("el día de la semana se lee en la zona del negocio, no en UTC", () => {
    // 2026-12-26 es sábado en Bogotá; su franja del sábado cuenta ese día.
    const tramos = ventanasDelDia({
      diaISO: SABADO, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "sat", inicio: "08:00", fin: "12:00" }), franja({ dia: "fri", inicio: "08:00", fin: "12:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toHaveLength(1);
    expect(tramos[0]!.desdeMs).toBe(ms(SABADO, "08:00"));
  });

  it("una franja con hora malformada no rompe el cálculo: se descarta", () => {
    const tramos = ventanasDelDia({
      diaISO: LUNES, timezone: TZ, servicioId: "sv_val",
      franjas: [franja({ dia: "mon", inicio: "8", fin: "12:00" })],
      horarioNegocio: NEGOCIO,
    });
    expect(tramos).toEqual([]);
  });
});

describe("iniciosAlineados", () => {
  const medianocheMs = ms(LUNES, "00:00");

  const horas = (valores: number[]) => valores.map(horaLocal);

  it("075 M4 los inicios se alinean al paso", () => {
    // Tramo 08:10–10:00, paso 30, duración 30 → 08:30, 09:00, 09:30.
    expect(horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:10"), hastaMs: ms(LUNES, "10:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 30,
    }))).toEqual(["08:30", "09:00", "09:30"]);

    // Paso 15, duración 60, tramo 08:00–09:30 → 08:00, 08:15, 08:30.
    expect(horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "09:30"), medianocheMs, pasoMinutos: 15, duracionMinutos: 60,
    }))).toEqual(["08:00", "08:15", "08:30"]);
  });

  it("una duración mayor que el tramo no da inicios", () => {
    expect(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "08:45"), medianocheMs, pasoMinutos: 15, duracionMinutos: 60,
    })).toEqual([]);
  });

  it("una duración exactamente igual al tramo da un solo inicio", () => {
    expect(horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "09:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 60,
    }))).toEqual(["08:00"]);
  });

  it("un minuto menos de tramo que la duración no da inicios", () => {
    expect(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "08:59"), medianocheMs, pasoMinutos: 30, duracionMinutos: 60,
    })).toEqual([]);
  });

  it("una cita no puede empezar tan tarde que se pase del final del tramo", () => {
    // Tramo 08:00–12:00, duración 60, paso 30: el último inicio es 11:00.
    const inicios = horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "12:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 60,
    }));
    expect(inicios.at(-1)).toBe("11:00");
    expect(inicios).not.toContain("11:30");
  });

  it("el inicio exacto del tramo, si ya está alineado, cuenta (el límite inferior es inclusivo)", () => {
    const inicios = iniciosAlineados({
      desdeMs: ms(LUNES, "09:00"), hastaMs: ms(LUNES, "10:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 30,
    });
    expect(inicios[0]).toBe(ms(LUNES, "09:00"));
  });

  it("las horas se cuentan desde la medianoche local, no desde el inicio del tramo", () => {
    // Tramo que arranca a las 08:10, paso 30 → primera hora 08:30 (no 08:10).
    const inicios = iniciosAlineados({
      desdeMs: ms(LUNES, "08:10"), hastaMs: ms(LUNES, "09:30"), medianocheMs, pasoMinutos: 30, duracionMinutos: 30,
    });
    expect(inicios[0]).toBe(ms(LUNES, "08:30"));
  });

  it("con paso de 5 minutos (el mínimo) se ofrece cada cinco", () => {
    const inicios = horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "08:30"), medianocheMs, pasoMinutos: 5, duracionMinutos: 15,
    }));
    expect(inicios).toEqual(["08:00", "08:05", "08:10", "08:15"]);
  });

  it("con paso de 240 minutos (el máximo) hay pocos inicios", () => {
    const inicios = horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "18:00"), medianocheMs, pasoMinutos: 240, duracionMinutos: 30,
    }));
    expect(inicios).toEqual(["08:00", "12:00", "16:00"]);
  });

  it("un paso que no divide la hora sigue contando desde la medianoche (paso 45)", () => {
    // 45 min desde las 00:00: 07:30, 08:15, 09:00, 09:45… → el primero ≥ 08:00
    // es 08:15; 09:45 no cabe (terminaría a las 10:15, después del tramo).
    const inicios = horas(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "10:00"), medianocheMs, pasoMinutos: 45, duracionMinutos: 30,
    }));
    expect(inicios).toEqual(["08:15", "09:00"]);
  });

  it("un paso inválido (0 o negativo) no cuelga el cálculo: no da inicios", () => {
    for (const pasoMinutos of [0, -30, Number.NaN]) {
      expect(iniciosAlineados({
        desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "10:00"), medianocheMs, pasoMinutos, duracionMinutos: 30,
      })).toEqual([]);
    }
  });

  it("una duración inválida (0 o negativa) no da inicios", () => {
    expect(iniciosAlineados({
      desdeMs: ms(LUNES, "08:00"), hastaMs: ms(LUNES, "10:00"), medianocheMs, pasoMinutos: 30, duracionMinutos: 0,
    })).toEqual([]);
  });
});

describe("estaLibre", () => {
  const cita: IntervaloUtc[] = [{ startUtc: iso(LUNES, "10:00"), endUtc: iso(LUNES, "11:00") }];

  it("pedir 11:00–11:30 con una cita de 10:00 a 11:00 → libre (el fin de una no choca con el inicio de la otra)", () => {
    expect(estaLibre(cita, ms(LUNES, "11:00"), ms(LUNES, "11:30"))).toBe(true);
  });

  it("pedir 10:30–11:30 → ocupado", () => {
    expect(estaLibre(cita, ms(LUNES, "10:30"), ms(LUNES, "11:30"))).toBe(false);
  });

  it("pedir 09:30–10:00 → libre (termina justo cuando empieza la cita)", () => {
    expect(estaLibre(cita, ms(LUNES, "09:30"), ms(LUNES, "10:00"))).toBe(true);
  });

  it("pedir 09:45–10:15 → ocupado (cruza el inicio)", () => {
    expect(estaLibre(cita, ms(LUNES, "09:45"), ms(LUNES, "10:15"))).toBe(false);
  });

  it("un intervalo contenido entero dentro de la cita → ocupado", () => {
    expect(estaLibre(cita, ms(LUNES, "10:15"), ms(LUNES, "10:45"))).toBe(false);
  });

  it("una cita contenida entera dentro de lo pedido → ocupado", () => {
    expect(estaLibre(cita, ms(LUNES, "09:00"), ms(LUNES, "12:00"))).toBe(false);
  });

  it("sin intervalos todo está libre", () => {
    expect(estaLibre([], ms(LUNES, "08:00"), ms(LUNES, "18:00"))).toBe(true);
  });

  it("basta que uno de varios intervalos se cruce para estar ocupado", () => {
    const varios: IntervaloUtc[] = [
      { startUtc: iso(LUNES, "08:00"), endUtc: iso(LUNES, "09:00") },
      { startUtc: iso(LUNES, "14:00"), endUtc: iso(LUNES, "15:00") },
    ];
    expect(estaLibre(varios, ms(LUNES, "09:00"), ms(LUNES, "14:00"))).toBe(true);
    expect(estaLibre(varios, ms(LUNES, "09:00"), ms(LUNES, "14:01"))).toBe(false);
  });
});

describe("calcularHuecos — de qué medianoche se cuentan los inicios", () => {
  const SALA = { id: "sa_c1", sedeId: "sd_poblado", orden: 1, equipamiento: [], limpiezaMinutos: 0 };
  /** Un solo doctor, un solo día (el lunes), turno partido 08–12 y 14–18, con un paso y una zona dados. */
  function unLunes(timezone: string, pasoMinutos: number): EntradaMotor {
    return {
      servicio: valoracion,
      profesionales: [ruiz],
      franjas: [
        franja({ dia: "mon", inicio: "08:00", fin: "12:00" }),
        franja({ dia: "mon", inicio: "14:00", fin: "18:00" }),
      ],
      salas: [SALA],
      ocupadoProfesional: {}, ocupadoSala: {}, cierres: [],
      horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }] },
      timezone, pasoMinutos,
      desdeISO: LUNES, hastaISO: LUNES, minInicioMs: 0,
      regla: "orden", citasPorDia: {},
      preferidoId: null, motivoPreferido: null, soloPreferido: false, sedePreferidaId: null,
    };
  }
  const localesEn = (zona: string, huecos: { startUtc: string }[]) =>
    huecos.map((h) =>
      new Intl.DateTimeFormat("en-GB", { timeZone: zona, hour: "2-digit", minute: "2-digit", hour12: false }).format(Date.parse(h.startUtc))
    );

  it("075 M4 los inicios se cuentan desde la medianoche local, no la de UTC", () => {
    // Paso 120: contado desde la medianoche de Bogotá caen las horas pares; desde la de UTC (19:00 locales
    // del día anterior) caerían las impares (09:00, 11:00…).
    const cada2h = calcularHuecos(unLunes(TZ, 120));
    expect(localesEn(TZ, cada2h)).toEqual(["08:00", "10:00", "14:00", "16:00"]);
  });

  it("075 M4 los inicios se cuentan desde la medianoche local con un paso de 45 minutos", () => {
    // 08:15 es el primer múltiplo de 45 desde la medianoche local; desde la de UTC sería 08:30.
    const huecos = calcularHuecos(unLunes(TZ, 45));
    expect(localesEn(TZ, huecos).slice(0, 3)).toEqual(["08:15", "09:00", "09:45"]);
  });

  it("075 M4 los inicios se cuentan desde la medianoche local en una zona de media hora (Asia/Kolkata)", () => {
    // Kolkata es UTC+5:30: su medianoche cae a las 18:30 UTC. Paso 60: horas en punto locales
    // (con la medianoche de UTC saldrían a y media).
    const kolkata = calcularHuecos(unLunes("Asia/Kolkata", 60));
    expect(localesEn("Asia/Kolkata", kolkata)).toEqual(["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"]);
  });
});
