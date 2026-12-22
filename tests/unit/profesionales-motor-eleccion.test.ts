/**
 * 075 — El motor, elegir sala y elegir profesional (T24). Puro y determinista:
 * el mismo conjunto de entrada, en cualquier orden, da la misma respuesta.
 */
import { describe, expect, it } from "vitest";
import {
  elegirProfesional,
  elegirSala,
  type IntervaloUtc,
  type ProfesionalMotor,
  type SalaMotor,
} from "@/server/agenda/profesionales/motor";
import { zonedWallClockToUtc } from "@/lib/time/slots";

const TZ = "America/Bogota";
const LUNES = "2026-12-21";

function ms(hhmm: string, dia = LUNES): number {
  const fecha = zonedWallClockToUtc(dia, hhmm, TZ);
  if (!fecha) throw new Error(`hora inválida ${hhmm}`);
  return fecha.getTime();
}
const iso = (hhmm: string) => new Date(ms(hhmm)).toISOString();
const intervalo = (desde: string, hasta: string): IntervaloUtc => ({ startUtc: iso(desde), endUtc: iso(hasta) });

function sala(parcial: Partial<SalaMotor> & Pick<SalaMotor, "id">): SalaMotor {
  return { sedeId: "sd_poblado", orden: 1, equipamiento: [], limpiezaMinutos: 10, ...parcial };
}

const c1 = sala({ id: "sa_c1", orden: 1 });
const c2 = sala({ id: "sa_c2", orden: 2 });
const l1 = sala({ id: "sa_l1", sedeId: "sd_laureles", orden: 3, equipamiento: ["Rayos X Panorámico"], limpiezaMinutos: 5 });

