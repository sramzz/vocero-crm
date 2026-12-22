import { describe, expect, it } from "vitest";
import {
  DIAS_ADELANTE,
  MENSAJE_SIN_VINCULAR,
  TEXTO_SIN_CITAS,
  botonesDeMarca,
  citasDelDia,
  contenidoDeMisCitas,
  diaVecino,
  ventanaDeMisCitas,
} from "@/lib/mis-citas";

/**
 * 075 · T51b — Las reglas de «Mis citas» que no dependen de la pantalla: qué
 * días se pueden ver, qué citas entran en un día, cuándo se habilitan
 * «Asistió» / «No asistió» y qué se muestra si la cuenta no está vinculada.
 */

const TZ = "America/Bogota";

/** Una cita mínima: el instante de inicio es UTC; en Bogotá (UTC−5) resta 5 horas. */
const cita = (parcial: Record<string, unknown> = {}) => ({
  id: "bk_1",
  kind: "session" as const,
  status: "agendada" as const,
  isTest: false,
  scheduledAtUtc: "2026-12-21T15:00:00.000Z", // lunes 10:00 en Bogotá
  ...parcial,
});

describe("075 P2 los días que muestra Mis citas", () => {
  it("la ventana es hoy y los siete días siguientes, ocho en total", () => {
    expect(DIAS_ADELANTE).toBe(7);
    expect(ventanaDeMisCitas("2026-12-21")).toEqual({ desde: "2026-12-21", hasta: "2026-12-28" });
    // Cruza el fin de año.
    expect(ventanaDeMisCitas("2026-12-29")).toEqual({ desde: "2026-12-29", hasta: "2027-01-05" });
  });

  it("las flechas se mueven de un día en un día y se paran en los extremos", () => {
    expect(diaVecino("2026-12-21", "2026-12-21", 1)).toBe("2026-12-22");
    expect(diaVecino("2026-12-27", "2026-12-21", 1)).toBe("2026-12-28");
    expect(diaVecino("2026-12-28", "2026-12-21", 1)).toBeNull();
    expect(diaVecino("2026-12-22", "2026-12-21", -1)).toBe("2026-12-21");
    expect(diaVecino("2026-12-21", "2026-12-21", -1)).toBeNull();
  });
});

describe("075 P2 qué citas entran en un día", () => {
  it("solo las del día en la zona del negocio, por hora, y no las canceladas ni las del Laboratorio", () => {
    const citas = [
      cita({ id: "tarde", scheduledAtUtc: "2026-12-21T20:00:00.000Z" }), // 15:00
      cita({ id: "manana", scheduledAtUtc: "2026-12-21T13:00:00.000Z" }), // 08:00
      // 21:30 del lunes en Bogotá = 02:30 UTC del martes: sigue siendo lunes.
      cita({ id: "noche", scheduledAtUtc: "2026-12-22T02:30:00.000Z" }),
      // 00:30 del martes en Bogotá = 05:30 UTC: ya es martes.
      cita({ id: "madrugada-martes", scheduledAtUtc: "2026-12-22T05:30:00.000Z" }),
      cita({ id: "cancelada", status: "cancelada" }),
      cita({ id: "prueba", isTest: true }),
      cita({ id: "ausencia", kind: "block" }),
    ];

    expect(citasDelDia(citas, "2026-12-21", TZ).map((c) => c.id)).toEqual(["manana", "tarde", "noche"]);
    expect(citasDelDia(citas, "2026-12-22", TZ).map((c) => c.id)).toEqual(["madrugada-martes"]);
    expect(citasDelDia(citas, "2026-12-23", TZ)).toEqual([]);
  });

  it("el texto de un día sin citas", () => {
    expect(TEXTO_SIN_CITAS).toBe("No tienes citas este día.");
  });
});

describe("075 P2 cuándo se habilitan «Asistió» y «No asistió»", () => {
  const inicio = Date.parse("2026-12-21T15:00:00.000Z");

  it("antes de la hora de inicio, los dos están bloqueados", () => {
    expect(botonesDeMarca(cita(), inicio - 1)).toEqual({ asistio: "bloqueado", noAsistio: "bloqueado" });
  });

  it("desde la hora de inicio exacta, los dos están libres", () => {
    expect(botonesDeMarca(cita(), inicio)).toEqual({ asistio: "libre", noAsistio: "libre" });
    expect(botonesDeMarca(cita(), inicio + 3_600_000)).toEqual({ asistio: "libre", noAsistio: "libre" });
  });

  it("la que ya se marcó deja elegido su botón y libre el otro (se puede corregir)", () => {
    expect(botonesDeMarca(cita({ status: "realizada" }), inicio + 1)).toEqual({ asistio: "elegido", noAsistio: "libre" });
    expect(botonesDeMarca(cita({ status: "no_show" }), inicio + 1)).toEqual({ asistio: "libre", noAsistio: "elegido" });
  });

  it("una cita cancelada o un bloqueo no se marcan nunca", () => {
    const cerrado = { asistio: "bloqueado", noAsistio: "bloqueado" };
    expect(botonesDeMarca(cita({ status: "cancelada" }), inicio + 1)).toEqual(cerrado);
    expect(botonesDeMarca(cita({ kind: "block" }), inicio + 1)).toEqual(cerrado);
  });

  it("una cita de prueba tampoco se marca", () => {
    expect(botonesDeMarca(cita({ isTest: true }), inicio + 1)).toEqual({ asistio: "bloqueado", noAsistio: "bloqueado" });
  });
});

describe("075 P2 qué se muestra según el perfil vinculado", () => {
  it("mientras se lee el perfil: cargando", () => {
    expect(contenidoDeMisCitas({ perfil: undefined, fallo: false })).toBe("cargando");
  });

  it("sin perfil vinculado: el aviso de cuenta sin vincular, no la agenda", () => {
    expect(contenidoDeMisCitas({ perfil: null, fallo: false })).toBe("sin-vincular");
    expect(MENSAJE_SIN_VINCULAR).toBe("Tu cuenta aún no está vinculada. Pídeselo a quien administra la agenda.");
  });

  it("con perfil: las citas", () => {
    expect(contenidoDeMisCitas({ perfil: { id: "pr_ruiz", nombre: "Dra. Ruiz" }, fallo: false })).toBe("citas");
  });

  it("si no se pudo leer el perfil: error (no se asume ni vinculada ni sin vincular)", () => {
    expect(contenidoDeMisCitas({ perfil: undefined, fallo: true })).toBe("error");
    expect(contenidoDeMisCitas({ perfil: null, fallo: true })).toBe("error");
  });
});
