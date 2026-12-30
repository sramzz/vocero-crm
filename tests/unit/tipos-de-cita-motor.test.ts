/**
 * 079 — Lo que los tipos de cita y la preferencia añaden al motor. Puro: datos
 * en memoria, los de la clínica de prueba de la 075 (Ruiz y Gómez en Poblado el
 * lunes 21 de diciembre de 2026, dos consultorios). Zona `America/Bogota`.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos,
  elegirSala,
  type EntradaMotor,
  type FranjaMotor,
  type HuecoMotor,
  type ProfesionalMotor,
  type SalaMotor,
  type ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { rangoPorReparto } from "@/server/agenda/profesionales/reparto";
import { zonedWallClockToUtc } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const RUIZ = "pr_ruiz";
const GOMEZ = "pr_gomez";

const enUtc = (hhmm: string) => zonedWallClockToUtc(LUNES, hhmm, TZ)!.toISOString();
const ocupa = (desde: string, hasta: string) => ({ startUtc: enUtc(desde), endUtc: enUtc(hasta) });
const deQuien = (huecos: HuecoMotor[], hhmm: string) => huecos.find((h) => h.startUtc === enUtc(hhmm))?.profesionalId ?? null;

const ruiz: ProfesionalMotor = { id: RUIZ, nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_diseno"] };
const gomez: ProfesionalMotor = { id: GOMEZ, nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_diseno"] };
const resina: ServicioMotor = { id: "sv_resina", duracionMinutos: 60, especialidadId: "es_diseno", equipamientoRequerido: null };
const limpieza: ServicioMotor = { id: "sv_limpieza", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const salas: SalaMotor[] = [
  { id: "sa_1", sedeId: "sd_p", orden: 1, equipamiento: [], limpiezaMinutos: 10 },
  { id: "sa_2", sedeId: "sd_p", orden: 2, equipamiento: [], limpiezaMinutos: 10 },
];
const franja = (profesionalId: string, inicio: string, fin: string): FranjaMotor => ({
  profesionalId, sedeId: "sd_p", dia: "mon", inicio, fin, servicioIds: null,
});

function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: resina,
    profesionales: [ruiz, gomez],
    franjas: [franja(RUIZ, "08:00", "12:00"), franja(GOMEZ, "08:00", "13:00")],
    salas,
    ocupadoProfesional: {},
    ocupadoSala: {},
    cierres: [],
    horarioNegocio: { mon: [{ start: "08:00", end: "18:00" }] },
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
    ...cambios,
  };
}

describe("quién no atiende un tipo", () => {
  it("079 ES5 el motor no ofrece al doctor que lo tiene excluido", () => {
    const conExclusion = [{ ...ruiz, serviciosExcluidos: [resina.id] }, gomez];
    const huecos = calcularHuecos(entrada({ profesionales: conExclusion }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    // Los demás tipos de Ruiz siguen igual.
    const otro = { ...resina, id: "sv_diseno" };
    expect(deQuien(calcularHuecos(entrada({ servicio: otro, profesionales: conExclusion })), "09:00")).toBe(RUIZ);
  });

  it("vale también para un tipo sin especialidad", () => {
    const profesionales = [{ ...ruiz, serviciosExcluidos: [limpieza.id] }, gomez];
    const huecos = calcularHuecos(entrada({ servicio: limpieza, profesionales }));
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    expect(deQuien(calcularHuecos(entrada({ servicio: limpieza })), "09:00")).toBe(RUIZ);
  });

  it("si todos lo excluyen no hay horas", () => {
    const profesionales = [ruiz, gomez].map((p) => ({ ...p, serviciosExcluidos: [resina.id] }));
    expect(calcularHuecos(entrada({ profesionales }))).toEqual([]);
  });
});

/** Dos doctores, dos salas y citas de los dos: algo que decidir a cada hora. */
const conCitas: Partial<EntradaMotor> = {
  ocupadoProfesional: { [RUIZ]: [ocupa("09:00", "10:00")], [GOMEZ]: [ocupa("11:00", "12:00")] },
  ocupadoSala: { sa_1: [ocupa("09:00", "10:10")], sa_2: [ocupa("11:00", "12:10")] },
  citasPorDia: { [RUIZ]: { [LUNES]: 2 }, [GOMEZ]: { [LUNES]: 1 } },
};
/** La misma entrada con todo lo que añade la 079, en sus valores neutros. */
const conCamposNeutros = (e: EntradaMotor): EntradaMotor => ({
  ...e,
  servicio: { ...e.servicio, salaIds: null },
  profesionales: e.profesionales.map((p) => ({ ...p, serviciosExcluidos: [], peso: 1 })),
  semilla: "x",
});

