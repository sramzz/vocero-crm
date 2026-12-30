import { describe, expect, it } from "vitest";
import type { FranjaDto } from "@/lib/agenda-profesionales";
import { copiarDia, copiarHorario } from "@/lib/copiar-horario";

const franja = (dia: FranjaDto["dia"], inicio: string, fin: string, sedeId = "sede-a", servicioIds: string[] | null = null): FranjaDto => ({
  dia, inicio, fin, sedeId, servicioIds,
});

describe("078 — copiar horarios", () => {
  const lunes = [franja("mon", "08:00", "12:00"), franja("mon", "14:00", "18:00", "sede-b", ["srv-1"])];
  const jueves = franja("thu", "09:00", "10:00");
  const semana = [...lunes, franja("tue", "09:00", "10:00"), jueves];

  it("078 X2 copiar un día reemplaza los destinos", () => {
    const copia = copiarDia(semana, "mon", ["tue", "wed"]);
    const de = (dia: FranjaDto["dia"]) => copia.filter((f) => f.dia === dia);
    expect(de("mon")).toEqual(lunes);
    expect(de("tue")).toEqual(lunes.map((f) => ({ ...f, dia: "tue" })));
    expect(de("wed")).toEqual(lunes.map((f) => ({ ...f, dia: "wed" })));
    expect(de("thu")).toEqual([jueves]);
    expect(copia).toHaveLength(7);
  });

  it("078 X2 sin destinos no cambia nada y el propio día se ignora", () => {
    expect(copiarDia(semana, "mon", [])).toEqual(semana);
    expect(copiarDia(semana, "mon", ["mon"])).toEqual(semana);
    expect(copiarDia(semana, "mon", ["mon", "tue"]).filter((f) => f.dia === "mon")).toEqual(lunes);
  });

  it("078 X2 copiar un día vacío deja vacíos los destinos", () => {
    expect(copiarDia(semana, "sat", ["tue"]).some((f) => f.dia === "tue")).toBe(false);
  });

  it("078 X1 copiar el horario deja fuera las sedes ajenas", () => {
    expect(copiarHorario(semana, ["sede-a"])).toEqual({ franjas: semana.filter((f) => f.sedeId === "sede-a"), fuera: 1 });
    expect(copiarHorario(semana, "todas")).toEqual({ franjas: semana, fuera: 0 });
  });
});