describe("elegirSala", () => {
  const base = { sedeId: "sd_poblado", equipamientoRequerido: null, ocupadoSala: {} as Record<string, IntervaloUtc[]>, duracionMinutos: 30 };

  it("con dos salas libres gana la de menor orden", () => {
    const elegida = elegirSala({ ...base, salas: [c2, c1], inicioMs: ms("10:00") });
    expect(elegida?.id).toBe("sa_c1");
  });

  it("si la primera está ocupada, se asigna la segunda", () => {
    const elegida = elegirSala({
      ...base, salas: [c1, c2], inicioMs: ms("10:00"),
      ocupadoSala: { sa_c1: [intervalo("10:00", "10:30")] },
    });
    expect(elegida?.id).toBe("sa_c2");
  });

  it("con todas las salas ocupadas no hay sala", () => {
    const elegida = elegirSala({
      ...base, salas: [c1, c2], inicioMs: ms("10:00"),
      ocupadoSala: { sa_c1: [intervalo("10:00", "11:10")], sa_c2: [intervalo("09:00", "10:30")] },
    });
    expect(elegida).toBeNull();
  });

  it("sin salas no hay sala", () => {
    expect(elegirSala({ ...base, salas: [], inicioMs: ms("10:00") })).toBeNull();
  });

  describe("limpieza: la sala queda retenida después de cada cita", () => {
    // Cita 10:00–11:00 con limpieza 10 → el ocupado de la sala ya dice 10:00–11:10.
    const ocupadoSala = { sa_c1: [intervalo("10:00", "11:10")] };
    const solo = [c1];

    it("pedir las 11:00 (30 min) → no hay sala: sigue en limpieza", () => {
      expect(elegirSala({ ...base, salas: solo, ocupadoSala, inicioMs: ms("11:00") })).toBeNull();
    });

    it("pedir las 11:30 → sí", () => {
      expect(elegirSala({ ...base, salas: solo, ocupadoSala, inicioMs: ms("11:30") })?.id).toBe("sa_c1");
    });

    it("pedir las 11:10 (justo cuando acaba la limpieza) → sí: el fin no cuenta", () => {
      expect(elegirSala({ ...base, salas: solo, ocupadoSala, inicioMs: ms("11:10") })?.id).toBe("sa_c1");
    });

    it("pedir las 09:30 (30 min, limpieza 10) → no: su limpieza chocaría con la cita de las 10:00", () => {
      expect(elegirSala({ ...base, salas: solo, ocupadoSala, inicioMs: ms("09:30") })).toBeNull();
    });

    it("pedir las 09:20 (30 min, limpieza 10) → sí: su limpieza termina justo a las 10:00", () => {
      expect(elegirSala({ ...base, salas: solo, ocupadoSala, inicioMs: ms("09:20") })?.id).toBe("sa_c1");
    });

    it("con limpieza 0 una cita puede terminar justo cuando empieza la siguiente", () => {
      const sinLimpieza = sala({ id: "sa_c1", limpiezaMinutos: 0 });
      expect(elegirSala({
        ...base, salas: [sinLimpieza], inicioMs: ms("09:30"),
        ocupadoSala: { sa_c1: [intervalo("10:00", "11:00")] },
      })?.id).toBe("sa_c1");
    });

    it("la limpieza que se cuenta es la de la sala que se evalúa (5 min en una, 20 en otra)", () => {
      const corta = sala({ id: "sa_corta", orden: 1, limpiezaMinutos: 5 });
      const larga = sala({ id: "sa_larga", orden: 2, limpiezaMinutos: 20 });
      const ocupado = {
        sa_corta: [intervalo("10:00", "11:00")],
        sa_larga: [intervalo("10:00", "11:00")],
      };
      // 09:30 + 30 min: la corta termina su limpieza a las 10:05 → choca; la larga a las 10:20 → choca.
      expect(elegirSala({ ...base, salas: [corta, larga], ocupadoSala: ocupado, inicioMs: ms("09:30") })).toBeNull();
      // 09:25 + 30 min = 09:55: la corta (+5 → 10:00) cabe; la larga (+20 → 10:15) no.
      expect(elegirSala({ ...base, salas: [larga, corta], ocupadoSala: ocupado, inicioMs: ms("09:25") })?.id).toBe("sa_corta");
    });
  });

  describe("equipamiento", () => {
    it("«Rayos X Panorámico» pedido como «rayos x panorámico» → sirve", () => {
      const elegida = elegirSala({
        ...base, sedeId: "sd_laureles", salas: [l1], inicioMs: ms("10:00"),
        equipamientoRequerido: "rayos x panorámico",
      });
      expect(elegida?.id).toBe("sa_l1");
    });

    it("se ignoran espacios de más y mayúsculas", () => {
      const elegida = elegirSala({
        ...base, sedeId: "sd_laureles", salas: [l1], inicioMs: ms("10:00"),
        equipamientoRequerido: "  RAYOS   X  panorámico ",
      });
      expect(elegida?.id).toBe("sa_l1");
    });

    it("una sala sin ese equipamiento no sirve aunque esté libre", () => {
      const elegida = elegirSala({
        ...base, salas: [c1, c2], inicioMs: ms("10:00"), equipamientoRequerido: "Rayos X Panorámico",
      });
      expect(elegida).toBeNull();
    });

    it("entre varias salas gana la de menor orden que tenga el equipamiento", () => {
      const sinEquipo = sala({ id: "sa_a", orden: 1 });
      const conEquipoTarde = sala({ id: "sa_b", orden: 5, equipamiento: ["Rayos X"] });
      const conEquipoPronto = sala({ id: "sa_c", orden: 3, equipamiento: ["rayos x"] });
      const elegida = elegirSala({
        ...base, salas: [conEquipoTarde, sinEquipo, conEquipoPronto], inicioMs: ms("10:00"), equipamientoRequerido: "Rayos X",
      });
      expect(elegida?.id).toBe("sa_c");
    });

    it("si la sala con el equipamiento está ocupada, no se cae a una sala sin él", () => {
      const conEquipo = sala({ id: "sa_x", orden: 2, equipamiento: ["Rayos X"] });
      const sinEquipo = sala({ id: "sa_y", orden: 1 });
      const elegida = elegirSala({
        ...base, salas: [sinEquipo, conEquipo], inicioMs: ms("10:00"), equipamientoRequerido: "Rayos X",
        ocupadoSala: { sa_x: [intervalo("10:00", "10:30")] },
      });
      expect(elegida).toBeNull();
    });

    it("sin equipamiento exigido sirve una sala que sí lo tiene", () => {
      const conEquipo = sala({ id: "sa_x", orden: 1, equipamiento: ["Rayos X"] });
      expect(elegirSala({ ...base, salas: [conEquipo], inicioMs: ms("10:00") })?.id).toBe("sa_x");
    });
  });

  it("una sala de otra sede nunca se asigna", () => {
    expect(elegirSala({ ...base, sedeId: "sd_poblado", salas: [l1], inicioMs: ms("10:00") })).toBeNull();
    expect(elegirSala({ ...base, sedeId: "sd_laureles", salas: [c1, c2], inicioMs: ms("10:00") })).toBeNull();
  });

  it("a igual orden gana el menor id, sin importar el orden en que llegan", () => {
    const b = sala({ id: "sa_b", orden: 1 });
    const a = sala({ id: "sa_a", orden: 1 });
    expect(elegirSala({ ...base, salas: [b, a], inicioMs: ms("10:00") })?.id).toBe("sa_a");
    expect(elegirSala({ ...base, salas: [a, b], inicioMs: ms("10:00") })?.id).toBe("sa_a");
  });

  it("es determinista: la misma entrada en otro orden da la misma sala", () => {
    const salas = [c2, l1, c1];
    const respuestas = [
      [...salas], [...salas].reverse(), [salas[1]!, salas[2]!, salas[0]!],
    ].map((lista) => elegirSala({ ...base, salas: lista, inicioMs: ms("10:00") })?.id);
    expect(new Set(respuestas)).toEqual(new Set(["sa_c1"]));
  });

  it("no cambia la lista de salas que recibe", () => {
    const salas = [c2, c1];
    elegirSala({ ...base, salas, inicioMs: ms("10:00") });
    expect(salas.map((s) => s.id)).toEqual(["sa_c2", "sa_c1"]);
  });

  it("una sala sin entrada en ocupadoSala está libre", () => {
    expect(elegirSala({ ...base, salas: [c1], inicioMs: ms("10:00"), ocupadoSala: { otra: [intervalo("08:00", "18:00")] } })?.id).toBe("sa_c1");
  });
});