describe("sin nada configurado", () => {
  it("079 RG1 sin exclusiones, sin lista de salas y con el orden copiado el motor decide igual", () => {
    for (const regla of ["orden", "menos_citas"] as const) {
      const antes = entrada({ ...conCitas, regla });
      const huecos = calcularHuecos(antes);
      expect(huecos.length).toBeGreaterThan(0);
      // `conCamposNeutros` trae una semilla: sin una regla de reparto no cambia nada.
      expect(calcularHuecos(conCamposNeutros(antes))).toEqual(huecos);
    }
  });
});

describe("en qué consultorios se hace", () => {
  const nueve = Date.parse(enUtc("09:00"));
  const elegir = (cambios: Partial<Parameters<typeof elegirSala>[0]> = {}) =>
    elegirSala({
      salas, sedeId: "sd_p", equipamientoRequerido: null, ocupadoSala: {}, inicioMs: nueve, duracionMinutos: 60, ...cambios,
    })?.id ?? null;

  it("079 TC3 con lista de salas solo se elige una de la lista", () => {
    expect(elegir({ salaIds: ["sa_2"] })).toBe("sa_2");
    // Con la de la lista ocupada no se cae a otra, aunque esté libre.
    expect(elegir({ salaIds: ["sa_2"], ocupadoSala: { sa_2: [ocupa("09:30", "10:00")] } })).toBeNull();
    // Sin lista, como siempre: la primera por orden.
    expect(elegir({ salaIds: null })).toBe("sa_1");
    expect(elegir()).toBe("sa_1");
  });

  it("la lista se suma al equipamiento, no lo reemplaza", () => {
    const conRx = [{ ...salas[0]!, equipamiento: ["Rayos X"] }, salas[1]!];
    expect(elegir({ salas: conRx, equipamientoRequerido: "rayos x", salaIds: ["sa_2"] })).toBeNull();
    expect(elegir({ salas: conRx, equipamientoRequerido: "rayos x", salaIds: ["sa_1", "sa_2"] })).toBe("sa_1");
  });

  it("un consultorio fijo de una fecha que no está en la lista no sirve", () => {
    expect(elegir({ soloSalaId: "sa_1", salaIds: ["sa_2"] })).toBeNull();
    expect(elegir({ soloSalaId: "sa_2", salaIds: ["sa_2"] })).toBe("sa_2");
  });

  it("las horas salen todas en un consultorio de la lista, y ninguna mientras esté ocupado", () => {
    const soloLaDos = { ...resina, salaIds: ["sa_2"] };
    const huecos = calcularHuecos(entrada({ servicio: soloLaDos, ocupadoSala: { sa_2: [ocupa("08:00", "10:10")] } }));
    expect(new Set(huecos.map((h) => h.salaId))).toEqual(new Set(["sa_2"]));
    expect(huecos[0]?.startUtc).toBe(enUtc("10:30"));
  });

  it("079 TC6 con paso 20 un tipo de 90 minutos ofrece horas de 90 minutos", () => {
    const huecos = calcularHuecos(entrada({
      servicio: { ...resina, duracionMinutos: 90 }, pasoMinutos: 20, profesionales: [ruiz], franjas: [franja(RUIZ, "08:00", "12:00")],
    }));
    expect(huecos.map((h) => h.startUtc)).toEqual(
      ["08:00", "08:20", "08:40", "09:00", "09:20", "09:40", "10:00", "10:20"].map(enUtc)
    );
    for (const h of huecos) expect(Date.parse(h.endUtc) - Date.parse(h.startUtc)).toBe(90 * 60_000);
  });
});

