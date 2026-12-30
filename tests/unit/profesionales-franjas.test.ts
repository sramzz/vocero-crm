import { describe, expect, it } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { LIMITES_075 } from "@/lib/agenda-profesionales";
import type { FranjaFechaDto } from "@/lib/disponibilidad-fechas";
import {
  cruceConFechas,
  fueraDelHorario,
  franjasOfrecibles,
  validarFranjas,
} from "@/server/agenda/profesionales/franjas";

/**
 * 075 T18 — Reglas puras de las franjas: validar, intersectar con una
 * solicitud pendiente y avisar de lo que cae fuera del horario del negocio.
 * Nada de esto toca la base.
 */

const f = (
  dia: FranjaDto["dia"],
  inicio: string,
  fin: string,
  sedeId = "sede_p",
  servicioIds: string[] | null = null
): FranjaDto => ({ dia, inicio, fin, sedeId, servicioIds });

describe("validarFranjas", () => {
  it("acepta un turno partido con hueco al mediodía (08–12 y 14–18)", () => {
    expect(validarFranjas([f("mon", "08:00", "12:00"), f("mon", "14:00", "18:00")])).toBeNull();
  });

  it("acepta una lista vacía (un doctor sin horario)", () => {
    expect(validarFranjas([])).toBeNull();
  });

  it("acepta dos bloques pegados: uno acaba donde empieza el otro", () => {
    expect(validarFranjas([f("mon", "08:00", "12:00"), f("mon", "12:00", "14:00")])).toBeNull();
  });

  it("acepta el mismo horario en días distintos y sedes distintas", () => {
    expect(
      validarFranjas([
        f("mon", "08:00", "12:00", "sede_p"),
        f("tue", "08:00", "12:00", "sede_l"),
      ])
    ).toBeNull();
  });

  it("075 D1 dos franjas del mismo día no se cruzan", () => {
    expect(validarFranjas([f("mon", "08:00", "12:00"), f("mon", "11:00", "13:00")])).toBe(
      "Dos franjas del lunes se cruzan."
    );
  });

  it("D1 se cruzan aunque sean de sedes distintas", () => {
    expect(
      validarFranjas([f("wed", "08:00", "12:00", "sede_p"), f("wed", "11:00", "13:00", "sede_l")])
    ).toBe("Dos franjas del miércoles se cruzan.");
  });

  it("D1 se cruzan sin importar el orden en que llegan", () => {
    expect(validarFranjas([f("mon", "11:00", "13:00"), f("mon", "08:00", "12:00")])).toBe(
      "Dos franjas del lunes se cruzan."
    );
  });

  it("D1 una franja dentro de otra también se cruza", () => {
    expect(validarFranjas([f("fri", "08:00", "18:00"), f("fri", "10:00", "11:00")])).toBe(
      "Dos franjas del viernes se cruzan."
    );
  });

  it("D1 dos franjas idénticas se cruzan", () => {
    expect(validarFranjas([f("sat", "08:00", "12:00"), f("sat", "08:00", "12:00")])).toBe(
      "Dos franjas del sábado se cruzan."
    );
  });

  it("D1 la misma hora en otro día no es cruce", () => {
    expect(validarFranjas([f("mon", "08:00", "12:00"), f("tue", "08:00", "12:00")])).toBeNull();
  });

  it("rechaza fin igual al inicio", () => {
    expect(validarFranjas([f("mon", "08:00", "08:00")])).toBe(
      "La hora de fin debe ser posterior a la de inicio (lunes)."
    );
  });

  it("rechaza fin anterior al inicio", () => {
    expect(validarFranjas([f("thu", "12:00", "08:00")])).toBe(
      "La hora de fin debe ser posterior a la de inicio (jueves)."
    );
  });

  it("rechaza una hora que no es «HH:mm»", () => {
    expect(validarFranjas([f("sun", "8:00", "12:00")])).toBe(
      "La hora de fin debe ser posterior a la de inicio (domingo)."
    );
    expect(validarFranjas([f("sun", "08:00", "24:00")])).toBe(
      "La hora de fin debe ser posterior a la de inicio (domingo)."
    );
  });

  it("acepta una franja que llega hasta 23:59", () => {
    expect(validarFranjas([f("mon", "20:00", "23:59")])).toBeNull();
  });

  it("dice el primer problema: la hora mal escrita antes que el cruce", () => {
    expect(
      validarFranjas([f("mon", "08:00", "12:00"), f("mon", "09:00", "10:00"), f("tue", "12:00", "08:00")])
    ).toBe("La hora de fin debe ser posterior a la de inicio (martes).");
  });

  it("acepta exactamente el máximo de franjas y rechaza una más", () => {
    const dias: FranjaDto["dia"][] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
    // 60 franjas sin cruce: 7 días × 9 bloques de una hora = 63 → tomamos 60.
    const lista: FranjaDto[] = [];
    for (let i = 0; lista.length < LIMITES_075.franjasPorProfesional + 1; i++) {
      const dia = dias[i % 7]!;
      const hora = 8 + Math.floor(i / 7);
      const hh = String(hora).padStart(2, "0");
      const hh2 = String(hora + 1).padStart(2, "0");
      lista.push(f(dia, `${hh}:00`, `${hh2}:00`));
    }
    expect(validarFranjas(lista.slice(0, LIMITES_075.franjasPorProfesional))).toBeNull();
    expect(validarFranjas(lista)).toBe("Son demasiadas franjas.");
  });
});