describe("elegirProfesional", () => {
  const ruiz: ProfesionalMotor = { id: "pr_ruiz", nombre: "Dra. Ruiz", orden: 1, especialidadIds: [] };
  const gomez: ProfesionalMotor = { id: "pr_gomez", nombre: "Dr. Gómez", orden: 2, especialidadIds: [] };
  const perez: ProfesionalMotor = { id: "pr_perez", nombre: "Dra. Pérez", orden: 3, especialidadIds: [] };
  const sinPreferido = { preferidoId: null, motivoPreferido: null } as const;

  it("el preferido presente gana, con su motivo (pedido)", () => {
    const r = elegirProfesional({
      candidatos: [ruiz, gomez], totalAptos: 3, regla: "orden", citasDelDia: {},
      preferidoId: "pr_gomez", motivoPreferido: "pedido",
    });
    expect(r.profesional.id).toBe("pr_gomez");
    expect(r.motivo).toBe("pedido");
  });

  it("el preferido presente gana, con su motivo (habitual), aun contra la regla de menos citas", () => {
    const r = elegirProfesional({
      candidatos: [ruiz, gomez], totalAptos: 2, regla: "menos_citas",
      citasDelDia: { pr_ruiz: 0, pr_gomez: 5 },
      preferidoId: "pr_gomez", motivoPreferido: "habitual",
    });
    expect(r.profesional.id).toBe("pr_gomez");
    expect(r.motivo).toBe("habitual");
  });

  it("un preferido que no está entre los candidatos no cuenta: decide la regla", () => {
    const r = elegirProfesional({
      candidatos: [gomez, ruiz], totalAptos: 3, regla: "orden", citasDelDia: {},
      preferidoId: "pr_perez", motivoPreferido: "habitual",
    });
    expect(r.profesional.id).toBe("pr_ruiz");
    expect(r.motivo).toBe("orden");
  });

  it("con un solo apto en el negocio el motivo es «unico»", () => {
    const r = elegirProfesional({
      candidatos: [gomez], totalAptos: 1, regla: "orden", citasDelDia: {}, ...sinPreferido,
    });
    expect(r.profesional.id).toBe("pr_gomez");
    expect(r.motivo).toBe("unico");
  });

  it("«unico» gana a la regla de menos citas", () => {
    const r = elegirProfesional({
      candidatos: [gomez], totalAptos: 1, regla: "menos_citas", citasDelDia: { pr_gomez: 9 }, ...sinPreferido,
    });
    expect(r.motivo).toBe("unico");
  });

  it("si el único apto es además el preferido, el motivo es el del preferido", () => {
    const r = elegirProfesional({
      candidatos: [gomez], totalAptos: 1, regla: "orden", citasDelDia: {},
      preferidoId: "pr_gomez", motivoPreferido: "pedido",
    });
    expect(r.motivo).toBe("pedido");
  });

  it("regla «orden»: gana el de menor orden, motivo «orden»", () => {
    const r = elegirProfesional({
      candidatos: [perez, gomez, ruiz], totalAptos: 3, regla: "orden", citasDelDia: { pr_ruiz: 9 }, ...sinPreferido,
    });
    expect(r.profesional.id).toBe("pr_ruiz");
    expect(r.motivo).toBe("orden");
  });

  it("regla «orden»: a igual orden gana el menor id", () => {
    const a: ProfesionalMotor = { id: "pr_a", nombre: "A", orden: 1, especialidadIds: [] };
    const b: ProfesionalMotor = { id: "pr_b", nombre: "B", orden: 1, especialidadIds: [] };
    const r1 = elegirProfesional({ candidatos: [b, a], totalAptos: 2, regla: "orden", citasDelDia: {}, ...sinPreferido });
    const r2 = elegirProfesional({ candidatos: [a, b], totalAptos: 2, regla: "orden", citasDelDia: {}, ...sinPreferido });
    expect(r1.profesional.id).toBe("pr_a");
    expect(r2.profesional.id).toBe("pr_a");
  });

  it("075 M2 la regla menos citas elige al de menos citas", () => {
    // Ruiz tiene 3 citas ese día y Gómez 1 → Gómez, aunque Ruiz tenga menor orden.
    const r = elegirProfesional({
      candidatos: [ruiz, gomez], totalAptos: 2, regla: "menos_citas",
      citasDelDia: { pr_ruiz: 3, pr_gomez: 1 }, ...sinPreferido,
    });
    expect(r.profesional.id).toBe("pr_gomez");
    expect(r.motivo).toBe("menos_citas");
  });

  it("regla «menos_citas»: con empate en citas gana el menor orden", () => {
    const r = elegirProfesional({
      candidatos: [gomez, ruiz], totalAptos: 2, regla: "menos_citas",
      citasDelDia: { pr_ruiz: 2, pr_gomez: 2 }, ...sinPreferido,
    });
    expect(r.profesional.id).toBe("pr_ruiz");
    expect(r.motivo).toBe("menos_citas");
  });

  it("regla «menos_citas»: quien no aparece en citasDelDia cuenta como cero", () => {
    const r = elegirProfesional({
      candidatos: [ruiz, gomez], totalAptos: 2, regla: "menos_citas",
      citasDelDia: { pr_ruiz: 1 }, ...sinPreferido,
    });
    expect(r.profesional.id).toBe("pr_gomez");
  });

  it("regla «menos_citas»: empate en citas y en orden → menor id", () => {
    const a: ProfesionalMotor = { id: "pr_a", nombre: "A", orden: 1, especialidadIds: [] };
    const b: ProfesionalMotor = { id: "pr_b", nombre: "B", orden: 1, especialidadIds: [] };
    const r = elegirProfesional({ candidatos: [b, a], totalAptos: 2, regla: "menos_citas", citasDelDia: {}, ...sinPreferido });
    expect(r.profesional.id).toBe("pr_a");
  });

  it("es determinista: los candidatos en cualquier orden dan el mismo profesional y motivo", () => {
    const candidatos = [perez, ruiz, gomez];
    const permutaciones = [
      [candidatos[0]!, candidatos[1]!, candidatos[2]!],
      [candidatos[2]!, candidatos[1]!, candidatos[0]!],
      [candidatos[1]!, candidatos[0]!, candidatos[2]!],
    ];
    for (const regla of ["orden", "menos_citas"] as const) {
      const respuestas = permutaciones.map((lista) => {
        const r = elegirProfesional({
          candidatos: lista, totalAptos: 3, regla, citasDelDia: { pr_ruiz: 2, pr_gomez: 2, pr_perez: 2 }, ...sinPreferido,
        });
        return `${r.profesional.id}/${r.motivo}`;
      });
      expect(new Set(respuestas).size).toBe(1);
    }
  });

  it("no cambia la lista de candidatos que recibe", () => {
    const candidatos = [perez, ruiz];
    elegirProfesional({ candidatos, totalAptos: 3, regla: "orden", citasDelDia: {}, ...sinPreferido });
    expect(candidatos.map((p) => p.id)).toEqual(["pr_perez", "pr_ruiz"]);
  });

  it("sin candidatos es un error de quien llama (no hay a quién elegir)", () => {
    expect(() => elegirProfesional({
      candidatos: [], totalAptos: 3, regla: "orden", citasDelDia: {}, ...sinPreferido,
    })).toThrow();
  });
});