describe("repartir entre doctores", () => {
  /** Los ids de la tabla de valores fijos: `ct_1` ve primero a A y `ct_3` a B. */
  const A = "prof_a";
  const B = "prof_b";
  const deA = "ct_1|esp_1";
  const persona = (n: number) => `ct_${n}|esp_1`;
  const primeroDe = (semilla: string, pesos = [1, 1], regla: "azar" | "reparto" = "azar") =>
    rangoPorReparto({ profesionales: [{ id: A, peso: pesos[0]! }, { id: B, peso: pesos[1]! }], semilla, regla })[A] === 0 ? A : B;
  const reparto = (cambios: Partial<EntradaMotor> = {}, pesos = [1, 1]): EntradaMotor =>
    entrada({
      regla: "azar", semilla: deA,
      profesionales: [{ ...ruiz, id: A, peso: pesos[0] }, { ...gomez, id: B, peso: pesos[1] }],
      franjas: [franja(A, "08:00", "12:00"), franja(B, "08:00", "12:00")],
      ...cambios,
    });
  const quienes = (huecos: HuecoMotor[]) => [...new Set(huecos.map((h) => `${h.profesionalId} ${h.motivo}`))];

  it("079 PF4 el motor ofrece a cada persona su primero disponible", () => {
    const personas = [1, 2, 3, 4, 5, 6, 7, 8].map(persona);
    // A unos les toca uno y a otros el otro (la tabla de plan § 5.3), y a cada uno el mismo a todas las horas.
    expect(personas.slice(0, 6).map((s) => primeroDe(s))).toEqual([A, A, B, A, B, B]);
    for (const semilla of personas) {
      expect(quienes(calcularHuecos(reparto({ semilla })))).toEqual([`${primeroDe(semilla)} azar`]);
    }
    // El suyo ocupado a las 09:00: a esa hora se ofrece al otro; a las demás, sigue el suyo.
    const primero = primeroDe(deA);
    const otro = primero === A ? B : A;
    const huecos = calcularHuecos(reparto({ ocupadoProfesional: { [primero]: [ocupa("09:00", "10:00")] } }));
    expect(deQuien(huecos, "09:00")).toBe(otro);
    expect(huecos.find((h) => h.startUtc === enUtc("09:00"))?.motivo).toBe("azar");
    expect(deQuien(huecos, "10:00")).toBe(primero);
  });

  it("079 PF5 con peso 0 solo se ofrece si nadie más puede", () => {
    for (const semilla of [1, 2, 3, 4, 5, 6].map(persona)) {
      expect(quienes(calcularHuecos(reparto({ regla: "reparto", semilla }, [0, 100])))).toEqual([`${B} reparto`]);
    }
    const ocupado = calcularHuecos(reparto({ regla: "reparto", ocupadoProfesional: { [B]: [ocupa("09:00", "10:00")] } }, [0, 100]));
    expect(deQuien(ocupado, "09:00")).toBe(A);
    expect(deQuien(ocupado, "10:00")).toBe(B);
  });

  it("079 PF4 sin semilla se usa el orden", () => {
    for (const semilla of [undefined, null]) {
      for (const regla of ["azar", "reparto"] as const) {
        expect(quienes(calcularHuecos(reparto({ regla, semilla }, [0, 100])))).toEqual([`${A} orden`]);
      }
    }
  });

  it("079 PF1 el pedido gana al anterior y el anterior a la regla", () => {
    const delRango = primeroDe(deA, [1, 1], "reparto");
    const otro = delRango === A ? B : A;
    for (const motivoPreferido of ["pedido", "habitual"] as const) {
      const huecos = calcularHuecos(reparto({ regla: "reparto", preferidoId: otro, motivoPreferido }));
      expect(quienes(huecos)).toEqual([`${otro} ${motivoPreferido}`]);
    }
    expect(quienes(calcularHuecos(reparto({ regla: "reparto" })))).toEqual([`${delRango} reparto`]);
  });

  it("si solo uno lo atiende, el motivo es «unico» con cualquier regla", () => {
    for (const regla of ["orden", "menos_citas", "azar", "reparto"] as const) {
      const soloA = reparto({ regla }).profesionales.slice(0, 1);
      expect(quienes(calcularHuecos(reparto({ regla, profesionales: soloA })))).toEqual([`${A} unico`]);
    }
  });

  it("079 RG5 el motor da lo mismo con la entrada en otro orden", () => {
    for (const regla of ["azar", "reparto"] as const) {
      for (const semilla of [1, 2, 3, 4].map(persona)) {
        const e = reparto({ regla, semilla }, [70, 30]);
        const alReves = {
          ...e, profesionales: [...e.profesionales].reverse(), franjas: [...e.franjas].reverse(), salas: [...e.salas].reverse(),
        };
        expect(calcularHuecos(alReves)).toEqual(calcularHuecos(e));
      }
    }
  });
});
