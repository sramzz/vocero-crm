import { describe, expect, it } from "vitest";
import {
  estaEnHorario,
  HORARIO_PREDETERMINADO,
  minutosDeServicio,
  proximaApertura,
  superaUmbral,
} from "@/server/equipo/horarios";
import { estadoTurno, GRACIA_PRESENCIA_MS } from "@/server/equipo/presencia";
import { horarioSchema, operacionesResponseSchema } from "@/server/equipo/validacion-operacion";

const intervaloDePrueba = {
  desde: new Date("2026-12-04T22:50:00.000Z"),
  hasta: new Date("2026-12-07T14:15:00.000Z"),
};

describe("horario de servicio por sede", () => {
  it("suma viernes 17:50 a lunes 09:15 en la zona local", () => {
    expect(minutosDeServicio({
      ...intervaloDePrueba,
      horario: HORARIO_PREDETERMINADO,
    })).toBe(25);
  });

  it("marca la demora solo después de superar el umbral", () => {
    const horario = { ...HORARIO_PREDETERMINADO, umbralMinutos: 25 };
    expect(superaUmbral({ ...intervaloDePrueba, horario })).toBe(false);
    expect(superaUmbral({
      ...intervaloDePrueba,
      hasta: new Date("2026-12-07T14:16:00.000Z"),
      horario,
    })).toBe(true);
  });

  it("respeta fechas cerradas e intervalos separados dentro del día", () => {
    const horario = {
      ...HORARIO_PREDETERMINADO,
      weeklyHours: {
        ...HORARIO_PREDETERMINADO.weeklyHours,
        fri: [
          { start: "09:00", end: "12:00" },
          { start: "13:00", end: "18:00" },
        ],
      },
      fechasCerradas: ["2026-12-04"],
    };
    expect(minutosDeServicio({
      desde: intervaloDePrueba.desde,
      hasta: intervaloDePrueba.hasta,
      horario,
    })).toBe(15);
  });

  it("detecta apertura y calcula la siguiente", () => {
    const horario = { ...HORARIO_PREDETERMINADO, umbralMinutos: 25 };
    expect(estaEnHorario(new Date("2026-12-07T14:15:00.000Z"), horario)).toBe(true);
    expect(proximaApertura(new Date("2026-12-07T23:00:00.000Z"), horario)?.toISOString())
      .toBe("2026-12-08T14:00:00.000Z");
  });

  it("evalúa el horario propio de cada sede", () => {
    const instante = new Date("2026-12-07T14:30:00.000Z");
    const sedeConHorarioTarde = {
      ...HORARIO_PREDETERMINADO,
      weeklyHours: {
        ...HORARIO_PREDETERMINADO.weeklyHours,
        mon: [{ start: "12:00", end: "13:00" }],
      },
    };
    expect(estaEnHorario(instante, HORARIO_PREDETERMINADO)).toBe(true);
    expect(estaEnHorario(instante, sedeConHorarioTarde)).toBe(false);
  });
});

describe("validación del horario de servicio", () => {
  it("abre la configuración cuando la sede y Recepción usan el horario predeterminado", () => {
    const respuesta = operacionesResponseSchema.parse({
      sedes: [{ id: "sede_principal", nombre: "Sede principal", modoReparto: "shared",
        cupo: 5, horario: HORARIO_PREDETERMINADO }],
      recepcion: { phoneNumberId: "numero_de_prueba", displayPhoneNumber: null, horario: HORARIO_PREDETERMINADO },
    });
    expect(respuesta.sedes[0]?.horario.weeklyHours.sat).toEqual([]);
    expect(respuesta.recepcion?.horario.weeklyHours.sun).toEqual([]);
  });

  const completo = {
    weeklyHours: {
      mon: [{ start: "09:00", end: "18:00" }],
      tue: [], wed: [], thu: [], fri: [], sat: [], sun: [],
    },
    timezone: "America/Bogota",
    umbralMinutos: 25,
    fechasCerradas: [],
  };

  it("acepta horarios válidos y rechaza tramos solapados", () => {
    expect(horarioSchema.safeParse(completo).success).toBe(true);
    expect(horarioSchema.safeParse({
      ...completo,
      weeklyHours: {
        ...completo.weeklyHours,
        mon: [
          { start: "09:00", end: "13:00" },
          { start: "12:30", end: "18:00" },
        ],
      },
    }).success).toBe(false);
  });

  it("rechaza zonas inválidas y umbrales no positivos", () => {
    expect(horarioSchema.safeParse({ ...completo, timezone: "Marte/Olympus" }).success).toBe(false);
    expect(horarioSchema.safeParse({ ...completo, umbralMinutos: 0 }).success).toBe(false);
    expect(horarioSchema.safeParse({ ...completo, fechasCerradas: ["2026-02-30"] }).success).toBe(false);
  });
});

describe("presencia con sesiones por pestaña", () => {
  const ahora = new Date("2026-12-01T15:00:00.000Z");

  it("sigue en línea mientras cualquier pestaña conserva una señal vigente", () => {
    expect(estadoTurno({
      disponible: true,
      senales: [
        new Date(ahora.getTime() - GRACIA_PRESENCIA_MS - 1),
        new Date(ahora.getTime() - 60_000),
      ],
      ahora,
    })).toBe("online");
  });

  it("pasa a confirmar cuando vencen todas las pestañas y solo queda fuera al cerrar el turno", () => {
    expect(estadoTurno({ disponible: true, senales: [], ahora })).toBe("por_confirmar");
    expect(estadoTurno({
      disponible: true,
      senales: [new Date(ahora.getTime() - GRACIA_PRESENCIA_MS - 1)],
      ahora,
    })).toBe("por_confirmar");
    expect(estadoTurno({ disponible: false, senales: [ahora], ahora })).toBe("offline");
  });
});