describe("franjasOfrecibles", () => {
  it("sin solicitud (null) devuelve las vigentes tal cual", () => {
    const vigentes = [f("mon", "08:00", "18:00")];
    expect(franjasOfrecibles(vigentes, null)).toEqual(vigentes);
  });

  it("075 S3 con solicitud solo se ofrece lo que queda en las dos", () => {
    expect(franjasOfrecibles([f("mon", "08:00", "18:00")], [f("mon", "08:00", "12:00")])).toEqual([
      f("mon", "08:00", "12:00"),
    ]);
  });

  it("S3 lo que la propuesta añade no se ofrece hasta que se apruebe", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00")], [f("mon", "08:00", "12:00"), f("sat", "08:00", "10:00")])
    ).toEqual([f("mon", "08:00", "12:00")]);
  });

  it("S3 un día que la propuesta suelta entero no se ofrece", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00"), f("tue", "08:00", "12:00")], [f("mon", "08:00", "12:00")])
    ).toEqual([f("mon", "08:00", "12:00")]);
  });

  it("S3 una propuesta vacía (deja de atender) no ofrece nada", () => {
    expect(franjasOfrecibles([f("mon", "08:00", "12:00")], [])).toEqual([]);
  });

  it("con sedes distintas no se ofrece nada", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00", "sede_p")], [f("mon", "08:00", "12:00", "sede_l")])
    ).toEqual([]);
  });

  it("franjas que solo se tocan en un punto no dejan intersección", () => {
    expect(franjasOfrecibles([f("mon", "08:00", "12:00")], [f("mon", "12:00", "14:00")])).toEqual([]);
  });

  it("el turno partido se intersecta bloque por bloque", () => {
    expect(
      franjasOfrecibles(
        [f("mon", "08:00", "12:00"), f("mon", "14:00", "18:00")],
        [f("mon", "10:00", "16:00")]
      )
    ).toEqual([f("mon", "10:00", "12:00"), f("mon", "14:00", "16:00")]);
  });

  it("D2 servicioIds null ∩ [a] → [a]", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00", "sede_p", null)], [f("mon", "08:00", "12:00", "sede_p", ["a"])])
    ).toEqual([f("mon", "08:00", "12:00", "sede_p", ["a"])]);
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00", "sede_p", ["a"])], [f("mon", "08:00", "12:00", "sede_p", null)])
    ).toEqual([f("mon", "08:00", "12:00", "sede_p", ["a"])]);
  });

  it("D2 null ∩ null → null (todo lo que hace)", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00")], [f("mon", "09:00", "11:00")])
    ).toEqual([f("mon", "09:00", "11:00", "sede_p", null)]);
  });

  it("D2 [a, b] ∩ [b, c] → [b]", () => {
    expect(
      franjasOfrecibles(
        [f("mon", "08:00", "12:00", "sede_p", ["a", "b"])],
        [f("mon", "08:00", "12:00", "sede_p", ["b", "c"])]
      )
    ).toEqual([f("mon", "08:00", "12:00", "sede_p", ["b"])]);
  });

  it("075 D2 la intersección de servicios descarta la franja vacía", () => {
    expect(
      franjasOfrecibles(
        [f("mon", "08:00", "12:00", "sede_p", ["a"])],
        [f("mon", "08:00", "12:00", "sede_p", ["b"])]
      )
    ).toEqual([]);
  });

  it("D2 una lista vacía de servicios (no atiende nada) no se ofrece aunque la otra sea null", () => {
    expect(
      franjasOfrecibles([f("mon", "08:00", "12:00", "sede_p", [])], [f("mon", "08:00", "12:00", "sede_p", null)])
    ).toEqual([]);
  });

  it("no modifica lo que recibe", () => {
    const v = [f("mon", "08:00", "18:00", "sede_p", ["a", "b"])];
    const p = [f("mon", "08:00", "12:00", "sede_p", ["b"])];
    const copiaV = structuredClone(v);
    const copiaP = structuredClone(p);
    franjasOfrecibles(v, p);
    expect(v).toEqual(copiaV);
    expect(p).toEqual(copiaP);
  });
});

