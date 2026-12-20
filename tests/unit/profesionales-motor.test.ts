/**
 * 075 — El motor, `calcularHuecos` (T25). Puro: se prueba con datos en memoria,
 * los de la clínica de prueba de quickstart § 2 (Ruiz, Gómez, Pérez, dos
 * consultorios en Poblado y uno en Laureles). Zona `America/Bogota`.
 *
 * Un solo día por defecto: el lunes 21 de diciembre de 2026. Martes 22,
 * jueves 24 y sábado 26 se usan para los casos de otras sedes y franjas.
 */
import { describe, expect, it } from "vitest";
import {
  calcularHuecos,
  type EntradaMotor,
  type FranjaMotor,
  type HuecoMotor,
  type IntervaloUtc,
  type ProfesionalMotor,
  type SalaMotor,
  type ServicioMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc, type WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";
const MARTES = "2026-12-22";
const JUEVES = "2026-12-24";
const SABADO = "2026-12-26";

const POBLADO = "sd_poblado";
const LAURELES = "sd_laureles";
const RUIZ = "pr_ruiz";
const GOMEZ = "pr_gomez";
const PEREZ = "pr_perez";
const C1 = "sa_c1";
const C2 = "sa_c2";
const L1 = "sa_l1";

function ms(hhmm: string, dia = LUNES): number {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${dia} ${hhmm}`);
  return fecha.getTime();
}
const ocupa = (desde: string, hasta: string, dia = LUNES): IntervaloUtc => ({
  startUtc: new Date(ms(desde, dia)).toISOString(),
  endUtc: new Date(ms(hasta, dia)).toISOString(),
});
const formatoHora = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const horas = (huecos: HuecoMotor[]) => huecos.map((h) => formatoHora.format(Date.parse(h.startUtc)));
const minutos = (h: HuecoMotor) => (Date.parse(h.endUtc) - Date.parse(h.startUtc)) / 60_000;

const ruiz: ProfesionalMotor = { id: RUIZ, nombre: "Dra. Ruiz", orden: 1, especialidadIds: ["es_general", "es_diseno"] };
const gomez: ProfesionalMotor = { id: GOMEZ, nombre: "Dr. Gómez", orden: 2, especialidadIds: ["es_endo", "es_diseno"] };
const perez: ProfesionalMotor = { id: PEREZ, nombre: "Dra. Pérez", orden: 3, especialidadIds: ["es_orto"] };

const valoracion: ServicioMotor = { id: "sv_val", duracionMinutos: 30, especialidadId: null, equipamientoRequerido: null };
const diseno: ServicioMotor = { id: "sv_dis", duracionMinutos: 60, especialidadId: "es_diseno", equipamientoRequerido: null };
const orto: ServicioMotor = { id: "sv_ort", duracionMinutos: 60, especialidadId: "es_orto", equipamientoRequerido: null };
const endo: ServicioMotor = { id: "sv_endo", duracionMinutos: 90, especialidadId: "es_endo", equipamientoRequerido: null };
const radiografia: ServicioMotor = { id: "sv_rx", duracionMinutos: 15, especialidadId: null, equipamientoRequerido: "Rayos X panorámico" };

const salas: SalaMotor[] = [
  { id: C1, sedeId: POBLADO, orden: 1, equipamiento: [], limpiezaMinutos: 10 },
  { id: C2, sedeId: POBLADO, orden: 2, equipamiento: [], limpiezaMinutos: 10 },
  { id: L1, sedeId: LAURELES, orden: 3, equipamiento: ["Rayos X panorámico"], limpiezaMinutos: 5 },
];

function franja(profesionalId: string, sedeId: string, dia: WeekdayKey, inicio: string, fin: string, servicioIds: string[] | null = null): FranjaMotor {
  return { profesionalId, sedeId, dia, inicio, fin, servicioIds };
}
const DIAS_HABILES: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri"];
const franjas: FranjaMotor[] = [
  // Ruiz: lunes a viernes, turno partido, Poblado.
  ...DIAS_HABILES.flatMap((dia) => [franja(RUIZ, POBLADO, dia, "08:00", "12:00"), franja(RUIZ, POBLADO, dia, "14:00", "18:00")]),
  // Gómez: lun, mié, vie en Poblado; mar y jue en Laureles (jue: solo Endodoncia).
  franja(GOMEZ, POBLADO, "mon", "08:00", "13:00"),
  franja(GOMEZ, POBLADO, "wed", "08:00", "13:00"),
  franja(GOMEZ, POBLADO, "fri", "08:00", "13:00"),
  franja(GOMEZ, LAURELES, "tue", "09:00", "17:00"),
  franja(GOMEZ, LAURELES, "thu", "09:00", "17:00", ["sv_endo"]),
  // Pérez: sábados en Poblado.
  franja(PEREZ, POBLADO, "sat", "08:00", "12:00"),
];

const NEGOCIO: WeeklyHours = Object.fromEntries(
  (["mon", "tue", "wed", "thu", "fri", "sat"] as WeekdayKey[]).map((d) => [d, [{ start: "08:00", end: "18:00" }]])
);

/** La clínica de prueba, un lunes; `cambios` pisa lo que cada caso necesite. */
function entrada(cambios: Partial<EntradaMotor> = {}): EntradaMotor {
  return {
    servicio: valoracion,
    profesionales: [ruiz, gomez, perez],
    franjas,
    salas,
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
    ...cambios,
  };
}
const soloRuiz = { profesionales: [ruiz], franjas: franjas.filter((f) => f.profesionalId === RUIZ) };
const soloGomez = { profesionales: [gomez], franjas: franjas.filter((f) => f.profesionalId === GOMEZ) };

describe("calcularHuecos — la regla M1: doctor Y consultorio, a la vez", () => {
  it("075 M1 sin sala libre no hay hora", () => {
    // Las dos salas de Poblado ocupadas de 10:00 a 11:10 (cita + limpieza).
    const ocupadas = [ocupa("10:00", "11:10")];
    const huecos = calcularHuecos(entrada({ ocupadoSala: { [C1]: ocupadas, [C2]: ocupadas } }));
    const h = horas(huecos);
    for (const hora of ["10:00", "10:30", "11:00"]) expect(h).not.toContain(hora);
    // Ruiz está libre, pero a las 09:30 la limpieza de la cita chocaría con las 10:00.
    expect(h).not.toContain("09:30");
    // Antes y después sí hay.
    expect(h).toContain("09:00");
    expect(h).toContain("11:30");
  });

  it("075 M1 sin profesional que haga el servicio no hay hora", () => {
    // Ortodoncia en lunes: Pérez solo atiende los sábados.
    expect(calcularHuecos(entrada({ servicio: orto }))).toEqual([]);
  });

  it("un doctor que no hace el servicio nunca se ofrece, aunque esté libre y haya sala (sábado, Diseño de sonrisa)", () => {
    // Pérez atiende el sábado con salas libres, pero hace Ortodoncia, no Diseño.
    expect(calcularHuecos(entrada({ servicio: diseno, desdeISO: SABADO, hastaISO: SABADO }))).toEqual([]);
    // Y el sábado Ortodoncia sí es de Pérez, único.
    const huecos = calcularHuecos(entrada({ servicio: orto, desdeISO: SABADO, hastaISO: SABADO }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([PEREZ]));
    expect(new Set(huecos.map((h) => h.motivo))).toEqual(new Set(["unico"]));
  });

  it("sin doctor libre no hay hora aunque sobren consultorios", () => {
    const todoElDia = [ocupa("08:00", "18:00")];
    const huecos = calcularHuecos(entrada({
      ocupadoProfesional: { [RUIZ]: todoElDia, [GOMEZ]: todoElDia, [PEREZ]: todoElDia },
    }));
    expect(huecos).toEqual([]);
  });

  it("sin ningún profesional cargado no hay hora", () => {
    expect(calcularHuecos(entrada({ profesionales: [], franjas: [] }))).toEqual([]);
  });

  it("sin ninguna sala cargada no hay hora", () => {
    expect(calcularHuecos(entrada({ salas: [] }))).toEqual([]);
  });

  it("dos citas a la vez: con Ruiz ocupado a las 10:00 en el Consultorio 1, la Valoración de las 10:00 es de Gómez en el Consultorio 2", () => {
    const huecos = calcularHuecos(entrada({
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] },
      ocupadoSala: { [C1]: [ocupa("10:00", "11:10")] },
    }));
    const a = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "10:00");
    expect(a).toBeDefined();
    expect(a?.profesionalId).toBe(GOMEZ);
    expect(a?.salaId).toBe(C2);
  });

  it("el consultorio de otra sede no sirve: Poblado con sus dos salas ocupadas no usa la sala de Laureles", () => {
    const ocupadas = [ocupa("08:00", "18:00")];
    const huecos = calcularHuecos(entrada({ ocupadoSala: { [C1]: ocupadas, [C2]: ocupadas } }));
    expect(huecos).toEqual([]);
  });

  it("075 AO1 cada hueco trae profesional y sala", () => {
    const huecos = calcularHuecos(entrada({ desdeISO: LUNES, hastaISO: SABADO }));
    expect(huecos.length).toBeGreaterThan(0);
    for (const h of huecos) {
      expect(h.profesionalId).toMatch(/^pr_/);
      expect(h.salaId).toMatch(/^sa_/);
      expect(h.sedeId).toMatch(/^sd_/);
      expect(["pedido", "habitual", "unico", "orden", "menos_citas"]).toContain(h.motivo);
      // La sala es de la sede del hueco y el doctor atiende ese servicio.
      expect(salas.find((s) => s.id === h.salaId)?.sedeId).toBe(h.sedeId);
    }
  });
});

describe("calcularHuecos — la regla M3: la limpieza ocupa la sala, no al doctor", () => {
  it("075 M3 la limpieza ocupa la sala y no al profesional", () => {
    // Cita de Ruiz 10:00–11:00 en el Consultorio 1 (ocupado hasta 11:10).
    const huecos = calcularHuecos(entrada({
      ...soloRuiz,
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] },
      ocupadoSala: { [C1]: [ocupa("10:00", "11:10")] },
    }));
    const a = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "11:00");
    // Ruiz puede atender a las 11:00, pero en el Consultorio 2.
    expect(a?.profesionalId).toBe(RUIZ);
    expect(a?.salaId).toBe(C2);
  });

  it("citas pegadas del mismo doctor: se permiten (no hay hueco obligatorio entre dos citas del doctor)", () => {
    // Una sola sala sin limpieza para que solo importe el doctor.
    const sala0: SalaMotor = { id: C1, sedeId: POBLADO, orden: 1, equipamiento: [], limpiezaMinutos: 0 };
    const huecos = calcularHuecos(entrada({
      ...soloRuiz, salas: [sala0],
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] },
      ocupadoSala: { [C1]: [ocupa("10:00", "11:00")] },
    }));
    const h = horas(huecos);
    expect(h).toContain("09:30"); // termina justo cuando empieza la cita de las 10:00
    expect(h).toContain("11:00"); // empieza justo cuando termina la cita de las 10:00
    expect(h).not.toContain("10:00");
    expect(h).not.toContain("10:30");
  });

  it("075 M4 con una sola sala, paso 30 y limpieza 10, tras una cita de 10:00 a 11:00 el siguiente hueco de esa sala es 11:30", () => {
    const huecos = calcularHuecos(entrada({
      ...soloRuiz, salas: [salas[0]!],
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] },
      ocupadoSala: { [C1]: [ocupa("10:00", "11:10")] },
    }));
    // En la mañana (hasta las 12:00): antes de la cita y 11:30; nada entre 09:30 y 11:00.
    const manana = horas(huecos).filter((h) => h < "12:00");
    expect(manana).toEqual(["08:00", "08:30", "09:00", "11:30"]);
  });

  it("con paso 15 y limpieza 10 la sala vuelve a las 11:15", () => {
    const huecos = calcularHuecos(entrada({
      ...soloRuiz, salas: [salas[0]!], pasoMinutos: 15,
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] },
      ocupadoSala: { [C1]: [ocupa("10:00", "11:10")] },
    }));
    const despues = horas(huecos).filter((h) => h >= "11:00" && h < "12:00");
    expect(despues).toEqual(["11:15", "11:30"]);
  });

  it("la limpieza que bloquea es la de cada sala: Laureles (5 min) vuelve antes que Poblado (10)", () => {
    // Martes, Gómez en Laureles. Cita de 10:00 a 11:00 en L1 → ocupado hasta 11:05.
    const huecos = calcularHuecos(entrada({
      ...soloGomez, servicio: valoracion, desdeISO: MARTES, hastaISO: MARTES,
      ocupadoProfesional: { [GOMEZ]: [ocupa("10:00", "11:00", MARTES)] },
      ocupadoSala: { [L1]: [ocupa("10:00", "11:05", MARTES)] },
    }));
    const h = horas(huecos);
    expect(h).toContain("11:30");
    expect(h).not.toContain("11:00");
    expect(h).not.toContain("09:30"); // 09:30 + 30 + 5 > 10:00
    expect(h).toContain("09:00");
  });
});

describe("calcularHuecos — la regla M4: paso y duración", () => {
  it("con paso 15 se ofrecen 08:00, 08:15, 08:30…", () => {
    const huecos = calcularHuecos(entrada({ ...soloRuiz, pasoMinutos: 15 }));
    const manana = horas(huecos).filter((h) => h < "12:00");
    expect(manana.slice(0, 4)).toEqual(["08:00", "08:15", "08:30", "08:45"]);
    expect(manana).toContain("11:30");
    expect(manana).not.toContain("11:45"); // 11:45 + 30 min pasaría de las 12:00
  });

  it("con paso 30 solo salen horas en punto y y media", () => {
    const huecos = calcularHuecos(entrada({ ...soloRuiz }));
    for (const hora of horas(huecos)) expect(["00", "30"]).toContain(hora.slice(3));
  });

  it("con paso de 5 minutos (el mínimo) y una cita de 5 se ofrece cada cinco minutos", () => {
    const corto: ServicioMotor = { id: "sv_corto", duracionMinutos: 5, especialidadId: null, equipamientoRequerido: null };
    const huecos = calcularHuecos(entrada({ ...soloRuiz, servicio: corto, pasoMinutos: 5 }));
    const h = horas(huecos).filter((x) => x < "08:30");
    expect(h).toEqual(["08:00", "08:05", "08:10", "08:15", "08:20", "08:25"]);
    expect(minutos(huecos[0]!)).toBe(5);
  });

  it("un tipo de cita más largo que cualquier franja (480 min) no se ofrece", () => {
    const largo: ServicioMotor = { id: "sv_largo", duracionMinutos: 480, especialidadId: null, equipamientoRequerido: null };
    expect(calcularHuecos(entrada({ servicio: largo }))).toEqual([]);
  });

  it("la duración sale del tipo de cita: Diseño de sonrisa dura 60 min y no hay hueco a las 11:30 (la franja de Ruiz acaba a las 12:00)", () => {
    const huecos = calcularHuecos(entrada({ ...soloRuiz, servicio: diseno }));
    for (const h of huecos) expect(minutos(h)).toBe(60);
    const h = horas(huecos);
    expect(h).toContain("11:00");
    expect(h).not.toContain("11:30");
  });

  it("con Gómez también cargado (lunes 08:00–13:00) las 11:30 se ofrecen con Gómez", () => {
    const huecos = calcularHuecos(entrada({ servicio: diseno, profesionales: [ruiz, gomez], franjas }));
    const a = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "11:30");
    expect(a?.profesionalId).toBe(GOMEZ);
  });

  it("una cita no puede empezar tan tarde que se pase del final de su bloque (Gómez acaba a las 13:00, Endodoncia dura 90)", () => {
    const huecos = calcularHuecos(entrada({ ...soloGomez, servicio: endo }));
    const h = horas(huecos);
    expect(h.at(-1)).toBe("11:30"); // 11:30 + 90 = 13:00 justo
    expect(h).not.toContain("12:00");
  });

  it("la duración que llega en la entrada pisa la del tipo de cita (mover una cita ya creada)", () => {
    const huecos = calcularHuecos(entrada({ ...soloRuiz, servicio: valoracion, duracionMinutos: 90 }));
    for (const h of huecos) expect(minutos(h)).toBe(90);
    expect(horas(huecos).filter((x) => x < "12:00").at(-1)).toBe("10:30");
  });
});

describe("calcularHuecos — turno partido y horario del negocio", () => {
  it("con turno partido no se ofrece nada en el hueco del mediodía", () => {
    const h = horas(calcularHuecos(entrada({ ...soloRuiz })));
    for (const hora of ["12:00", "12:30", "13:00", "13:30"]) expect(h).not.toContain(hora);
    expect(h).toContain("11:30");
    expect(h).toContain("14:00");
  });

  it("una cita del turno de la mañana no puede cruzar al de la tarde", () => {
    // Si fuera una cita de 4 h y media, cabría «de 08:00 a 12:00 + 14:00…» sumando bloques; no se suman.
    const larga: ServicioMotor = { id: "sv_4h", duracionMinutos: 270, especialidadId: null, equipamientoRequerido: null };
    expect(calcularHuecos(entrada({ ...soloRuiz, servicio: larga }))).toEqual([]);
  });

  it("075 D4 nunca se ofrece una hora fuera del horario del negocio aunque la franja del doctor la incluya", () => {
    const madrugador: FranjaMotor[] = [franja(RUIZ, POBLADO, "mon", "05:00", "20:00")];
    const huecos = calcularHuecos(entrada({ profesionales: [ruiz], franjas: madrugador }));
    const h = horas(huecos);
    expect(h[0]).toBe("08:00");
    expect(h.at(-1)).toBe("17:30");
    expect(h).not.toContain("07:30");
    expect(h).not.toContain("18:00");
  });

  it("un día en que el negocio no abre no tiene horas aunque el doctor tenga franja", () => {
    const sinLunes: WeeklyHours = { ...NEGOCIO, mon: [] };
    expect(calcularHuecos(entrada({ horarioNegocio: sinLunes }))).toEqual([]);
  });

  it("un bloque que ya es el día siguiente en UTC se ofrece el día local correcto", () => {
    const negocio: WeeklyHours = { mon: [{ start: "08:00", end: "23:00" }] };
    const tarde: FranjaMotor[] = [franja(RUIZ, POBLADO, "mon", "20:00", "22:00")];
    const huecos = calcularHuecos(entrada({ ...soloRuiz, franjas: tarde, horarioNegocio: negocio }));
    expect(horas(huecos)).toEqual(["20:00", "20:30", "21:00", "21:30"]);
    expect(huecos[0]!.startUtc).toBe("2026-12-22T01:00:00.000Z"); // ya es martes en UTC
    // El martes local no tiene esa franja: nada, aunque en UTC esas horas caigan en martes.
    expect(calcularHuecos(entrada({ ...soloRuiz, franjas: tarde, horarioNegocio: negocio, desdeISO: MARTES, hastaISO: MARTES }))).toEqual([]);
  });
});

describe("calcularHuecos — ausencias, cierres y aviso mínimo", () => {
  it("075 D3 una ausencia quita las horas del profesional", () => {
    // Ruiz con ocupado de 10:00 a 12:00 → sin horas suyas ahí.
    const huecos = calcularHuecos(entrada({
      ...soloRuiz, ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "12:00")] },
    }));
    const h = horas(huecos).filter((x) => x < "12:00");
    expect(h).toEqual(["08:00", "08:30", "09:00", "09:30"]);
  });

  it("una ausencia quita exactamente su intervalo: lo que termina cuando empieza se ofrece, y lo que empieza cuando termina también", () => {
    // Gómez lunes 08:00–13:00; ausencia 10:00–12:00.
    const huecos = calcularHuecos(entrada({
      ...soloGomez, ocupadoProfesional: { [GOMEZ]: [ocupa("10:00", "12:00")] },
    }));
    const h = horas(huecos);
    expect(h).toContain("09:30"); // 09:30–10:00: termina cuando empieza la ausencia
    expect(h).toContain("12:00"); // empieza cuando termina la ausencia
    expect(h).toContain("12:30");
    for (const quitada of ["10:00", "10:30", "11:00", "11:30"]) expect(h).not.toContain(quitada);
  });

  it("la ausencia de un doctor no afecta a otro", () => {
    const huecos = calcularHuecos(entrada({
      servicio: diseno, ocupadoProfesional: { [RUIZ]: [ocupa("08:00", "12:00")] },
    }));
    expect(horas(huecos).filter((x) => x < "12:00")).toContain("08:00");
    expect(huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "08:00")?.profesionalId).toBe(GOMEZ);
  });

  it("una ausencia de varios días ocupa a su doctor todos esos días", () => {
    const diezDias: IntervaloUtc = { startUtc: new Date(ms("00:00", LUNES)).toISOString(), endUtc: new Date(ms("00:00", "2026-12-31")).toISOString() };
    const huecos = calcularHuecos(entrada({
      ...soloRuiz, desdeISO: LUNES, hastaISO: "2026-12-30", ocupadoProfesional: { [RUIZ]: [diezDias] },
    }));
    expect(huecos).toEqual([]);
  });

  it("cierre general: un bloqueo de 12:00 a 14:00 no lo cruza ninguna cita", () => {
    const huecos = calcularHuecos(entrada({ servicio: diseno, cierres: [ocupa("12:00", "14:00")] }));
    expect(huecos.length).toBeGreaterThan(0);
    for (const h of huecos) {
      const inicio = Date.parse(h.startUtc);
      const fin = Date.parse(h.endUtc);
      expect(inicio < ms("14:00") && fin > ms("12:00")).toBe(false);
    }
    // Una cita que termina a las 12:00 en punto sí cabe, y una que empieza a las 14:00 también.
    const h = horas(huecos);
    expect(h).toContain("11:00");
    expect(h).toContain("14:00");
    expect(h).not.toContain("11:30");
  });

  it("aviso mínimo: con minInicioMs a las 09:10 el primer hueco es 09:30", () => {
    const huecos = calcularHuecos(entrada({ minInicioMs: ms("09:10") }));
    expect(horas(huecos)[0]).toBe("09:30");
  });

  it("aviso mínimo: una hora exactamente igual al mínimo sí se ofrece", () => {
    const huecos = calcularHuecos(entrada({ minInicioMs: ms("09:30") }));
    expect(horas(huecos)[0]).toBe("09:30");
  });

  it("aviso mínimo en el futuro lejano: sin horas", () => {
    expect(calcularHuecos(entrada({ minInicioMs: ms("00:00", "2027-01-01") }))).toEqual([]);
  });
});

describe("calcularHuecos — la regla M2: quién atiende", () => {
  it("con la regla «orden» y los dos libres, gana Ruiz (orden 1), motivo «orden»", () => {
    const huecos = calcularHuecos(entrada({ servicio: diseno, regla: "orden" }));
    expect(huecos[0]?.profesionalId).toBe(RUIZ);
    expect(huecos[0]?.motivo).toBe("orden");
  });

  it("con la regla «menos_citas» gana quien tenga menos citas ese día, motivo «menos_citas»", () => {
    const huecos = calcularHuecos(entrada({
      servicio: diseno, regla: "menos_citas",
      citasPorDia: { [RUIZ]: { [LUNES]: 3 }, [GOMEZ]: { [LUNES]: 1 } },
    }));
    expect(huecos[0]?.profesionalId).toBe(GOMEZ);
    expect(huecos[0]?.motivo).toBe("menos_citas");
  });

  it("las citas se cuentan por día local: las del lunes no pesan el martes", () => {
    const huecos = calcularHuecos(entrada({
      servicio: valoracion, regla: "menos_citas", desdeISO: MARTES, hastaISO: MARTES,
      citasPorDia: { [RUIZ]: { [LUNES]: 9 }, [GOMEZ]: { [MARTES]: 2 } },
    }));
    // El martes Ruiz no tiene citas y Gómez 2 → Ruiz.
    const a = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "09:00");
    expect(a?.profesionalId).toBe(RUIZ);
  });

  it("075 M2 con habitual todas las horas son suyas", () => {
    const huecos = calcularHuecos(entrada({
      servicio: diseno, preferidoId: GOMEZ, motivoPreferido: "habitual", soloPreferido: true,
    }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    expect(new Set(huecos.map((h) => h.motivo))).toEqual(new Set(["habitual"]));
  });

  it("si el habitual no tiene horas ese día y solo se quiere a él, no hay horas (no se cambia de doctor en silencio)", () => {
    const huecos = calcularHuecos(entrada({
      servicio: diseno, preferidoId: GOMEZ, motivoPreferido: "habitual", soloPreferido: true,
      ocupadoProfesional: { [GOMEZ]: [ocupa("00:00", "23:59")] },
    }));
    expect(huecos).toEqual([]);
  });

  it("«algo antes»: con el habitual Gómez desde las 08:00 y Ruiz también, a las 08:00 gana Gómez; a las 14:00, que Gómez ya no atiende, se ofrece Ruiz", () => {
    const huecos = calcularHuecos(entrada({
      servicio: valoracion, preferidoId: GOMEZ, motivoPreferido: "habitual", soloPreferido: false,
    }));
    const a = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "08:00");
    const b = huecos.find((h) => formatoHora.format(Date.parse(h.startUtc)) === "14:00");
    expect(a?.profesionalId).toBe(GOMEZ);
    expect(a?.motivo).toBe("habitual");
    expect(b?.profesionalId).toBe(RUIZ);
    expect(b?.motivo).toBe("orden");
  });

  it("el doctor pedido gana con el motivo «pedido»", () => {
    const huecos = calcularHuecos(entrada({
      servicio: valoracion, preferidoId: RUIZ, motivoPreferido: "pedido", soloPreferido: true,
    }));
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([RUIZ]));
    expect(new Set(huecos.map((h) => h.motivo))).toEqual(new Set(["pedido"]));
  });

  it("con un solo doctor que hace el servicio (Endodoncia) el motivo es «unico»", () => {
    const huecos = calcularHuecos(entrada({ servicio: endo }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.motivo))).toEqual(new Set(["unico"]));
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
  });

  it("es determinista: la misma entrada con doctores, franjas y salas en otro orden da el mismo resultado", () => {
    const base = entrada({
      servicio: diseno, desdeISO: LUNES, hastaISO: SABADO, regla: "menos_citas",
      citasPorDia: { [RUIZ]: { [LUNES]: 2 }, [GOMEZ]: { [LUNES]: 2 } },
    });
    const revuelta: EntradaMotor = {
      ...base,
      profesionales: [...base.profesionales].reverse(),
      franjas: [...base.franjas].reverse(),
      salas: [...base.salas].reverse(),
    };
    expect(calcularHuecos(revuelta)).toEqual(calcularHuecos(base));
    expect(calcularHuecos(base)).toEqual(calcularHuecos(base));
  });
});

describe("calcularHuecos — la regla D2: franja limitada a ciertos tipos de cita", () => {
  it("075 D2 la franja limitada no ofrece otro servicio", () => {
    // Jueves en Laureles Gómez solo hace Endodoncia: la Valoración no lo ofrece ese día.
    const huecos = calcularHuecos(entrada({ ...soloGomez, servicio: valoracion, desdeISO: JUEVES, hastaISO: JUEVES }));
    expect(huecos).toEqual([]);
    // Con Ruiz también cargado, esas horas son de Ruiz y ninguna de Gómez.
    const conRuiz = calcularHuecos(entrada({ servicio: valoracion, desdeISO: JUEVES, hastaISO: JUEVES }));
    expect(conRuiz.length).toBeGreaterThan(0);
    expect(conRuiz.some((h) => h.profesionalId === GOMEZ)).toBe(false);
  });

  it("la franja limitada sí ofrece el tipo de cita que admite, en la sede de esa franja", () => {
    const huecos = calcularHuecos(entrada({ ...soloGomez, servicio: endo, desdeISO: JUEVES, hastaISO: JUEVES }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([LAURELES]));
    expect(new Set(huecos.map((h) => h.salaId))).toEqual(new Set([L1]));
  });
});

describe("calcularHuecos — la regla O1: la sede", () => {
  const martes = { desdeISO: MARTES, hastaISO: MARTES };

  it("sin sede preferida se ofrecen las horas de las dos sedes (una por hora)", () => {
    const huecos = calcularHuecos(entrada({ ...martes }));
    const sedes = new Set(huecos.map((h) => h.sedeId));
    expect(sedes).toEqual(new Set([POBLADO, LAURELES]));
    expect(new Set(horas(huecos)).size).toBe(huecos.length);
  });

  it("con sede preferida Poblado y horas en Poblado y en Laureles → solo las de Poblado", () => {
    const huecos = calcularHuecos(entrada({ ...martes, sedePreferidaId: POBLADO }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([POBLADO]));
  });

  it("075 O1 sin horas en la sede preferida se ofrecen las de otra", () => {
    // Poblado sin consultorios libres en todo el día: se ofrecen las de Laureles.
    const todoElDia = [ocupa("00:00", "23:59", MARTES)];
    const huecos = calcularHuecos(entrada({
      ...martes, sedePreferidaId: POBLADO, ocupadoSala: { [C1]: todoElDia, [C2]: todoElDia },
    }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([LAURELES]));
  });

  it("la sede preferida se decide sobre toda la ventana pedida, no día por día", () => {
    // Lunes: Poblado con horas. Martes: Poblado sin sala → ese día se ofrece Laureles? No:
    // hay horas en Poblado en la ventana, así que solo se ofrece Poblado.
    const martesOcupado = [ocupa("00:00", "23:59", MARTES)];
    const huecos = calcularHuecos(entrada({
      desdeISO: LUNES, hastaISO: MARTES, sedePreferidaId: POBLADO, ocupadoSala: { [C1]: martesOcupado, [C2]: martesOcupado },
    }));
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([POBLADO]));
    expect(huecos.every((h) => Date.parse(h.startUtc) < ms("00:00", MARTES))).toBe(true);
  });

  it("075 O1 con la sede por hora, la preferida solo desempata y no descarta horas de otra sede", () => {
    // Gómez: lunes en Poblado, martes en Laureles. La ventana es lunes y martes; la preferida, Poblado.
    const ventana = { ...soloGomez, servicio: diseno, desdeISO: LUNES, hastaISO: MARTES, sedePreferidaId: POBLADO };
    // Al ofrecer (sobre la ventana) el martes en Laureles se descarta…
    const ofrecidas = calcularHuecos(entrada(ventana));
    expect(new Set(ofrecidas.map((h) => h.sedeId))).toEqual(new Set([POBLADO]));
    // …al confirmar, hora por hora, el martes sigue siendo confirmable en Laureles.
    const confirmables = calcularHuecos(entrada({ ...ventana, sedePreferidaPorHora: true }));
    expect(new Set(confirmables.map((h) => h.sedeId))).toEqual(new Set([POBLADO, LAURELES]));
    for (const h of confirmables) {
      expect(h.sedeId).toBe(Date.parse(h.startUtc) < ms("00:00", MARTES) ? POBLADO : LAURELES);
    }
    // Las horas que sí se ofrecieron son las mismas, con el mismo doctor y consultorio.
    for (const oferta of ofrecidas) expect(confirmables).toContainEqual(oferta);
  });

  it("075 O1 con la sede por hora, si dos sedes tienen hueco a la misma hora gana la preferida", () => {
    // Martes a las 10:00: Ruiz en Poblado y Gómez en Laureles (Diseño de sonrisa).
    const martes = { servicio: diseno, desdeISO: MARTES, hastaISO: MARTES, sedePreferidaPorHora: true };
    for (const [preferida, esperado] of [[POBLADO, RUIZ], [LAURELES, GOMEZ]] as const) {
      const huecos = calcularHuecos(entrada({ ...martes, sedePreferidaId: preferida }));
      const a = huecos.find((h) => horas([h])[0] === "10:00");
      expect(a, preferida).toMatchObject({ sedeId: preferida, profesionalId: esperado });
    }
  });

  it("un doctor en dos sedes en días distintos se ofrece solo en la sede de ese día", () => {
    const lunes = calcularHuecos(entrada({ ...soloGomez, servicio: diseno }));
    const martesGomez = calcularHuecos(entrada({ ...soloGomez, servicio: diseno, ...martes }));
    expect(new Set(lunes.map((h) => h.sedeId))).toEqual(new Set([POBLADO]));
    expect(new Set(martesGomez.map((h) => h.sedeId))).toEqual(new Set([LAURELES]));
    const juntos = calcularHuecos(entrada({ ...soloGomez, servicio: diseno, desdeISO: LUNES, hastaISO: MARTES }));
    for (const h of juntos) {
      expect(h.sedeId).toBe(Date.parse(h.startUtc) < ms("00:00", MARTES) ? POBLADO : LAURELES);
    }
  });

  it("si el habitual solo atiende en otra sede, «solo el habitual» pesa más que la sede preferida", () => {
    // Martes: Gómez (habitual, solo él) atiende en Laureles; la sede preferida es Poblado.
    const huecos = calcularHuecos(entrada({
      ...martes, servicio: diseno, preferidoId: GOMEZ, motivoPreferido: "habitual", soloPreferido: true, sedePreferidaId: POBLADO,
    }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.profesionalId))).toEqual(new Set([GOMEZ]));
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([LAURELES]));
  });
});

describe("calcularHuecos — el equipamiento", () => {
  it("Radiografía (exige Rayos X) solo se ofrece en el Consultorio L1 de Laureles", () => {
    const huecos = calcularHuecos(entrada({ servicio: radiografia, desdeISO: MARTES, hastaISO: MARTES }));
    expect(huecos.length).toBeGreaterThan(0);
    expect(new Set(huecos.map((h) => h.salaId))).toEqual(new Set([L1]));
    expect(new Set(huecos.map((h) => h.sedeId))).toEqual(new Set([LAURELES]));
  });

  it("el lunes (Gómez en Poblado, sin esa sala) Radiografía no se ofrece aunque haya doctores y consultorios libres", () => {
    expect(calcularHuecos(entrada({ servicio: radiografia }))).toEqual([]);
  });

  it("con el consultorio con equipamiento ocupado, la hora no se ofrece aunque sobren consultorios sin él", () => {
    const todoElDia = [ocupa("00:00", "23:59", MARTES)];
    const huecos = calcularHuecos(entrada({
      servicio: radiografia, desdeISO: MARTES, hastaISO: MARTES, ocupadoSala: { [L1]: todoElDia },
    }));
    expect(huecos).toEqual([]);
  });
});

describe("calcularHuecos — la salida", () => {
  it("sale ordenada por inicio y con un solo hueco por hora (varios días)", () => {
    const huecos = calcularHuecos(entrada({ desdeISO: LUNES, hastaISO: SABADO }));
    const inicios = huecos.map((h) => Date.parse(h.startUtc));
    expect(inicios).toEqual([...inicios].sort((a, b) => a - b));
    expect(new Set(inicios).size).toBe(inicios.length);
    // Cubre varios días: lunes a sábado.
    expect(inicios[0]).toBeGreaterThanOrEqual(ms("08:00"));
    expect(inicios.at(-1)).toBeLessThan(ms("00:00", "2026-12-27"));
  });

  it("endUtc es startUtc más la duración, en ISO", () => {
    const huecos = calcularHuecos(entrada({ ...soloRuiz, servicio: diseno }));
    for (const h of huecos) {
      expect(h.startUtc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(minutos(h)).toBe(60);
    }
  });

  it("un rango invertido (hasta antes que desde) no da horas", () => {
    expect(calcularHuecos(entrada({ desdeISO: MARTES, hastaISO: LUNES }))).toEqual([]);
  });

  it("no modifica la entrada que recibe", () => {
    const e = entrada({
      servicio: diseno, desdeISO: LUNES, hastaISO: MARTES,
      ocupadoProfesional: { [RUIZ]: [ocupa("10:00", "11:00")] }, ocupadoSala: { [C1]: [ocupa("10:00", "11:10")] },
    });
    const antes = JSON.stringify(e);
    calcularHuecos(e);
    expect(JSON.stringify(e)).toBe(antes);
  });
});