describe("fueraDelHorario", () => {
  const negocio = { mon: [{ start: "08:00", end: "18:00" }] };

  it("negocio 08–18 y franja 07–09 → 07–08", () => {
    expect(fueraDelHorario([f("mon", "07:00", "09:00")], negocio)).toEqual([
      { dia: "mon", inicio: "07:00", fin: "08:00" },
    ]);
  });

  it("D4 una franja dentro del horario no deja nada fuera", () => {
    expect(fueraDelHorario([f("mon", "08:00", "18:00")], negocio)).toEqual([]);
    expect(fueraDelHorario([f("mon", "09:00", "17:00")], negocio)).toEqual([]);
  });

  it("D4 una franja que se pasa por los dos lados deja dos tramos", () => {
    expect(fueraDelHorario([f("mon", "07:00", "19:00")], negocio)).toEqual([
      { dia: "mon", inicio: "07:00", fin: "08:00" },
      { dia: "mon", inicio: "18:00", fin: "19:00" },
    ]);
  });

  it("D4 si el negocio no abre ese día, la franja entera", () => {
    expect(fueraDelHorario([f("sun", "09:00", "12:00")], negocio)).toEqual([
      { dia: "sun", inicio: "09:00", fin: "12:00" },
    ]);
    expect(fueraDelHorario([f("mon", "09:00", "12:00")], {})).toEqual([
      { dia: "mon", inicio: "09:00", fin: "12:00" },
    ]);
  });

  it("D4 una franja que acaba justo donde abre el negocio queda fuera entera", () => {
    expect(fueraDelHorario([f("mon", "06:00", "08:00")], negocio)).toEqual([
      { dia: "mon", inicio: "06:00", fin: "08:00" },
    ]);
  });

  it("D4 el hueco del mediodía del negocio cuenta como fuera", () => {
    const partido = {
      mon: [
        { start: "08:00", end: "12:00" },
        { start: "14:00", end: "18:00" },
      ],
    };
    expect(fueraDelHorario([f("mon", "11:00", "15:00")], partido)).toEqual([
      { dia: "mon", inicio: "12:00", fin: "14:00" },
    ]);
  });

  it("D4 los intervalos del negocio sin ordenar o encimados se tratan como uno", () => {
    const raro = {
      mon: [
        { start: "14:00", end: "18:00" },
        { start: "08:00", end: "15:00" },
      ],
    };
    expect(fueraDelHorario([f("mon", "07:00", "19:00")], raro)).toEqual([
      { dia: "mon", inicio: "07:00", fin: "08:00" },
      { dia: "mon", inicio: "18:00", fin: "19:00" },
    ]);
  });

  it("D4 cada franja se evalúa por separado y en el orden en que llega", () => {
    expect(
      fueraDelHorario([f("mon", "07:00", "09:00"), f("sat", "07:00", "12:00"), f("mon", "17:00", "19:00")], negocio)
    ).toEqual([
      { dia: "mon", inicio: "07:00", fin: "08:00" },
      { dia: "sat", inicio: "07:00", fin: "12:00" },
      { dia: "mon", inicio: "18:00", fin: "19:00" },
    ]);
  });

  it("sin franjas no hay nada fuera", () => {
    expect(fueraDelHorario([], negocio)).toEqual([]);
  });
});

describe("cruceConFechas", () => {
  const TZ = "America/Bogota";
  const suelta = (fecha: string, inicio: string, fin: string, sedeId = "sede_p"): FranjaFechaDto => ({
    id: `ff_${fecha}_${inicio}`, profesionalId: "pr_1", sedeId, fecha, inicio, fin, salaId: null, serieId: null,
  });

  it("078 Y6 el cruce con fechas sueltas se dice con sus días", () => {
    // El 10 de marzo de 2027 es miércoles.
    expect(cruceConFechas([f("wed", "13:00", "17:00")], [suelta("2027-03-10", "14:00", "16:00")], TZ))
      .toBe("Se cruza con fechas sueltas: 10 mar");
    // Aunque la fecha sea en otra sede: el doctor no puede estar en dos sitios.
    expect(cruceConFechas([f("wed", "13:00", "17:00")], [suelta("2027-03-10", "14:00", "16:00", "sede_l")], TZ))
      .toBe("Se cruza con fechas sueltas: 10 mar");
  });

  it("más de cinco días: los cinco primeros, en orden, y cuántos más", () => {
    const miercoles = ["2027-04-14", "2027-03-03", "2027-03-10", "2027-03-17", "2027-03-24", "2027-03-31", "2027-04-07"];
    expect(cruceConFechas([f("wed", "13:00", "17:00")], miercoles.map((d) => suelta(d, "14:00", "16:00")), TZ))
      .toBe("Se cruza con fechas sueltas: 3 mar, 10 mar, 17 mar, 24 mar, 31 mar y 2 más");
    // Dos franjas del mismo día cuentan un solo día.
    expect(cruceConFechas(
      [f("wed", "08:00", "17:00")], [suelta("2027-03-10", "08:00", "09:00"), suelta("2027-03-10", "14:00", "16:00")], TZ
    )).toBe("Se cruza con fechas sueltas: 10 mar");
  });

  it("sin cruce no dice nada", () => {
    expect(cruceConFechas([f("wed", "13:00", "14:00")], [suelta("2027-03-10", "14:00", "16:00")], TZ)).toBeNull();
    expect(cruceConFechas([f("tue", "13:00", "17:00")], [suelta("2027-03-10", "14:00", "16:00")], TZ)).toBeNull();
    expect(cruceConFechas([], [], TZ)).toBeNull();
  });
});
